import { MEME_BY_ID, pickMemeVariant } from "@/lib/memes/registry";
import type {
  BlendshapeMap,
  CalibrationBaseline,
  ClassifierMatch,
  HandFeatures,
  HeadPose,
  MemeId,
  VisionFrameInput,
} from "@/lib/memes/types";
import { computeNoseDropRatio, distance2D } from "./geometry";

export class BlendshapeSmoother {
  private readonly alpha: number;
  private state: BlendshapeMap = {};

  constructor(alpha = 0.55) {
    this.alpha = alpha;
  }

  reset(): void {
    this.state = {};
  }

  smooth(raw: BlendshapeMap): BlendshapeMap {
    const out: BlendshapeMap = {};
    for (const [key, value] of Object.entries(raw)) {
      const prev = this.state[key];
      const next =
        prev === undefined
          ? value
          : this.alpha * value + (1 - this.alpha) * prev;
      this.state[key] = next;
      out[key] = next;
    }
    return out;
  }
}

const EYE_BLENDSHAPE_KEYS = new Set([
  "eyeBlinkLeft",
  "eyeBlinkRight",
  "eyeSquintLeft",
  "eyeSquintRight",
  "eyeWideLeft",
  "eyeWideRight",
  "eyeLookUpLeft",
  "eyeLookUpRight",
  "eyeLookDownLeft",
  "eyeLookDownRight",
  "eyeLookInLeft",
  "eyeLookInRight",
  "eyeLookOutLeft",
  "eyeLookOutRight",
]);

export class CalibrationAccumulator {
  private readonly durationMs: number;
  private startTimeMs: number | null = null;
  private lastTimeMs = 0;
  private sampleCount = 0;
  private eyeSampleCount = 0;
  private readonly sums: Record<string, number> = {};
  private readonly eyeSums: Record<string, number> = {};
  private pitchSum = 0;
  private yawSum = 0;
  private poseCount = 0;
  private noseDropSum = 0;
  private noseDropCount = 0;

  constructor(durationMs = 3000) {
    this.durationMs = durationMs;
  }

  reset(): void {
    this.startTimeMs = null;
    this.lastTimeMs = 0;
    this.sampleCount = 0;
    this.eyeSampleCount = 0;
    this.pitchSum = 0;
    this.yawSum = 0;
    this.poseCount = 0;
    this.noseDropSum = 0;
    this.noseDropCount = 0;
    for (const key of Object.keys(this.sums)) {
      delete this.sums[key];
    }
    for (const key of Object.keys(this.eyeSums)) {
      delete this.eyeSums[key];
    }
  }

  addSample(
    blendshapes: BlendshapeMap,
    timestampMs: number,
    headPose?: HeadPose | null,
    noseDropRatio?: number
  ): CalibrationBaseline {
    if (this.startTimeMs === null) {
      this.startTimeMs = timestampMs;
    }
    this.lastTimeMs = timestampMs;

    const isBlinking =
      (blendshapes.eyeBlinkLeft ?? 0) > 0.35 ||
      (blendshapes.eyeBlinkRight ?? 0) > 0.35;

    this.sampleCount++;
    if (!isBlinking) {
      this.eyeSampleCount++;
    }
    for (const [key, value] of Object.entries(blendshapes)) {
      if (EYE_BLENDSHAPE_KEYS.has(key)) {
        if (!isBlinking) {
          this.eyeSums[key] = (this.eyeSums[key] ?? 0) + value;
        }
      } else {
        this.sums[key] = (this.sums[key] ?? 0) + value;
      }
    }

    if (headPose) {
      this.pitchSum += headPose.pitch;
      this.yawSum += headPose.yaw;
      this.poseCount++;
    }

    if (noseDropRatio !== undefined) {
      this.noseDropSum += noseDropRatio;
      this.noseDropCount++;
    }

    return this.getBaseline(timestampMs);
  }

  getBaseline(nowMs: number = this.lastTimeMs): CalibrationBaseline {
    const elapsed =
      this.startTimeMs !== null ? Math.max(0, nowMs - this.startTimeMs) : 0;
    const progress =
      this.sampleCount === 0
        ? 0
        : Math.min(1, elapsed / Math.max(1, this.durationMs));
    const isCalibrated = this.sampleCount >= 3 && progress >= 1;

    const averages: BlendshapeMap = {};
    if (this.sampleCount > 0) {
      for (const [key, sum] of Object.entries(this.sums)) {
        averages[key] = sum / this.sampleCount;
      }
      if (this.eyeSampleCount > 0) {
        for (const [key, sum] of Object.entries(this.eyeSums)) {
          averages[key] = sum / this.eyeSampleCount;
        }
      }
      if (this.poseCount > 0) {
        averages.__pitch = this.pitchSum / this.poseCount;
        averages.__yaw = this.yawSum / this.poseCount;
      }
      if (this.noseDropCount > 0) {
        averages.__noseDrop = this.noseDropSum / this.noseDropCount;
      }
    }

    return {
      sampleCount: this.sampleCount,
      isCalibrated,
      progress: isCalibrated ? 1 : progress,
      averages,
    };
  }
}

function delta(
  blendshapes: BlendshapeMap,
  baseline: CalibrationBaseline | null,
  key: string
): number {
  const raw = blendshapes[key] ?? 0;
  const base = baseline?.averages[key] ?? 0;
  return Math.max(0, raw - base);
}

function rawScore(blendshapes: BlendshapeMap, key: string): number {
  return blendshapes[key] ?? 0;
}

function isHandRaisedForCinema(
  hand: HandFeatures,
  chinY: number,
  faceHeight: number
): boolean {
  return (
    hand.extendedCount >= 3 &&
    hand.palmCenter.y < chinY + faceHeight * 0.15
  );
}

export function classifyVisionFrame(
  input: VisionFrameInput,
  baseline: CalibrationBaseline | null
): ClassifierMatch {
  const {
    blendshapes,
    faceLandmarks,
    faceBox,
    headPose,
    hands,
    tongueRednessRatio,
  } = input;
  const aspectRatio = input.aspectRatio ?? 1;
  const sensitivity = input.sensitivity ?? "balanced";
  const exprScale = sensitivity === "easy" ? 0.78 : 1;
  const proxScale = sensitivity === "easy" ? 1.15 : 1;

  const faceWidth = faceBox?.width ?? 0.24;
  const faceHeight = faceBox?.height ?? 0.32;
  const faceCenterX = faceBox?.centerX ?? 0.5;
  const refWidth = faceWidth * aspectRatio;
  const chinY = faceBox?.maxY ?? 0.62;

  const jawDelta = delta(blendshapes, baseline, "jawOpen");
  const smileAvg =
    (delta(blendshapes, baseline, "mouthSmileLeft") +
      delta(blendshapes, baseline, "mouthSmileRight")) *
    0.5;
  const eyeWideAvg =
    (delta(blendshapes, baseline, "eyeWideLeft") +
      delta(blendshapes, baseline, "eyeWideRight")) *
    0.5;
  const eyeLookUpAvg =
    (delta(blendshapes, baseline, "eyeLookUpLeft") +
      delta(blendshapes, baseline, "eyeLookUpRight")) *
    0.5;
  const browDownAvg =
    (delta(blendshapes, baseline, "browDownLeft") +
      delta(blendshapes, baseline, "browDownRight")) *
    0.5;
  const browInnerUpDelta = delta(blendshapes, baseline, "browInnerUp");
  const noseSneerAvg =
    (delta(blendshapes, baseline, "noseSneerLeft") +
      delta(blendshapes, baseline, "noseSneerRight")) *
    0.5;
  const mouthUpperUpAvg =
    (delta(blendshapes, baseline, "mouthUpperUpLeft") +
      delta(blendshapes, baseline, "mouthUpperUpRight")) *
    0.5;
  const mouthFrownAvg =
    (delta(blendshapes, baseline, "mouthFrownLeft") +
      delta(blendshapes, baseline, "mouthFrownRight")) *
    0.5;
  const mouthPressAvg =
    (delta(blendshapes, baseline, "mouthPressLeft") +
      delta(blendshapes, baseline, "mouthPressRight")) *
    0.5;
  const mouthPuckerDelta = delta(blendshapes, baseline, "mouthPucker");
  const cheekPuffDelta = delta(blendshapes, baseline, "cheekPuff");
  const eyeSquintAvg =
    (delta(blendshapes, baseline, "eyeSquintLeft") +
      delta(blendshapes, baseline, "eyeSquintRight")) *
    0.5;
  const blinkL = rawScore(blendshapes, "eyeBlinkLeft");
  const blinkR = rawScore(blendshapes, "eyeBlinkRight");
  const eyesClosed =
    blinkL > 0.42 * exprScale && blinkR > 0.42 * exprScale;
  const sideGazeMax = Math.max(
    delta(blendshapes, baseline, "eyeLookOutLeft"),
    delta(blendshapes, baseline, "eyeLookOutRight"),
    delta(blendshapes, baseline, "eyeLookInLeft"),
    delta(blendshapes, baseline, "eyeLookInRight")
  );
  const eyeLookDownAvg =
    (delta(blendshapes, baseline, "eyeLookDownLeft") +
      delta(blendshapes, baseline, "eyeLookDownRight")) *
    0.5;
  const pitchDelta =
    (headPose?.pitch ?? 0) - (baseline?.averages.__pitch ?? 0);
  const yawDelta = (headPose?.yaw ?? 0) - (baseline?.averages.__yaw ?? 0);
  const currentNoseDrop =
    input.noseDropRatio ?? computeNoseDropRatio(faceLandmarks, faceBox);
  const noseDropDelta =
    currentNoseDrop - (baseline?.averages.__noseDrop ?? currentNoseDrop);

  const fingersSummary =
    hands.length > 0 ? hands.map((h) => h.fingerBitmask).join(" ") : "-";

  const handInfoSummary =
    hands.length > 0
      ? hands
          .map((h, idx) => {
            const mlPart =
              h.mlGesture && h.mlGesture !== "None"
                ? ` · ML ${h.mlGesture} ${(h.mlScore ?? 0).toFixed(2)}`
                : "";
            return `H${idx + 1} ${h.shape} ${h.shapeScore.toFixed(2)}${mlPart} · thumbOut ${h.thumbOutRatio.toFixed(2)}`;
          })
          .join(" | ")
      : "-";

  const debugMetrics: Record<string, number | string> = {
    hands: hands.length,
    fingers: fingersSummary,
    handInfo: handInfoSummary,
    jaw: Number(jawDelta.toFixed(2)),
    smile: Number(smileAvg.toFixed(2)),
    eyeUp: Number(eyeLookUpAvg.toFixed(2)),
    eyeWide: Number(eyeWideAvg.toFixed(2)),
    sneer: Number(noseSneerAvg.toFixed(2)),
    pucker: Number(mouthPuckerDelta.toFixed(2)),
    squint: Number(eyeSquintAvg.toFixed(2)),
    tongue: Number(tongueRednessRatio.toFixed(2)),
    blink: `${blinkL.toFixed(2)}/${blinkR.toFixed(2)}`,
    noseDrop: Number(noseDropDelta.toFixed(3)),
    yaw: Number(yawDelta.toFixed(1)),
    pitch: Number(pitchDelta.toFixed(1)),
  };

  const candidates: Array<{ memeId: MemeId; confidence: number; reason: string }> =
    [];
  const addCandidate = (memeId: MemeId, confidence: number, reason: string) => {
    if (!candidates.some((c) => c.memeId === memeId)) {
      candidates.push({ memeId, confidence, reason });
    }
  };

  const finalize = (): ClassifierMatch => {
    const winner = candidates[0] ?? {
      memeId: "idle" as MemeId,
      confidence: 1,
      reason: "Neutral resting state",
    };
    const alternatives = candidates
      .slice(1)
      .map((c) => c.memeId)
      .filter((id) => id !== winner.memeId && id !== "idle");
    return {
      memeId: winner.memeId,
      confidence: winner.confidence,
      reason: winner.reason,
      debugMetrics,
      alternatives,
    };
  };

  // Tier 1: Two-hand poses
  if (hands.length >= 2) {
    const [h1, h2] = hands;
    const horizDistRatio =
      (Math.abs(h1.palmCenter.x - h2.palmCenter.x) * aspectRatio) / refWidth;
    const vertDistRatio =
      Math.abs(h1.palmCenter.y - h2.palmCenter.y) / refWidth;
    const palmDistRatio =
      distance2D(h1.palmCenter, h2.palmCenter, aspectRatio) / refWidth;
    const axisDot = Math.abs(
      h1.palmAxis.x * h2.palmAxis.x + h1.palmAxis.y * h2.palmAxis.y
    );

    if (h1.isAboveForehead && h2.isAboveForehead && horizDistRatio <= 1.45) {
      addCandidate("crown_flex", 0.9, "2 hands forming crown above head");
    }

    if (
      isHandRaisedForCinema(h1, chinY, faceHeight) &&
      isHandRaisedForCinema(h2, chinY, faceHeight) &&
      horizDistRatio > 1.05
    ) {
      addCandidate("both_hands_cinema", 0.96, "2 open hands raised wide");
    }

    const shadesMatch =
      ((h1.distToLeftEyeRatio < 0.95 * proxScale &&
        h2.distToRightEyeRatio < 0.95 * proxScale) ||
        (h2.distToLeftEyeRatio < 0.95 * proxScale &&
          h1.distToRightEyeRatio < 0.95 * proxScale)) &&
      horizDistRatio > 0.42 &&
      Math.max(h1.palmCenter.y, h2.palmCenter.y) < chinY + faceHeight * 0.25;
    if (shadesMatch) {
      addCandidate("both_hands_shades", 0.92, "2 hands near temples/eyes");
    }

    if (
      h1.extendedCount >= 3 &&
      h2.extendedCount >= 3 &&
      ((axisDot < 0.52 && palmDistRatio < 1.0 * proxScale) ||
        (horizDistRatio < 0.75 * proxScale &&
          vertDistRatio >= 0.35 &&
          palmDistRatio < 1.05 * proxScale))
    ) {
      addCandidate("timeout_cut", 0.88, "2 hands T-cut / perpendicular");
    }

    const isPrayingPose =
      Math.abs(h1.palmAxis.y) > 0.4 &&
      Math.abs(h2.palmAxis.y) > 0.4 &&
      h1.shape !== "middle" &&
      h2.shape !== "middle" &&
      h1.shape !== "peace" &&
      h2.shape !== "peace" &&
      h1.shape !== "shaka" &&
      h2.shape !== "shaka" &&
      h1.shape !== "thumbs_up" &&
      h2.shape !== "thumbs_up";

    if (
      isPrayingPose &&
      palmDistRatio < 0.85 * proxScale &&
      vertDistRatio < 0.45 * proxScale
    ) {
      if (smileAvg > 0.22 * exprScale) {
        addCandidate("clasped_knife_smile", 0.9, "Clasped hands + smile");
      } else {
        addCandidate("praying_hands", 0.88, "Clasped praying hands");
      }
    }

    if (
      h1.extendedCount >= 4 &&
      h2.extendedCount >= 4 &&
      Math.min(h1.palmCenter.y, h2.palmCenter.y) >= chinY + faceHeight * 0.15 &&
      horizDistRatio >= 0.65 &&
      palmDistRatio >= 0.75
    ) {
      addCandidate("broke_empty_wallet", 0.86, "2 open hands low / empty pockets");
    }
  }

  // Tier 2: Shape-first single-hand & face proximity rules
  for (const h of hands) {
    const isOverMouth =
      h.isAboveChin &&
      h.distToMouthRatio < 0.56 * proxScale &&
      Math.abs(h.palmCenter.x - faceCenterX) <= faceWidth * 0.48;
    const isNearEyesOrCheek =
      Math.min(
        h.distToLeftEyeRatio,
        h.distToRightEyeRatio,
        h.distToSideNeckRatio
      ) <
      1.05 * proxScale;
    const isLookingDown =
      noseDropDelta > 0.035 * exprScale ||
      eyeLookDownAvg > 0.15 * exprScale ||
      Math.abs(pitchDelta) > 8 * exprScale;
    const isNearSideNeck = h.distToSideNeckRatio < 0.9 * proxScale;

    switch (h.shape) {
      case "middle":
        addCandidate("middle_finger", 0.95, "Middle finger shape");
        break;
      case "shaka":
        addCandidate("shaka", 0.92, "Shaka shape");
        break;
      case "thumbs_up":
        addCandidate("thumbs_up", 0.91, "Thumbs up shape");
        break;
      case "peace":
        addCandidate("peace_sign", 0.9, "Peace / victory shape");
        break;
      case "ok":
        addCandidate("ok_ring_flex", 0.88, "OK ring shape");
        break;
      case "point":
        if (h.distToMouthRatio < 0.5 * proxScale) {
          addCandidate("finger_on_lips", 0.87, "Pointing finger at lips");
        } else {
          addCandidate("finger_gun_throw", 0.86, "Pointing toward camera");
        }
        break;
      case "gun":
        if (
          h.distToMouthRatio < 0.48 * proxScale &&
          h.distToMouthRatio < h.distToChinRatio
        ) {
          addCandidate("finger_on_lips", 0.87, "Index finger at lips");
        } else if (h.distToChinRatio < 0.58 * proxScale) {
          addCandidate("chin_pose", 0.86, "L-shape under chin");
        } else {
          addCandidate("finger_gun_throw", 0.87, "Finger gun shape");
        }
        break;
      case "fist":
        if (h.handSizeOverFaceWidth >= 0.85) {
          addCandidate("fist_punch", 0.92, "Close fist punched at lens");
        }
        if (eyesClosed && isNearEyesOrCheek) {
          addCandidate("eyes_closed_vibe", 0.86, "Eyes closed + hand near cheek");
        }
        if (isNearSideNeck && isLookingDown) {
          addCandidate("shy_neck_scratch", 0.84, "Hand near neck + looking down");
        }
        if (isOverMouth && h.handSizeOverFaceWidth < 0.85) {
          addCandidate("cover_mouth_giggle", 0.85, "Relaxed hand covering mouth");
        }
        if (
          !h.isAboveChin &&
          h.distToChinRatio < 0.52 * proxScale &&
          h.distToChinRatio < h.distToMouthRatio
        ) {
          addCandidate("chin_pose", 0.84, "Hand resting under chin");
        }
        if (!isOverMouth || h.handSizeOverFaceWidth >= 0.85) {
          addCandidate("fist_punch", 0.84, "Closed fist");
        }
        break;
      case "open":
        if (isOverMouth) {
          addCandidate("cover_mouth_giggle", 0.85, "Open hand covering mouth");
        } else {
          addCandidate("open_palm_stop", 0.82, "Open palm raised");
        }
        break;
      case "unknown":
        if (eyesClosed && isNearEyesOrCheek) {
          addCandidate("eyes_closed_vibe", 0.85, "Eyes closed + hand near cheek");
        }
        if (isNearSideNeck && isLookingDown) {
          addCandidate("shy_neck_scratch", 0.83, "Hand near neck + looking down");
        }
        if (isOverMouth) {
          addCandidate("cover_mouth_giggle", 0.82, "Hand covering mouth");
        }
        if (
          !h.isAboveChin &&
          h.distToChinRatio < 0.52 * proxScale &&
          h.distToChinRatio < h.distToMouthRatio
        ) {
          addCandidate("chin_pose", 0.82, "Hand under chin");
        }
        if (h.isPointingForward) {
          addCandidate("finger_gun_throw", 0.84, "Pointing forward at lens");
        }
        break;
    }
  }

  // Tier 3: Facial expressions & gaze
  if (
    (eyeLookUpAvg > 0.18 * exprScale && jawDelta > 0.16 * exprScale) ||
    eyeLookUpAvg > 0.28 * exprScale
  ) {
    addCandidate("eye_roll_gasp", 0.86, "Eyes rolled up + open jaw");
  }

  const tongueOutScore = rawScore(blendshapes, "tongueOut");
  if (
    jawDelta > 0.14 * exprScale &&
    (tongueOutScore > 0.25 * exprScale ||
      tongueRednessRatio > 0.12 * exprScale)
  ) {
    addCandidate("tongue_out", 0.84, "Mouth open + tongue detected");
  }

  if (
    jawDelta > 0.24 * exprScale &&
    (eyeWideAvg > 0.1 * exprScale ||
      browInnerUpDelta > 0.14 * exprScale ||
      jawDelta > 0.45 * exprScale)
  ) {
    addCandidate("shocked_pog", 0.86, "Wide eyes + shocked jaw");
  }

  if (
    (noseSneerAvg > 0.14 * exprScale &&
      (browDownAvg > 0.1 * exprScale || mouthUpperUpAvg > 0.15 * exprScale)) ||
    (browDownAvg > 0.26 * exprScale && mouthFrownAvg > 0.14 * exprScale)
  ) {
    addCandidate("disgust_wtf", 0.83, "Nose sneer + furrowed brow");
  }

  if (
    (mouthPuckerDelta > 0.26 * exprScale && jawDelta < 0.16) ||
    cheekPuffDelta > 0.18 * exprScale ||
    (mouthPressAvg > 0.28 * exprScale && jawDelta < 0.12)
  ) {
    addCandidate("puffed_cheeks", 0.82, "Pursed lips / puffed cheeks");
  }

  if (
    eyeSquintAvg > 0.24 * exprScale &&
    !eyesClosed &&
    jawDelta < 0.16 &&
    browDownAvg < 0.22
  ) {
    addCandidate("broke_empty_wallet", 0.82, "Squinted eyes (-_-)");
  }

  if (
    Math.max(blinkL, blinkR) > 0.45 * exprScale &&
    Math.min(blinkL, blinkR) < 0.32 &&
    Math.abs(blinkL - blinkR) > 0.28 * exprScale
  ) {
    addCandidate("wink_smirk", 0.82, "Asymmetric wink");
  }

  if (Math.abs(yawDelta) > 16 * exprScale || sideGazeMax > 0.28 * exprScale) {
    addCandidate("side_eye_look", 0.8, "Head turn / side-eye");
  }

  return finalize();
}

export interface StabilizedState {
  memeId: MemeId;
  selectedFile: string;
  changedAtMs: number;
}

const CANDIDATE_GRACE_MS = 75;

export class ActionStabilizer {
  private activeMemeId: MemeId = "idle";
  private activeFile: string = MEME_BY_ID.idle.files[0];
  private activeSinceMs = 0;
  private candidateMemeId: MemeId | null = null;
  private candidateSinceMs = 0;
  private candidateLastSeenMs = 0;

  reset(): StabilizedState {
    this.activeMemeId = "idle";
    this.activeFile = MEME_BY_ID.idle.files[0];
    this.activeSinceMs = 0;
    this.candidateMemeId = null;
    this.candidateSinceMs = 0;
    this.candidateLastSeenMs = 0;
    return this.getState();
  }

  getState(): StabilizedState {
    return {
      memeId: this.activeMemeId,
      selectedFile: this.activeFile,
      changedAtMs: this.activeSinceMs,
    };
  }

  update(rawMemeId: MemeId, timestampMs: number): StabilizedState {
    if (rawMemeId === this.activeMemeId) {
      if (
        this.candidateMemeId !== null &&
        timestampMs - this.candidateLastSeenMs <= CANDIDATE_GRACE_MS
      ) {
        return this.getState();
      }
      this.candidateMemeId = null;
      this.candidateSinceMs = 0;
      this.candidateLastSeenMs = 0;
      return this.getState();
    }

    const activeDef = MEME_BY_ID[this.activeMemeId];
    const elapsedSinceActive = timestampMs - this.activeSinceMs;

    if (this.candidateMemeId !== rawMemeId) {
      if (
        this.candidateMemeId !== null &&
        timestampMs - this.candidateLastSeenMs <= CANDIDATE_GRACE_MS
      ) {
        return this.getState();
      }
      this.candidateMemeId = rawMemeId;
      this.candidateSinceMs = timestampMs;
    }
    this.candidateLastSeenMs = timestampMs;

    const targetDef = MEME_BY_ID[rawMemeId];
    const requiredHoldMs =
      rawMemeId === "idle" ? 150 : Math.max(0, targetDef.holdMs);

    if (rawMemeId === "idle" && elapsedSinceActive < activeDef.cooldownMs) {
      return this.getState();
    }

    if (timestampMs - this.candidateSinceMs >= requiredHoldMs) {
      const prevFile = this.activeFile;
      this.activeMemeId = rawMemeId;
      this.activeFile = pickMemeVariant(rawMemeId, prevFile);
      this.activeSinceMs = timestampMs;
      this.candidateMemeId = null;
      this.candidateSinceMs = 0;
      this.candidateLastSeenMs = 0;
    }

    return this.getState();
  }
}
