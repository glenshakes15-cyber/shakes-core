"use client";

import { useEffect, useRef, useState } from "react";
import { loadSettings, saveSettings, Settings, Sensitivity } from "@/lib/settings";
import { AudioLevelMonitor } from "@/lib/audioLevel";
import { SettingsDialog } from "@/components/SettingsDialog";

type HearingState = "off" | "armed" | "hearing";
type ChatMessage = { role: "user" | "assistant"; content: string };

export default function Home() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [voiceState, setVoiceState] = useState<HearingState>("off");
  const [level, setLevel] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);

  const recognitionRef = useRef<any>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(0);
  const audioMonitorRef = useRef<AudioLevelMonitor | null>(null);
  const chatRef = useRef<ChatMessage[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // SpeechRecognition
  useEffect(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      console.warn("SpeechRecognition not supported");
      return;
    }
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    recognitionRef.current = rec;

    rec.onresult = (event: any) => {
      lastActivityRef.current = performance.now();
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) finalText += res[0].transcript;
      }
      if (finalText) handleUserText(finalText);
    };
    rec.onerror = () => {};
    return () => { try { rec.stop(); } catch {} };
  }, []);

  // Audio level monitor
  useEffect(() => {
    if (settings.voiceMode === "off") {
      audioMonitorRef.current?.stop();
      audioMonitorRef.current = null;
      setLevel(0);
      return;
    }
    const monitor = new AudioLevelMonitor();
    audioMonitorRef.current = monitor;
    monitor.start((lvl) => setLevel(lvl));
    return () => { monitor.stop(); };
  }, [settings.voiceMode]);

  // Voice state + silence timeout
  useEffect(() => {
    if (settings.voiceMode === "off") {
      stopListening();
      setVoiceState("off");
      return;
    }
    if (settings.voiceMode === "manual") {
      setVoiceState("armed");
      return;
    }
    setVoiceState("armed");
    const checkSilence = () => {
      if (settings.voiceMode !== "auto") return;
      if (!isListening) {
        silenceTimerRef.current = window.setTimeout(checkSilence, 1000);
        return;
      }
      if (performance.now() - lastActivityRef.current > 1000) {
        stopListening();
        setVoiceState("armed");
      } else {
        silenceTimerRef.current = window.setTimeout(checkSilence, 500);
      }
    };
    checkSilence();
    return () => { if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current); };
  }, [settings.voiceMode, isListening]);

  function startListening() {
    if (!recognitionRef.current) return;
    try {
      recognitionRef.current.start();
      setIsListening(true);
      setVoiceState("hearing");
      lastActivityRef.current = performance.now();
    } catch {}
  }

  function stopListening() {
    if (!recognitionRef.current) return;
    try { recognitionRef.current.stop(); } catch {}
    setIsListening(false);
    setVoiceState(settings.voiceMode === "auto" ? "armed" : "off");
  }

  async function callLLM(userText: string) {
    const newChat: ChatMessage[] = [...chatRef.current, { role: "user", content: userText }];
    chatRef.current = newChat;
    setIsProcessing(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: newChat }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "LLM error");
      const reply = data.reply as string;
      chatRef.current = [...newChat, { role: "assistant", content: reply }];
      setMessages((prev) => [...prev, { role: "user", content: userText }, { role: "assistant", content: reply }]);
    } catch (e: any) {
      setMessages((prev) => [...prev, { role: "user", content: userText }, { role: "assistant", content: `Error: ${e.message}` }]);
    } finally {
      setIsProcessing(false);
    }
  }

  function handleUserText(text: string) {
    if (isProcessing) return;
    callLLM(text);
  }

  async function startCamera() {
    if (streamRef.current) return;
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
    }
    setCameraOn(true);
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOn(false);
  }

  async function describeFrame() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) {
      alert("Start the camera first.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
    const base64 = dataUrl.split(",")[1];

    setMessages((prev) => [...prev, { role: "assistant", content: "Analyzing visual feed..." }]);

    try {
      const res = await fetch("/api/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: base64,
          provider: settings.visionProvider,
          key: settings.visionKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Vision error");
      const description = data.description as string;
      const prompt = `Visual analysis result: "${description}". Briefly explain what is in the image and anything useful the user should know.`;
      await callLLM(prompt);
    } catch (e: any) {
      setMessages((prev) => [...prev, { role: "assistant", content: `Vision error: ${e.message}` }]);
    }
  }

  function handleSend() {
    const text = input.trim();
    if (!text) return;
    handleUserText(text);
    setInput("");
  }

  function sensitivityLabel(s: Sensitivity) {
    switch (s) {
      case "low": return "LOW";
      case "medium": return "MEDIUM";
      case "high": return "HIGH";
    }
  }

  return (
    <div className="relative min-h-screen bg-[#05070a] text-cyan-200 font-mono overflow-hidden">
      {/* Background glow */}
      <div className="absolute inset-0 pointer-events-none"
           style={{
             background:
               "radial-gradient(1000px 500px at 50% -10%, rgba(8,145,178,0.12), transparent 60%), radial-gradient(800px 400px at 80% 110%, rgba(8,145,178,0.08), transparent 60%)",
           }}
      />

      {/* Top bar */}
      <header className="relative z-10 flex justify-between items-center px-6 py-3 border-b border-cyan-900/60 bg-black/40">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse shadow-[0_0_10px_rgba(34,211,238,0.8)]" />
          <h1 className="text-lg font-bold tracking-[0.2em] text-cyan-100">
            SHAKES
            <span className="text-cyan-700 text-xs ml-2">CORE</span>
          </h1>
        </div>
        <div className="flex gap-2">
          <button
            className="px-3 py-1.5 rounded border border-cyan-800 bg-cyan-950/40 hover:bg-cyan-900/60 transition text-xs"
            onClick={() => setShowSettings(true)}
          >
            SETTINGS
          </button>
          <button
            className="px-3 py-1.5 rounded border border-cyan-800 bg-cyan-950/40 hover:bg-cyan-900/60 transition text-xs"
            onClick={() => {
              if (settings.voiceMode === "off") {
                const next: Settings = { ...settings, voiceMode: "auto" };
                setSettings(next);
                saveSettings(next);
              } else {
                const next: Settings = { ...settings, voiceMode: "off" };
                setSettings(next);
                saveSettings(next);
              }
            }}
          >
            VOICE: {settings.voiceMode === "off" ? "OFF" : "AUTO"}
          </button>
        </div>
      </header>

      {/* Main layout */}
      <main className="relative z-10 grid grid-cols-12 gap-4 p-4 h-[calc(100vh-64px)]">
        {/* Left: Senses panel */}
        <aside className="col-span-3 flex flex-col gap-3">
          <div className="border border-cyan-900/70 rounded bg-black/50 p-3">
            <div className="text-[10px] uppercase tracking-widest text-cyan-600 mb-1">
              Senses
            </div>
            <div className="text-[10px] text-cyan-500 mb-1">
              Microphone Level
            </div>
            <div className="h-2 bg-cyan-950/60 rounded">
              <div
                className="h-full bg-cyan-400 rounded transition-all shadow-[0_0_8px_rgba(34,211,238,0.7)]"
                style={{ width: `${Math.max(0, Math.min(1, level) * 100)}%` }}
              />
            </div>
            <div className="mt-2 text-xs">
              Hearing: <span className="text-cyan-100">{voiceState.toUpperCase()}</span>
            </div>
            <div className="mt-1 text-xs">
              Sensitivity: <span className="text-cyan-100">{sensitivityLabel(settings.voiceSensitivity)}</span>
            </div>
          </div>

          <div className="border border-cyan-900/70 rounded bg-black/50 p-3 flex-1 overflow-hidden flex flex-col">
            <div className="text-[10px] uppercase tracking-widest text-cyan-600 mb-2">
              Facts / Log
            </div>
            <div className="flex-1 overflow-auto text-[11px] space-y-1 pr-1">
              {messages.slice(-60).map((m, i) => (
                <div key={i} className={m.role === "assistant" ? "text-cyan-100" : "text-cyan-300"}>
                  <span className="opacity-60">{m.role === "assistant" ? "SHAKES" : "YOU"}:</span> {m.content}
                </div>
              ))}
              {isProcessing && (
                <div className="text-cyan-500 italic">Processing...</div>
              )}
            </div>
          </div>
        </aside>

        {/* Center: HUD with camera */}
        <section className="col-span-6 flex flex-col">
          <div className="relative border border-cyan-900/70 rounded bg-black/50 flex-1 overflow-hidden">
            {/* Scanlines overlay */}
            <div className="absolute inset-0 pointer-events-none opacity-20"
                 style={{
                   backgroundImage:
                     "repeating-linear-gradient(0deg, rgba(8,145,178,0.12) 0px, rgba(8,145,178,0.12) 1px, transparent 1px, transparent 3px)",
                 }}
            />

            {cameraOn ? (
              <video ref={videoRef} className="w-full h-full object-cover opacity-80 mix-blend-screen" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-center">
                <div>
                  <div className="text-xs text-cyan-600 mb-1">NO VISUAL FEED</div>
                  <div className="text-[10px] text-cyan-700">ENABLE CAMERA TO BEGIN SCANNING</div>
                </div>
              </div>
            )}

            {/* Corner markers */}
            <div className="absolute top-3 left-3 w-8 h-8 border-l-2 border-t-2 border-cyan-600/70" />
            <div className="absolute top-3 right-3 w-8 h-8 border-r-2 border-t-2 border-cyan-600/70" />
            <div className="absolute bottom-3 left-3 w-8 h-8 border-l-2 border-b-2 border-cyan-600/70" />
            <div className="absolute bottom-3 right-3 w-8 h-8 border-r-2 border-b-2 border-cyan-600/70" />
          </div>

          {/* Controls */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              className="px-3 py-2 rounded border border-cyan-800 bg-cyan-950/40 hover:bg-cyan-900/60 transition text-xs"
              onClick={cameraOn ? stopCamera : startCamera}
            >
              {cameraOn ? "DISABLE CAMERA" : "ENABLE CAMERA"}
            </button>
            <button
              className="px-3 py-2 rounded border border-cyan-800 bg-cyan-950/40 hover:bg-cyan-900/60 transition text-xs disabled:opacity-50"
              onClick={describeFrame}
              disabled={!cameraOn}
            >
              LOOK AND DESCRIBE
            </button>
          </div>
        </section>

        {/* Right: Command input */}
        <aside className="col-span-3 flex flex-col">
          <div className="border border-cyan-900/70 rounded bg-black/50 p-3 flex-1 flex flex-col">
            <div className="text-[10px] uppercase tracking-widest text-cyan-600 mb-2">
              Command
            </div>
            <div className="flex-1 overflow-auto text-[11px] space-y-1 pr-1 mb-2">
              {messages.slice(-30).map((m, i) => (
                <div key={i} className={m.role === "assistant" ? "text-cyan-100" : "text-cyan-300"}>
                  <span className="opacity-60">{m.role === "assistant" ? "SHAKES" : "YOU"}:</span> {m.content}
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                className="flex-1 px-2 py-1.5 rounded border border-cyan-800 bg-black/60 text-cyan-100 placeholder-cyan-700 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-600"
                placeholder="Type or speak..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleSend(); }}
                disabled={isProcessing}
              />
              <button
                className="px-2.5 py-1.5 rounded border border-cyan-800 bg-cyan-950/40 hover:bg-cyan-900/60 transition text-xs disabled:opacity-50"
                onClick={handleSend}
                disabled={isProcessing}
              >
                SEND
              </button>
            </div>
            <button
              className="mt-2 px-3 py-1.5 rounded border border-cyan-800 bg-cyan-950/40 hover:bg-cyan-900/60 transition text-xs disabled:opacity-50"
              onClick={() => {
                if (settings.voiceMode === "off") return;
                if (isListening) stopListening(); else startListening();
              }}
              disabled={settings.voiceMode === "off" || isProcessing}
            >
              {isListening ? "STOP VOICE" : "START VOICE"}
            </button>
          </div>
        </aside>
      </main>

      {showSettings && (
        <SettingsDialog
          settings={settings}
          onClose={(newSettings) => {
            setSettings(newSettings);
            saveSettings(newSettings);
            setShowSettings(false);
          }}
        />
      )}
    </div>
  );
}
