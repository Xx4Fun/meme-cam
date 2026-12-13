export type MemeId =
  | "both_hands_cinema"
  | "both_hands_shades"
  | "timeout_cut"
  | "clasped_knife_smile"
  | "praying_hands"
  | "crown_flex"
  | "middle_finger"
  | "thumbs_up"
  | "shaka"
  | "peace_sign"
  | "ok_ring_flex"
  | "finger_gun_throw"
  | "chin_pose"
  | "finger_on_lips"
  | "cover_mouth_giggle"
  | "shy_neck_scratch"
  | "eyes_closed_vibe"
  | "open_palm_stop"
  | "fist_punch"
  | "eye_roll_gasp"
  | "tongue_out"
  | "shocked_pog"
  | "disgust_wtf"
  | "puffed_cheeks"
  | "broke_empty_wallet"
  | "wink_smirk"
  | "side_eye_look"
  | "idle";

export type MemeCategory = "two-hand" | "hand-gesture" | "expression" | "idle";

export type DetectionSensitivity = "balanced" | "easy";

export type HandShape =
  | "fist"
  | "thumbs_up"
  | "open"
  | "point"
  | "peace"
  | "middle"
  | "shaka"
  | "ok"
  | "gun"
  | "unknown";

export interface MemeDefinition {
  id: MemeId;
  title: string;
  triggerHint: string;
  category: MemeCategory;
  priority: number;
  files: readonly string[];
  holdMs: number;
  cooldownMs: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export type BlendshapeMap = Record<string, number>;

export interface FaceBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface HeadPose {
  pitch: number;
  yaw: number;
  roll: number;
}

export interface HandFeatures {
  handedness: string;
  wrist: Point3D;
  palmCenter: Point3D;
  thumbTip: Point3D;
  indexTip: Point3D;
  middleTip: Point3D;
  ringTip: Point3D;
  pinkyTip: Point3D;
  handSpan: number;
  thumbExtended: boolean;
  indexExtended: boolean;
  middleExtended: boolean;
  ringExtended: boolean;
  pinkyExtended: boolean;
  extendedCount: number;
  thumbIndexPinchRatio: number;
  handSizeOverFaceWidth: number;
  distToMouthRatio: number;
  distToChinRatio: number;
  distToNoseRatio: number;
  distToForeheadRatio: number;
  distToLeftEyeRatio: number;
  distToRightEyeRatio: number;
  distToSideNeckRatio: number;
  isAboveForehead: boolean;
  isAboveChin: boolean;
  palmAxis: Point3D;
  fingerBitmask: string;
  isPointingForward: boolean;
  fingerCurls: [number, number, number, number, number];
  thumbOutRatio: number;
  thumbIsHighest: boolean;
  mlGesture?: string;
  mlScore?: number;
  shape: HandShape;
  shapeScore: number;
}

export interface VisionFrameInput {
  blendshapes: BlendshapeMap;
  faceLandmarks: Point3D[];
  faceBox: FaceBox | null;
  headPose: HeadPose | null;
  hands: HandFeatures[];
  tongueRednessRatio: number;
  timestampMs: number;
  aspectRatio?: number;
  noseDropRatio?: number;
  sensitivity?: DetectionSensitivity;
}

export interface CalibrationBaseline {
  sampleCount: number;
  isCalibrated: boolean;
  progress: number;
  averages: BlendshapeMap;
}

export interface ClassifierMatch {
  memeId: MemeId;
  confidence: number;
  reason: string;
  debugMetrics: Record<string, number | string>;
  alternatives: MemeId[];
}
