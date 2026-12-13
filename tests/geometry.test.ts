import { describe, expect, it } from "vitest";
import type { FaceBox, Point3D } from "@/lib/memes/types";
import {
  computeFaceBox,
  computeNoseDropRatio,
  extractHandFeatures,
  extractHeadPose,
} from "@/lib/vision/geometry";

function makePoint(x: number, y: number, z = 0): Point3D {
  return { x, y, z };
}

export function makeMockFaceLandmarks(centerX = 0.5, centerY = 0.45): Point3D[] {
  const pts: Point3D[] = Array.from({ length: 478 }, () =>
    makePoint(centerX, centerY, 0)
  );
  // Bounding extremes
  pts[10] = makePoint(centerX, centerY - 0.16, 0); // forehead top
  pts[152] = makePoint(centerX, centerY + 0.16, 0); // chin bottom
  pts[234] = makePoint(centerX - 0.12, centerY, 0); // left face edge
  pts[454] = makePoint(centerX + 0.12, centerY, 0); // right face edge
  // Key facial anchors
  pts[4] = makePoint(centerX, centerY + 0.01, -0.05); // nose tip
  pts[13] = makePoint(centerX, centerY + 0.07, 0); // upper inner lip
  pts[14] = makePoint(centerX, centerY + 0.08, 0); // lower inner lip
  pts[61] = makePoint(centerX - 0.04, centerY + 0.075, 0); // mouth corner L
  pts[291] = makePoint(centerX + 0.04, centerY + 0.075, 0); // mouth corner R
  pts[33] = makePoint(centerX - 0.07, centerY - 0.04, 0); // outer eye L
  pts[263] = makePoint(centerX + 0.07, centerY - 0.04, 0); // outer eye R
  return pts;
}

type FingerPattern = {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
  pinchThumbIndex?: boolean;
};

export function makeMockHand(
  wrist: Point3D,
  pattern: FingerPattern,
  scale = 1
): Point3D[] {
  const pts: Point3D[] = Array.from({ length: 21 }, () => ({ ...wrist }));
  const s = scale;

  // Wrist = 0
  pts[0] = { ...wrist };

  // Palm knuckles (MCPs)
  pts[5] = makePoint(wrist.x - 0.03 * s, wrist.y - 0.09 * s); // index MCP
  pts[9] = makePoint(wrist.x - 0.005 * s, wrist.y - 0.095 * s); // middle MCP
  pts[13] = makePoint(wrist.x + 0.02 * s, wrist.y - 0.09 * s); // ring MCP
  pts[17] = makePoint(wrist.x + 0.045 * s, wrist.y - 0.08 * s); // pinky MCP

  // Thumb: 1 CMC, 2 MCP, 3 IP, 4 TIP
  pts[1] = makePoint(wrist.x - 0.025 * s, wrist.y - 0.025 * s);
  pts[2] = makePoint(wrist.x - 0.045 * s, wrist.y - 0.05 * s);
  if (pattern.pinchThumbIndex) {
    pts[3] = makePoint(wrist.x - 0.05 * s, wrist.y - 0.085 * s);
    pts[4] = makePoint(wrist.x - 0.036 * s, wrist.y - 0.115 * s);
  } else if (pattern.thumb) {
    pts[3] = makePoint(wrist.x - 0.075 * s, wrist.y - 0.065 * s);
    pts[4] = makePoint(wrist.x - 0.105 * s, wrist.y - 0.08 * s);
  } else {
    pts[3] = makePoint(wrist.x - 0.02 * s, wrist.y - 0.065 * s);
    pts[4] = makePoint(wrist.x + 0.005 * s, wrist.y - 0.07 * s);
  }

  const placeFinger = (
    mcpIdx: number,
    pipIdx: number,
    dipIdx: number,
    tipIdx: number,
    extended: boolean,
    pinchToThumb = false
  ) => {
    const mcp = pts[mcpIdx];
    if (pinchToThumb) {
      pts[pipIdx] = makePoint(mcp.x - 0.004 * s, mcp.y - 0.025 * s);
      pts[dipIdx] = makePoint(mcp.x - 0.005 * s, mcp.y - 0.032 * s);
      pts[tipIdx] = makePoint(wrist.x - 0.035 * s, wrist.y - 0.116 * s);
      return;
    }
    if (extended) {
      pts[pipIdx] = makePoint(mcp.x, mcp.y - 0.035 * s);
      pts[dipIdx] = makePoint(mcp.x, mcp.y - 0.062 * s);
      pts[tipIdx] = makePoint(mcp.x, mcp.y - 0.09 * s);
    } else {
      pts[pipIdx] = makePoint(mcp.x, mcp.y - 0.025 * s);
      pts[dipIdx] = makePoint(mcp.x, mcp.y + 0.002 * s);
      pts[tipIdx] = makePoint(mcp.x, mcp.y + 0.022 * s);
    }
  };

  placeFinger(5, 6, 7, 8, pattern.index, Boolean(pattern.pinchThumbIndex));
  placeFinger(9, 10, 11, 12, pattern.middle);
  placeFinger(13, 14, 15, 16, pattern.ring);
  placeFinger(17, 18, 19, 20, pattern.pinky);

  return pts;
}

describe("computeFaceBox", () => {
  it("computes bounding dimensions and center from face landmarks", () => {
    const face = makeMockFaceLandmarks(0.5, 0.45);
    const box = computeFaceBox(face);
    expect(box).not.toBeNull();
    expect(box!.width).toBeCloseTo(0.24, 3);
    expect(box!.height).toBeCloseTo(0.32, 3);
    expect(box!.centerX).toBeCloseTo(0.5, 3);
    expect(box!.centerY).toBeCloseTo(0.45, 3);
  });
});

describe("extractHeadPose", () => {
  it("returns zero degrees for an identity column-major 4x4 matrix", () => {
    const identity = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ];
    const pose = extractHeadPose(identity);
    expect(pose.pitch).toBeCloseTo(0, 3);
    expect(pose.yaw).toBeCloseTo(0, 3);
    expect(pose.roll).toBeCloseTo(0, 3);
  });

  it("extracts yaw and pitch accurately from column-major rotation matrices", () => {
    const yawRad = (30 * Math.PI) / 180;
    const yawMatrix = [
      Math.cos(yawRad), 0, -Math.sin(yawRad), 0,
      0, 1, 0, 0,
      Math.sin(yawRad), 0, Math.cos(yawRad), 0,
      0, 0, 0, 1,
    ];
    expect(extractHeadPose(yawMatrix).yaw).toBeCloseTo(30, 1);

    const pitchRad = (25 * Math.PI) / 180;
    const pitchMatrix = [
      1, 0, 0, 0,
      0, Math.cos(pitchRad), Math.sin(pitchRad), 0,
      0, -Math.sin(pitchRad), Math.cos(pitchRad), 0,
      0, 0, 0, 1,
    ];
    expect(extractHeadPose(pitchMatrix).pitch).toBeCloseTo(25, 1);
  });
});

describe("extractHandFeatures", () => {
  const face = makeMockFaceLandmarks(0.5, 0.45);
  const faceBox: FaceBox = computeFaceBox(face)!;

  it("detects open palm, middle finger, peace sign, shaka, finger gun, and OK ring", () => {
    const open = extractHandFeatures(
      makeMockHand(makePoint(0.25, 0.65), {
        thumb: true,
        index: true,
        middle: true,
        ring: true,
        pinky: true,
      }),
      face,
      faceBox,
      "Right"
    );
    expect(open.extendedCount).toBe(5);
    expect(open.thumbExtended).toBe(true);

    const middleOnly = extractHandFeatures(
      makeMockHand(makePoint(0.5, 0.7), {
        thumb: false,
        index: false,
        middle: true,
        ring: false,
        pinky: false,
      }),
      face,
      faceBox,
      "Right"
    );
    expect(middleOnly.middleExtended).toBe(true);
    expect(middleOnly.indexExtended).toBe(false);
    expect(middleOnly.ringExtended).toBe(false);
    expect(middleOnly.pinkyExtended).toBe(false);

    const peace = extractHandFeatures(
      makeMockHand(makePoint(0.5, 0.7), {
        thumb: false,
        index: true,
        middle: true,
        ring: false,
        pinky: false,
      }),
      face,
      faceBox,
      "Right"
    );
    expect(peace.indexExtended && peace.middleExtended).toBe(true);
    expect(peace.ringExtended || peace.pinkyExtended).toBe(false);

    const shaka = extractHandFeatures(
      makeMockHand(makePoint(0.5, 0.7), {
        thumb: true,
        index: false,
        middle: false,
        ring: false,
        pinky: true,
      }),
      face,
      faceBox,
      "Right"
    );
    expect(shaka.thumbExtended && shaka.pinkyExtended).toBe(true);
    expect(shaka.indexExtended || shaka.middleExtended || shaka.ringExtended).toBe(
      false
    );

    const fingerGun = extractHandFeatures(
      makeMockHand(makePoint(0.5, 0.7), {
        thumb: true,
        index: true,
        middle: false,
        ring: false,
        pinky: false,
      }),
      face,
      faceBox,
      "Right"
    );
    expect(fingerGun.thumbExtended && fingerGun.indexExtended).toBe(true);
    expect(
      fingerGun.middleExtended || fingerGun.ringExtended || fingerGun.pinkyExtended
    ).toBe(false);

    const okRing = extractHandFeatures(
      makeMockHand(makePoint(0.5, 0.7), {
        thumb: false,
        index: false,
        middle: true,
        ring: true,
        pinky: true,
        pinchThumbIndex: true,
      }),
      face,
      faceBox,
      "Right"
    );
    expect(okRing.thumbIndexPinchRatio).toBeLessThan(0.42);
    expect(okRing.middleExtended && okRing.ringExtended && okRing.pinkyExtended).toBe(
      true
    );
    expect(open.fingerBitmask).toBe("TIMRP");
    expect(middleOnly.fingerBitmask).toBe("--M--");
  });

  it("handles 16:9 horizontal finger gun and 3D camera-facing worldLandmarks", () => {
    // Horizontal finger gun in 16:9 normalized image coordinates (dx compressed by 9/16)
    const ar = 16 / 9;
    const wrist = makePoint(0.25, 0.72);
    const hPts: Point3D[] = Array.from({ length: 21 }, () => ({ ...wrist }));
    hPts[0] = wrist;
    hPts[5] = makePoint(wrist.x + 0.08 / ar, wrist.y - 0.025);
    hPts[9] = makePoint(wrist.x + 0.085 / ar, wrist.y);
    hPts[13] = makePoint(wrist.x + 0.08 / ar, wrist.y + 0.025);
    hPts[17] = makePoint(wrist.x + 0.07 / ar, wrist.y + 0.045);

    // Thumb pointing UP along Y
    hPts[1] = makePoint(wrist.x + 0.025 / ar, wrist.y - 0.025);
    hPts[2] = makePoint(wrist.x + 0.045 / ar, wrist.y - 0.045);
    hPts[3] = makePoint(wrist.x + 0.06 / ar, wrist.y - 0.08);
    hPts[4] = makePoint(wrist.x + 0.07 / ar, wrist.y - 0.11);

    // Index pointing HORIZONTALLY right along +X
    hPts[6] = makePoint(hPts[5].x + 0.035 / ar, hPts[5].y);
    hPts[7] = makePoint(hPts[5].x + 0.062 / ar, hPts[5].y);
    hPts[8] = makePoint(hPts[5].x + 0.09 / ar, hPts[5].y);

    // Middle, ring, pinky curled back toward palm
    for (const [mcp, pip, dip, tip] of [
      [9, 10, 11, 12],
      [13, 14, 15, 16],
      [17, 18, 19, 20],
    ]) {
      hPts[pip] = makePoint(hPts[mcp].x + 0.025 / ar, hPts[mcp].y);
      hPts[dip] = makePoint(hPts[mcp].x - 0.002 / ar, hPts[mcp].y + 0.01);
      hPts[tip] = makePoint(hPts[mcp].x - 0.02 / ar, hPts[mcp].y + 0.01);
    }

    const horizGun = extractHandFeatures(hPts, face, faceBox, "Right", {
      aspectRatio: ar,
    });
    expect(horizGun.thumbExtended).toBe(true);
    expect(horizGun.indexExtended).toBe(true);
    expect(horizGun.middleExtended).toBe(false);
    expect(horizGun.palmAxis.x).toBeGreaterThan(0.9);

    // Foreshortened camera-facing finger gun using 3D worldLandmarks (in meters)
    const img2D = makeMockHand(makePoint(0.5, 0.72), {
      thumb: true,
      index: false,
      middle: false,
      ring: false,
      pinky: false,
    });
    // Compress 2D index tip near index MCP to simulate pointing straight at lens
    img2D[6] = makePoint(img2D[5].x, img2D[5].y - 0.004);
    img2D[7] = makePoint(img2D[5].x, img2D[5].y - 0.006);
    img2D[8] = makePoint(img2D[5].x, img2D[5].y - 0.008);

    const world3D: Point3D[] = Array.from({ length: 21 }, () => makePoint(0, 0, 0));
    world3D[0] = makePoint(0, 0, 0);
    world3D[5] = makePoint(-0.02, -0.07, -0.01);
    world3D[9] = makePoint(0, -0.075, 0);
    world3D[13] = makePoint(0.02, -0.07, 0.005);
    world3D[17] = makePoint(0.04, -0.06, 0.01);
    world3D[1] = makePoint(-0.02, -0.02, -0.005);
    world3D[2] = makePoint(-0.04, -0.045, -0.008);
    world3D[3] = makePoint(-0.06, -0.07, -0.01);
    world3D[4] = makePoint(-0.08, -0.095, -0.012);
    // Index extended straight toward camera (-Z)
    world3D[6] = makePoint(-0.02, -0.072, -0.045);
    world3D[7] = makePoint(-0.02, -0.074, -0.072);
    world3D[8] = makePoint(-0.02, -0.075, -0.10);
    for (const [mcp, pip, dip, tip] of [
      [9, 10, 11, 12],
      [13, 14, 15, 16],
      [17, 18, 19, 20],
    ]) {
      world3D[pip] = makePoint(world3D[mcp].x, world3D[mcp].y - 0.02, 0.015);
      world3D[dip] = makePoint(world3D[mcp].x, world3D[mcp].y + 0.005, 0.028);
      world3D[tip] = makePoint(world3D[mcp].x, world3D[mcp].y + 0.022, 0.032);
    }

    const forwardGun = extractHandFeatures(img2D, face, faceBox, "Right", {
      aspectRatio: ar,
      worldLandmarks: world3D,
    });
    expect(forwardGun.indexExtended).toBe(true);
    expect(forwardGun.isPointingForward).toBe(true);
  });

  it("computeNoseDropRatio increases when head looks down", () => {
    const neutral = makeMockFaceLandmarks(0.5, 0.45);
    const tiltedDown = makeMockFaceLandmarks(0.5, 0.45);
    tiltedDown[4] = makePoint(0.5, 0.45 + 0.045, -0.05);

    const neutralRatio = computeNoseDropRatio(neutral, computeFaceBox(neutral));
    const downRatio = computeNoseDropRatio(tiltedDown, computeFaceBox(tiltedDown));
    expect(downRatio - neutralRatio).toBeGreaterThan(0.05);
  });
});
