import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_MEME_FILES,
  MEME_BY_ID,
  MEME_REGISTRY,
  pickMemeVariant,
} from "@/lib/memes/registry";

describe("MEME_REGISTRY", () => {
  it("defines unique ids and strictly positive distinct priorities for non-idle actions", () => {
    const ids = new Set<string>();
    const priorities = new Set<number>();

    for (const def of MEME_REGISTRY) {
      expect(ids.has(def.id)).toBe(false);
      ids.add(def.id);
      expect(def.files.length).toBeGreaterThan(0);
      expect(def.title.trim().length).toBeGreaterThan(0);
      expect(def.triggerHint.trim().length).toBeGreaterThan(0);
      expect(MEME_BY_ID[def.id]).toBe(def);

      if (def.id !== "idle") {
        expect(def.priority).toBeGreaterThan(0);
        expect(priorities.has(def.priority)).toBe(false);
        priorities.add(def.priority);
      }
    }

    expect(MEME_BY_ID.idle).toBeDefined();
    expect(MEME_BY_ID.idle.priority).toBe(0);
  });

  it("maps every file in public/memes and has no broken references", () => {
    const memesDir = path.resolve(process.cwd(), "public/memes");
    const diskFiles = fs
      .readdirSync(memesDir)
      .filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f))
      .sort();

    const registryFiles = MEME_REGISTRY.flatMap((m) => m.files)
      .map((p) => p.replace(/^\/memes\//, ""))
      .sort();

    expect(diskFiles.length).toBe(29);
    expect(registryFiles).toEqual(diskFiles);
    expect(ALL_MEME_FILES.length).toBe(29);

    for (const filePath of ALL_MEME_FILES) {
      expect(filePath.startsWith("/memes/")).toBe(true);
      const abs = path.resolve(process.cwd(), "public", filePath.slice(1));
      expect(fs.existsSync(abs)).toBe(true);
    }
  });

  it("pickMemeVariant avoids repeating the previous file when multiple variants exist", () => {
    const thumbsUpCats = MEME_BY_ID.thumbs_up.files;
    expect(thumbsUpCats.length).toBe(2);

    for (let i = 0; i < 10; i++) {
      const next = pickMemeVariant("thumbs_up", thumbsUpCats[0]);
      expect(thumbsUpCats).toContain(next);
      expect(next).not.toBe(thumbsUpCats[0]);
    }

    expect(MEME_BY_ID.cover_mouth_giggle.files.length).toBe(1);
    expect(MEME_BY_ID.both_hands_shades.files.length).toBe(1);
    expect(MEME_BY_ID.middle_finger.files[0]).toContain("957152624_");

    expect(pickMemeVariant("idle", MEME_BY_ID.idle.files[0])).toBe(
      MEME_BY_ID.idle.files[0]
    );
  });
});
