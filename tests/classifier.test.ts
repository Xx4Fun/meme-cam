import { describe, expect, it } from "vitest";
import type {
  BlendshapeMap,
  CalibrationBaseline,
  HandFeatures,
  HeadPose,
  MemeId,
  VisionFrameInput,
} from "@/lib/memes/types";
import {
  ActionStabilizer,
  BlendshapeSmoother,
  CalibrationAccumulator,
  classifyVisionFrame,
} from "@/lib/vision/classifier";
import { computeFaceBox, extractHandFeatures } from "@/lib/vision/geometry";
import { makeMockFaceLandmarks, makeMockHand } from "./geometry.test";

function makeFrame(overrides?: {
  blendshapes?: BlendshapeMap;
  hands?: HandFeatures[];
  headPose?: HeadPose | null;
  tongueRednessRatio?: number;
  noseDropRatio?: number;
  sensitivity?: "balanced" | "easy";
  timestampMs?: number;
}): VisionFrameInput {
  const faceLandmarks = makeMockFaceLandmarks(0.5, 0.45);
  const faceBox = computeFaceBox(faceLandmarks);
  return {
    blendshapes: overrides?.blendshapes ?? {},
    faceLandmarks,
    faceBox,
    headPose: overrides?.headPose ?? { pitch: 0, yaw: 0, roll: 0 },
    hands: overrides?.hands ?? [],
    tongueRednessRatio: overrides?.tongueRednessRatio ?? 0,
    noseDropRatio: overrides?.noseDropRatio,
    sensitivity: overrides?.sensitivity,
    timestampMs: overrides?.timestampMs ?? 5000,
  };
}

function handAt(
  x: number,
  y: number,
  pattern: Parameters<typeof makeMockHand>[1],
  scale = 1,
  handedness = "Right"
): HandFeatures {
  const face = makeMockFaceLandmarks(0.5, 0.45);
  const faceBox = computeFaceBox(face);
  return extractHandFeatures(
    makeMockHand({ x, y, z: 0 }, pattern, scale),
    face,
    faceBox,
    handedness
  );
}

const zeroBaseline: CalibrationBaseline = {
  sampleCount: 30,
  isCalibrated: true,
  progress: 1,
  averages: {
    jawOpen: 0.02,
    browDownLeft: 0.03,
    browDownRight: 0.03,
    browInnerUp: 0.04,
    eyeWideLeft: 0.02,
    eyeWideRight: 0.02,
    eyeLookUpLeft: 0.03,
    eyeLookUpRight: 0.03,
    eyeLookOutLeft: 0.02,
    eyeLookOutRight: 0.02,
    eyeLookInLeft: 0.02,
    eyeLookInRight: 0.02,
    eyeBlinkLeft: 0.04,
    eyeBlinkRight: 0.04,
    mouthSmileLeft: 0.03,
    mouthSmileRight: 0.03,
    mouthPucker: 0.02,
    mouthClose: 0.02,
    noseSneerLeft: 0.02,
    noseSneerRight: 0.02,
    cheekPuff: 0.01,
  },
};

describe("CalibrationAccumulator", () => {
  it("averages baseline blendshapes over 3000ms", () => {
    const acc = new CalibrationAccumulator(3000);
    expect(acc.getBaseline().isCalibrated).toBe(false);

    acc.addSample({ jawOpen: 0.1, eyeWideLeft: 0.05 }, 0);
    acc.addSample({ jawOpen: 0.2, eyeWideLeft: 0.15 }, 1500);
    expect(acc.getBaseline().isCalibrated).toBe(false);
    expect(acc.getBaseline().progress).toBeCloseTo(0.5, 1);

    acc.addSample({ jawOpen: 0.3, eyeWideLeft: 0.1 }, 3050);
    const done = acc.getBaseline();
    expect(done.isCalibrated).toBe(true);
    expect(done.progress).toBe(1);
    expect(done.averages.jawOpen).toBeCloseTo(0.2, 3);
    expect(done.averages.eyeWideLeft).toBeCloseTo(0.1, 3);
  });
});

describe("classifyVisionFrame", () => {
  it("returns idle when neutral with no hands", () => {
    const res = classifyVisionFrame(makeFrame(), zeroBaseline);
    expect(res.memeId).toBe("idle");
  });

  it("classifies all two-hand poses accurately", () => {
    // 1. Absolute Cinema: both hands raised high to the sides, palms open
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.25, 0.42, { thumb: true, index: true, middle: true, ring: true, pinky: true }, 1, "Left"),
            handAt(0.75, 0.42, { thumb: true, index: true, middle: true, ring: true, pinky: true }, 1, "Right"),
          ],
        }),
        zeroBaseline
      ).memeId
    ).toBe("both_hands_cinema");

    // 2. Both hands near eyes/temples -> shades
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.39, 0.49, { thumb: true, index: false, middle: false, ring: false, pinky: false }, 0.8, "Left"),
            handAt(0.61, 0.49, { thumb: true, index: false, middle: false, ring: false, pinky: false }, 0.8, "Right"),
          ],
        }),
        zeroBaseline
      ).memeId
    ).toBe("both_hands_shades");

    // 3. Crown flex: both hands above top of forehead
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.45, 0.25, { thumb: true, index: true, middle: false, ring: false, pinky: false }, 0.8, "Left"),
            handAt(0.55, 0.25, { thumb: true, index: true, middle: false, ring: false, pinky: false }, 0.8, "Right"),
          ],
        }),
        zeroBaseline
      ).memeId
    ).toBe("crown_flex");

    // 4. Praying hands vs clasped knife smile
    const prayingHands = [
      handAt(0.48, 0.72, { thumb: true, index: true, middle: true, ring: true, pinky: true }, 0.9, "Left"),
      handAt(0.52, 0.72, { thumb: true, index: true, middle: true, ring: true, pinky: true }, 0.9, "Right"),
    ];
    expect(
      classifyVisionFrame(makeFrame({ hands: prayingHands }), zeroBaseline).memeId
    ).toBe("praying_hands");
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: prayingHands,
          blendshapes: { mouthSmileLeft: 0.65, mouthSmileRight: 0.68 },
        }),
        zeroBaseline
      ).memeId
    ).toBe("clasped_knife_smile");

    // 5. Timeout / CUT CUT: crossed/perpendicular hands near chest
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.5, 0.65, { thumb: false, index: true, middle: true, ring: true, pinky: true }, 0.9, "Left"),
            handAt(0.5, 0.82, { thumb: false, index: true, middle: true, ring: true, pinky: true }, 0.9, "Right"),
          ],
        }),
        zeroBaseline
      ).memeId
    ).toBe("timeout_cut");
  });

  it("classifies all single-hand and hand-near-face gestures", () => {
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.24, 0.72, { thumb: false, index: false, middle: true, ring: false, pinky: false })],
        }),
        zeroBaseline
      ).memeId
    ).toBe("middle_finger");

    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.24, 0.72, { thumb: true, index: false, middle: false, ring: false, pinky: true })],
        }),
        zeroBaseline
      ).memeId
    ).toBe("shaka");

    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.24, 0.72, { thumb: false, index: true, middle: true, ring: false, pinky: false })],
        }),
        zeroBaseline
      ).memeId
    ).toBe("peace_sign");

    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.24, 0.72, { thumb: false, index: false, middle: true, ring: true, pinky: true, pinchThumbIndex: true })],
        }),
        zeroBaseline
      ).memeId
    ).toBe("ok_ring_flex");

    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.24, 0.72, { thumb: true, index: true, middle: false, ring: false, pinky: false })],
        }),
        zeroBaseline
      ).memeId
    ).toBe("finger_gun_throw");

    // Finger on lips (1 index finger right at mouth y~0.525 -> wrist at y~0.705)
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.5, 0.70, { thumb: false, index: true, middle: false, ring: false, pinky: false })],
        }),
        zeroBaseline
      ).memeId
    ).toBe("finger_on_lips");

    // Cover mouth giggling (open/curved hand over mouth + smile)
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.5, 0.65, { thumb: true, index: true, middle: true, ring: true, pinky: true })],
          blendshapes: { mouthSmileLeft: 0.45, mouthSmileRight: 0.45 },
        }),
        zeroBaseline
      ).memeId
    ).toBe("cover_mouth_giggle");

    // Chin pose (hand right near chin y~0.61 -> wrist y~0.72, index/thumb near chin)
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.5, 0.79, { thumb: true, index: true, middle: false, ring: false, pinky: false })],
        }),
        zeroBaseline
      ).memeId
    ).toBe("chin_pose");

    // Eyes closed vibing + hand near cheek/temple
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.36, 0.54, { thumb: false, index: false, middle: false, ring: false, pinky: false })],
          blendshapes: { eyeBlinkLeft: 0.78, eyeBlinkRight: 0.8 },
        }),
        zeroBaseline
      ).memeId
    ).toBe("eyes_closed_vibe");

    // Shy neck scratch (hand at side of neck/ear + head tilted down)
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.65, 0.62, { thumb: false, index: false, middle: false, ring: false, pinky: false })],
          headPose: { pitch: 18, yaw: 0, roll: 0 },
        }),
        zeroBaseline
      ).memeId
    ).toBe("shy_neck_scratch");

    // Open palm stop (open palm away from face)
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [handAt(0.24, 0.72, { thumb: true, index: true, middle: true, ring: true, pinky: true })],
        }),
        zeroBaseline
      ).memeId
    ).toBe("open_palm_stop");
  });

  it("classifies all facial expression triggers and respects priority", () => {
    const cases: Array<[string, Parameters<typeof makeFrame>[0], MemeId]> = [
      [
        "eye_roll_gasp",
        {
          blendshapes: {
            eyeLookUpLeft: 0.55,
            eyeLookUpRight: 0.58,
            jawOpen: 0.48,
          },
        },
        "eye_roll_gasp",
      ],
      [
        "tongue_out",
        {
          blendshapes: { jawOpen: 0.45 },
          tongueRednessRatio: 0.35,
        },
        "tongue_out",
      ],
      [
        "shocked_pog",
        {
          blendshapes: {
            jawOpen: 0.52,
            eyeWideLeft: 0.45,
            eyeWideRight: 0.48,
          },
        },
        "shocked_pog",
      ],
      [
        "disgust_wtf",
        {
          blendshapes: {
            noseSneerLeft: 0.48,
            noseSneerRight: 0.46,
            browDownLeft: 0.42,
            browDownRight: 0.4,
          },
        },
        "disgust_wtf",
      ],
      [
        "puffed_cheeks",
        {
          blendshapes: {
            mouthPucker: 0.56,
            cheekPuff: 0.32,
          },
        },
        "puffed_cheeks",
      ],
      [
        "wink_smirk",
        {
          blendshapes: {
            eyeBlinkLeft: 0.78,
            eyeBlinkRight: 0.08,
          },
        },
        "wink_smirk",
      ],
      [
        "side_eye_look",
        {
          headPose: { pitch: 0, yaw: 28, roll: 0 },
        },
        "side_eye_look",
      ],
    ];

    for (const [, frameArgs, expected] of cases) {
      expect(classifyVisionFrame(makeFrame(frameArgs), zeroBaseline).memeId).toBe(
        expected
      );
    }

    // Priority check: two hands cinema overrides shocked expression
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.25, 0.42, { thumb: true, index: true, middle: true, ring: true, pinky: true }),
            handAt(0.75, 0.42, { thumb: true, index: true, middle: true, ring: true, pinky: true }),
          ],
          blendshapes: { jawOpen: 0.6, eyeWideLeft: 0.6, eyeWideRight: 0.6 },
        }),
        zeroBaseline
      ).memeId
    ).toBe("both_hands_cinema");
  });
});

describe("ActionStabilizer", () => {
  it("suppresses brief spikes and stabilizes active meme variant until release", () => {
    const stabilizer = new ActionStabilizer();

    // First frame of peace sign at t=0 shouldn't switch immediately (holdMs = 100)
    const f1 = stabilizer.update("peace_sign", 0);
    expect(f1.memeId).toBe("idle");

    // Noise back to idle at t=40 resets candidate
    const f2 = stabilizer.update("idle", 40);
    expect(f2.memeId).toBe("idle");

    // Held peace_sign from t=100 through t=210 promotes to peace_sign
    stabilizer.update("peace_sign", 100);
    const f3 = stabilizer.update("peace_sign", 220);
    expect(f3.memeId).toBe("peace_sign");

    // Locked file shouldn't change while still active
    const firstFile = f3.selectedFile;
    const f4 = stabilizer.update("peace_sign", 300);
    expect(f4.selectedFile).toBe(firstFile);

    // Minimum cooldown prevents instantaneous drop at t=260, then releases after cooldown
    const f5 = stabilizer.update("idle", 260);
    expect(f5.memeId).toBe("peace_sign");

    const f6 = stabilizer.update("idle", 700);
    expect(f6.memeId).toBe("idle");
  });

  it("retains candidate hold across a single-frame dropout (<75ms)", () => {
    const stabilizer = new ActionStabilizer();
    stabilizer.update("peace_sign", 100);
    // Single frame blip at t=140
    stabilizer.update("idle", 140);
    // Recovers at t=160 and crosses holdMs (100ms from t=100) by t=210
    stabilizer.update("peace_sign", 160);
    const res = stabilizer.update("peace_sign", 210);
    expect(res.memeId).toBe("peace_sign");
  });
});

describe("Recognition Enhancements", () => {
  it("triggers open_palm_stop even when thumb is relaxed/tucked", () => {
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.24, 0.72, {
              thumb: false,
              index: true,
              middle: true,
              ring: true,
              pinky: true,
            }),
          ],
        }),
        zeroBaseline
      ).memeId
    ).toBe("open_palm_stop");
  });

  it("triggers cover_mouth_giggle even when hand blocks mouth smile landmarks", () => {
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.5, 0.65, {
              thumb: false,
              index: false,
              middle: false,
              ring: false,
              pinky: false,
            }),
          ],
          blendshapes: { mouthSmileLeft: 0, mouthSmileRight: 0 },
        }),
        zeroBaseline
      ).memeId
    ).toBe("cover_mouth_giggle");
  });

  it("triggers timeout_cut for perpendicular T-shape hands even at similar Y", () => {
    const face = makeMockFaceLandmarks(0.5, 0.45);
    const faceBox = computeFaceBox(face)!;
    const verticalHand = handAt(0.5, 0.78, {
      thumb: true,
      index: true,
      middle: true,
      ring: true,
      pinky: true,
    });
    const horizontalHand: HandFeatures = {
      ...handAt(0.56, 0.72, {
        thumb: true,
        index: true,
        middle: true,
        ring: true,
        pinky: true,
      }),
      palmAxis: { x: 1, y: 0, z: 0 },
    };

    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            { ...verticalHand, palmAxis: { x: 0, y: -1, z: 0 } },
            horizontalHand,
          ],
        }),
        zeroBaseline
      ).memeId
    ).toBe("timeout_cut");
    expect(faceBox.width).toBeGreaterThan(0);
  });

  it("triggers realistic MediaPipe blendshape ranges and noseDrop shy_neck_scratch", () => {
    const baseWithNoseDrop: CalibrationBaseline = {
      ...zeroBaseline,
      averages: { ...zeroBaseline.averages, __noseDrop: 0.15 },
    };

    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.65, 0.62, {
              thumb: false,
              index: false,
              middle: false,
              ring: false,
              pinky: false,
            }),
          ],
          headPose: { pitch: 0, yaw: 0, roll: 0 },
          noseDropRatio: 0.22,
        }),
        baseWithNoseDrop
      ).memeId
    ).toBe("shy_neck_scratch");

    expect(
      classifyVisionFrame(
        makeFrame({
          blendshapes: {
            eyeLookUpLeft: 0.22,
            eyeLookUpRight: 0.23,
            jawOpen: 0.2,
          },
        }),
        zeroBaseline
      ).memeId
    ).toBe("eye_roll_gasp");

    expect(
      classifyVisionFrame(
        makeFrame({
          blendshapes: { jawOpen: 0.19 },
          tongueRednessRatio: 0.16,
        }),
        zeroBaseline
      ).memeId
    ).toBe("tongue_out");

    expect(
      classifyVisionFrame(
        makeFrame({
          blendshapes: {
            jawOpen: 0.28,
            eyeWideLeft: 0.14,
            eyeWideRight: 0.14,
          },
        }),
        zeroBaseline
      ).memeId
    ).toBe("shocked_pog");

    expect(
      classifyVisionFrame(
        makeFrame({
          blendshapes: {
            noseSneerLeft: 0.18,
            noseSneerRight: 0.18,
            browDownLeft: 0.15,
            browDownRight: 0.15,
          },
        }),
        zeroBaseline
      ).memeId
    ).toBe("disgust_wtf");

    expect(
      classifyVisionFrame(
        makeFrame({
          blendshapes: { mouthPucker: 0.31, jawOpen: 0.04 },
        }),
        zeroBaseline
      ).memeId
    ).toBe("puffed_cheeks");

    expect(
      classifyVisionFrame(
        makeFrame({
          blendshapes: { eyeBlinkLeft: 0.54, eyeBlinkRight: 0.18 },
        }),
        zeroBaseline
      ).memeId
    ).toBe("wink_smirk");

    // Easy mode triggers subtle expressions that balanced ignores
    expect(
      classifyVisionFrame(
        makeFrame({
          blendshapes: { jawOpen: 0.24, eyeWideLeft: 0.11, eyeWideRight: 0.11 },
          sensitivity: "balanced",
        }),
        zeroBaseline
      ).memeId
    ).toBe("idle");

    expect(
      classifyVisionFrame(
        makeFrame({
          blendshapes: { jawOpen: 0.24, eyeWideLeft: 0.11, eyeWideRight: 0.11 },
          sensitivity: "easy",
        }),
        zeroBaseline
      ).memeId
    ).toBe("shocked_pog");
  });

  it("BlendshapeSmoother smooths transient frame spikes via EMA", () => {
    const smoother = new BlendshapeSmoother(0.5);
    const s1 = smoother.smooth({ jawOpen: 0.1 });
    expect(s1.jawOpen).toBeCloseTo(0.1, 3);
    const s2 = smoother.smooth({ jawOpen: 0.5 });
    expect(s2.jawOpen).toBeCloseTo(0.3, 3);
    smoother.reset();
    const s3 = smoother.smooth({ jawOpen: 0.2 });
    expect(s3.jawOpen).toBeCloseTo(0.2, 3);
  });

  it("triggers new cat memes: thumbs_up, fist_punch, and broke_empty_wallet", () => {
    const face = makeMockFaceLandmarks(0.5, 0.45);
    const faceBox = computeFaceBox(face);
    const thumbsUpPts = makeMockHand(
      { x: 0.24, y: 0.72, z: 0 },
      { thumb: false, index: false, middle: false, ring: false, pinky: false }
    );
    thumbsUpPts[1] = { x: 0.21, y: 0.685, z: 0 };
    thumbsUpPts[2] = { x: 0.185, y: 0.645, z: 0 };
    thumbsUpPts[3] = { x: 0.178, y: 0.59, z: 0 };
    thumbsUpPts[4] = { x: 0.175, y: 0.535, z: 0 };

    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [extractHandFeatures(thumbsUpPts, face, faceBox, "Right")],
        }),
        zeroBaseline
      ).memeId
    ).toBe("thumbs_up");

    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.24, 0.72, {
              thumb: false,
              index: false,
              middle: false,
              ring: false,
              pinky: false,
            }),
          ],
        }),
        zeroBaseline
      ).memeId
    ).toBe("fist_punch");

    // Two open hands held low at chest/wallet height -> broke_empty_wallet
    expect(
      classifyVisionFrame(
        makeFrame({
          hands: [
            handAt(0.30, 0.78, { thumb: true, index: true, middle: true, ring: true, pinky: true }),
            handAt(0.70, 0.78, { thumb: true, index: true, middle: true, ring: true, pinky: true }),
          ],
        }),
        zeroBaseline
      ).memeId
    ).toBe("broke_empty_wallet");

    // Double-eye squint (-_-) -> broke_empty_wallet
    expect(
      classifyVisionFrame(
        makeFrame({
          blendshapes: {
            eyeSquintLeft: 0.34,
            eyeSquintRight: 0.36,
          },
        }),
        zeroBaseline
      ).memeId
    ).toBe("broke_empty_wallet");
  });

  it("disambiguates Cat Punch fist from Rose, Shy Giggle, and Cat Approved", () => {
    // Big fist close to the camera directly in front of the face -> fist_punch (NOT finger_gun_throw or cover_mouth_giggle)
    const bigFist = handAt(
      0.5,
      0.66,
      { thumb: false, index: false, middle: false, ring: false, pinky: false },
      2.6
    );
    const bigFistRes = classifyVisionFrame(
      makeFrame({ hands: [bigFist] }),
      zeroBaseline
    );
    expect(bigFistRes.memeId).toBe("fist_punch");

    // Big open palm close to camera away from mouth -> open_palm_stop (NOT finger_gun_throw)
    const bigPalm = handAt(
      0.22,
      0.72,
      { thumb: true, index: true, middle: true, ring: true, pinky: true },
      2.6
    );
    expect(
      classifyVisionFrame(makeFrame({ hands: [bigPalm] }), zeroBaseline).memeId
    ).toBe("open_palm_stop");

    // Small relaxed fist over mouth -> cover_mouth_giggle (NOT fist_punch)
    const smallMouthFist = handAt(
      0.5,
      0.65,
      { thumb: false, index: false, middle: false, ring: false, pinky: false },
      1.0
    );
    expect(
      classifyVisionFrame(makeFrame({ hands: [smallMouthFist] }), zeroBaseline)
        .memeId
    ).toBe("cover_mouth_giggle");

    // ClassifierMatch exposes alternatives array
    expect(Array.isArray(bigFistRes.alternatives)).toBe(true);
  });

  it("prevents a nearby resting closed fist from stealing middle_finger as timeout_cut", () => {
    const middleHand = handAt(0.45, 0.7, {
      thumb: false,
      index: false,
      middle: true,
      ring: false,
      pinky: false,
    });
    const restingHorizontalFist: HandFeatures = {
      ...handAt(0.62, 0.78, {
        thumb: false,
        index: false,
        middle: false,
        ring: false,
        pinky: false,
      }),
      palmAxis: { x: 1, y: 0, z: 0 },
    };

    expect(
      classifyVisionFrame(
        makeFrame({ hands: [middleHand, restingHorizontalFist] }),
        zeroBaseline
      ).memeId
    ).toBe("middle_finger");
  });

  it("CalibrationAccumulator ignores blink frames so eye baselines do not skew", () => {
    const acc = new CalibrationAccumulator(3000);
    acc.addSample({ eyeSquintLeft: 0.02, eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05 }, 0);
    acc.addSample({ eyeSquintLeft: 0.55, eyeBlinkLeft: 0.85, eyeBlinkRight: 0.85 }, 1000);
    acc.addSample({ eyeSquintLeft: 0.04, eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05 }, 3050);

    const baseline = acc.getBaseline();
    expect(baseline.isCalibrated).toBe(true);
    expect(baseline.averages.eyeSquintLeft).toBeCloseTo(0.03, 2);
  });
});
