"use client";

import { useEffect, useRef, useState } from "react";
import { MotionAction } from "@/lib/settings";

export function CameraPanel({
  onDescribe,
  motionAction,
}: {
  onDescribe: () => void;
  motionAction: MotionAction;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const lastFrameRef = useRef<ImageData | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    const loop = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || !streamRef.current) return;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);
      const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);

      if (lastFrameRef.current && motionAction !== "none") {
        const moved = detectMotion(lastFrameRef.current, frame);
        if (moved) {
          if (motionAction === "describe") {
            onDescribe();
          } else if (motionAction === "openMic") {
            console.log("Motion detected – would open mic");
          }
        }
      }
      lastFrameRef.current = frame;
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [active, motionAction, onDescribe]);

  async function start() {
    if (streamRef.current) return;
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
    }
    setActive(true);
  }

  function stop() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setActive(false);
    lastFrameRef.current = null;
  }

  return (
    <div className="border border-slate-700 rounded-md p-3 bg-slate-900">
      <h3 className="font-semibold mb-2">Shakes Camera</h3>
      <video ref={videoRef} className="w-full rounded bg-black" />
      <canvas ref={canvasRef} className="hidden" />
      <div className="mt-2 flex gap-2">
        <button
          className="px-3 py-1 rounded bg-slate-800"
          onClick={active ? stop : start}
        >
          {active ? "Stop Camera" : "Start Camera"}
        </button>
        <button
          className="px-3 py-1 rounded bg-slate-800"
          onClick={onDescribe}
        >
          Look and describe
        </button>
      </div>
    </div>
  );
}

function detectMotion(a: ImageData, b: ImageData): boolean {
  const step = 8;
  let diff = 0;
  let count = 0;
  for (let i = 0; i < a.data.length; i += 4 * step) {
    const dr = Math.abs(a.data[i] - b.data[i]);
    const dg = Math.abs(a.data[i + 1] - b.data[i + 1]);
    const db = Math.abs(a.data[i + 2] - b.data[i + 2]);
    const d = (dr + dg + db) / 3;
    if (d > 20) diff++;
    count++;
  }
  return count > 0 && diff / count > 0.05;
}
