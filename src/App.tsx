/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Cpu, Wifi, WifiOff, RefreshCw, Layers, ShieldCheck, HelpCircle, Activity, Lightbulb, Volume2 } from 'lucide-react';
import mqtt from 'mqtt';
import { SystemStatus, LogEntry, BrokerConfig, RelayStates } from './types';
import RelayControl from './components/RelayControl';
import SensorDisplay from './components/SensorDisplay';
import VoicePanel from './components/VoicePanel';
import ActivityLog from './components/ActivityLog';

// Brokers list matching Arduino ESP32 firmware
const BROKERS_PRESETS: BrokerConfig[] = [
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

export default function App() {
  // Connection engine mode: 'proxy' (via node server) or 'direct' (direct brower MQTT over Websocket)
  const [connectionMode, setConnectionMode] = useState<'proxy' | 'direct'>(() => {
    if (typeof window !== 'undefined') {
      const hostname = window.location.hostname;
      if (
        hostname.includes('vercel.app') || 
        hostname.includes('netlify.app') || 
        hostname.includes('github.io') || 
        hostname.includes('pages.dev')
      ) {
        return 'direct';
      }
    }
    return 'proxy';
  });
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);
  
  // Real-time states
  const [status, setStatus] = useState<SystemStatus>({
    activeBrokerIndex: 0,
    connectionState: 'DISCONNECTED',
    brokerStateDesc: 'Belum terhubung',
    relays: {
      relay1: false,
      relay2: false,
      relay3: false,
      relay4: false,
    },
    variasiMode: 0,
    sensor: {
      suhu: null,
      kelembaban: null,
      lastUpdated: null,
    },
    connectionAttempts: 0
  });

  const [logs, setLogs] = useState<LogEntry[]>([]);

  // Direct Browser Mode MQTT Client Ref
  const directMqttClientRef = useRef<mqtt.MqttClient | null>(null);

  // SSE instance ref
  const sseRef = useRef<EventSource | null>(null);

  // 1. SSE Connection for Server Proxy Mode
  useEffect(() => {
    if (connectionMode !== 'proxy') {
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
      return;
    }

    addLocalLog('info', 'Menghubungkan ke Panel Server Proxy...', 'system');
    
    // Set up Server-Sent Events stream
    const eventSource = new EventSource('/api/stream');
    sseRef.current = eventSource;

    eventSource.onopen = () => {
      addLocalLog('success', 'Saluran stream data real-time (SSE) terbuka.', 'system');
    };

    eventSource.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        console.log("SSE Message:", payload);

        if (payload.type === 'INITIAL_STATE') {
          setStatus(payload.data.state);
          setLogs(payload.data.logs);
        } else if (payload.type === 'STATUS_UPDATE') {
          setStatus(payload.data);
        } else if (payload.type === 'LOG_ADDED') {
          setLogs(prev => [payload.data, ...prev].slice(0, 200));
        }
      } catch (err) {
        console.error("Error parsing SSE data", err);
      }
    };

    let sseErrorCount = 0;
    eventSource.onerror = (err) => {
      console.error("SSE stream error, trying fallback poll:", err);
      sseErrorCount++;

      // If SSE errors out multiple times (common on serverless static hosting like Vercel),
      // we gracefully auto-transition the user to Direct WSS mode.
      if (sseErrorCount >= 2) {
        addLocalLog('warning', 'Saluran Proxy Server tidak tersedia (Vercel/Static Hosting terdeteksi). Mengaktifkan mode penyambungan WSS Direct...', 'system');
        setConnectionMode('direct');
        return;
      }

      setStatus(prev => ({
        ...prev,
        connectionState: 'DISCONNECTED',
        brokerStateDesc: 'Koneksi server terputus. Menggunakan sinkronisasi cadangan.'
      }));
    };

    // Fallback polling for status when SSE fails
    const pollInterval = setInterval(() => {
      if (eventSource.readyState === EventSource.CLOSED) {
        fetchStatus();
        fetchLogs();
      }
    }, 4500);

    return () => {
      eventSource.close();
      sseRef.current = null;
      clearInterval(pollInterval);
    };
  }, [connectionMode]);

  // 2. Direct Browser mode MQTT engine
  useEffect(() => {
    if (connectionMode !== 'direct') {
      if (directMqttClientRef.current) {
        directMqttClientRef.current.end();
        directMqttClientRef.current = null;
      }
      return;
    }

    connectDirectMQTT();

    return () => {
      if (directMqttClientRef.current) {
        directMqttClientRef.current.end();
        directMqttClientRef.current = null;
      }
    };
  }, [connectionMode, status.activeBrokerIndex]);

  const connectDirectMQTT = () => {
    if (directMqttClientRef.current) {
      directMqttClientRef.current.end();
    }

    const broker = BROKERS_PRESETS[status.activeBrokerIndex];

    // Explicitly check for Ably in Direct mode
    if (broker.server.includes('ably.io')) {
      setStatus(prev => ({
        ...prev,
        connectionState: 'ERROR',
        brokerStateDesc: `Ably tidak mendukung MQTT over WSS langsung di browser.`
      }));
      addLocalLog('error', `[Browser Mode] Ably tidak mendukung MQTT via WebSockets di browser. Silakan beralih ke Mode Proxy untuk menghubungkan ke Ably secara aman.`, 'system');
      return;
    }
    
    setStatus(prev => ({
      ...prev,
      connectionState: 'CONNECTING',
      brokerStateDesc: `Browser langsung menghubungkan ke ${broker.name}...`
    }));

    addLocalLog('info', `[Browser Mode] Mencoba ke ${broker.name} via WebSockets (WSS)...`, 'system');

    // Build WebSocket login username
    let username = broker.user;
    if (broker.vhost) {
      username = `${broker.vhost}:${broker.user}`;
    }

    // Use exact client ID for Cedalo and Ably if configured, otherwise suffix
    const clientId = (broker.server.includes('cedalo.cloud') || broker.server.includes('ably.io'))
      ? broker.client_id
      : `${broker.client_id}_browser_${Math.random().toString(16).substr(2, 4)}`;

    // Modern browser direct connect (most MQTT brokers use secure websockets on port 443 or custom paths)
    // CloudAMQP uses path /ws, Cedalo uses /mqtt, Ably is rejected/blocked.
    let connectUrl = `wss://${broker.server}:443`;
    let wsOptions: any = {
      username: username || undefined,
      password: broker.pass || undefined,
      clientId: clientId,
      rejectUnauthorized: false,
      reconnectPeriod: 6000,
      protocolVersion: 4, // Explicitly use MQTT v3.1.1 protocol version for compatibility
    };

    if (broker.server.includes('cloudamqp.com')) {
      connectUrl = `wss://${broker.server}:443/ws`;
    } else if (broker.server.includes('cedalo.cloud')) {
      connectUrl = `wss://${broker.server}:443/mqtt`;
      wsOptions.path = '/mqtt';
    }

    try {
      const client = mqtt.connect(connectUrl, wsOptions);
      directMqttClientRef.current = client;

      client.on('connect', () => {
        setStatus(prev => ({
          ...prev,
          connectionState: 'CONNECTED',
          brokerStateDesc: `[Browser Direct] Terhubung ke ${broker.name}`
        }));
        addLocalLog('success', `[Browser Mode] Berhasil terhubung langsung ke ${broker.name}!`, 'system');

        // Subscribe to all topics to receive real time sensor data
        client.subscribe('sensor/suhu');
        client.subscribe('sensor/kelembaban');
        client.subscribe('status/broker');
        client.subscribe('kontrol/relay1');
        client.subscribe('kontrol/relay2');
        client.subscribe('kontrol/relay3');
        client.subscribe('kontrol/relay4');
        client.subscribe('kontrol/variasi');

        // Announce active status
        const statusMsg = `BROKER:${status.activeBrokerIndex + 1}|${broker.server}`;
        client.publish("status/broker", statusMsg, { retain: true });
      });

      client.on('message', (topic, payload) => {
        const rawMsg = payload.toString().trim();
        console.log(`[Browser Direct RX] ${topic} => ${rawMsg}`);

        if (topic === 'sensor/suhu') {
          const temp = parseFloat(rawMsg);
          if (!isNaN(temp)) {
            setStatus(prev => {
              const updated = { ...prev, sensor: { ...prev.sensor, suhu: temp, lastUpdated: new Date().toISOString() } };
              return updated;
            });
            addLocalLog('info', `Sensor Suhu diperbarui: ${temp} °C`, 'esp32');
          }
        }
        else if (topic === 'sensor/kelembaban') {
          const hum = parseFloat(rawMsg);
          if (!isNaN(hum)) {
            setStatus(prev => {
              const updated = { ...prev, sensor: { ...prev.sensor, kelembaban: hum, lastUpdated: new Date().toISOString() } };
              return updated;
            });
            addLocalLog('info', `Sensor Kelembaban diperbarui: ${hum} %`, 'esp32');
          }
        }
        else if (topic === 'status/broker') {
          if (rawMsg.startsWith('BROKER:')) {
            const parts = rawMsg.replace('BROKER:', '').split('|');
            const index = parseInt(parts[0]) - 1;
            if (index >= 0 && index < 3 && index !== status.activeBrokerIndex) {
              addLocalLog('warning', `ESP32 bermigrasi otomatis ke Broker #${index + 1}`, 'esp32');
              setStatus(prev => ({ ...prev, activeBrokerIndex: index }));
            }
          }
        }
        else if (topic.startsWith('kontrol/relay')) {
          const relayNum = topic.replace('kontrol/relay', '');
          const state = rawMsg === 'ON';
          const key = `relay${relayNum}` as keyof RelayStates;
          setStatus(prev => {
            if (prev.relays[key] !== state) {
              const nextRelays = { ...prev.relays, [key]: state };
              addLocalLog('info', `Relay ${relayNum} dipicu ke ${rawMsg}`, 'esp32');
              return { ...prev, relays: nextRelays };
            }
            return prev;
          });
        }
        else if (topic === 'kontrol/variasi') {
          let val = 0;
          if (rawMsg === '1') val = 1;
          else if (rawMsg === '2') val = 2;
          
          setStatus(prev => {
            if (prev.variasiMode !== val) {
              addLocalLog('warning', `Mode sekuensial variasi berganti ke mode ${val}`, 'esp32');
              return { ...prev, variasiMode: val };
            }
            return prev;
          });
        }
      });

      client.on('error', (err) => {
        console.error("Direct MQTT Error:", err);
        setStatus(prev => ({
          ...prev,
          connectionState: 'ERROR',
          brokerStateDesc: `Gagal Direct WSS: ${err.message}`
        }));
        addLocalLog('error', `Direct WSS Error: ${err.message}. Beberapa port browser mungkin dibatasi.`, 'system');
      });

      client.on('close', () => {
        setStatus(prev => ({
          ...prev,
          connectionState: 'DISCONNECTED',
          brokerStateDesc: 'Direct WSS Terputus'
        }));
      });

    } catch (e: any) {
      console.error(e);
      addLocalLog('error', `Gagal inisialisasi WebSocket: ${e.message}`, 'system');
    }
  };

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/status');
      if (res.ok) {
        const data = await res.json();
        setStatus(data.state);
      }
    } catch (err) {
      console.error("Poll status error:", err);
    }
  };

  const fetchLogs = async () => {
    try {
      const res = await fetch('/api/logs');
      if (res.ok) {
        const data = await res.json();
        setLogs(data);
      }
    } catch (err) {
      console.error("Poll logs error:", err);
    }
  };

  // Helper to append log in UI directly (highly dynamic for WebSocket Direct and Speech)
  const addLocalLog = (type: 'info' | 'success' | 'warning' | 'error', message: string, source: 'web' | 'voice' | 'system' | 'esp32') => {
    const freshLog: LogEntry = {
      id: `local-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: new Date().toISOString(),
      type,
      message,
      source
    };
    
    setLogs(prev => [freshLog, ...prev].slice(0, 200));

    // Also push to Express server if we are in proxy mode to keep persistent logs in-sync!
    if (connectionMode === 'proxy') {
      fetch('/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, message, source })
      }).catch(e => console.error("Sync log to server failed", e));
    }
  };

  // 3. Clear logs
  const handleClearLogs = () => {
    setLogs([]);
    addLocalLog('info', 'Catatan aktivitas dibersihkan di Web panel.', 'system');
  };

  // 4. Manual interaction dispatch
  const handleToggleRelay = async (id: number, state: boolean) => {
    const payloadVal = state ? 'ON' : 'OFF';
    setIsLoading(true);
    
    addLocalLog('info', `Mengaktifkan sinyal tombol Relay ${id} => ${payloadVal}`, 'web');

    if (connectionMode === 'proxy') {
      try {
        const res = await fetch('/api/control', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'relay', target: id, value: payloadVal, source: 'web' })
        });
        if (!res.ok) throw new Error("API control failed");
      } catch (err: any) {
        console.error(err);
        addLocalLog('error', `Gagal mengirim sinyal relay: ${err.message}`, 'system');
      } finally {
        setIsLoading(false);
      }
    } else {
      // Direct WebSocket mode
      if (directMqttClientRef.current && status.connectionState === 'CONNECTED') {
        directMqttClientRef.current.publish(`kontrol/relay${id}`, payloadVal, { qos: 1 });
        setStatus(prev => {
          const nextRelays = { ...prev.relays, [`relay${id}`]: state };
          return { ...prev, relays: nextRelays };
        });
      } else {
        // Mock fallback for preview offline
        setStatus(prev => {
          const nextRelays = { ...prev.relays, [`relay${id}`]: state };
          return { ...prev, relays: nextRelays };
        });
        addLocalLog('warning', "WebSocket tidak aktif. Memperbarui status dummy panel.", 'system');
      }
      setIsLoading(false);
    }
  };

  const handleSetVariasi = async (mode: '1' | '2' | 'STOP') => {
    setIsLoading(true);
    addLocalLog('info', `Memposting perintah variasi: ${mode}`, 'web');

    if (connectionMode === 'proxy') {
      try {
        const res = await fetch('/api/control', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'variasi', value: mode, source: 'web' })
        });
        if (!res.ok) throw new Error("API control failed");
      } catch (err: any) {
        console.error(err);
        addLocalLog('error', `Gagal merubah variasi: ${err.message}`, 'system');
      } finally {
        setIsLoading(false);
      }
    } else {
      // Direct WebSocket mode
      if (directMqttClientRef.current && status.connectionState === 'CONNECTED') {
        directMqttClientRef.current.publish('kontrol/variasi', mode, { qos: 1 });
        setStatus(prev => ({ ...prev, variasiMode: mode === 'STOP' ? 0 : parseInt(mode) }));
      } else {
        setStatus(prev => ({ ...prev, variasiMode: mode === 'STOP' ? 0 : parseInt(mode) }));
        addLocalLog('warning', "WebSocket tidak terhubung. Simulating variasi state locally.", 'system');
      }
      setIsLoading(false);
    }
  };

  const handleSwitchBroker = async (index: number) => {
    const brokerNum = index + 1;
    setIsLoading(true);
    addLocalLog('info', `Menginstruksikan ESP32 pindah ke Broker #${brokerNum} (${BROKERS_PRESETS[index].server})`, 'web');

    if (connectionMode === 'proxy') {
      try {
        const res = await fetch('/api/control', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'broker', value: brokerNum, source: 'web' })
        });
        if (res.ok) {
          setStatus(prev => ({ ...prev, activeBrokerIndex: index }));
        } else {
          throw new Error("HTTP control broker error");
        }
      } catch (err: any) {
        console.error(err);
        addLocalLog('error', `Gagal berganti broker: ${err.message}`, 'system');
      } finally {
        setIsLoading(false);
      }
    } else {
      // Direct WSS
      if (directMqttClientRef.current && status.connectionState === 'CONNECTED') {
        directMqttClientRef.current.publish("kontrol/broker", String(brokerNum), { qos: 1 });
        setStatus(prev => ({ ...prev, activeBrokerIndex: index }));
        addLocalLog('success', `Menginstruksikan mqtt broker beralih langsung ke ${brokerNum}`, 'web');
      } else {
        setStatus(prev => ({ ...prev, activeBrokerIndex: index }));
        addLocalLog('warning', `Beralih broker offline ke Broker #${brokerNum}`, 'system');
      }
      setIsLoading(false);
    }
  };

  // 5. Speech Synthesis voice reader for DHT11 Metrics
  const speakSensors = () => {
    if (!('speechSynthesis' in window)) {
      addLocalLog('error', 'Browser tidak mendukung Text-To-Speech (Speech Synthesis)', 'system');
      return;
    }

    const { suhu, kelembaban } = status.sensor;
    if (suhu === null && kelembaban === null) {
      speakText("Gagal melafalkan sensor. Tidak ada data suhu dan kelembaban yang diterima dari perangkat ESP32.");
      return;
    }

    setIsSpeaking(true);
    const suhuStr = suhu !== null ? `${suhu.toFixed(1)} derajat Celcius` : 'Suhu belum disinkronkan';
    const humStr = kelembaban !== null ? `${kelembaban.toFixed(1)} persen` : 'Kelembaban belum disinkronkan';
    
    const message = `Laporan parameter lingkungan saat ini. ${suhuStr}, dan kelembaban udara ${humStr}. Status kelistrikan dan relay terpantau normal.`;
    
    speakText(message);
  };

  const speakText = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    
    window.speechSynthesis.cancel(); // Cancel current audio
    
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'id-ID'; // Indonesian voice
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    // Find Indonesian speaker in browser profile list
    const voices = window.speechSynthesis.getVoices();
    const idVoice = voices.find(v => v.lang.startsWith('id') || v.lang.startsWith('ID'));
    if (idVoice) {
      utterance.voice = idVoice;
    }

    utterance.onend = () => {
      setIsSpeaking(false);
    };

    utterance.onerror = () => {
      setIsSpeaking(false);
    };

    window.speechSynthesis.speak(utterance);
    addLocalLog('info', `Menyuarakan: "${text}"`, 'system');
  };

  // 6. Speech Command Dispatcher matching Indonesia Rules
  const handleVoiceCommand = (rawCommand: string) => {
    const cmd = rawCommand.toLowerCase().trim();
    addLocalLog('info', `Asisten asimilasi menyerap suara: "${rawCommand}"`, 'voice');

    // REGEX/CONTAINS MATCHING DETECTOR FOR INDONESIAN
    // --- Relay 1 ---
    if ((cmd.includes('relay 1') || cmd.includes('relay satu') || cmd.includes('lampu satu') || cmd.includes('lampu 1')) && (cmd.includes('hidup') || cmd.includes('nyalakan') || cmd.includes('aktif') || cmd.includes('on'))) {
      handleToggleRelay(1, true);
      speakText("Menghidupkan relay satu");
    }
    else if ((cmd.includes('relay 1') || cmd.includes('relay satu') || cmd.includes('lampu satu') || cmd.includes('lampu 1')) && (cmd.includes('matikan') || cmd.includes('mati') || cmd.includes('off') || cmd.includes('nonaktif'))) {
      handleToggleRelay(1, false);
      speakText("Mematikan relay satu");
    }
    // --- Relay 2 ---
    else if ((cmd.includes('relay 2') || cmd.includes('relay dua') || cmd.includes('kipas') || cmd.includes('fan')) && (cmd.includes('hidup') || cmd.includes('nyalakan') || cmd.includes('aktif') || cmd.includes('on'))) {
      handleToggleRelay(2, true);
      speakText("Kipas angin dinyalakan");
    }
    else if ((cmd.includes('relay 2') || cmd.includes('relay dua') || cmd.includes('kipas') || cmd.includes('fan')) && (cmd.includes('matikan') || cmd.includes('mati') || cmd.includes('off') || cmd.includes('nonaktif'))) {
      handleToggleRelay(2, false);
      speakText("Kipas angin dimatikan");
    }
    // --- Relay 3 ---
    else if ((cmd.includes('relay 3') || cmd.includes('relay tiga') || cmd.includes('colokan') || cmd.includes('stop kontak')) && (cmd.includes('hidup') || cmd.includes('nyalakan') || cmd.includes('aktif') || cmd.includes('on'))) {
      handleToggleRelay(3, true);
      speakText("Menghidupkan stopkontak relay tiga");
    }
    else if ((cmd.includes('relay 3') || cmd.includes('relay tiga') || cmd.includes('colokan') || cmd.includes('stop kontak')) && (cmd.includes('matikan') || cmd.includes('mati') || cmd.includes('off') || cmd.includes('nonaktif'))) {
      handleToggleRelay(3, false);
      speakText("Mematikan stopkontak relay tiga");
    }
    // --- Relay 4 ---
    else if ((cmd.includes('relay 4') || cmd.includes('relay empat') || cmd.includes('perisai') || cmd.includes('alarm') || cmd.includes('keamanan')) && (cmd.includes('hidup') || cmd.includes('nyalakan') || cmd.includes('aktif') || cmd.includes('on'))) {
      handleToggleRelay(4, true);
      speakText("Sistem keamanan relay empat diaktifkan");
    }
    else if ((cmd.includes('relay 4') || cmd.includes('relay empat') || cmd.includes('perisai') || cmd.includes('alarm') || cmd.includes('keamanan')) && (cmd.includes('matikan') || cmd.includes('mati') || cmd.includes('off') || cmd.includes('nonaktif'))) {
      handleToggleRelay(4, false);
      speakText("Sistem keamanan relay empat dinonaktifkan");
    }
    // --- All Relay ---
    else if (cmd.includes('hidupkan semua') || (cmd.includes('semua') && (cmd.includes('hidup') || cmd.includes('nyalakan') || cmd.includes('aktif')))) {
      [1, 2, 3, 4].forEach(id => handleToggleRelay(id, true));
      speakText("Menyalakan seluruh jaringan relay");
    }
    else if (cmd.includes('matikan semua') || (cmd.includes('semua') && (cmd.includes('mati') || cmd.includes('nonaktif')))) {
      [1, 2, 3, 4].forEach(id => handleToggleRelay(id, false));
      speakText("Mematikan seluruh jaringan relay");
    }
    // --- Ambient DHT11 Reader status ---
    else if (cmd.includes('baca suhu') || cmd.includes('sebutkan suhu') || cmd.includes('baca kelembaban') || cmd.includes('baca sensor') || cmd.includes('baca dht') || cmd.includes('suhu berapa') || cmd.includes('kelembaban berapa')) {
      speakSensors();
    }
    // --- Variasi modes ---
    else if (cmd.includes('mulai variasi 1') || cmd.includes('mulai variasi satu') || cmd.includes('variasi satu') || cmd.includes('variasi 1')) {
      handleSetVariasi('1');
      speakText("Memulai animasi sequensial model satu");
    }
    else if (cmd.includes('mulai variasi 2') || cmd.includes('mulai variasi dua') || cmd.includes('variasi dua') || cmd.includes('variasi 2')) {
      handleSetVariasi('2');
      speakText("Memulai animasi sequensial model dua");
    }
    else if (cmd.includes('hentikan variasi') || cmd.includes('stop variasi') || cmd.includes('matikan variasi') || cmd.includes('stok variasi')) {
      handleSetVariasi('STOP');
      speakText("Animasi dihentikan. Memulihkan relai manual.");
    }
    else {
      addLocalLog('warning', `Perintah suara didekodifikasi namun tidak dimengerti: "${rawCommand}"`, 'voice');
    }
  };

  const getStatusColor = (state: string) => {
    switch (state) {
      case 'CONNECTED': return 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.5)]';
      case 'CONNECTING': return 'bg-amber-500 animate-pulse';
      case 'ERROR': return 'bg-rose-500';
      default: return 'bg-slate-500';
    }
  };

  // Audio voices loading trigger
  useEffect(() => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col selection:bg-cyan-500/30 selection:text-cyan-200 relative overflow-x-hidden font-sans">
      
      {/* Background Mesh Gradients */}
      <div className="fixed top-[-10%] left-[-10%] w-[50vw] h-[50vw] min-w-[300px] min-h-[300px] bg-cyan-500/10 rounded-full blur-[120px] pointer-events-none z-0"></div>
      <div className="fixed bottom-[-10%] right-[-10%] w-[50vw] h-[50vw] min-w-[300px] min-h-[300px] bg-purple-600/10 rounded-full blur-[120px] pointer-events-none z-0"></div>

      {/* Top Header Panel */}
      <header className="border-b border-white/10 bg-white/5 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-cyan-500/20 rounded-xl border border-white/15 text-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.25)]">
              <Cpu className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-white">ESP32 MQTT Controller</h1>
                <span className="text-[10px] bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 font-mono px-2 py-0.5 rounded-full uppercase font-semibold">
                  v1.2.0
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">Pusat kendali dan monitoring multi-broker cerdas terpadu</p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-3">
            {/* Connection Mode Switch */}
            <div className="flex bg-white/5 p-1 rounded-xl border border-white/10 text-xs text-slate-300">
              <button
                onClick={() => setConnectionMode('proxy')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer ${
                  connectionMode === 'proxy'
                    ? 'bg-cyan-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Menjembatani MQTT melewati Server Node.js (Rekomendasi untuk AI Studio)"
              >
                <Layers className="w-3.5 h-3.5" />
                Server Proxy
              </button>
              <button
                onClick={() => setConnectionMode('direct')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer ${
                  connectionMode === 'direct'
                    ? 'bg-cyan-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Browser langsung ke MQTT via WebSocket (Vercel static friendly!)"
              >
                <Wifi className="w-3.5 h-3.5" />
                WSS Direct
              </button>
            </div>

            {/* MQTT Badge status */}
            <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-1.5 flex items-center gap-3 backdrop-blur-md">
              <span className={`w-2.5 h-2.5 rounded-full animate-pulse ${getStatusColor(status.connectionState)}`} />
              <div className="min-w-0">
                <span className="text-[9px] text-slate-400 block leading-none font-semibold font-mono">STATUS KONEKSI</span>
                <span className="text-xs font-semibold text-slate-200 block mt-0.5 truncate max-w-[200px]">
                  {status.brokerStateDesc}
                </span>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 z-10">
        
        {/* Main Status Callout if offline */}
        {status.connectionState === 'DISCONNECTED' && (
          <div className="bg-amber-500/10 border border-amber-500/20 text-amber-500 rounded-2xl p-4 flex gap-3 text-xs md:text-sm backdrop-blur-xl">
            <WifiOff className="w-5 h-5 flex-shrink-0 animate-bounce mt-0.5" />
            <div>
              <strong>Sistem terputus dari MQTT!</strong> 
              <p className="mt-1 text-slate-400 leading-normal">
                Web panel sedang mencoba menyinkronkan data. Pastikan ESP32 telah tersambung pada SSID &quot;{`ABCD`}&quot; dan aktif mengirimkan data detak sensor.
                Gunakan menu di atas untuk berganti sub-pemancar ke <strong>WSS Direct</strong> jika Anda mendeploy kodingan ini ke host Vercel/Netlify.
              </p>
            </div>
          </div>
        )}

        {/* Dynamic Presets Selector Cards (FAILOVER BROKER MANAGEMENT) */}
        <section className="bg-white/5 rounded-2xl border border-white/10 p-6 backdrop-blur-xl">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-cyan-400 uppercase tracking-widest font-mono">
                Failover Broker Terminal
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Pilih dan instruksikan ESP32 beralih ke broker alternatif apabila broker utama habis kuota atau lambat.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {BROKERS_PRESETS.map((b, i) => {
              const representsActive = status.activeBrokerIndex === i;
              const isAbly = b.server.includes('ably.io');

              return (
                <button
                  key={i}
                  onClick={() => handleSwitchBroker(i)}
                  disabled={isLoading}
                  className={`flex flex-col text-left p-4 rounded-xl border transition-all duration-300 cursor-pointer relative overflow-hidden ${
                    representsActive
                      ? 'bg-cyan-500/15 border-cyan-500 text-white scale-[1.01] shadow-lg shadow-cyan-500/5'
                      : 'bg-white/5 border-white/5 text-slate-400 hover:bg-white/10 hover:border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <span className="text-xs font-semibold uppercase font-mono bg-slate-950 px-2 py-0.5 rounded border border-white/10">
                      BROKER {i + 1}
                    </span>
                    {representsActive && (
                      <span className="bg-cyan-500/15 border border-cyan-500/20 text-cyan-400 px-2 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" />
                        Aktif
                      </span>
                    )}
                  </div>
                  <h4 className={`text-sm font-bold ${representsActive ? 'text-cyan-300' : 'text-slate-200'}`}>
                    {b.name}
                  </h4>
                  <div className="mt-3 space-y-1 text-[11px] text-slate-400 font-mono">
                    <div className="truncate">Host: {b.server}</div>
                    <div>Port: {b.port} (SSL)</div>
                    <div className="truncate text-slate-500">Client ID: {b.client_id}</div>
                  </div>

                  {/* Compatibility badge helper */}
                  <div className="mt-4 pt-2 border-t border-white/5 flex items-center justify-between w-full">
                    {connectionMode === 'direct' ? (
                      isAbly ? (
                        <span className="text-[10px] text-rose-400 bg-rose-500/10 border border-rose-500/20 px-2 py-0.5 rounded-md font-semibold">
                          ⚠ Butuh Server Proxy
                        </span>
                      ) : (
                        <span className="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-md font-semibold">
                          ✓ WSS Cocok Vercel
                        </span>
                      )
                    ) : (
                      <span className="text-[10px] text-cyan-400 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded-md font-semibold">
                        ✓ Proxy Online OK
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Split Grid for controls, speech triggers, metrics logs */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          
          {/* Column Local left: Control & Variation triggers */}
          <div className="space-y-8 flex flex-col justify-between">
            <RelayControl
              relays={status.relays}
              variasiMode={status.variasiMode}
              onToggleRelay={handleToggleRelay}
              onSetVariasi={handleSetVariasi}
              isLoading={isLoading}
            />

            {/* Mini Quick Guide Widget */}
            <div className="bg-white/5 border border-white/10 rounded-2xl p-5 flex items-center gap-4 text-xs backdrop-blur-xl">
              <div className="p-2.5 bg-cyan-500/15 rounded-lg text-cyan-300 border border-cyan-500/20 flex-shrink-0">
                <HelpCircle className="w-5 h-5 animate-bounce" />
              </div>
              <div className="text-slate-400 leading-normal">
                <strong>Ingin sinkron ulang?</strong> Gunakan tombol <code className="text-cyan-400 font-mono">Panggil Suara</code> untuk meminta asisten membacakan status iklim secara detail, atau panggil asisten via tombol mic untuk memberikan perintah audio.
              </div>
            </div>
          </div>

          {/* Column right: Sensor & Voice AI assistant */}
          <div className="space-y-8">
            <SensorDisplay
              sensor={status.sensor}
              onSpeakSensor={speakSensors}
              isSpeaking={isSpeaking}
            />

            <VoicePanel
              onCommand={handleVoiceCommand}
              isListening={isListening}
              setIsListening={setIsListening}
            />
          </div>

        </div>

        {/* Full screen spanning row: Activity audits */}
        <ActivityLog
          logs={logs}
          onClearLogs={handleClearLogs}
        />

      </main>

      {/* Modern minimal footer */}
      <footer className="border-t border-white/10 bg-white/5 py-6 mt-12 text-center text-xs text-slate-400 font-mono">
        <p>© 2026 ESP32 IoT Smart Relay Manager. All rights reserved.</p>
        <p className="mt-1 text-slate-500">Mendukung CloudAMQP, Ably, & Cedalo broker failover protocols.</p>
      </footer>

    </div>
  );
}
