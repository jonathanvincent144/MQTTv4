/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Thermometer, Droplets, Volume2, Sparkles, AlertCircle } from 'lucide-react';
import { SensorData } from '../types';

interface SensorDisplayProps {
  sensor: SensorData;
  onSpeakSensor: () => void;
  isSpeaking: boolean;
}

export default function SensorDisplay({ sensor, onSpeakSensor, isSpeaking }: SensorDisplayProps) {
  const { suhu, kelembaban, lastUpdated } = sensor;

  // Format updated time
  const formatTime = (isoString: string | null) => {
    if (!isoString) return 'Tidak terdeteksi';
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return 'Tidak valid';
    }
  };

  // Helper colors based on values
  const getTempColor = (val: number | null) => {
    if (val === null) return 'text-slate-400';
    if (val > 32) return 'text-rose-400';
    if (val > 27) return 'text-amber-400';
    return 'text-emerald-400';
  };

  const getHumColor = (val: number | null) => {
    if (val === null) return 'text-slate-400';
    if (val > 80) return 'text-blue-500';
    if (val > 50) return 'text-sky-400';
    return 'text-amber-400';
  };

  return (
    <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 p-6 shadow-xl" id="sensor-display-panel">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-100 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-cyan-400" />
            Sensor DHT11 (Real-Time)
          </h2>
          <p className="text-xs text-slate-400 mt-1">Status iklim ruangan dari ESP32</p>
        </div>
        <button
          onClick={onSpeakSensor}
          disabled={suhu === null && kelembaban === null}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all duration-300 cursor-pointer ${
            isSpeaking
              ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 animate-pulse'
              : suhu === null
                ? 'bg-white/5 text-slate-500 border-white/5 cursor-not-allowed'
                : 'bg-cyan-500/10 hover:bg-cyan-500 text-cyan-300 hover:text-slate-950 border-cyan-500/30 shadow hover:shadow-cyan-500/20 shadow-cyan-500/10'
          }`}
          title="Menyuarakan data sensor menggunakan Text-To-Speech (TTS)"
          id="btn-speak-sensors"
        >
          <Volume2 className="w-4 h-4" />
          {isSpeaking ? 'Menyuarakan...' : 'Panggil Suara'}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {/* Suhu Card */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-5 relative overflow-hidden group hover:border-cyan-500/30 hover:bg-white/10 transition-all duration-300">
          <div className="absolute -right-2 -bottom-2 opacity-10 pointer-events-none group-hover:scale-110 transition-transform duration-300 text-cyan-500">
            <Thermometer className="w-24 h-24" />
          </div>
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs font-medium text-slate-400 font-mono tracking-wider">SUHU</span>
            <div className="p-2 bg-rose-500/10 rounded-lg text-rose-450 border border-rose-500/20">
              <Thermometer className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline mb-2">
            {suhu !== null ? (
              <>
                <span className={`text-4xl font-bold font-mono tracking-tight ${getTempColor(suhu)}`}>
                  {suhu.toFixed(1)}
                </span>
                <span className="text-sm font-medium text-slate-400 ml-1">°C</span>
              </>
            ) : (
              <span className="text-xl font-bold text-slate-600 font-mono">--.-</span>
            )}
          </div>
          
          {/* Suhu Range Progress Bar */}
          {suhu !== null && (
            <div className="w-full bg-slate-900 rounded-full h-1.5 mt-4">
              <div
                className={`h-1.5 rounded-full ${
                  suhu > 32 ? 'bg-rose-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]' : suhu > 27 ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.min(Math.max((suhu / 50) * 100, 0), 100)}%` }}
              ></div>
            </div>
          )}
          <span className="text-[10px] text-slate-450 mt-2 block font-medium">
            {suhu !== null ? (suhu > 30 ? 'Suhu Hangat / Panas' : suhu < 24 ? 'Suhu Dingin' : 'Suhu Normal') : 'Menunggu ESP32...'}
          </span>
        </div>

        {/* Kelembaban Card */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-5 relative overflow-hidden group hover:border-cyan-500/30 hover:bg-white/10 transition-all duration-300">
          <div className="absolute -right-2 -bottom-2 opacity-10 pointer-events-none group-hover:scale-110 transition-transform duration-300 text-cyan-500">
            <Droplets className="w-24 h-24" />
          </div>
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs font-medium text-slate-400 font-mono tracking-wider">KELEMBABAN</span>
            <div className="p-2 bg-sky-500/10 rounded-lg text-sky-400 border border-sky-500/20">
              <Droplets className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline mb-2">
            {kelembaban !== null ? (
              <>
                <span className={`text-4xl font-bold font-mono tracking-tight ${getHumColor(kelembaban)}`}>
                  {kelembaban.toFixed(1)}
                </span>
                <span className="text-sm font-medium text-slate-400 ml-1">%</span>
              </>
            ) : (
              <span className="text-xl font-bold text-slate-600 font-mono">--.-</span>
            )}
          </div>

          {/* Kelembaban Progress Bar */}
          {kelembaban !== null && (
            <div className="w-full bg-slate-900 rounded-full h-1.5 mt-4">
              <div
                className="h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.5)]"
                style={{ width: `${kelembaban}%` }}
              ></div>
            </div>
          )}
          <span className="text-[10px] text-slate-450 mt-2 block font-medium">
            {kelembaban !== null ? (kelembaban > 80 ? 'Kelembaban Tinggi' : kelembaban < 40 ? 'Kelembaban Kering' : 'Kelembaban Seimbang') : 'Menunggu ESP32...'}
          </span>
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between text-[11px] text-slate-400 font-mono border-t border-white/10 pt-4">
        <span className="flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${suhu !== null ? 'bg-cyan-400 animate-ping shadow-[0_0_8px_rgba(34,211,238,0.5)]' : 'bg-amber-500'}`} />
          Sinkronisasi: {suhu !== null ? 'Aktif' : 'Menghubungkan'}
        </span>
        <span>
          Update Terakhir: {formatTime(lastUpdated)}
        </span>
      </div>

      {suhu === null && (
        <div className="mt-4 p-3 bg-amber-500/10 border border-amber-500/20 text-amber-500 rounded-xl text-xs flex gap-2 backdrop-blur-md">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            <strong>Belum ada data sensor.</strong> Pastikan modul ESP32 telah dinyalakan, terhubung ke Broker yang dipilih di atas, dan sensor DHT11 terinstal di Pin 4.
          </span>
        </div>
      )}
    </div>
  );
}
