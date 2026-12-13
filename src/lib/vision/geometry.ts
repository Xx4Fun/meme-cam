import type { FaceBox, HandFeatures, HeadPose, Point3D } from "@/lib/memes/types";
import { classifyHandShape } from "./handShape";

const INNER_LIP_POLYGON = [
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87,
  178, 88, 95,
] as const;

export function distance2D(a: Point3D, b: Point3D, aspectRatio = 1): number {
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y);
}

function distance3D(a: Point3D, b: Point3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function sub3D(a: Point3D, b: Point3D): Point3D {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function normalizeVec3(v: Point3D): Point3D {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-6) {
    return { x: 0, y: 0, z: 0 };
  }
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function computeFaceBox(faceLandmarks: Point3D[]): FaceBox | null {
  if (faceLandmarks.length === 0) {
    return null;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const pt of faceLandmarks) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const width = Math.max(0.01, maxX - minX);
  const height = Math.max(0.01, maxY - minY);

  return {
    minX,
    maxX,
    minY,
    maxY,
    width,
    height,
    centerX: (minX + maxX) * 0.5,
    centerY: (minY + maxY) * 0.5,
  };
}

export function extractHeadPose(matrixData: ArrayLike<number>): HeadPose {
  if (matrixData.length < 16) {
    return { pitch: 0, yaw: 0, roll: 0 };
  }

  const radToDeg = 180 / Math.PI;
  const yaw = Math.atan2(matrixData[8], matrixData[10]) * radToDeg;
  const pitch =
    Math.atan2(-matrixData[9], Math.hypot(matrixData[8], matrixData[10])) *
    radToDeg;
  const roll = Math.atan2(matrixData[1], matrixData[5]) * radToDeg;

  return { pitch, yaw, roll };
}

function getFaceAnchors(faceLandmarks: Point3D[], faceBox: FaceBox | null) {
  if (!faceBox) {
    return null;
  }

  const hasFullMesh = faceLandmarks.length > 263;
  const noseTip = hasFullMesh
    ? faceLandmarks[4]
    : { x: faceBox.centerX, y: faceBox.centerY, z: 0 };
  const mouthCenter = hasFullMesh
    ? {
        x: (faceLandmarks[13].x + faceLandmarks[14].x) * 0.5,
        y: (faceLandmarks[13].y + faceLandmarks[14].y) * 0.5,
        z: (faceLandmarks[13].z + faceLandmarks[14].z) * 0.5,
      }
    : {
        x: faceBox.centerX,
        y: faceBox.minY + faceBox.height * 0.72,
        z: 0,
      };
  const chin = hasFullMesh
    ? faceLandmarks[152]
    : { x: faceBox.centerX, y: faceBox.maxY, z: 0 };
  const forehead = hasFullMesh
    ? faceLandmarks[10]
    : { x: faceBox.centerX, y: faceBox.minY, z: 0 };

  const eyeA = hasFullMesh
    ? faceLandmarks[33]
    : {
        x: faceBox.minX + faceBox.width * 0.25,
        y: faceBox.minY + faceBox.height * 0.35,
        z: 0,
      };
  const eyeB = hasFullMesh
    ? faceLandmarks[263]
    : {
        x: faceBox.maxX - faceBox.width * 0.25,
        y: faceBox.minY + faceBox.height * 0.35,
        z: 0,
      };

  const leftEye = eyeA.x <= eyeB.x ? eyeA : eyeB;
  const rightEye = eyeA.x <= eyeB.x ? eyeB : eyeA;

  const sideNeckLeft = { x: faceBox.minX, y: (mouthCenter.y + chin.y) * 0.5, z: 0 };
  const sideNeckRight = { x: faceBox.maxX, y: (mouthCenter.y + chin.y) * 0.5, z: 0 };

  return {
    noseTip,
    mouthCenter,
    chin,
    forehead,
    leftEye,
    rightEye,
    sideNeckLeft,
    sideNeckRight,
  };
}

export function computeNoseDropRatio(
  faceLandmarks: Point3D[],
  faceBox: FaceBox | null
): number {
  const anchors = getFaceAnchors(faceLandmarks, faceBox);
  if (!anchors || !faceBox) {
    return 0;
  }
  const eyeMidY = (anchors.leftEye.y + anchors.rightEye.y) * 0.5;
  return (anchors.noseTip.y - eyeMidY) / faceBox.height;
}

export interface ExtractHandOptions {
  aspectRatio?: number;
  worldLandmarks?: Point3D[];
  mlGesture?: string;
  mlScore?: number;
}

export function extractHandFeatures(
  landmarks: Point3D[],
  faceLandmarks: Point3D[],
  faceBox: FaceBox | null,
  handedness = "Unknown",
  options?: ExtractHandOptions
): HandFeatures {
  const aspectRatio = options?.aspectRatio ?? 1;
  const pts3D =
    options?.worldLandmarks && options.worldLandmarks.length === 21
      ? options.worldLandmarks
      : landmarks.map((p) => ({
          x: p.x * aspectRatio,
          y: p.y,
          z: p.z * aspectRatio,
        }));

  const wrist = landmarks[0];
  const palmIndices: readonly number[] = [0, 5, 9, 13, 17];
  const palmCenter = {
    x:
      palmIndices.reduce<number>((sum, idx) => sum + landmarks[idx].x, 0) /
      palmIndices.length,
    y:
      palmIndices.reduce<number>((sum, idx) => sum + landmarks[idx].y, 0) /
      palmIndices.length,
    z:
      palmIndices.reduce<number>((sum, idx) => sum + landmarks[idx].z, 0) /
      palmIndices.length,
  };

  const palmSize = Math.max(0.03, distance2D(wrist, landmarks[9], aspectRatio));
  const palmWidth = Math.max(
    0.03,
    distance2D(landmarks[5], landmarks[17], aspectRatio)
  );
  const handSpan = Math.max(palmSize, palmWidth);

  const wrist3D = pts3D[0];
  const palmSize3D = Math.max(0.015, distance3D(wrist3D, pts3D[9]));

  const shapeRes = classifyHandShape({
    landmarks,
    pts3D,
    aspectRatio,
    mlGesture: options?.mlGesture,
    mlScore: options?.mlScore,
  });

  const { fingerCurls, thumbPose } = shapeRes;
  const thumbExtended = !thumbPose.thumbTucked && fingerCurls[0] < 0.45;
  const indexExtended = fingerCurls[1] < 0.4;
  const middleExtended = fingerCurls[2] < 0.4;
  const ringExtended = fingerCurls[3] < 0.4;
  const pinkyExtended = fingerCurls[4] < 0.4;

  const extendedCount = [
    thumbExtended,
    indexExtended,
    middleExtended,
    ringExtended,
    pinkyExtended,
  ].filter(Boolean).length;

  const fingerBitmask = [
    thumbExtended ? "T" : "-",
    indexExtended ? "I" : "-",
    middleExtended ? "M" : "-",
    ringExtended ? "R" : "-",
    pinkyExtended ? "P" : "-",
  ].join("");

  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];
  const middleTip = landmarks[12];
  const ringTip = landmarks[16];
  const pinkyTip = landmarks[20];
  const thumbIndexPinchRatio = distance3D(pts3D[4], pts3D[8]) / palmSize3D;

  const indexDir3D = normalizeVec3(sub3D(pts3D[8], pts3D[5]));
  const isPointingForward =
    indexExtended &&
    !middleExtended &&
    !ringExtended &&
    !pinkyExtended &&
    Math.abs(indexDir3D.z) > 0.55;

  const palmAxis = normalizeVec3({
    x: (landmarks[9].x - wrist.x) * aspectRatio,
    y: landmarks[9].y - wrist.y,
    z: 0,
  });

  const refWidth = (faceBox?.width ?? 0.25) * aspectRatio;
  const anchors = getFaceAnchors(faceLandmarks, faceBox);

  const minHandDist = (target: Point3D) =>
    Math.min(
      distance2D(palmCenter, target, aspectRatio),
      distance2D(indexTip, target, aspectRatio),
      distance2D(middleTip, target, aspectRatio),
      distance2D(thumbTip, target, aspectRatio)
    ) / refWidth;

  return {
    handedness,
    wrist,
    palmCenter,
    thumbTip,
    indexTip,
    middleTip,
    ringTip,
    pinkyTip,
    handSpan,
    thumbExtended,
    indexExtended,
    middleExtended,
    ringExtended,
    pinkyExtended,
    extendedCount,
    thumbIndexPinchRatio,
    handSizeOverFaceWidth: handSpan / refWidth,
    distToMouthRatio: anchors ? minHandDist(anchors.mouthCenter) : 99,
    distToChinRatio: anchors
      ? Math.min(
          distance2D(indexTip, anchors.chin, aspectRatio),
          distance2D(thumbTip, anchors.chin, aspectRatio),
          distance2D(palmCenter, anchors.chin, aspectRatio)
        ) / refWidth
      : 99,
    distToNoseRatio: anchors ? minHandDist(anchors.noseTip) : 99,
    distToForeheadRatio: anchors ? minHandDist(anchors.forehead) : 99,
    distToLeftEyeRatio: anchors ? minHandDist(anchors.leftEye) : 99,
    distToRightEyeRatio: anchors ? minHandDist(anchors.rightEye) : 99,
    distToSideNeckRatio: anchors
      ? Math.min(
          distance2D(palmCenter, anchors.sideNeckLeft, aspectRatio),
          distance2D(palmCenter, anchors.sideNeckRight, aspectRatio)
        ) / refWidth
      : 99,
    isAboveForehead: faceBox
      ? Math.min(palmCenter.y, middleTip.y, indexTip.y) <
        faceBox.minY + faceBox.height * 0.14
      : false,
    isAboveChin: anchors ? palmCenter.y < anchors.chin.y : false,
    palmAxis,
    fingerBitmask,
    isPointingForward,
    fingerCurls,
    thumbOutRatio: Number(thumbPose.thumbOutRatio.toFixed(2)),
    thumbIsHighest: thumbPose.thumbIsHighest,
    mlGesture: options?.mlGesture,
    mlScore: options?.mlScore,
    shape: shapeRes.shape,
    shapeScore: shapeRes.score,
  };
}

function pointInPolygon(
  x: number,
  y: number,
  poly: Array<{ x: number; y: number }>
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;

    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function computeTongueRednessRatio(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  faceLandmarks: Point3D[]
): number {
  if (faceLandmarks.length <= 415) {
    return 0;
  }

  const poly = INNER_LIP_POLYGON.map((idx) => ({
    x: faceLandmarks[idx].x * width,
    y: faceLandmarks[idx].y * height,
  }));

  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;

  for (const pt of poly) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const sx = Math.max(0, Math.floor(minX));
  const sy = Math.max(0, Math.floor(minY));
  const sw = Math.min(width - sx, Math.ceil(maxX - sx));
  const sh = Math.min(height - sy, Math.ceil(maxY - sy));

  if (sw < 4 || sh < 4) {
    return 0;
  }

  const imageData = ctx.getImageData(sx, sy, sw, sh).data;
  let totalInside = 0;
  let pinkPixels = 0;

  for (let py = 0; py < sh; py++) {
    for (let px = 0; px < sw; px++) {
      if (!pointInPolygon(sx + px, sy + py, poly)) {
        continue;
      }
      totalInside++;
      const offset = (py * sw + px) * 4;
      const r = imageData[offset];
      const g = imageData[offset + 1];
      const b = imageData[offset + 2];
      if (
        r > 65 &&
        r > g * 1.12 &&
        r > b * 1.08 &&
        r - (g + b) * 0.5 > 10
      ) {
        pinkPixels++;
      }
    }
  }

  return totalInside > 0 ? pinkPixels / totalInside : 0;
}
