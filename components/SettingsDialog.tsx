"use client";
import { useState } from "react";
import { Settings, VisionProvider, VoiceMode, Sensitivity, MotionAction } from "@/lib/settings";

export function SettingsDialog({
  settings,
  onClose,
}: {
  settings: Settings;
  onClose: (s: Settings) => void;
}) {
  const [voiceMode, setVoiceMode] = useState<VoiceMode>(settings.voiceMode);
  const [voiceSensitivity, setVoiceSensitivity] = useState<Sensitivity>(settings.voiceSensitivity);
  const [visionProvider, setVisionProvider] = useState<VisionProvider>(settings.visionProvider);
  const [visionKey, setVisionKey] = useState(settings.visionKey);
  const [motionAction, setMotionAction] = useState<MotionAction>(settings.motionAction);

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-lg p-4 w-full max-w-md">
        <h2 className="text-lg font-semibold mb-3">Shakes Settings</h2>

        <label className="block mb-3">
          <span className="text-sm text-slate-300">Voice mode</span>
          <select
            className="w-full mt-1 p-2 rounded bg-slate-800 border border-slate-700"
            value={voiceMode}
            onChange={(e) => setVoiceMode(e.target.value as VoiceMode)}
          >
            <option value="off">Off</option>
            <option value="manual">Manual (push-to-talk)</option>
            <option value="auto">Automatic voice detection</option>
          </select>
        </label>

        <label className="block mb-3">
          <span className="text-sm text-slate-300">Voice sensitivity</span>
          <select
            className="w-full mt-1 p-2 rounded bg-slate-800 border border-slate-700"
            value={voiceSensitivity}
            onChange={(e) => setVoiceSensitivity(e.target.value as Sensitivity)}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>

        <label className="block mb-3">
          <span className="text-sm text-slate-300">Vision provider</span>
          <select
            className="w-full mt-1 p-2 rounded bg-slate-800 border border-slate-700"
            value={visionProvider}
            onChange={(e) => setVisionProvider(e.target.value as VisionProvider)}
          >
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="gemini">Gemini</option>
          </select>
        </label>

        <label className="block mb-3">
          <span className="text-sm text-slate-300">Vision API key</span>
          <input
            className="w-full mt-1 p-2 rounded bg-slate-800 border border-slate-700"
            type="password"
            placeholder="Your API key"
            value={visionKey}
            onChange={(e) => setVisionKey(e.target.value)}
          />
        </label>

        <label className="block mb-4">
          <span className="text-sm text-slate-300">Motion action</span>
          <select
            className="w-full mt-1 p-2 rounded bg-slate-800 border border-slate-700"
            value={motionAction}
            onChange={(e) => setMotionAction(e.target.value as MotionAction)}
          >
            <option value="none">Nothing</option>
            <option value="openMic">Open microphone</option>
            <option value="describe">Describe what changed</option>
          </select>
        </label>

        <div className="flex justify-end gap-2">
          <button
            className="px-3 py-1 rounded bg-slate-800"
            onClick={() =>
              onClose({
                appName: "Shakes",
                voiceMode,
                voiceSensitivity,
                visionProvider,
                visionKey,
                motionAction,
              })
            }
          >
            Save
          </button>
          <button
            className="px-3 py-1 rounded bg-slate-800"
            onClick={() =>
              onClose({
                appName: "Shakes",
                voiceMode: settings.voiceMode,
                voiceSensitivity: settings.voiceSensitivity,
                visionProvider: settings.visionProvider,
                visionKey: settings.visionKey,
                motionAction: settings.motionAction,
              })
            }
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
