"use client";

import { AlertCircle, Camera, Loader2, ShieldCheck } from "lucide-react";
import type { TrackerStatus } from "@/hooks/useMemeTracker";

interface CameraWindowProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  overlayCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  status: TrackerStatus;
  errorMessage: string | null;
  calibrationProgress: number;
  onStartCamera: () => void;
}

export function CameraWindow({
  videoRef,
  overlayCanvasRef,
  status,
  errorMessage,
  calibrationProgress,
  onStartCamera,
}: CameraWindowProps) {
  const isLive =
    status === "calibrating" || status === "tracking" || status === "paused";

  return (
    <section
      aria-label="Camera window"
      className="flex flex-col overflow-hidden rounded-xl border border-white/15 bg-[#12141a] shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
    >
      {/* Window Title Bar */}
      <div className="relative flex h-9 shrink-0 items-center justify-between border-b border-white/10 bg-[#1a1d25] px-3.5 select-none">
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]/90" />
          <span className="h-3 w-3 rounded-full bg-[#febc2e]/90" />
          <span className="h-3 w-3 rounded-full bg-[#28c840]/90" />
        </div>
        <span className="absolute left-1/2 -translate-x-1/2 text-xs font-semibold tracking-wide text-zinc-200">
          Camera
        </span>
        <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
          <span
            className={`h-2 w-2 rounded-full ${
              status === "tracking"
                ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                : status === "calibrating"
                ? "animate-pulse bg-amber-400"
                : status === "paused"
                ? "bg-amber-500"
                : "bg-zinc-600"
            }`}
          />
          <span className="hidden sm:inline uppercase">
            {status === "idle" ? "standby" : status.replace("_", " ")}
          </span>
        </div>
      </div>

      {/* Video Viewport */}
      <div className="relative aspect-[4/3] w-full flex-1 overflow-hidden bg-black">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full -scale-x-100 object-cover ${
            isLive ? "opacity-100" : "opacity-0"
          }`}
        />

        <canvas
          ref={overlayCanvasRef}
          className={`pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-cover ${
            isLive ? "opacity-100" : "opacity-0"
          }`}
        />

        {/* Calibration Bar */}
        {status === "calibrating" && (
          <div className="pointer-events-none absolute inset-x-4 bottom-4 z-20 rounded-lg border border-amber-400/35 bg-black/75 p-3 backdrop-blur-md">
            <div className="flex items-center justify-between text-xs font-medium text-amber-200">
              <span>Sit normally to calibrate neutral face...</span>
              <span className="font-mono">
                {Math.round(calibrationProgress * 100)}%
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-amber-400 transition-all duration-150"
                style={{ width: `${Math.round(calibrationProgress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Start / Loading / Error States */}
        {!isLive && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-gradient-to-b from-[#111319] to-[#0b0c10] p-6 text-center">
            {status === "loading_models" || status === "requesting_camera" ? (
              <>
                <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
                <p className="mt-4 text-sm font-medium text-zinc-100">
                  {status === "loading_models"
                    ? "Loading MediaPipe face & hand models..."
                    : "Waiting for camera permission..."}
                </p>
                <p className="mt-1 text-xs text-zinc-400">
                  First load downloads lightweight on-device AI weights.
                </p>
              </>
            ) : status === "error" ? (
              <>
                <AlertCircle className="h-9 w-9 text-rose-400" />
                <p className="mt-3 text-sm font-semibold text-rose-200">
                  Camera unavailable
                </p>
                <p className="mt-1 max-w-xs text-xs text-zinc-400">
                  {errorMessage}
                </p>
                <button
                  type="button"
                  onClick={onStartCamera}
                  className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                >
                  <Camera className="h-4 w-4" />
                  Try Again
                </button>
              </>
            ) : (
              <>
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-500/10 text-emerald-400">
                  <Camera className="h-7 w-7" />
                </div>
                <h2 className="mt-4 text-base font-semibold text-zinc-100">
                  Ready to track your reactions
                </h2>
                <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-400">
                  Make faces or throw hand gestures and watch the Meme window
                  react live.
                </p>
                <button
                  type="button"
                  onClick={onStartCamera}
                  className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-400 px-5 py-2.5 text-sm font-semibold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300"
                >
                  <Camera className="h-4 w-4" />
                  Enable Camera
                </button>
                <div className="mt-4 inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500/80" />
                  <span>100% local in your browser — no video uploaded</span>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
