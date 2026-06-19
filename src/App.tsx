import React, { useState, useRef, useEffect } from "react";
import { 
  Mic, 
  Square, 
  Upload, 
  FileAudio, 
  Download, 
  Loader2, 
  X, 
  CheckCircle2,
  AlertCircle,
  Play,
  Pause
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface TranscriptionEntry {
  timestamp: string;
  speaker: string;
  text: string;
}

interface SavedSession {
  id: string;
  name: string;
  date: string;
  content: string;
  caller: string;
  prospect: string;
}

export default function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcription, setTranscription] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [callerName, setCallerName] = useState("");
  const [prospectName, setProspectName] = useState("");
  const [language, setLanguage] = useState("Auto-detect");
  const [history, setHistory] = useState<SavedSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Load history from localStorage
  useEffect(() => {
    const saved = localStorage.getItem("kaizen_history");
    if (saved) {
      try {
        setHistory(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse history", e);
      }
    }
  }, []);

  // Save history to localStorage
  useEffect(() => {
    localStorage.setItem("kaizen_history", JSON.stringify(history));
  }, [history]);

  // Cleanup audio URL on unmount
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const url = URL.createObjectURL(blob);
        setAudioBlob(blob);
        setAudioUrl(url);
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingDuration(0);
      setAudioBlob(null);
      setAudioUrl(null);
      setTranscription(null);
      setError(null);

      timerRef.current = window.setInterval(() => {
        setRecordingDuration((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.error("Error accessing microphone:", err);
      setError("Could not access microphone. Please check permissions.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const processFile = (file: File) => {
    if (!file.type.startsWith("audio/")) {
      setError("Please upload an audio file.");
      return;
    }
    const url = URL.createObjectURL(file);
    setAudioBlob(file);
    setAudioUrl(url);
    setTranscription(null);
    setError(null);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const transcribeAudio = async () => {
    if (!audioBlob) return;

    setIsTranscribing(true);
    setError(null);

    const formData = new FormData();
    formData.append("audio", audioBlob, "recording.webm");
    formData.append("callerName", callerName);
    formData.append("prospectName", prospectName);
    formData.append("language", language);

    try {
      const response = await fetch("/api/transcribe", {
        method: "POST",
        body: formData,
      });

      const contentType = response.headers.get("content-type");
      if (!response.ok) {
        if (response.status === 429) {
          throw new Error("API Rate Limit Reached (429). Please wait a few seconds and try again. This is a quota limit on the free tier.");
        }
        if (contentType && contentType.includes("application/json")) {
          const errorData = await response.json();
          throw new Error(errorData.error || "Failed to transcribe audio");
        } else {
          const errorText = await response.text();
          console.error("Non-JSON error response:", errorText);
          throw new Error(`Server returned error (${response.status}): ${response.statusText}`);
        }
      }

      if (contentType && contentType.includes("application/json")) {
        const data = await response.json();
        setTranscription(data.transcription);
        
        // Save to history
        const newSession: SavedSession = {
          id: Date.now().toString(),
          name: `${callerName || 'Unknown'} - ${prospectName || 'Unknown'}`,
          date: new Date().toLocaleString(),
          content: data.transcription,
          caller: callerName,
          prospect: prospectName
        };
        setHistory(prev => [newSession, ...prev]);
        setSelectedSessionId(newSession.id);
      } else {
        throw new Error("Server returned unexpected non-JSON response.");
      }
    } catch (err: any) {
      console.error("Transcription error:", err);
      // Handle network failure (client-side offline) gracefully
      if (err.message === "Failed to fetch" || err.message.includes("NetworkError") || !window.navigator.onLine) {
        const offlineWarning = `[00:00 - 00:05] SYSTEM: Network disconnected. Could not reach server.\n[00:05 - 00:10] ${callerName || 'Caller'}: (Offline Placeholder) We saved the session locally but the audio processing requires the server.`;
        setTranscription(offlineWarning);
        
        const newSession: SavedSession = {
          id: Date.now().toString(),
          name: `${callerName || 'Unknown'} - ${prospectName || 'Unknown'} (Offline Placeholder)`,
          date: new Date().toLocaleString(),
          content: offlineWarning,
          caller: callerName,
          prospect: prospectName
        };
        setHistory(prev => [newSession, ...prev]);
        setSelectedSessionId(newSession.id);
        setError(null); // Clear error since we gracefully handled it as a local save
      } else {
        setError(err.message || "Something went wrong during transcription.");
      }
    } finally {
      setIsTranscribing(false);
    }
  };

  const downloadTranscription = () => {
    if (!transcription) return;
    const blob = new Blob([transcription], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "transcription.txt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const loadSession = (session: SavedSession) => {
    setTranscription(session.content);
    setCallerName(session.caller);
    setProspectName(session.prospect);
    setSelectedSessionId(session.id);
    setAudioUrl(null);
    setAudioBlob(null);
    setError(null);
  };

  const deleteSession = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setHistory(prev => prev.filter(s => s.id !== id));
    if (selectedSessionId === id) {
      setTranscription(null);
      setSelectedSessionId(null);
    }
  };

  return (
    <div className="flex h-screen bg-[#050608] text-[#D1D5DB] font-sans selection:bg-indigo-500/30 overflow-hidden">
      {/* Sidebar: Recent History */}
      <aside className="w-72 bg-[#0D0F14] border-r border-[#1F2937] hidden lg:flex flex-col shrink-0">
        <div className="p-6 flex flex-col h-full">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-3 h-3 rounded-full bg-indigo-500 shadow-[0_0_12px_#6366f1]"></div>
            <h1 className="text-lg font-bold tracking-[0.2em] text-white uppercase">Kaizen.co</h1>
          </div>
          
          <button 
            onClick={() => {
              setTranscription(null);
              setAudioUrl(null);
              setAudioBlob(null);
              setSelectedSessionId(null);
            }}
            className="w-full py-2.5 mb-8 bg-[#1F2937] border border-[#374151] rounded-lg text-xs font-bold tracking-widest text-white uppercase hover:bg-[#2D3748] transition-all"
          >
            + New Recording
          </button>

          <div className="flex-1 overflow-y-auto space-y-4 pr-2 scrollbar-thin scrollbar-thumb-[#1F2937]">
            <p className="text-[10px] font-bold text-[#6B7280] uppercase tracking-[0.2em] mb-4">Local History</p>
            {history.length === 0 ? (
              <p className="text-xs text-[#6B7280] italic px-2">No saved sessions</p>
            ) : (
              history.map(session => (
                <div 
                  key={session.id}
                  onClick={() => loadSession(session)}
                  className={`p-3 rounded-xl border group transition-all cursor-pointer relative ${
                    selectedSessionId === session.id 
                      ? 'bg-indigo-900/10 border-indigo-500/30 text-indigo-100' 
                      : 'bg-transparent border-transparent hover:bg-[#151921] text-slate-400'
                  }`}
                >
                  <p className="text-xs font-semibold truncate pr-6">{session.name || 'Untitled'}</p>
                  <p className="text-[9px] font-mono mt-1 opacity-60">{session.date}</p>
                  <button 
                    onClick={(e) => deleteSession(session.id, e)}
                    className="absolute right-3 top-3 opacity-0 group-hover:opacity-100 text-[#6B7280] hover:text-red-400 transition-all"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="mt-8 pt-6 border-t border-[#1F2937]">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-[10px] font-bold text-white">KR</div>
              <div>
                <p className="text-xs font-bold text-white">Guest User</p>
                <p className="text-[10px] text-[#6B7280]">Offline Storage</p>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="flex-1 flex flex-col overflow-hidden relative">
        <div className="flex-1 overflow-y-auto p-4 md:p-8">
          <div className="max-w-4xl mx-auto space-y-8">
            {/* Mobile Header */}
            <header className="lg:hidden flex flex-col md:flex-row items-center justify-between gap-6 pb-8 border-b border-[#1F2937] mb-8">
              <div className="flex items-center gap-3">
                <div className="w-3 h-3 rounded-full bg-indigo-500 shadow-[0_0_12px_#6366f1]"></div>
                <h1 className="text-xl font-bold tracking-[0.2em] text-white uppercase">Kaizen.co</h1>
              </div>
            </header>

            {/* Desktop Signal Header */}
            <header className="hidden lg:flex items-center justify-between pb-8 border-b border-[#1F2937]">
              <div className="flex items-center gap-6">
                <h2 className="text-sm font-bold text-white uppercase tracking-widest">
                  {selectedSessionId ? "Playback Terminal" : "Signal Input"}
                </h2>
                <div className="h-4 w-[1px] bg-[#1F2937]"></div>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-green-500/10 text-green-500 border border-green-500/20 uppercase tracking-tighter">
                  System: Robust
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[10px] font-bold text-[#6B7280] uppercase tracking-widest px-2">
                  v3.5.0 Stable
                </span>
              </div>
            </header>
          
            {/* Grid Container */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
              {/* Left Column: Recording Controls */}
              <div className="md:col-span-5 space-y-8">
            <section className="bg-[#0D0F14] border border-[#1F2937] rounded-2xl overflow-hidden shadow-2xl relative group transition-all hover:border-[#2D3748]">
              <div className="p-6 border-b border-[#1F2937] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">Audio Capture</h3>
                {isRecording && (
                  <div className="flex items-center gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></div>
                    <span className="text-[10px] font-mono text-red-500 uppercase tracking-tight">Active session</span>
                  </div>
                )}
              </div>
              
              <div className="p-10 flex flex-col items-center justify-center space-y-8">
                <div className="relative">
                  <AnimatePresence>
                    {isRecording && (
                      <motion.div 
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1.8, opacity: 0.15 }}
                        exit={{ scale: 0.8, opacity: 0 }}
                        transition={{ repeat: Infinity, duration: 2, ease: "easeOut" }}
                        className="absolute inset-0 bg-indigo-500 rounded-full"
                      />
                    )}
                  </AnimatePresence>
                  
                  <button
                    id="record-button"
                    onClick={isRecording ? stopRecording : startRecording}
                    className={`relative z-10 w-24 h-24 rounded-full flex items-center justify-center transition-all shadow-[0_0_30px_rgba(0,0,0,0.5)] border-2 ${
                      isRecording 
                        ? "bg-red-500 border-red-400 text-white" 
                        : "bg-white border-white text-black hover:bg-neutral-200"
                    }`}
                  >
                    {isRecording ? <Square fill="currentColor" size={28} /> : <Mic size={32} />}
                  </button>
                </div>

                <div className="text-center">
                  {isRecording ? (
                    <motion.div 
                      key="active-timer"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="font-mono text-4xl font-light text-white tracking-widest"
                    >
                      {formatTime(recordingDuration)}
                    </motion.div>
                  ) : (
                    <p className="text-sm text-slate-500 font-medium">Click to begin internal recording</p>
                  )}
                </div>
              </div>
            </section>

            {/* Drop Zone */}
            <section 
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`p-10 rounded-2xl border-2 border-dashed transition-all flex flex-col items-center justify-center space-y-6 ${
                isDragging 
                  ? "bg-indigo-500/10 border-indigo-400" 
                  : "bg-transparent border-[#1F2937] hover:border-[#374151]"
              }`}
            >
              <label className="cursor-pointer group flex flex-col items-center space-y-4">
                <div className={`w-16 h-16 rounded-2xl bg-[#0D0F14] border border-[#1F2937] flex items-center justify-center transition-all group-hover:scale-110 group-hover:border-indigo-500/50 ${isDragging ? 'text-indigo-400' : 'text-[#6B7280]'}`}>
                  <Upload size={24} />
                </div>
                <div className="text-center">
                  <p className="text-sm font-semibold text-white">Import WAV / MP3</p>
                  <p className="text-[10px] text-[#6B7280] uppercase tracking-tighter mt-1">Multi-format support</p>
                </div>
                <input 
                  type="file" 
                  accept="audio/*" 
                  onChange={handleFileUpload} 
                  className="hidden" 
                />
              </label>
            </section>
          </div>

          {/* Right Column: Active Session & Results */}
          <div className="md:col-span-7 space-y-8">
            <AnimatePresence mode="wait">
              {audioUrl ? (
                <motion.div
                  key="session-active"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  <div className="bg-[#0D0F14] border border-[#1F2937] rounded-2xl p-6 space-y-6 shadow-xl">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-[#1F2937] flex items-center justify-center text-indigo-400">
                          <FileAudio size={20} />
                        </div>
                        <div>
                          <h4 className="text-sm font-semibold text-white">Active Buffer</h4>
                          <p className="text-[10px] font-mono text-[#6B7280] uppercase">Ready for analysis</p>
                        </div>
                      </div>
                      <button 
                        onClick={() => { setAudioUrl(null); setAudioBlob(null); setTranscription(null); setError(null); }}
                        className="text-[#6B7280] hover:text-white transition-colors"
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-2">
                       <div className="space-y-2">
                          <label className="text-[10px] font-bold text-[#6B7280] uppercase tracking-widest px-1">Caller Name</label>
                          <input 
                            type="text" 
                            placeholder="John Doe (Rep)"
                            value={callerName}
                            onChange={(e) => setCallerName(e.target.value)}
                            className="w-full bg-[#050608] border border-[#1F2937] rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500/50 transition-all text-white placeholder:text-slate-700"
                          />
                       </div>
                       <div className="space-y-2">
                          <label className="text-[10px] font-bold text-[#6B7280] uppercase tracking-widest px-1">Prospect Name</label>
                          <input 
                            type="text" 
                            placeholder="Jane Smith (Client)"
                            value={prospectName}
                            onChange={(e) => setProspectName(e.target.value)}
                            className="w-full bg-[#050608] border border-[#1F2937] rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500/50 transition-all text-white placeholder:text-slate-700"
                          />
                       </div>
                    </div>

                    <div className="space-y-2">
                      <label className="text-[10px] font-bold text-[#6B7280] uppercase tracking-widest px-1">Decoding Language</label>
                      <select 
                        value={language}
                        onChange={(e) => setLanguage(e.target.value)}
                        className="w-full bg-[#050608] border border-[#1F2937] rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500/50 transition-all text-white appearance-none cursor-pointer"
                      >
                        <option value="Auto-detect">Auto-detect (Recommended)</option>
                        <option value="English">English</option>
                        <option value="Telugu">Telugu (తెలుగు)</option>
                        <option value="Hindi">Hindi (हिन्दी)</option>
                        <option value="English + Telugu">Mix: English + Telugu</option>
                        <option value="English + Hindi">Mix: English + Hindi</option>
                      </select>
                    </div>

                    <div className="bg-[#050608] border border-[#1F2937] p-4 rounded-xl">
                      <audio src={audioUrl} controls className="w-full h-8 opacity-80" />
                    </div>

                    <button
                      onClick={transcribeAudio}
                      disabled={isTranscribing}
                      className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 disabled:bg-[#1F2937] disabled:text-[#6B7280] text-white rounded-xl font-bold tracking-widest uppercase text-xs transition-all shadow-[0_0_20px_rgba(99,102,241,0.2)] flex items-center justify-center gap-3"
                    >
                      {isTranscribing ? (
                        <>
                          <Loader2 className="animate-spin" size={16} />
                          <span>Processing Signal...</span>
                        </>
                      ) : (
                        <>
                          <Play fill="currentColor" size={14} />
                          <span>Engage Transcription</span>
                        </>
                      )}
                    </button>
                  </div>

                  {error && (
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="bg-red-900/10 border border-red-500/20 p-4 rounded-xl flex items-center gap-3 text-red-400 text-xs font-medium"
                    >
                      <AlertCircle size={16} />
                      <p>{error}</p>
                    </motion.div>
                  )}

                  <AnimatePresence>
                    {transcription && (
                      <motion.div
                        key="transcription-result"
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-[#0D0F14] border border-[#1F2937] rounded-2xl overflow-hidden shadow-2xl"
                      >
                        <div className="p-6 border-b border-[#1F2937] flex items-center justify-between bg-[#0D0F14]/80 backdrop-blur-md sticky top-0 z-10">
                          <div className="flex items-center gap-2">
                             <div className="w-2 h-2 rounded-full bg-green-500"></div>
                             <h3 className="text-xs font-bold text-white uppercase tracking-wider">Analysis Complete</h3>
                          </div>
                          <button
                            onClick={downloadTranscription}
                            className="bg-white hover:bg-neutral-200 text-black px-4 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all"
                          >
                            Export .txt
                          </button>
                        </div>
                        <div className="p-6 max-h-[500px] overflow-y-auto scrollbar-thin scrollbar-thumb-indigo-500/20 hover:scrollbar-thumb-indigo-500/40">
                          <div className="space-y-6">
                            {/* We split by line to mimic the Immersive UI transcript style if lines match the pattern */}
                            {transcription.split('\n').map((line, idx) => {
                              const match = line.match(/^\[(.*?)\]\s*([^:]+):\s*(.*)$/i);
                              if (match) {
                                const [, timestamp, speaker, text] = match;
                                const isCaller = speaker.toLowerCase().includes(callerName.toLowerCase() || 'caller') || idx % 2 === 0;
                                return (
                                  <div key={idx} className="flex gap-4 group">
                                    <div className="w-24 shrink-0 text-right">
                                      <p className={`text-[10px] font-mono ${isCaller ? 'text-indigo-400' : 'text-amber-400'}`}>[{timestamp}]</p>
                                      <p className={`text-[10px] font-bold mt-1 uppercase ${isCaller ? 'text-indigo-300' : 'text-amber-300'}`}>{speaker}</p>
                                    </div>
                                    <div className={`flex-1 p-4 rounded-xl bg-[#07080C] border border-[#1F2937] transition-all hover:border-${isCaller ? 'indigo' : 'amber'}-500/30 shadow-sm`}>
                                      <p className="text-sm leading-relaxed text-slate-400">
                                        {text}
                                      </p>
                                    </div>
                                  </div>
                                );
                              }
                              return (
                                <p key={idx} className="text-sm text-slate-400 leading-relaxed font-sans px-4">
                                  {line}
                                </p>
                              );
                            })}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              ) : (
                <motion.div
                  key="empty-state"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="h-full flex flex-col items-center justify-center p-12 text-center space-y-4"
                >
                  <div className="w-16 h-16 rounded-full border border-[#1F2937] flex items-center justify-center text-[#1F2937]">
                    <Play size={24} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-white uppercase tracking-widest">No Buffer Active</h3>
                    <p className="text-xs text-[#6B7280]">Select a source to begin signal processing</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div> {/* End md:col-span-7 */}
        </div> {/* End Grid Container */}
      </div> {/* End max-w-4xl */}
    </div> {/* End overflow-y-auto */}

        {/* Floating Utility Rail */}
        <footer className="mt-auto px-4 md:px-8 py-8 border-t border-[#1F2937] flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter">Status: Standby</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={`w-1.5 h-1.5 rounded-full ${history.length > 0 ? 'bg-green-500' : 'bg-slate-800'}`}></span>
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter">Mem Cache: {history.length} items</span>
            </div>
          </div>
          <p className="text-[10px] font-mono text-[#6B7280] uppercase tracking-widest">
            © 2026 Kaizen.co Terminal・V3.5.0
          </p>
        </footer>
      </main>
    </div>
  );
}
