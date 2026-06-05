/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import mqtt from "mqtt";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// IN-MEMORY CACHE FOR REAL-TIME STATES
const APP_STATE = {
  activeBrokerIndex: 0,
  connectionState: 'DISCONNECTED' as 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR',
  brokerStateDesc: 'Belum terhubung',
  relays: {
    relay1: false,
    relay2: false,
    relay3: false,
    relay4: false,
  },
  variasiMode: 0,
  sensor: {
    suhu: null as number | null,
    kelembaban: null as number | null,
    lastUpdated: null as string | null,
  },
  connectionAttempts: 0,
};

// Brokers list matching ESP32 firmware
const BROKERS = [
  {
    server: "kingfisher.lmq.cloudamqp.com",
    port: 8883,
    user: "lziinrjb",
    pass: "NwNopYcfW7CU8oujNwvSH5HMcDO8toQj",
    client_id: "WebAMQPClient",
    vhost: "lziinrjb",
    name: "CloudAMQP (Kingfisher)"
  },
  {
    server: "mqtt.ably.io",
    port: 8883,
    user: "2Hz50g.IkSfbw",
    pass: "zwBzMos1xeBawVKWvWDlSbcxzijDa-jQViBMPWN7HRQ",
    client_id: "AblyWebClient",
    vhost: null,
    name: "Ably MQTT Platform"
  },
  {
    server: "pf-l6rvh5uuefqnek6dwyef.cedalo.cloud",
    port: 8883,
    user: "web",
    pass: "a",
    client_id: "web",
    vhost: null,
    name: "Cedalo MQTT (Eclipse)"
  }
];

// Activity logs stored in memory (limit to 200 entries)
interface LogEntry {
  id: string;
  timestamp: string;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
  source: 'web' | 'voice' | 'system' | 'esp32';
}

let ACTIVITY_LOGS: LogEntry[] = [
  {
    id: "system-1",
    timestamp: new Date().toISOString(),
    type: "info",
    message: "Server diinisialisasi. Siap mengelola ESP32 Controller.",
    source: "system"
  }
];

function addLog(type: LogType, message: string, source: LogSource) {
  const log: LogEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    timestamp: new Date().toISOString(),
    type,
    message,
    source,
  };
  ACTIVITY_LOGS.unshift(log);
  if (ACTIVITY_LOGS.length > 200) {
    ACTIVITY_LOGS.pop();
  }
  // Notify SSE clients of a new log
  broadcastToSSE({ type: 'LOG_ADDED', data: log });
}

type LogType = 'info' | 'success' | 'warning' | 'error';
type LogSource = 'web' | 'voice' | 'system' | 'esp32';

// Server-Sent Events Clist List
let sseClients: any[] = [];

function broadcastToSSE(message: { type: string; data: any }) {
  const payload = `data: ${JSON.stringify(message)}\n\n`;
  sseClients.forEach(client => client.write(payload));
}

// MQTT Handler
let mqttClient: mqtt.MqttClient | null = null;
let currentConnectionStage: 'MQTTS_INSECURE' | 'MQTTS_SECURE' | 'MQTT_PLAIN' = 'MQTTS_INSECURE';
let fallbackTimer: NodeJS.Timeout | null = null;

function connectMQTT(stage: 'MQTTS_INSECURE' | 'MQTTS_SECURE' | 'MQTT_PLAIN' = 'MQTTS_INSECURE') {
  if (mqttClient) {
    try {
      mqttClient.end(true);
    } catch (e) {
      console.warn("Error closing old MQTT client:", e);
    }
    mqttClient = null;
  }

  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }

  currentConnectionStage = stage;
  const broker = BROKERS[APP_STATE.activeBrokerIndex];
  
  APP_STATE.connectionState = 'CONNECTING';
  
  // Align username config with ESP32 logic: append vhost if present
  let username = broker.user;
  if (broker.vhost) {
    username = `${broker.vhost}:${broker.user}`;
  }

  // Use exact client ID for brokers requiring exact client matches (Cedalo, Ably), append suffix for CloudAMQP
  const clientId = (broker.server.includes('cedalo.cloud') || broker.server.includes('ably.io'))
    ? broker.client_id
    : `${broker.client_id}_web_control`;

  let protocol = "mqtts";
  let port = broker.port; // Default 8883
  let rejectUnauthorized = false;

  if (stage === 'MQTTS_INSECURE') {
    protocol = "mqtts";
    port = 8883;
    rejectUnauthorized = false;
    APP_STATE.brokerStateDesc = `Menghubungkan ke ${broker.name} (Secure Insecure)...`;
  } else if (stage === 'MQTTS_SECURE') {
    protocol = "mqtts";
    port = 8883;
    rejectUnauthorized = true;
    APP_STATE.brokerStateDesc = `Menghubungkan ke ${broker.name} (Secure TLS)...`;
  } else {
    protocol = "mqtt";
    port = 1883; // Standard unencrypted port
    APP_STATE.brokerStateDesc = `Menghubungkan ke ${broker.name} (TCP Unencrypted)...`;
  }

  const connectUrl = `${protocol}://${broker.server}:${port}`;
  broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });

  addLog('info', `[Proxy] Mencoba metode ${stage} ke ${broker.name} di ${connectUrl}`, 'system');

  let hasTriggeredFallback = false;

  const clientOptions: mqtt.IClientOptions = {
    username: username || undefined,
    password: broker.pass || undefined,
    clientId: clientId,
    rejectUnauthorized: rejectUnauthorized,
    reconnectPeriod: 0, // We manage fallbacks manually
    connectTimeout: 8000,
    protocolVersion: 4, // Explicitly use MQTT v3.1.1. In library MQTT.js v5, default protocol version is 5.0 (MQTT 5.0). Ably and local brokers strictly require MQTT 3.1.1 (version 4) or fail with "Not authorized".
  };

  try {
    mqttClient = mqtt.connect(connectUrl, clientOptions);

    mqttClient.on('connect', () => {
      APP_STATE.connectionState = 'CONNECTED';
      APP_STATE.brokerStateDesc = `Terhubung ke ${broker.name} via ${protocol.toUpperCase()}`;
      APP_STATE.connectionAttempts = 0;
      broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });

      addLog('success', `Berhasil terhubung ke Broker: ${broker.name} (${stage} Mode)!`, 'system');

      // Subscribe to topics
      const topics = [
        'sensor/suhu',
        'sensor/kelembaban',
        'status/broker',
        'kontrol/relay1',
        'kontrol/relay2',
        'kontrol/relay3',
        'kontrol/relay4',
        'kontrol/variasi'
      ];

      topics.forEach(topic => {
        mqttClient?.subscribe(topic, (err) => {
          if (err) {
            console.error(`Sub error on ${topic}:`, err);
          } else {
            console.log(`Subscribed to ${topic}`);
          }
        });
      });

      // Notify connected ESP32 about active broker
      const statusMsg = `BROKER:${APP_STATE.activeBrokerIndex + 1}|${broker.server}`;
      mqttClient.publish("status/broker", statusMsg, { retain: true });
    });

    mqttClient.on('message', (topic, payload) => {
      const rawMsg = payload.toString().trim();
      console.log(`[MQTT RX] ${topic} => ${rawMsg}`);

      if (topic === 'sensor/suhu') {
        const temp = parseFloat(rawMsg);
        if (!isNaN(temp)) {
          APP_STATE.sensor.suhu = temp;
          APP_STATE.sensor.lastUpdated = new Date().toISOString();
          broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
          addLog('info', `Sensor Suhu diperbarui: ${temp} °C`, 'esp32');
        }
      }
      else if (topic === 'sensor/kelembaban') {
        const hum = parseFloat(rawMsg);
        if (!isNaN(hum)) {
          APP_STATE.sensor.kelembaban = hum;
          APP_STATE.sensor.lastUpdated = new Date().toISOString();
          broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
          addLog('info', `Sensor Kelembaban diperbarui: ${hum} %`, 'esp32');
        }
      }
      else if (topic === 'status/broker') {
        if (rawMsg.startsWith('BROKER:')) {
          const parts = rawMsg.replace('BROKER:', '').split('|');
          const index = parseInt(parts[0]) - 1;
          if (index >= 0 && index < 3 && index !== APP_STATE.activeBrokerIndex) {
            addLog('warning', `ESP32 mendeteksi perpindahan broker otomatis ke Broker #${index + 1}`, 'esp32');
            APP_STATE.activeBrokerIndex = index;
            connectMQTT('MQTTS_INSECURE'); // Reconnect web server to match
          }
        }
      }
      else if (topic.startsWith('kontrol/relay')) {
        const relayNum = topic.replace('kontrol/relay', '');
        const state = rawMsg === 'ON';
        const key = `relay${relayNum}` as keyof typeof APP_STATE.relays;
        if (key in APP_STATE.relays && APP_STATE.relays[key] !== state) {
          APP_STATE.relays[key] = state;
          broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
          addLog('info', `Relay ${relayNum} diubah ke ${rawMsg}`, 'esp32');
        }
      }
      else if (topic === 'kontrol/variasi') {
        let modeName = "STOP";
        let val = 0;
        if (rawMsg === '1') {
          val = 1;
          modeName = "Variasi Mode 1 (Kanan)";
        } else if (rawMsg === '2') {
          val = 2;
          modeName = "Variasi Mode 2 (Kiri)";
        }
        
        if (APP_STATE.variasiMode !== val) {
          APP_STATE.variasiMode = val;
          broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
          addLog('warning', `Mode Variasi berubah ke: ${modeName}`, 'esp32');
        }
      }
    });

    mqttClient.on('error', (err) => {
      console.error(`MQTT Error in Stage ${stage}:`, err.message);
      if (!hasTriggeredFallback) {
        hasTriggeredFallback = true;
        triggerStageFallback(stage, err.message);
      }
    });

    mqttClient.on('close', () => {
      // If closed while connecting or connected
      if (APP_STATE.connectionState === 'CONNECTING' && !hasTriggeredFallback) {
        hasTriggeredFallback = true;
        triggerStageFallback(stage, 'Koneksi ke broker ditutup');
      } else if (APP_STATE.connectionState === 'CONNECTED') {
        APP_STATE.connectionState = 'DISCONNECTED';
        APP_STATE.brokerStateDesc = 'Koneksi terputus';
        broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
        addLog('warning', `Terputus dari Broker MQTT. Menjadwalkan penyambungan ulang...`, 'system');
        
        // Retry standard connection after a while
        fallbackTimer = setTimeout(() => {
          connectMQTT('MQTTS_INSECURE');
        }, 6000);
      }
    });

  } catch (err: any) {
    console.error(`Failed to execute mqtt.connect in ${stage}:`, err);
    if (!hasTriggeredFallback) {
      hasTriggeredFallback = true;
      triggerStageFallback(stage, err.message || 'Error eksekusi mqtt.connect');
    }
  }
}

function triggerStageFallback(failedStage: 'MQTTS_INSECURE' | 'MQTTS_SECURE' | 'MQTT_PLAIN', errorMsg: string) {
  const broker = BROKERS[APP_STATE.activeBrokerIndex];
  addLog('warning', `Metode ${failedStage} gagal untuk ${broker.name}: ${errorMsg}`, 'system');

  if (failedStage === 'MQTTS_INSECURE') {
    addLog('info', `Mencoba metode kedua: MQTTS_SECURE (Cert Validated TLS di Port 8883)...`, 'system');
    connectMQTT('MQTTS_SECURE');
  } else if (failedStage === 'MQTTS_SECURE') {
    addLog('info', `Mencoba metode ketiga: MQTT_PLAIN (TCP unencrypted di Port 1883)...`, 'system');
    connectMQTT('MQTT_PLAIN');
  } else {
    // All stages failed
    APP_STATE.connectionState = 'ERROR';
    APP_STATE.brokerStateDesc = `Semua metode koneksi gagal`;
    broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
    addLog('error', `Semua metode koneksi gagal ke ${broker.name}. Menjadwalkan ulang dalam 15s.`, 'system');

    fallbackTimer = setTimeout(() => {
      connectMQTT('MQTTS_INSECURE');
    }, 15000);
  }
}

// Active connection command on startup
connectMQTT();

// API ROUTINGS
app.get("/api/status", (req, res) => {
  res.json({
    state: APP_STATE,
    brokers: BROKERS.map((b, i) => ({
      index: i,
      name: b.name,
      server: b.server,
      port: b.port,
      user: b.user,
    }))
  });
});

app.get("/api/logs", (req, res) => {
  res.json(ACTIVITY_LOGS);
});

// Control API
app.post("/api/control", (req, res) => {
  const { type, target, value, source = 'web' } = req.body;

  if (!mqttClient || APP_STATE.connectionState !== 'CONNECTED') {
    // Write log of cached attempt
    const msg = `Mencoba kontrol ${type} tapi MQTT tidak terhubung. Perintah akan tetap dicatat.`;
    addLog('warning', msg, source);
    // Even if disconnected, apply local state for offline preview / testing flow!
    if (type === 'relay') {
      const k = `relay${target}` as keyof typeof APP_STATE.relays;
      APP_STATE.relays[k] = value === 'ON';
    } else if (type === 'variasi') {
      APP_STATE.variasiMode = value === 'STOP' ? 0 : parseInt(value);
    }
    broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
    return res.json({ success: true, warning: "MQTT tidak terhubung, state lokal diupdate" });
  }

  if (type === 'relay') {
    const topic = `kontrol/relay${target}`;
    const payload = value; // "ON" or "OFF"
    mqttClient.publish(topic, payload, { qos: 1 });
    
    // Update local state reactive immediately
    const k = `relay${target}` as keyof typeof APP_STATE.relays;
    APP_STATE.relays[k] = value === 'ON';
    
    addLog('success', `Mengirim perintah ke Relay ${target} => ${value}`, source);
    broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
    res.json({ success: true });
  }
  else if (type === 'variasi') {
    const topic = "kontrol/variasi";
    const payload = String(value); // "1", "2" or "STOP"
    mqttClient.publish(topic, payload, { qos: 1 });
    
    APP_STATE.variasiMode = value === 'STOP' ? 0 : parseInt(value);
    
    const label = value === 'STOP' ? 'Menghentikan Variasi' : `Memulai Variasi Mode ${value}`;
    addLog('warning', `${label} (${source})`, source);
    broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
    res.json({ success: true });
  }
  else if (type === 'broker') {
    const targetIdx = parseInt(value) - 1;
    if (targetIdx >= 0 && targetIdx < 3) {
      addLog('info', `Mengubah Broker ke #${targetIdx + 1} (${BROKERS[targetIdx].name})`, source);
      
      // Publish broker switch command so ESP32 follows
      mqttClient.publish("kontrol/broker", String(value), { qos: 1 });
      
      // Delay and switch backend broker
      setTimeout(() => {
        APP_STATE.activeBrokerIndex = targetIdx;
        connectMQTT();
      }, 800);
      
      res.json({ success: true });
    } else {
      res.status(400).json({ error: "Broker indeks tidak valid" });
    }
  }
  else {
    res.status(400).json({ error: "Perintah tidak diketemukan" });
  }
});

// Logs API manual insertion
app.post("/api/logs", (req, res) => {
  const { type, message, source } = req.body;
  if (!type || !message || !source) {
    return res.status(400).json({ error: "Missing parameters" });
  }
  addLog(type, message, source);
  res.json({ success: true });
});

// SSE endpoint
app.get("/api/stream", (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders(); // Establish stream

  sseClients.push(res);

  // Send initial data state immediately
  res.write(`data: ${JSON.stringify({ type: 'INITIAL_STATE', data: { state: APP_STATE, logs: ACTIVITY_LOGS } })}\n\n`);

  req.on('close', () => {
    sseClients = sseClients.filter(client => client !== res);
  });
});

// Setup Vite & Static Assets serving
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Express custom server running on http://localhost:${PORT}`);
  });
}

startServer();
