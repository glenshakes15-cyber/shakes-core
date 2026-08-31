"use client";

import { useEffect, useRef, useState } from "react";
import { loadSettings, saveSettings, Settings } from "@/lib/settings";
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

  // SpeechRecognition init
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

  // Voice state & silence timeout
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

  return (
    <div className="relative min-h-screen bg-black text-cyan-300 font-mono overflow-hidden">
      {/* Background grid */}
      <div className="absolute inset-0 opacity-20 pointer-events-none"
           style={{
             backgroundImage:
               "linear-gradient(rgba(6,182,212,0.15) 1px, transparent 1px), linear-gradient(90deg, rgba(6,182,212,0.15) 1px, transparent 1px)",
             backgroundSize: "40px 40px",
           }}
      />

      {/* Top bar */}
      <header className="relative z-10 flex justify-between items-center p-4 border-b border-cyan-700 bg-black/60">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 rounded-full bg-cyan-400 animate-pulse" />
          <h1 className="text-xl font-bold tracking-widest text-cyan-200">SHAKES <span className="text-cyan-600 text-sm">CORE</span></h1>
        </div>
        <div className="flex gap-2">
          <button
            className="px-3 py-1 rounded border border-cyan-700 bg-cyan-900/40 hover:bg-cyan-800/60 transition"
            onClick={() => setShowSettings(true)}
          >
            SYSTEM
          </button>
          <button
            className="px-3 py-1 rounded border border-cyan-700 bg-cyan-900/40 hover:bg-cyan-800/60 transition"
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

      {/* Main HUD layout */}
      <main className="relative z-10 grid grid-cols-12 gap-4 p-4 h-[calc(100vh-64px)]">
        {/* Left: Senses + Status */}
        <aside className="col-span-3 flex flex-col gap-4">
          <div className="border border-cyan-700 rounded bg-black/60 p-3">
            <div className="text-xs text-cyan-500 mb-1">VOICE ACTIVITY</div>
            <div className="h-2 bg-cyan-900/40 rounded">
              <div
                className="h-full bg-cyan-400 rounded transition-all"
                style={{ width: `${Math.max(0, Math.min(1, level) * 100)}%` }}
              />
            </div>
            <div className="mt-2 text-sm">
              State: <span className="text-cyan-200">{voiceState.toUpperCase()}</span>
            </div>
          </div>

          <div className="border border-cyan-700 rounded bg-black/60 p-3 flex-1">
            <div className="text-xs text-cyan-500 mb-2">SYSTEM LOG</div>
            <div className="h-full overflow-auto text-xs space-y-1 pr-1">
              {messages.slice(-40).map((m, i) => (
                <div key={i} className={m.role === "assistant" ? "text-cyan-200" : "text-cyan-400"}>
                  <span className="opacity-60">{m.role === "assistant" ? "SHAKES" : "YOU"}:</span> {m.content}
                </div>
              ))}
              {isProcessing && (
                <div className="text-cyan-500 italic">Processing...</div>
              )}
            </div>
          </div>
        </aside>

        {/* Center: Core visual / camera */}
        <section className="col-span-6 flex flex-col">
          <div className="relative border border-cyan-700 rounded bg-black/60 flex-1 overflow-hidden">
            {/* Scanlines overlay */}
            <div className="absolute inset-0 pointer-events-none opacity-20"
                 style={{
                   backgroundImage:
                     "repeating-linear-gradient(0deg, rgba(6,182,212,0.15) 0px, rgba(6,182,212,0.15) 1px, transparent 1px, transparent 3px)",
                 }}
            />
            {cameraOn ? (
              <video ref={videoRef} className="w-full h-full object-cover opacity-80" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-cyan-600">
                NO VISUAL FEED
              </div>
            )}
            {/* Corner markers */}
            <div className="absolute top-2 left-2 w-6 h-6 border-l-2 border-t-2 border-cyan-500" />
            <div className="absolute top-2 right-2 w-6 h-6 border-r-2 border-t-2 border-cyan-500" />
            <div className="absolute bottom-2 left-2 w-6 h-6 border-l-2 border-b-2 border-cyan-500" />
            <div className="absolute bottom-2 right-2 w-6 h-6 border-r-2 border-b-2 border-cyan-500" />
          </div>

          {/* Control bar */}
          <div className="mt-3 flex gap-2">
            <button
              className="flex-1 px-3 py-2 rounded border border-cyan-700 bg-cyan-900/40 hover:bg-cyan-800/60 transition"
              onClick={cameraOn ? stopCamera : startCamera}
            >
              {cameraOn ? "DISABLE VISUAL" : "ENABLE VISUAL"}
            </button>
            <button
              className="flex-1 px-3 py-2 rounded border border-cyan-700 bg-cyan-900/40 hover:bg-cyan-800/60 transition"
              onClick={describeFrame}
              disabled={!cameraOn}
            >
              ANALYZE FRAME
            </button>
          </div>
        </section>

        {/* Right: Input */}
        <aside className="col-span-3 flex flex-col">
          <div className="border border-cyan-700 rounded bg-black/60 p-3 flex-1 flex flex-col">
            <div className="text-xs text-cyan-500 mb-2">COMMAND INPUT</div>
            <div className="flex-1 overflow-auto text-xs space-y-1 pr-1 mb-2">
              {messages.slice(-20).map((m, i) => (
                <div key={i} className={m.role === "assistant" ? "text-cyan-200" : "text-cyan-400"}>
                  <span className="opacity-60">{m.role === "assistant" ? "SHAKES" : "YOU"}:</span> {m.content}
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                className="flex-1 p-2 rounded border border-cyan-700 bg-black/60 text-cyan-200 placeholder-cyan-700 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                placeholder="Type command..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleSend(); }}
                disabled={isProcessing}
              />
              <button
                className="px-3 py-2 rounded border border-cyan-700 bg-cyan-900/40 hover:bg-cyan-800/60 transition disabled:opacity-50"
                onClick={handleSend}
                disabled={isProcessing}
              >
                SEND
              </button>
            </div>
            <button
              className="mt-2 px-3 py-2 rounded border border-cyan-700 bg-cyan-900/40 hover:bg-cyan-800/60 transition disabled:opacity-50"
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
