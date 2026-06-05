/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface BrokerConfig {
  server: string;
  port: number;
  user: string;
  pass: string;
  client_id: string;
  vhost: string | null;
  name: string;
}

export type LogType = 'info' | 'success' | 'warning' | 'error';
export type LogSource = 'web' | 'voice' | 'system' | 'esp32';

export interface LogEntry {
  id: string;
  timestamp: string; // ISO string
  type: LogType;
  message: string;
  source: LogSource;
}

export interface SensorData {
  suhu: number | null;
  kelembaban: number | null;
  lastUpdated: string | null;
}

export interface RelayStates {
  relay1: boolean;
  relay2: boolean;
  relay3: boolean;
  relay4: boolean;
}

export interface SystemStatus {
  activeBrokerIndex: number;
  connectionState: 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
  brokerStateDesc: string;
  relays: RelayStates;
  variasiMode: number; // 0 = STOP, 1 = Mode 1, 2 = Mode 2
  sensor: SensorData;
  connectionAttempts: number;
}
