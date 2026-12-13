"use client";

import { useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { MEME_BY_ID } from "@/lib/memes/registry";
import type { MemeId } from "@/lib/memes/types";

interface MemeWindowProps {
  activeMemeId: MemeId;
  activeFile: string;
}

export function MemeWindow({ activeMemeId, activeFile }: MemeWindowProps) {
  const [fillMode, setFillMode] = useState(false);
  const meme = MEME_BY_ID[activeMemeId];

  return (
    <section
      aria-label="Meme window"
      className="flex flex-col overflow-hidden rounded-xl border border-white/15 bg-[#12141a] shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
    >
      {/* Window Title Bar */}
      <div className="relative flex h-9 shrink-0 items-center justify-between border-b border-white/10 bg-[#1a1d25] px-3.5 select-none">
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
          <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
          <span className="h-3 w-3 rounded-full bg-[#28c840]" />
        </div>
        <span className="absolute left-1/2 -translate-x-1/2 text-xs font-semibold tracking-wide text-zinc-200">
          Meme
        </span>
        <button
          type="button"
          onClick={() => setFillMode((v) => !v)}
          title={fillMode ? "Fit full meme" : "Fill window"}
          className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 transition hover:bg-white/10 hover:text-zinc-200"
        >
          {fillMode ? (
            <>
              <Minimize2 className="h-3 w-3" />
              <span className="hidden sm:inline">FIT</span>
            </>
          ) : (
            <>
              <Maximize2 className="h-3 w-3" />
              <span className="hidden sm:inline">FILL</span>
            </>
          )}
        </button>
      </div>

      {/* Meme Display Viewport */}
      <div className="relative aspect-[4/3] w-full flex-1 overflow-hidden bg-black">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={activeFile}
          src={activeFile}
          alt={meme.title}
          className={`h-full w-full animate-[meme-pop_140ms_ease-out] ${
            fillMode ? "object-cover" : "object-contain"
          }`}
        />

        {/* Matched Action Badge */}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
          <div className="rounded-lg border border-white/15 bg-black/70 px-3 py-1.5 backdrop-blur-md">
            <div className="text-xs font-semibold text-white">{meme.title}</div>
            <div className="text-[11px] text-zinc-300">{meme.triggerHint}</div>
          </div>
          <span className="rounded-md border border-white/10 bg-black/65 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-zinc-300 backdrop-blur-md">
            {meme.category}
          </span>
        </div>
      </div>
    </section>
  );
}
