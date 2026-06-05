/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Terminal, Trash2, Search, Filter, Server, Mic, AppWindow, Cpu } from 'lucide-react';
import { LogEntry, LogSource, LogType } from '../types';

interface ActivityLogProps {
  logs: LogEntry[];
  onClearLogs: () => void;
}

export default function ActivityLog({ logs, onClearLogs }: ActivityLogProps) {
  const [filter, setFilter] = useState<LogSource | 'all'>('all');
  const [search, setSearch] = useState<string>('');

  // Handle badges style
  const getSourceBadge = (source: LogSource) => {
    switch (source) {
      case 'system':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] bg-purple-500/10 border border-purple-500/20 text-purple-400 font-mono px-2 py-0.5 rounded-full uppercase">
            <Server className="w-2.5 h-2.5" />
            System
          </span>
        );
      case 'voice':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-mono px-2 py-0.5 rounded-full uppercase">
            <Mic className="w-2.5 h-2.5" />
            Voice
          </span>
        );
      case 'web':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] bg-sky-500/10 border border-sky-500/20 text-sky-400 font-mono px-2 py-0.5 rounded-full uppercase">
            <AppWindow className="w-2.5 h-2.5" />
            Web UI
          </span>
        );
      case 'esp32':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] bg-amber-500/10 border border-amber-500/20 text-amber-400 font-mono px-2 py-0.5 rounded-full uppercase">
            <Cpu className="w-2.5 h-2.5" />
            ESP32
          </span>
        );
    }
  };

  const getLogTypeColor = (type: LogType) => {
    switch (type) {
      case 'success': return 'text-emerald-400';
      case 'warning': return 'text-amber-400';
      case 'error': return 'text-rose-400';
      default: return 'text-slate-300';
    }
  };

  // Filter logs based on selection and search
  const filteredLogs = logs.filter(log => {
    const matchesFilter = filter === 'all' || log.source === filter;
    const matchesSearch = log.message.toLowerCase().includes(search.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const formatTimestamp = (isoStr: string) => {
    try {
      const date = new Date(isoStr);
      return date.toLocaleTimeString('id-ID', { hour12: false }) + '.' + String(date.getMilliseconds()).padStart(3, '0');
    } catch {
      return '00:00:00.000';
    }
  };

  return (
    <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 p-6 shadow-xl" id="logs-panel">
      {/* Header operations */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-100 flex items-center gap-2">
            <Terminal className="w-5 h-5 text-cyan-400 animate-pulse" />
            Log Aktivitas & Sinkronisasi
          </h2>
          <p className="text-xs text-slate-400 mt-1">Audit trail pertukaran payload MQTT antara Web dan ESP32</p>
        </div>
        <button
          onClick={onClearLogs}
          className="flex items-center gap-1.5 px-3 py-1.5 self-start text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 text-rose-400 hover:text-white border border-rose-500/20 hover:border-transparent rounded-lg transition-all duration-300 shadow hover:shadow-rose-500/10 cursor-pointer"
          id="btn-clear-logs"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Bersihkan Log
        </button>
      </div>

      {/* Control panel (Filter + Search) */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        {/* Search */}
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Cari log..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-white/5 border border-white/10 focus:border-cyan-500 text-slate-200 text-xs pl-9 pr-4 py-2.5 rounded-lg outline-none transition-colors"
          />
        </div>

        {/* Source Filter Tabs */}
        <div className="flex bg-white/5 p-1 rounded-xl border border-white/10 text-xs overflow-x-auto gap-0.5 scrollbar-none">
          {(['all', 'system', 'esp32', 'voice', 'web'] as const).map((src) => (
            <button
              key={src}
              onClick={() => setFilter(src)}
              className={`px-3 py-1.5 rounded-lg capitalize font-medium transition-all cursor-pointer ${
                filter === src
                  ? 'bg-cyan-500 text-slate-950 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {src === 'all' ? 'semua' : src === 'web' ? 'Web UI' : src}
            </button>
          ))}
        </div>
      </div>

      {/* Terminal View area */}
      <div className="bg-slate-950/80 border border-white/5 rounded-xl p-4 font-mono text-xs overflow-hidden h-72 flex flex-col">
        {/* Terminal Header */}
        <div className="flex items-center justify-between border-b border-white/5 pb-2.5 mb-3 text-[10px] text-slate-500 uppercase tracking-widest">
          <span>CONSOLE LOG STREAM</span>
          <span>SYSTEM TIME: {new Date().toLocaleTimeString('id-ID')}</span>
        </div>

        {/* Scrollable logs list */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-thin scrollbar-thumb-slate-805 scrollbar-track-transparent">
          {filteredLogs.length > 0 ? (
            filteredLogs.map((log) => (
              <div key={log.id} className="flex items-start gap-3 hover:bg-white/5 p-1.5 rounded-lg transition-colors group">
                {/* Timestamp */}
                <span className="text-slate-500 select-none text-[10px] bg-slate-900 px-1 py-0.5 rounded border border-white/5">
                  {formatTimestamp(log.timestamp)}
                </span>

                {/* Source Emitter badge */}
                <span className="flex-shrink-0 select-none">
                  {getSourceBadge(log.source)}
                </span>

                {/* Message Payload text */}
                <span className={`flex-1 break-all ${getLogTypeColor(log.type)}`}>
                  {log.message}
                </span>
              </div>
            ))
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-650 text-xs py-10 gap-2">
              <Terminal className="w-8 h-8 opacity-20" />
              <span>Tidak ada catatan aktivitas yang cocok.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
