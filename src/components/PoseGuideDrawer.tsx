"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { MEME_REGISTRY } from "@/lib/memes/registry";
import type { MemeCategory, MemeId } from "@/lib/memes/types";

interface PoseGuideDrawerProps {
  open: boolean;
  activeMemeId: MemeId;
  onClose: () => void;
}

const CATEGORY_TABS: Array<{ id: "all" | MemeCategory; label: string }> = [
  { id: "all", label: "All Triggers" },
  { id: "two-hand", label: "Two Hands" },
  { id: "hand-gesture", label: "Hand Gestures" },
  { id: "expression", label: "Faces & Gaze" },
];

export function PoseGuideDrawer({
  open,
  activeMemeId,
  onClose,
}: PoseGuideDrawerProps) {
  const [filter, setFilter] = useState<"all" | MemeCategory>("all");

  if (!open) {
    return null;
  }

  const items = MEME_REGISTRY.filter(
    (item) => item.id !== "idle" && (filter === "all" || item.category === filter)
  );

  return (
    <section
      aria-label="Pose and expression guide"
      className="mt-4 rounded-xl border border-white/12 bg-[#12141a]/95 p-4 shadow-2xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
            Pose & Expression Cheat Sheet
          </h2>
          <p className="text-xs text-zinc-400">
            Try any action below on camera — the matching card highlights live.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition ${
                filter === tab.id
                  ? "bg-emerald-400 text-zinc-950"
                  : "bg-white/5 text-zinc-300 hover:bg-white/10"
              }`}
            >
              {tab.label}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pose guide"
            className="ml-1 inline-flex cursor-pointer items-center justify-center rounded-md p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
        {items.map((item) => {
          const isActive = item.id === activeMemeId;
          return (
            <div
              key={item.id}
              className={`flex flex-col overflow-hidden rounded-lg border transition ${
                isActive
                  ? "border-emerald-400 bg-emerald-500/10 ring-1 ring-emerald-400"
                  : "border-white/10 bg-black/35"
              }`}
            >
              <div className="relative aspect-square w-full overflow-hidden bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.files[0]}
                  alt={item.title}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
                {item.files.length > 1 && (
                  <span className="absolute top-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">
                    {item.files.length}x
                  </span>
                )}
              </div>
              <div className="p-2">
                <div className="truncate text-xs font-semibold text-zinc-100">
                  {item.title}
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-zinc-400">
                  {item.triggerHint}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
