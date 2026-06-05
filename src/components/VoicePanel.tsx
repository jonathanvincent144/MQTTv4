/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Mic, MicOff, Info, HelpCircle, Check, VolumeX, MessageSquareCode } from 'lucide-react';

interface VoicePanelProps {
  onCommand: (commandText: string) => void;
  isListening: boolean;
  setIsListening: (val: boolean) => void;
}

export default function VoicePanel({ onCommand, isListening, setIsListening }: VoicePanelProps) {
  const [transcript, setTranscript] = useState<string>('');
  const [matchedCommand, setMatchedCommand] = useState<string>('');
  const [isSupported, setIsSupported] = useState<boolean>(true);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    const SpeechRecognitionAPI = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
      setIsSupported(false);
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'id-ID'; // Indonesian Language

    recognition.onresult = (event: any) => {
      let isFinal = false;
      let currentResult = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        currentResult = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          isFinal = true;
        }
      }

      setTranscript(currentResult);

      if (isFinal) {
        console.log("Speech Recognition Final:", currentResult);
        onCommand(currentResult);
        
        // Highlight active triggers briefly
        setMatchedCommand(currentResult);
        setTimeout(() => setMatchedCommand(''), 3000);
      }
    };

    recognition.onerror = (event: any) => {
      console.error("Speech Recognition Error", event.error);
      if (event.error === 'not-allowed') {
        alert("Akses mikrofon ditolak. Izinkan mikrofon di browser Anda.");
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      // Loop connection if user didn't stop it manually!
      if (isListening && recognitionRef.current) {
        try {
          recognitionRef.current.start();
        } catch {
          // ignore double starts
        }
      }
    };

    recognitionRef.current = recognition;

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      }
    };
  }, [isListening, onCommand, setIsListening]);

  const toggleListening = () => {
    if (!isSupported) return;

    if (isListening) {
      setIsListening(false);
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      setTranscript('');
    } else {
      setIsListening(true);
      setTranscript('Mendengarkan suara Anda...');
      try {
        if (recognitionRef.current) {
          recognitionRef.current.start();
        }
      } catch (e) {
        console.error("Start speech err:", e);
      }
    }
  };

  const commandRules = [
    { cmd: "Hidupkan Relay 1 / 2 / 3 / 4", desc: "Menyalakan relay manual secara satu per satu." },
    { cmd: "Matikan Relay 1 / 2 / 3 / 4", desc: "Mematikan relay manual secara satu per satu." },
    { cmd: "Matikan semua / Hidupkan semua", desc: "Mengendalikan semua relay sekaligus." },
    { cmd: "Mulai Variasi Satu / Dua", desc: "Menjalankan mode sequensial kedipan otomatis." },
    { cmd: "Hentikan Variasi", desc: "Menyetop urutan otomatis dan kembali ke manual." },
    { cmd: "Baca Suhu & Kelembaban", desc: "Menyensor dan menyuarakan metrik DHT11 lewat speaker." }
  ];

  return (
    <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 p-6 shadow-xl" id="voice-commands-panel">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-100 flex items-center gap-2">
            <Mic className="w-5 h-5 text-cyan-400 group-hover:animate-bounce" />
            Kontrol Perintah Suara
          </h2>
          <p className="text-xs text-slate-400 mt-1">Gunakan asisten suara pintar untuk kontrol bebas genggam</p>
        </div>
      </div>

      {!isSupported ? (
        <div className="p-4 bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs rounded-xl flex gap-2">
          <VolumeX className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <div>
            <strong>Web Speech API Tidak Didukung!</strong> Browser Anda tidak melengkapi fitur pengenalan suara. Disarankan menggunakan Google Chrome, Microsoft Edge, atau Safari terbaru.
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Mic Button & Transcript HUD */}
          <div className="flex items-center gap-4 bg-white/5 border border-white/10 p-4 rounded-xl">
            {/* Pulsing Voice Trigger */}
            <button
              onClick={toggleListening}
              className={`relative z-10 w-16 h-16 rounded-full flex items-center justify-center transition-all duration-500 cursor-pointer ${
                isListening
                  ? 'bg-cyan-500 text-slate-950 shadow-[0_0_24px_rgba(6,182,212,0.5)] scale-105 font-bold'
                  : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 hover:border-white/20'
              }`}
              id="btn-toggle-mic"
            >
              {isListening && (
                <>
                  <span className="absolute -inset-2 rounded-full bg-cyan-500/30 animate-ping -z-10" />
                  <span className="absolute -inset-4 rounded-full bg-cyan-500/10 animate-pulse -z-10" />
                </>
              )}
              {isListening ? <Mic className="w-7 h-7" /> : <MicOff className="w-7 h-7" />}
            </button>

            <div className="flex-1 min-w-0">
              <span className="text-[10px] text-slate-400 font-mono tracking-wider block uppercase mb-1">
                {isListening ? 'ASISTEN VOICE AKTIF' : 'ASISTEN VOICE OFF'}
              </span>
              <p className={`text-sm truncate select-none ${isListening ? 'text-cyan-400 font-bold' : 'text-slate-400'}`}>
                {isListening ? 'Mendengarkan... Silakan berbicara' : 'Klik mikrofon untuk mulai memberikan perintah'}
              </p>
              {transcript && (
                <div className="mt-1 bg-slate-950/60 border border-white/5 px-2.5 py-1 rounded text-xs text-cyan-300 font-mono flex items-center gap-1.5 animate-fadeIn">
                  <MessageSquareCode className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>&ldquo;{transcript}&rdquo;</span>
                </div>
              )}
            </div>
          </div>

          {/* Trigger Alert Pop */}
          {matchedCommand && (
            <div className="bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 px-3 py-2 rounded-lg text-xs flex items-center gap-1.5 animate-bounce">
              <Check className="w-4 h-4 flex-shrink-0" />
              <span>Memproses perintah suara: <strong>{matchedCommand}</strong></span>
            </div>
          )}

          {/* Panduan Perintah */}
          <div className="mt-2 bg-white/5 border border-white/10 p-4 rounded-xl">
            <h4 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 mb-3">
              <HelpCircle className="w-3.5 h-3.5 text-cyan-400" />
              Panduan Perintah Suara (Bicara dalam Bahasa Indonesia)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] text-slate-400">
              {commandRules.map((c, i) => (
                <div key={i} className="bg-white/5 p-2.5 rounded-lg border border-white/5 hover:border-white/10 hover:bg-white/10 transition-colors duration-200 flex flex-col justify-between">
                  <span className="text-slate-200 font-semibold font-mono">{c.cmd}</span>
                  <span className="text-[10px] text-slate-400 mt-1">{c.desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
