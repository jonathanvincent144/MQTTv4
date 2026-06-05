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

function connectMQTT() {
  if (mqttClient) {
    mqttClient.end();
  }

  const broker = BROKERS[APP_STATE.activeBrokerIndex];
  APP_STATE.connectionState = 'CONNECTING';
  APP_STATE.brokerStateDesc = 'Menghubungkan ke broker...';
  broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });

  addLog('info', `Mencoba menghubungkan ke Broker: ${broker.name} (${broker.server})`, 'system');

  // Align username config with ESP32 logic: append vhost if present
  let username = broker.user;
  if (broker.vhost) {
    username = `${broker.vhost}:${broker.user}`;
  }

  // Suffix client ID to prevent connection fight with ESP32
  const clientId = `${broker.client_id}_web_control`;

  const protocol = "mqtts"; // Port 8883 is secure MQTT
  const connectUrl = `${protocol}://${broker.server}:${broker.port}`;

  console.log(`Connecting to MQTT at ${connectUrl} as ${clientId}...`);

  mqttClient = mqtt.connect(connectUrl, {
    username: username || undefined,
    password: broker.pass || undefined,
    clientId: clientId,
    rejectUnauthorized: false, // Match espClient.setInsecure() in ESP32 firmware
    reconnectPeriod: 5000,
  });

  mqttClient.on('connect', () => {
    APP_STATE.connectionState = 'CONNECTED';
    APP_STATE.brokerStateDesc = `Terhubung ke ${broker.name}`;
    APP_STATE.connectionAttempts = 0;
    broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });

    addLog('success', `Berhasil terhubung ke Broker: ${broker.name}`, 'system');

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
      // E.g. "BROKER:1|kingfisher.lmq.cloudamqp.com"
      if (rawMsg.startsWith('BROKER:')) {
        const parts = rawMsg.replace('BROKER:', '').split('|');
        const index = parseInt(parts[0]) - 1;
        if (index >= 0 && index < 3 && index !== APP_STATE.activeBrokerIndex) {
          addLog('warning', `ESP32 mendeteksi perpindahan broker otomatis ke Broker #${index + 1}`, 'esp32');
          APP_STATE.activeBrokerIndex = index;
          connectMQTT(); // Reconnect web server to match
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
    console.error('MQTT Error:', err);
    APP_STATE.connectionState = 'ERROR';
    APP_STATE.brokerStateDesc = `Koneksi Error: ${err.message}`;
    broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
    addLog('error', `Gagal terhubung: ${err.message}`, 'system');
  });

  mqttClient.on('close', () => {
    if (APP_STATE.connectionState !== 'DISCONNECTED' && APP_STATE.connectionState !== 'CONNECTING') {
      APP_STATE.connectionState = 'DISCONNECTED';
      APP_STATE.brokerStateDesc = 'Koneksi terputus';
      broadcastToSSE({ type: 'STATUS_UPDATE', data: APP_STATE });
      addLog('warning', 'Terputus dari Broker MQTT.', 'system');
    }
  });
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
