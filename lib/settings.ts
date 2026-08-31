// lib/settings.ts

export type VoiceMode = "off" | "manual" | "auto";
export type Sensitivity = "low" | "medium" | "high";
export type MotionAction = "none" | "openMic" | "describe";
export type VisionProvider = "openai" | "anthropic" | "gemini";

export interface Settings {
  appName: "Shakes";
  voiceMode: VoiceMode;
  voiceSensitivity: Sensitivity;
  visionProvider: VisionProvider;
  visionKey: string;
  motionAction: MotionAction;
}

const defaults: Settings = {
  appName: "Shakes",
  voiceMode: "off",
  voiceSensitivity: "medium",
  visionProvider: "gemini",
  visionKey: "",
  motionAction: "none",
};

export function loadSettings(): Settings {
  if (typeof window === "undefined") return defaults;
  const raw = localStorage.getItem("shakes_settings");
  if (!raw) return { ...defaults };
  try {
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(s: Settings) {
  if (typeof window === "undefined") return;
  localStorage.setItem("shakes_settings", JSON.stringify(s));
}
