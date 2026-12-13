import type { HandShape, Point3D } from "@/lib/memes/types";

const RAD_TO_DEG = 180 / Math.PI;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function dist3D(a: Point3D, b: Point3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function dist2DAspect(a: Point3D, b: Point3D, aspectRatio: number): number {
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y);
}

function sub3D(a: Point3D, b: Point3D): Point3D {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function normalize3D(v: Point3D): Point3D {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-6) return { x: 0, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function jointBendDeg(a: Point3D, b: Point3D, c: Point3D): number {
  const v1 = normalize3D(sub3D(b, a));
  const v2 = normalize3D(sub3D(c, b));
  const dot = clamp(v1.x * v2.x + v1.y * v2.y + v1.z * v2.z, -1, 1);
  return Math.acos(dot) * RAD_TO_DEG;
}

export function computeFingerCurls(
  pts3D: Point3D[]
): [number, number, number, number, number] {
  const thumbBend =
    jointBendDeg(pts3D[1], pts3D[2], pts3D[3]) +
    jointBendDeg(pts3D[2], pts3D[3], pts3D[4]);
  const thumbCurl = clamp((thumbBend - 20) / 120, 0, 1);

  // Measure pure finger-joint curl (MCP->PIP->DIP + PIP->DIP->TIP) to avoid
  // sideways finger-spread angle distortion at wrist->MCP.
  const fingerCurl = (mcp: number, pip: number, dip: number, tip: number) => {
    const bendSum =
      jointBendDeg(pts3D[mcp], pts3D[pip], pts3D[dip]) +
      jointBendDeg(pts3D[pip], pts3D[dip], pts3D[tip]);
    return clamp((bendSum - 20) / 145, 0, 1);
  };

  return [
    thumbCurl,
    fingerCurl(5, 6, 7, 8),
    fingerCurl(9, 10, 11, 12),
    fingerCurl(13, 14, 15, 16),
    fingerCurl(17, 18, 19, 20),
  ];
}

export interface ThumbPose {
  thumbOutRatio: number;
  thumbOverFingers: number;
  thumbIsHighest: boolean;
  thumbTucked: boolean;
}

export function computeThumbPose(
  landmarks: Point3D[],
  pts3D: Point3D[],
  aspectRatio = 1
): ThumbPose {
  const palmWidth3D = Math.max(0.015, dist3D(pts3D[5], pts3D[17]));
  const palmSize3D = Math.max(0.015, dist3D(pts3D[0], pts3D[9]));
  const palmSize2D = Math.max(
    0.02,
    dist2DAspect(landmarks[0], landmarks[9], aspectRatio)
  );

  const thumbOutRatio = dist3D(pts3D[4], pts3D[5]) / palmWidth3D;
  const thumbOverFingers =
    Math.min(dist3D(pts3D[4], pts3D[6]), dist3D(pts3D[4], pts3D[10])) /
    palmSize3D;

  const minKnuckleY = Math.min(
    landmarks[5].y,
    landmarks[9].y,
    landmarks[13].y,
    landmarks[17].y
  );
  const thumbDirY = landmarks[4].y - landmarks[2].y;
  const thumbDirX = (landmarks[4].x - landmarks[2].x) * aspectRatio;
  const thumbDirUp =
    thumbDirY < 0 && Math.abs(thumbDirY) >= Math.abs(thumbDirX) * 0.75;

  const thumbIsHighest =
    landmarks[4].y < minKnuckleY - 0.25 * palmSize2D && thumbDirUp;

  const thumbTucked = thumbOutRatio < 0.95 || thumbOverFingers < 0.55;

  return {
    thumbOutRatio,
    thumbOverFingers,
    thumbIsHighest,
    thumbTucked,
  };
}

const ML_TO_SHAPE: Partial<Record<string, HandShape>> = {
  Closed_Fist: "fist",
  Thumb_Up: "thumbs_up",
  Open_Palm: "open",
  Victory: "peace",
  Pointing_Up: "point",
};

const ML_COVERED_SHAPES = new Set<HandShape>([
  "fist",
  "thumbs_up",
  "open",
  "peace",
  "point",
]);

function straightScore(curl: number): number {
  return clamp(1 - curl / 0.52, 0, 1);
}

function curledScore(curl: number): number {
  return clamp((curl - 0.28) / 0.42, 0, 1);
}

export interface ClassifyHandShapeInput {
  landmarks: Point3D[];
  pts3D: Point3D[];
  aspectRatio?: number;
  mlGesture?: string;
  mlScore?: number;
}

export interface HandShapeResult {
  shape: HandShape;
  score: number;
  fingerCurls: [number, number, number, number, number];
  thumbPose: ThumbPose;
}

const CANDIDATE_SHAPES: readonly Exclude<HandShape, "unknown">[] = [
  "fist",
  "thumbs_up",
  "open",
  "peace",
  "middle",
  "point",
  "gun",
  "shaka",
  "ok",
];

export function classifyHandShape(
  input: ClassifyHandShapeInput
): HandShapeResult {
  const aspectRatio = input.aspectRatio ?? 1;
  const { landmarks, pts3D, mlGesture, mlScore } = input;
  const fingerCurls = computeFingerCurls(pts3D);
  const thumbPose = computeThumbPose(landmarks, pts3D, aspectRatio);
  const [c0, c1, c2, c3, c4] = fingerCurls;
  const avg4 = (c1 + c2 + c3 + c4) / 4;
  const min4 = Math.min(c1, c2, c3, c4);

  const palmSize3D = Math.max(0.015, dist3D(pts3D[0], pts3D[9]));
  const thumbIndexPinchRatio = dist3D(pts3D[4], pts3D[8]) / palmSize3D;

  const geom: Record<Exclude<HandShape, "unknown">, number> = {
    fist: 0,
    thumbs_up: 0,
    open: 0,
    peace: 0,
    middle: 0,
    point: 0,
    gun: 0,
    shaka: 0,
    ok: 0,
  };

  if (min4 >= 0.38 && thumbPose.thumbTucked && !thumbPose.thumbIsHighest) {
    geom.fist = 0.5 * curledScore(avg4) + 0.3 * curledScore(min4) + 0.2;
  }

  if (
    min4 >= 0.38 &&
    thumbPose.thumbOutRatio >= 0.85 &&
    thumbPose.thumbIsHighest
  ) {
    geom.thumbs_up =
      0.35 * curledScore(avg4) +
      0.2 * curledScore(min4) +
      0.25 * clamp((thumbPose.thumbOutRatio - 0.7) / 0.5, 0, 1) +
      0.2 * straightScore(c0);
  }

  geom.open =
    (straightScore(c1) +
      straightScore(c2) +
      straightScore(c3) +
      straightScore(c4)) /
    4;

  if (c1 < 0.5 && c2 < 0.45 && c2 < c3 - 0.14 && c1 < c3 - 0.1) {
    geom.peace =
      (straightScore(c1) +
        straightScore(c2) +
        curledScore(c3) +
        curledScore(c4)) /
      4;
  }

  if (c2 < 0.48 && c2 < c1 - 0.14 && c2 < c3 - 0.14) {
    geom.middle =
      (curledScore(c1) +
        straightScore(c2) +
        curledScore(c3) +
        curledScore(c4)) /
      4;
  }

  if (c1 < 0.48 && c1 < c2 - 0.14 && thumbPose.thumbTucked) {
    geom.point =
      (straightScore(c1) +
        curledScore(c2) +
        curledScore(c3) +
        curledScore(c4)) /
      4;
  }

  if (c1 < 0.48 && c1 < c2 - 0.14 && !thumbPose.thumbTucked) {
    geom.gun =
      (straightScore(c0) +
        straightScore(c1) +
        curledScore(c2) +
        curledScore(c3) +
        curledScore(c4)) /
      5;
  }

  if (c4 < 0.55 && c4 < c2 - 0.14 && !thumbPose.thumbTucked) {
    geom.shaka =
      (straightScore(c0) +
        curledScore(c1) +
        curledScore(c2) +
        curledScore(c3) +
        straightScore(c4)) /
      5;
  }

  if (thumbIndexPinchRatio < 0.5) {
    geom.ok =
      0.4 * clamp(1 - thumbIndexPinchRatio / 0.5, 0, 1) +
      0.2 * (straightScore(c2) + straightScore(c3) + straightScore(c4));
  }

  const rawMlMapped =
    mlGesture && mlGesture !== "None" ? ML_TO_SHAPE[mlGesture] : undefined;
  // Suppress false Pointing_Up ML boost when middle finger is clearly straighter than index
  const mlMapped =
    rawMlMapped === "point" && c2 < c1 - 0.14 ? undefined : rawMlMapped;
  const hasMl = mlMapped !== undefined && mlScore !== undefined && mlScore > 0;

  const fused: Array<{ shape: Exclude<HandShape, "unknown">; score: number }> =
    CANDIDATE_SHAPES.map((shape) => {
      let score = geom[shape];
      if (hasMl && ML_COVERED_SHAPES.has(shape)) {
        score =
          mlMapped === shape ? 0.6 * score + 0.4 * mlScore! : 0.6 * score;
      }
      return { shape, score };
    });

  fused.sort((a, b) => b.score - a.score);
  const best = fused[0];
  const second = fused[1];

  if (best.score >= 0.55 && best.score - second.score >= 0.12) {
    return {
      shape: best.shape,
      score: Number(best.score.toFixed(3)),
      fingerCurls,
      thumbPose,
    };
  }

  return {
    shape: "unknown",
    score: Number(best.score.toFixed(3)),
    fingerCurls,
    thumbPose,
  };
}

export class HandShapeTracker {
  private readonly windowSize: number;
  private readonly history = new Map<string, HandShape[]>();
  private readonly lastWinner = new Map<string, HandShape>();

  constructor(windowSize = 3) {
    this.windowSize = Math.max(1, windowSize);
  }

  reset(): void {
    this.history.clear();
    this.lastWinner.clear();
  }

  vote(handKey: string, shape: HandShape): HandShape {
    const buf = this.history.get(handKey) ?? [];
    buf.push(shape);
    if (buf.length > this.windowSize) {
      buf.shift();
    }
    this.history.set(handKey, buf);

    const counts = new Map<HandShape, number>();
    for (const s of buf) {
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }

    const unknownCount = counts.get("unknown") ?? 0;
    if (unknownCount > buf.length / 2) {
      this.lastWinner.set(handKey, "unknown");
      return "unknown";
    }

    let bestShape: HandShape = "unknown";
    let bestCount = -1;
    // Prefer higher count among concrete shapes; break ties via lastWinner then recency
    for (let i = buf.length - 1; i >= 0; i--) {
      const candidate = buf[i];
      if (candidate === "unknown") continue;
      const count = counts.get(candidate) ?? 0;
      if (count > bestCount) {
        bestCount = count;
        bestShape = candidate;
      }
    }

    const prev = this.lastWinner.get(handKey);
    if (
      prev &&
      prev !== "unknown" &&
      (counts.get(prev) ?? 0) === bestCount
    ) {
      bestShape = prev;
    }

    this.lastWinner.set(handKey, bestShape);
    return bestShape;
  }
}
