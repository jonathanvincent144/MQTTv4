/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Lightbulb, Fan, Plug, Shield, Play, Square, Settings } from 'lucide-react';
import { RelayStates } from '../types';

interface RelayControlProps {
  relays: RelayStates;
  variasiMode: number;
  onToggleRelay: (id: number, state: boolean) => void;
  onSetVariasi: (mode: '1' | '2' | 'STOP') => void;
  isLoading: boolean;
}

export default function RelayControl({
  relays,
  variasiMode,
  onToggleRelay,
  onSetVariasi,
  isLoading
}: RelayControlProps) {
  
  const relayConfig = [
    { id: 1, name: "Relay 1", key: "relay1" as const, icon: Lightbulb, color: "text-amber-500 bg-amber-500/10 border-amber-500/30", colorActive: "bg-amber-500 text-white shadow-amber-500/40 border-amber-500" },
    { id: 2, name: "Relay 2", key: "relay2" as const, icon: Fan, color: "text-sky-500 bg-sky-500/10 border-sky-500/30", colorActive: "bg-sky-500 text-white shadow-sky-500/40 border-sky-500" },
    { id: 3, name: "Relay 3", key: "relay3" as const, icon: Plug, color: "text-emerald-500 bg-emerald-500/10 border-emerald-500/30", colorActive: "bg-emerald-500 text-white shadow-emerald-500/40 border-emerald-500" },
    { id: 4, name: "Relay 4", key: "relay4" as const, icon: Shield, color: "text-rose-500 bg-rose-500/10 border-rose-500/30", colorActive: "bg-rose-500 text-white shadow-rose-500/40 border-rose-500" },
  ];

  return (
    <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 p-6 shadow-xl" id="relay-controls-panel">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-100 flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse shadow-[0_0_8px_rgba(34,211,238,0.5)]"></span>
            Saklar Relay Manual
          </h2>
          <p className="text-xs text-slate-400 mt-1">Interaksi langsung dengan 4 pin relay ESP32 secara real-time</p>
        </div>
        {isLoading && (
          <span className="text-xs text-slate-400 bg-white/5 border border-white/10 px-2 py-1 rounded animate-pulse">
            Mengirim...
          </span>
        )}
      </div>

      {/* Grid Relay */}
      <div className="grid grid-cols-2 gap-4 mb-8">
        {relayConfig.map((item) => {
          const isActive = relays[item.key];
          const Icon = item.icon;
          
          return (
            <button
              key={item.id}
              disabled={isLoading || variasiMode !== 0}
              onClick={() => onToggleRelay(item.id, !isActive)}
              className={`flex flex-col items-center justify-center p-5 rounded-xl border transition-all duration-300 relative group text-center ${
                variasiMode !== 0 
                  ? 'opacity-40 cursor-not-allowed bg-white/5 border-white/5 text-slate-600'
                  : isActive
                    ? `${item.colorActive} border-transparent shadow-lg scale-[1.02]`
                    : 'bg-white/5 border-white/10 text-slate-300 hover:border-white/20 hover:bg-white/10'
              }`}
              id={`relay-btn-${item.id}`}
            >
              <div className={`p-3 rounded-xl mb-3 transition-colors duration-300 ${
                isActive && variasiMode === 0 ? 'bg-white/20' : 'bg-white/5 group-hover:bg-white/10'
              }`}>
                <Icon className={`w-8 h-8 ${isActive && variasiMode === 0 ? 'animate-bounce' : ''}`} />
              </div>
              <span className="font-semibold text-sm">{item.name}</span>
              <span className={`text-[10px] mt-1 font-mono uppercase tracking-wider px-2 py-0.5 rounded-full ${
                isActive && variasiMode === 0 ? 'bg-white/10 text-white' : 'bg-slate-950 text-slate-400'
              }`}>
                {isActive ? 'Aktif (ON)' : 'Mati (OFF)'}
              </span>
              
              {/* Marching border effect if variasi active and target matches sequential blink */}
              {variasiMode !== 0 && (
                <div className="absolute inset-0 rounded-xl border border-dashed border-cyan-400/40 animate-pulse pointer-events-none" />
              )}
            </button>
          );
        })}
      </div>

      {/* Variasi Mode Controls */}
      <div className="border-t border-white/10 pt-6">
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Settings className="w-4 h-4 text-cyan-400" />
            Mode Variasi Otomatis (Sequential Blink)
          </h3>
          <p className="text-[11px] text-slate-400 mt-1">
            Mengaktifkan efek kedipan sekuensial. Saat variasi aktif, saklar relay manual dinonaktifkan sementara.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {/* Mode 1 */}
          <button
            onClick={() => onSetVariasi('1')}
            disabled={isLoading}
            className={`flex items-center justify-center gap-1.5 py-3 px-2 rounded-lg font-medium text-xs transition-all duration-300 cursor-pointer ${
              variasiMode === 1
                ? 'bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/20'
                : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10'
            }`}
            id="variasi-1-btn"
          >
            <Play className="w-3.5 h-3.5" />
            Mode 1 (1➔4)
          </button>

          {/* Mode 2 */}
          <button
            onClick={() => onSetVariasi('2')}
            disabled={isLoading}
            className={`flex items-center justify-center gap-1.5 py-3 px-2 rounded-lg font-medium text-xs transition-all duration-300 cursor-pointer ${
              variasiMode === 2
                ? 'bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/20'
                : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10'
            }`}
            id="variasi-2-btn"
          >
            <Play className="w-3.5 h-3.5" />
            Mode 2 (4➔1)
          </button>

          {/* STOP */}
          <button
            onClick={() => onSetVariasi('STOP')}
            disabled={isLoading}
            className={`flex items-center justify-center gap-1.5 py-3 px-2 rounded-lg font-medium text-xs transition-all duration-300 cursor-pointer ${
              variasiMode === 0
                ? 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
                : 'bg-rose-600 text-white shadow-md shadow-rose-600/20 hover:bg-rose-700'
            }`}
            id="variasi-stop-btn"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            Hentikan
          </button>
        </div>

        {variasiMode !== 0 && (
          <div className="mt-4 p-2.5 bg-cyan-500/10 border border-cyan-500/20 rounded-lg flex items-center gap-2 animate-pulse text-[11px] text-cyan-400">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping"></span>
            Mode Variasi {variasiMode} Sedang Berjalan di ESP32...
          </div>
        )}
      </div>
    </div>
  );
}
