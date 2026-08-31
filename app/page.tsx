"use client";

import { useEffect, useRef, useState } from "react";
import { SensesPanel } from "@/components/SensesPanel";
import { CameraPanel } from "@/components/CameraPanel";
import { SettingsDialog } from "@/components/SettingsDialog";
import { loadSettings, saveSettings, Settings } from "@/lib/settings";
import { AudioLevelMonitor } from "@/lib/audioLevel";

type HearingState = "off" | "armed" | "hearing";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export default function Home() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [voiceState, setVoiceState] = useState<HearingState>("off");
  const [level, setLevel] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [messages, setMessages] = useState<{ role: string; text: string }[]>([]);
  const [input, setInput] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const recognitionRef = useRef<any>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(0);
  const audioMonitorRef = useRef<AudioLevelMonitor | null>(null);
  const chatRef = useRef<ChatMessage[]>([]);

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
      let interim = "";
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          finalText += res[0].transcript;
        } else {
          interim += res[0].transcript;
        }
      }
      if (finalText) {
        handleUserText(finalText);
      }
    };

    rec.onerror = () => {};

    return () => {
      try {
        rec.stop();
      } catch {}
    };
  }, []);

  useEffect(() => {
    if (settings.voiceMode === "off") {
      audioMonitorRef.current?.stop();
      audioMonitorRef.current = null;
      setLevel(0);
      return;
    }

    const monitor = new AudioLevelMonitor();
    audioMonitorRef.current = monitor;

    monitor.start((lvl) => {
      setLevel(lvl);
    });

    return () => {
      monitor.stop();
    };
  }, [settings.voiceMode]);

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

    return () => {
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    };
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
    try {
      recognitionRef.current.stop();
    } catch {}
    setIsListening(false);
    if (settings.voiceMode === "auto") {
      setVoiceState("armed");
    } else {
      setVoiceState("off");
    }
  }

  async function callLLM(userText: string) {
    const newChat: ChatMessage[] = [
      ...chatRef.current,
      { role: "user", content: userText },
    ];
    chatRef.current = newChat;

    setIsProcessing(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: newChat }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "LLM error");
      }

      const reply = data.reply as string;
      chatRef.current = [...newChat, { role: "assistant", content: reply }];

      setMessages((prev) => [
        ...prev,
        { role: "You", text: userText },
        { role: "Shakes", text: reply },
      ]);
    } catch (e: any) {
      setMessages((prev) => [
        ...prev,
        { role: "You", text: userText },
        { role: "Shakes", text: `Error: ${e.message}` },
      ]);
    } finally {
      setIsProcessing(false);
    }
  }

  function handleUserText(text: string) {
    if (isProcessing) return;
    callLLM(text);
  }

  async function describeFrame() {
    const video = document.querySelector("video") as HTMLVideoElement | null;
    const canvas = document.createElement("canvas");
    if (!video || video.videoWidth === 0) {
      alert("Start the camera first.");
      return;
    }
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
    const base64 = dataUrl.split(",")[1];

    setMessages((prev) => [...prev, { role: "Shakes", text: "Describing frame..." }]);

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
      if (!res.ok) {
        throw new Error(data.error || "Vision error");
      }

      const description = data.description as string;
      const prompt = `I just showed you an image. The vision model says: "${description}". Briefly explain what is in the image and anything useful the user should know.`;
      await callLLM(prompt);
    } catch (e: any) {
      setMessages((prev) => [
        ...prev,
        { role: "Shakes", text: `Vision error: ${e.message}` },
      ]);
    }
  }

  function handleSend() {
    const text = input.trim();
    if (!text) return;
    handleUserText(text);
    setInput("");
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <header className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">Shakes</h1>
        <div className="flex gap-2">
          <button
            className="px-3 py-1 rounded bg-slate-800"
            onClick={() => setShowSettings(true)}
          >
            Settings
          </button>
          <button
            className="px-3 py-1 rounded bg-slate-800"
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
            Voice: {settings.voiceMode === "off" ? "Off" : "On"}
          </button>
        </div>
      </header>

      <section className="mb-6">
        <SensesPanel level={level} state={voiceState} />
      </section>

      <section className="mb-6">
        <div className="border border-slate-700 rounded-md p-3 bg-slate-900 min-h-[120px] max-h-[300px] overflow-auto">
          {messages.length === 0 ? (
            <div className="text-slate-400">Ask Shakes something…</div>
          ) : (
            messages.map((m, i) => (
              <div key={i} className="mb-1">
                <strong>{m.role}: </strong>
                <span>{m.text}</span>
              </div>
            ))
          )}
          {isProcessing && (
            <div className="text-slate-400 italic">Shakes is thinking…</div>
          )}
        </div>
        <div className="mt-2 flex gap-2">
          <input
            className="flex-1 p-2 rounded bg-slate-800 border border-slate-700"
            placeholder="Type or speak to Shakes…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSend();
            }}
            disabled={isProcessing}
          />
          <button
            className="px-3 py-2 rounded bg-slate-800"
            onClick={handleSend}
            disabled={isProcessing}
          >
            Send
          </button>
          <button
            className="px-3 py-2 rounded bg-slate-800"
            onClick={() => {
              if (settings.voiceMode === "off") return;
              if (isListening) {
                stopListening();
              } else {
                startListening();
              }
            }}
            disabled={settings.voiceMode === "off" || isProcessing}
          >
            {isListening ? "Stop" : "Speak"}
          </button>
        </div>
      </section>

      <section className="mb-6">
        <CameraPanel onDescribe={describeFrame} motionAction={settings.motionAction} />
      </section>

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
