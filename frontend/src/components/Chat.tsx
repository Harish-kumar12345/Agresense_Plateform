/// <reference path="../types/speech.d.ts" />
import React, { useEffect, useMemo, useRef, useState } from 'react';
import io from 'socket.io-client';
import { 
  Mic, 
  MicOff, 
  Send, 
  Volume2, 
  VolumeX, 
  User, 
  ArrowDown,
  ArrowLeft,
  Sprout,
  ShieldCheck,
  Compass,
  FlaskConical,
  Bug,
  Droplets,
  IndianRupee,
  Activity,
  Layers,
  Sparkles
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLanguage } from '../contexts/LanguageContext';
import { ImageUpload } from './ImageUpload';
import { FarmData, farmService } from '../services/farmService';
import { Badge } from './ui/Badge';
import { API_ORIGIN as backendUrl } from '../services/apiClient';

type Message = { role: 'user' | 'assistant'; text: string; ts: number };

interface ChatProps {
  activeFarm?: FarmData | null;
  location?: {
    latitude: number;
    longitude: number;
    city: string;
    country: string;
    state?: string;
    district?: string;
  };
  crop?: string;
  onBack?: () => void;
}

export const Chat: React.FC<ChatProps> = ({ activeFarm, location, crop, onBack }) => {
  const { t, language, setLanguage, speak } = useLanguage();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [roomId] = useState(() => Math.random().toString(36).slice(2));
  const [listening, setListening] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // Farm selection & context management
  const [savedFarms, setSavedFarms] = useState<FarmData[]>([]);
  const [selectedFarm, setSelectedFarm] = useState<FarmData | null>(activeFarm || null);

  useEffect(() => {
    if (activeFarm) {
      setSelectedFarm(activeFarm);
    }
  }, [activeFarm]);

  useEffect(() => {
    farmService.getFarms().then(farms => {
      if (Array.isArray(farms) && farms.length > 0) {
        setSavedFarms(farms);
        setSelectedFarm(prev => prev || farms[0]);
      }
    }).catch(err => console.warn('Could not load saved farms in Chat:', err));
  }, []);

  const currentFarm = selectedFarm || activeFarm;
  const currentCrop = currentFarm?.crop || crop || 'Rice';
  const currentLocationName = currentFarm?.location_name || location?.city || 'Indian Precision Farm';
  
  const recognitionRef = useRef<any>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  const socket = useMemo(
    () =>
      io(backendUrl, {
        transports: ['websocket', 'polling'],
        auth: (cb) => {
          try {
            const token = localStorage.getItem('agrisense_token');
            cb(token ? { token } : {});
          } catch {
            cb({});
          }
        }
      }),
    []
  );

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  const handleScroll = () => {
    if (!chatScrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatScrollRef.current;
    const isScrolledUp = scrollHeight - scrollTop - clientHeight > 100;
    setShowScrollBottom(isScrolledUp);
  };

  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const clearTypingTimer = () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
    };

    const joinRoom = () => {
      socket.emit('join', { roomId });
    };

    if (socket.connected) {
      joinRoom();
    }
    socket.on('connect', joinRoom);

    socket.on('assistant_typing', () => {
      setIsTyping(true);
      clearTypingTimer();
      typingTimeoutRef.current = setTimeout(() => {
        setIsTyping(false);
      }, 40000);
    });

    socket.on('user_message', ({ text: t }: { text: string }) => {
      setMessages((m) => [...m, { role: 'user', text: t, ts: Date.now() }]);
    });

    socket.on('assistant_message', ({ text: t }: { text: string }) => {
      clearTypingTimer();
      setIsTyping(false);
      setIsUploadingImage(false);
      setMessages((m) => [...m, { role: 'assistant', text: t, ts: Date.now() }]);
    });

    socket.on('error', (err: any) => {
      clearTypingTimer();
      setIsTyping(false);
      setIsUploadingImage(false);
      console.warn('Chat socket error:', err);
    });

    socket.on('connect_error', (err: any) => {
      clearTypingTimer();
      setIsTyping(false);
      setIsUploadingImage(false);
      console.warn('Chat connection error:', err);
    });

    return () => {
      clearTypingTimer();
      socket.off('connect', joinRoom);
      socket.disconnect();
    };
  }, [roomId, socket]);

  async function sendMessage(text: string) {
    if (!text.trim()) return;
    
    setMessages((m) => [...m, { role: 'user', text, ts: Date.now() }]);
    setInput('');
    setIsTyping(true);
    
    const farmContext = {
      farm_id: currentFarm?.farm_id || '',
      farm_name: currentFarm?.farm_name || 'My Farm',
      location: currentLocationName,
      crop: currentCrop,
      area_hectares: currentFarm?.area_hectares || 2.5,
      soil_type: currentFarm?.soil_type || 'Loamy',
      irrigation_type: currentFarm?.irrigation_type || 'Canal / Borewell',
      season: currentFarm?.season || 'Kharif',
      latitude: currentFarm?.latitude || location?.latitude || 28.6692,
      longitude: currentFarm?.longitude || location?.longitude || 77.4538,
      state: location?.state || '',
      district: location?.district || '',
      temperature_c: 30,
      humidity: 72,
      soil_moisture: 35,
      ph: 6.8
    };

    socket.emit('user_message', {
      roomId,
      text,
      language,
      farmContext
    });
  }

  const handleImageUpload = (imageData: string, fileName: string) => {
    setIsUploadingImage(true);

    setMessages((m) => [...m, {
      role: 'user',
      text: `Uploaded plant sample: ${fileName}`,
      ts: Date.now()
    }]);

    socket.emit('plant_image_upload', {
      roomId,
      imageData,
      fileName,
      language
    });
    
    setTimeout(() => {
      setIsUploadingImage(false);
    }, 2000);
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      sendMessage(input);
    }
  };

  function toggleMic() {
    const SpeechRecognitionCtor = (window as any).webkitSpeechRecognition || (window as any).SpeechRecognition;
    if (!SpeechRecognitionCtor) {
      alert('SpeechRecognition not supported in this browser');
      return;
    }
    if (!recognitionRef.current) {
      recognitionRef.current = new SpeechRecognitionCtor();
      recognitionRef.current.lang = 'en-IN';
      recognitionRef.current.interimResults = false;
      recognitionRef.current.maxAlternatives = 1;
      recognitionRef.current.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInput((prev) => (prev ? prev + ' ' : '') + transcript);
      };
      recognitionRef.current.onend = () => setListening(false);
    } else {
      recognitionRef.current.lang = 'en-IN';
    }
    if (!listening) {
      setListening(true);
      recognitionRef.current.start();
    } else {
      recognitionRef.current.stop();
    }
  }

  function stopSpeaking() {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }

  const agronomicCategories = useMemo(() => [
    {
      icon: <Bug className="w-4 h-4 text-rose-400" />,
      title: 'Pathology & Pest Control',
      prompt: `Identify common pest symptoms and disease remedies for ${currentCrop}`
    },
    {
      icon: <FlaskConical className="w-4 h-4 text-emerald-400" />,
      title: 'NPK & Soil Nutrition',
      prompt: `Recommend exact NPK micro-dosing and foliar spray schedule for ${currentCrop} in ${currentFarm?.soil_type || 'this'} soil`
    },
    {
      icon: <Droplets className="w-4 h-4 text-sky-400" />,
      title: 'Irrigation & Moisture',
      prompt: `Calculate optimal irrigation schedule for ${currentCrop} based on current soil moisture and weather`
    },
    {
      icon: <IndianRupee className="w-4 h-4 text-amber-400" />,
      title: 'Mandi Price & Arbitrage',
      prompt: `Analyze regional APMC mandi prices and market trends for selling ${currentCrop}`
    }
  ], [currentCrop, currentFarm]);

  return (
    <div className="flex flex-col h-[calc(100vh-6rem)] max-w-5xl mx-auto rounded-3xl overflow-hidden bg-[#0D1612]/95 border border-emerald-900/40 shadow-2xl relative">
      
      {/* Header Bar - Agronomic Specialist Console */}
      <div className="p-4 px-6 bg-[#070D0A]/95 border-b border-emerald-900/40 flex flex-wrap items-center justify-between gap-3 shrink-0 z-20 backdrop-blur-xl">
        <div className="flex items-center gap-3.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-2 sm:px-3 sm:py-2 text-slate-300 hover:text-white bg-[#13231B] hover:bg-emerald-950/80 rounded-xl border border-emerald-700/50 hover:border-emerald-500/70 shadow-xs transition-all cursor-pointer flex items-center gap-1.5 text-xs font-semibold group shrink-0"
              title="Back to Dashboard"
              aria-label="Back to Dashboard"
            >
              <ArrowLeft className="w-4 h-4 text-emerald-400 group-hover:-translate-x-0.5 transition-transform" />
              <span className="hidden sm:inline">Back</span>
            </button>
          )}
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-emerald-600 to-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-600/25 border border-emerald-300/40 shrink-0">
            <Sprout className="w-6 h-6 text-slate-950" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-black text-white tracking-tight font-display">
                <span className="bg-gradient-to-r from-white via-emerald-100 to-emerald-300 bg-clip-text text-transparent">Agronomic AI Specialist</span> Console
              </h2>
              <Badge variant="forest" size="sm">
                <ShieldCheck className="w-3 h-3 text-emerald-400 mr-1" />
                ICAR Agronomy Verified
              </Badge>
            </div>
            <div className="text-xs text-slate-300 flex flex-wrap items-center gap-2 mt-1">
              {savedFarms.length > 1 ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Farm:</span>
                  <select
                    aria-label="Select Farm"
                    value={currentFarm?.farm_id || ''}
                    onChange={(e) => {
                      const f = savedFarms.find(farm => farm.farm_id === e.target.value);
                      if (f) setSelectedFarm(f);
                    }}
                    className="bg-[#13231B] border border-emerald-500/40 text-emerald-300 text-xs rounded-lg px-2 py-0.5 outline-none cursor-pointer hover:border-emerald-400 font-medium"
                  >
                    {savedFarms.map(f => (
                      <option key={f.farm_id} value={f.farm_id} className="bg-slate-900 text-white">
                        {f.farm_name} ({f.crop})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span className="font-medium text-emerald-100">{currentFarm?.farm_name || currentLocationName}</span>
              )}
              <span className="text-slate-700">•</span>
              <span>Crop: <strong className="text-white">{currentCrop}</strong></span>
              {currentFarm?.soil_type && (
                <>
                  <span className="text-slate-700">•</span>
                  <span className="text-slate-400">Soil: <span className="text-emerald-300 font-medium">{currentFarm.soil_type}</span></span>
                </>
              )}
              <span className="text-slate-700">•</span>
              <span className="text-emerald-400 font-mono text-[11px] flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                Telemetry Live
              </span>
            </div>
          </div>
        </div>

        {/* Console Mode Badge */}
        <div className="flex items-center gap-2">
          <Badge variant="outline" size="sm">
            English Mode
          </Badge>
        </div>
      </div>

      {/* Messages Scroll View */}
      <div 
        ref={chatScrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-gradient-to-b from-[#070D0A] via-[#0D1612] to-[#070D0A]"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 max-w-xl mx-auto select-none">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shadow-lg shadow-emerald-500/10 mb-4 text-emerald-400">
              <Sprout className="w-7 h-7" />
            </div>
            <h3 className="text-xl font-bold text-white mb-1.5 font-display">
              Precision Agronomic Advisory Station
            </h3>
            <p className="text-xs sm:text-sm text-[#D1DED6] mb-8 leading-relaxed max-w-md">
              Direct agronomic guidance tailored to your active farm plot coordinates, soil horizon, and weather forecast.
            </p>

            {/* Quick Diagnostic Inquiry Tiles */}
            <div className="w-full space-y-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400/90 text-left">
                Recommended Agronomic Inquiries
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {agronomicCategories.map((item, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => sendMessage(item.prompt)}
                    className="p-3.5 rounded-2xl bg-[#070D0A]/80 hover:bg-[#13231B] border border-emerald-900/40 hover:border-emerald-500/40 text-left transition-all duration-200 cursor-pointer group shadow-sm"
                  >
                    <div className="flex items-center gap-2 mb-1.5">
                      <div className="p-1 rounded-lg bg-white/5 border border-white/10 shrink-0">
                        {item.icon}
                      </div>
                      <span className="text-xs font-bold text-white group-hover:text-emerald-300 transition-colors">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#82968C] leading-snug line-clamp-2">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex gap-3 items-end ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {m.role === 'assistant' && (
                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-600 to-emerald-500 flex items-center justify-center shrink-0 shadow-md border border-emerald-400/40 text-slate-950 mb-1">
                  <Sprout className="w-4 h-4" />
                </div>
              )}

              <div
                className={`max-w-[85%] sm:max-w-[78%] rounded-2xl p-4 text-sm leading-relaxed shadow-lg ${
                  m.role === 'user'
                    ? 'bg-gradient-to-r from-emerald-600 to-emerald-700 text-white rounded-br-xs border border-emerald-500/40 shadow-emerald-950/40'
                    : 'bg-slate-900/90 text-slate-100 rounded-bl-xs border border-white/10 shadow-black/40'
                }`}
              >
                <div className="whitespace-pre-wrap">{m.text}</div>
                
                <div className="flex items-center justify-between gap-4 mt-2.5 pt-1.5 border-t border-white/10 text-[11px] opacity-70">
                  <span className="font-mono text-[10px]">
                    {new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  
                  {m.role === 'assistant' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => speak(m.text)}
                        className="hover:text-emerald-300 transition-colors p-0.5 rounded cursor-pointer"
                        title="Read aloud"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={stopSpeaking}
                        className="hover:text-rose-400 transition-colors p-0.5 rounded cursor-pointer"
                        title="Stop speaking"
                      >
                        <VolumeX className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {m.role === 'user' && (
                <div className="w-8 h-8 rounded-xl bg-[#070D0A] border border-emerald-900/40 flex items-center justify-center shrink-0 text-slate-300 mb-1">
                  <User className="w-4 h-4 text-emerald-400" />
                </div>
              )}
            </div>
          ))
        )}

        {/* Synthesizing Telemetry Indicator */}
        {isTyping && (
          <div className="flex gap-3 items-end justify-start">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-600 to-emerald-500 flex items-center justify-center shrink-0 shadow-md text-slate-950">
              <Sprout className="w-4 h-4" />
            </div>
            <div className="bg-[#0D1612]/95 border border-emerald-900/40 rounded-2xl rounded-bl-xs p-3.5 px-4 shadow-sm flex items-center gap-2">
              <span className="text-xs text-emerald-400 font-medium">Analyzing agronomic parameters</span>
              <div className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse [animation-delay:0.2s]"></span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse [animation-delay:0.4s]"></span>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Floating Jump to Latest Button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="absolute bottom-24 right-8 p-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-xl shadow-black/40 transition-transform active:scale-95 cursor-pointer z-20"
          title="Scroll to latest message"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      )}

      {/* Live Mic Waveform Indicator when Listening */}
      {listening && (
        <div className="px-6 py-2 bg-emerald-950/40 border-t border-emerald-500/30 flex items-center justify-between text-xs text-emerald-300">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping"></span>
            <span>Listening to voice query in {language === 'ml' ? 'Malayalam' : 'English'}...</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-1 h-3 bg-emerald-400 rounded-full animate-pulse"></span>
            <span className="w-1 h-5 bg-emerald-400 rounded-full animate-pulse [animation-delay:0.1s]"></span>
            <span className="w-1 h-2 bg-emerald-400 rounded-full animate-pulse [animation-delay:0.2s]"></span>
            <span className="w-1 h-4 bg-emerald-400 rounded-full animate-pulse [animation-delay:0.15s]"></span>
          </div>
        </div>
      )}

      {/* Input Bar */}
      <div className="p-3 sm:p-4 bg-[#070D0A]/95 border-t border-emerald-900/40 backdrop-blur-xl z-20">
        <div className="flex items-center gap-2 max-w-4xl mx-auto">
          
          {/* Image Upload Trigger */}
          <div className="shrink-0">
            <ImageUpload 
              onImageUpload={handleImageUpload}
              isUploading={isUploadingImage}
            />
          </div>

          {/* Voice Input Mic Button */}
          <button
            type="button"
            onClick={toggleMic}
            className={`p-2.5 sm:p-3 rounded-xl transition-all cursor-pointer shrink-0 border ${
              listening
                ? 'bg-rose-600 text-white border-rose-500 shadow-lg shadow-rose-600/30 animate-pulse'
                : 'bg-[#0D1612] hover:bg-[#13231B] text-slate-300 hover:text-white border-emerald-900/40'
            }`}
            title={listening ? "Listening... click to stop" : "Voice Input"}
          >
            {listening ? <MicOff className="w-5 h-5 text-white" /> : <Mic className="w-5 h-5 text-emerald-400" />}
          </button>

          {/* Text Input */}
          <div className="flex-1 relative">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder={language === 'ml' ? 'ഇവിടെ ടൈപ്പ് ചെയ്യുക...' : 'Ask about crop health, pest diagnosis, or irrigation...'}
              className="w-full px-4 py-3 bg-slate-900 border border-white/10 rounded-xl text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all"
            />
          </div>

          {/* Send Button */}
          <button
            type="button"
            onClick={() => sendMessage(input)}
            disabled={!input.trim() || isTyping}
            className="p-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold shadow-md shadow-emerald-500/20 transition-all disabled:opacity-40 disabled:pointer-events-none cursor-pointer shrink-0"
            title="Send query"
          >
            <Send className="w-4 h-4" />
          </button>

        </div>
      </div>

    </div>
  );
};
