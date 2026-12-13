import { describe, expect, it } from "vitest";
import type { Point3D } from "@/lib/memes/types";
import {
  classifyHandShape,
  computeFingerCurls,
  computeThumbPose,
  HandShapeTracker,
} from "@/lib/vision/handShape";
import { makeMockHand } from "./geometry.test";

function pt(x: number, y: number, z = 0): Point3D {
  return { x, y, z };
}

function makeWrappedThumbFist(wrist = pt(0.25, 0.72), scale = 1): Point3D[] {
  const hand = makeMockHand(wrist, {
    thumb: false,
    index: false,
    middle: false,
    ring: false,
    pinky: false,
  }, scale);
  // Realistic fist: thumb wraps across index/middle PIPs (distance to indexMCP ~0.65 * palmWidth)
  hand[2] = pt(wrist.x - 0.045 * scale, wrist.y - 0.055 * scale);
  hand[3] = pt(wrist.x - 0.025 * scale, wrist.y - 0.088 * scale);
  hand[4] = pt(wrist.x + 0.005 * scale, wrist.y - 0.095 * scale);
  return hand;
}

function makeTrueThumbsUp(wrist = pt(0.25, 0.72), scale = 1): Point3D[] {
  const hand = makeMockHand(wrist, {
    thumb: false,
    index: false,
    middle: false,
    ring: false,
    pinky: false,
  }, scale);
  // Thumb pointing straight UP well above every knuckle
  hand[1] = pt(wrist.x - 0.03 * scale, wrist.y - 0.035 * scale);
  hand[2] = pt(wrist.x - 0.055 * scale, wrist.y - 0.075 * scale);
  hand[3] = pt(wrist.x - 0.062 * scale, wrist.y - 0.13 * scale);
  hand[4] = pt(wrist.x - 0.065 * scale, wrist.y - 0.185 * scale);
  return hand;
}

describe("handShape classification", () => {
  it("classifies a fist with thumb wrapped across fingers as fist, not thumbs_up", () => {
    const fist = makeWrappedThumbFist();
    const curls = computeFingerCurls(fist);
    const thumbPose = computeThumbPose(fist, fist, 1);

    expect(curls[1]).toBeGreaterThan(0.6);
    expect(thumbPose.thumbIsHighest).toBe(false);
    expect(thumbPose.thumbTucked).toBe(true);

    const result = classifyHandShape({
      landmarks: fist,
      pts3D: fist,
      aspectRatio: 1,
    });
    expect(result.shape).toBe("fist");
  });

  it("classifies a thumb pointing straight up above the fist as thumbs_up", () => {
    const thumbsUp = makeTrueThumbsUp();
    const thumbPose = computeThumbPose(thumbsUp, thumbsUp, 1);

    expect(thumbPose.thumbIsHighest).toBe(true);
    expect(thumbPose.thumbOutRatio).toBeGreaterThanOrEqual(1.0);

    const result = classifyHandShape({
      landmarks: thumbsUp,
      pts3D: thumbsUp,
      aspectRatio: 1,
    });
    expect(result.shape).toBe("thumbs_up");
  });

  it("distinguishes peace with a slightly bent index from middle finger", () => {
    const hand = makeMockHand(pt(0.5, 0.7), {
      thumb: false,
      index: true,
      middle: true,
      ring: false,
      pinky: false,
    });
    // Slightly bend index tip (~30 deg at PIP/DIP) — still peace, not middle finger
    hand[7] = pt(hand[6].x + 0.008, hand[6].y - 0.025);
    hand[8] = pt(hand[7].x + 0.012, hand[7].y - 0.024);

    const result = classifyHandShape({
      landmarks: hand,
      pts3D: hand,
      aspectRatio: 1,
    });
    expect(result.shape).toBe("peace");
  });

  it("fuses ML Closed_Fist label with borderline geometry and returns unknown on low margin", () => {
    const fist = makeWrappedThumbFist();
    const mlBoosted = classifyHandShape({
      landmarks: fist,
      pts3D: fist,
      aspectRatio: 1,
      mlGesture: "Closed_Fist",
      mlScore: 0.92,
    });
    expect(mlBoosted.shape).toBe("fist");
    expect(mlBoosted.score).toBeGreaterThan(0.75);

    // Strongly conflicting ML label (Thumb_Up) against a wrapped fist should drop confidence/margin to unknown
    const conflicting = classifyHandShape({
      landmarks: fist,
      pts3D: fist,
      aspectRatio: 1,
      mlGesture: "Thumb_Up",
      mlScore: 0.95,
    });
    expect(conflicting.shape).not.toBe("thumbs_up");
  });

  it("HandShapeTracker smooths a single thumbs_up blip inside fist frames via 5-frame majority vote", () => {
    const tracker = new HandShapeTracker(5);
    expect(tracker.vote("Right", "fist")).toBe("fist");
    expect(tracker.vote("Right", "fist")).toBe("fist");
    expect(tracker.vote("Right", "fist")).toBe("fist");
    // Single noisy thumbs_up frame should stay fist
    expect(tracker.vote("Right", "thumbs_up")).toBe("fist");
    expect(tracker.vote("Right", "fist")).toBe("fist");
    // Independent handedness bucket
    expect(tracker.vote("Left", "peace")).toBe("peace");
  });
});
