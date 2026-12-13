"use client";

import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { useMemeTracker } from "@/hooks/useMemeTracker";
import { ALL_MEME_FILES, MEME_REGISTRY } from "@/lib/memes/registry";
import { CameraWindow } from "./CameraWindow";
import { MemeWindow } from "./MemeWindow";
import { PoseGuideDrawer } from "./PoseGuideDrawer";

const TRIGGER_COUNT = MEME_REGISTRY.filter((m) => m.id !== "idle").length;

export function MemeCamWorkspace() {
  const [showPoseGuide, setShowPoseGuide] = useState(false);

  const {
    videoRef,
    overlayCanvasRef,
    status,
    errorMessage,
    calibrationProgress,
    activeMemeId,
    activeFile,
    startSession,
  } = useMemeTracker();

  useEffect(() => {
    for (const src of ALL_MEME_FILES) {
      const img = new window.Image();
      img.src = src;
    }
  }, []);

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-center px-3 py-4 sm:px-6 sm:py-6">
      {/* Compact Studio Header */}
      <header className="mb-3 flex items-center justify-end px-1">
        <button
          type="button"
          onClick={() => setShowPoseGuide((v) => !v)}
          aria-expanded={showPoseGuide}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
            showPoseGuide
              ? "border-sky-400/40 bg-sky-400/15 text-sky-200"
              : "border-white/12 bg-white/5 text-zinc-200 hover:bg-white/10"
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          Pose Guide
          <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
            {TRIGGER_COUNT}
          </span>
        </button>
      </header>

      {/* Twin Desktop Windows: Camera (Left) + Meme (Right) */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 md:gap-4">
        <CameraWindow
          videoRef={videoRef}
          overlayCanvasRef={overlayCanvasRef}
          status={status}
          errorMessage={errorMessage}
          calibrationProgress={calibrationProgress}
          onStartCamera={startSession}
        />

        <MemeWindow activeMemeId={activeMemeId} activeFile={activeFile} />
      </div>

      {/* Collapsible Friend Cheat Sheet */}
      <PoseGuideDrawer
        open={showPoseGuide}
        activeMemeId={activeMemeId}
        onClose={() => setShowPoseGuide(false)}
      />
    </main>
  );
}
