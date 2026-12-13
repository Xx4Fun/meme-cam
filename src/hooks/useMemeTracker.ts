"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  FaceLandmarker,
  GestureRecognizer,
  NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import { MEME_BY_ID } from "@/lib/memes/registry";
import type {
  BlendshapeMap,
  CalibrationBaseline,
  MemeId,
  Point3D,
} from "@/lib/memes/types";
import {
  ActionStabilizer,
  BlendshapeSmoother,
  CalibrationAccumulator,
  classifyVisionFrame,
} from "@/lib/vision/classifier";
import {
  computeFaceBox,
  computeNoseDropRatio,
  computeTongueRednessRatio,
  extractHandFeatures,
  extractHeadPose,
} from "@/lib/vision/geometry";
import { HandShapeTracker } from "@/lib/vision/handShape";

export type TrackerStatus =
  | "idle"
  | "loading_models"
  | "requesting_camera"
  | "calibrating"
  | "tracking"
  | "paused"
  | "error";

const FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const GESTURE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

function drawTrackingOverlay(
  canvas: HTMLCanvasElement,
  videoWidth: number,
  videoHeight: number,
  hands: NormalizedLandmark[][],
  faceBox: ReturnType<typeof computeFaceBox>
): void {
  if (canvas.width !== videoWidth || canvas.height !== videoHeight) {
    canvas.width = videoWidth;
    canvas.height = videoHeight;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, videoWidth, videoHeight);

  if (faceBox) {
    ctx.strokeStyle = "rgba(250, 204, 21, 0.55)";
    ctx.lineWidth = 2;
    ctx.strokeRect(
      faceBox.minX * videoWidth,
      faceBox.minY * videoHeight,
      faceBox.width * videoWidth,
      faceBox.height * videoHeight
    );
  }

  for (const hand of hands) {
    ctx.strokeStyle = "rgba(52, 211, 153, 0.85)";
    ctx.lineWidth = 2;
    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const a = hand[startIdx];
      const b = hand[endIdx];
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x * videoWidth, a.y * videoHeight);
      ctx.lineTo(b.x * videoWidth, b.y * videoHeight);
      ctx.stroke();
    }

    ctx.fillStyle = "#fde047";
    for (const pt of hand) {
      ctx.beginPath();
      ctx.arc(pt.x * videoWidth, pt.y * videoHeight, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function toPoint3D(lm: { x: number; y: number; z?: number }): Point3D {
  return { x: lm.x, y: lm.y, z: lm.z ?? 0 };
}

export interface UseMemeTrackerResult {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  overlayCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  status: TrackerStatus;
  errorMessage: string | null;
  calibrationProgress: number;
  activeMemeId: MemeId;
  activeFile: string;
  startSession: () => Promise<void>;
}

export function useMemeTracker(): UseMemeTrackerResult {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const faceLandmarkerRef = useRef<FaceLandmarker | null>(null);
  const gestureRecognizerRef = useRef<GestureRecognizer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const smootherRef = useRef(new BlendshapeSmoother(0.55));
  const shapeTrackerRef = useRef(new HandShapeTracker(3));
  const calibratorRef = useRef(new CalibrationAccumulator(3000));
  const baselineRef = useRef<CalibrationBaseline | null>(null);
  const stabilizerRef = useRef(new ActionStabilizer());

  const lastVideoTimestampRef = useRef(0);
  const lastCalibrationEmitRef = useRef(0);

  const [status, setStatus] = useState<TrackerStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [calibrationProgress, setCalibrationProgress] = useState(0);
  const [activeMemeId, setActiveMemeId] = useState<MemeId>("idle");
  const [activeFile, setActiveFile] = useState<string>(MEME_BY_ID.idle.files[0]);

  const stopSession = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStatus("idle");
  }, []);

  const ensureModels = useCallback(async () => {
    if (faceLandmarkerRef.current && gestureRecognizerRef.current) {
      return;
    }

    const visionModule = await import("@mediapipe/tasks-vision");
    const { FilesetResolver, FaceLandmarker, GestureRecognizer } = visionModule;
    const fileset = await FilesetResolver.forVisionTasks("/wasm");

    const createWithDelegate = async (targetDelegate: "GPU" | "CPU") => {
      const [face, gesture] = await Promise.all([
        FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: FACE_MODEL_URL,
            delegate: targetDelegate,
          },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
        }),
        GestureRecognizer.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: GESTURE_MODEL_URL,
            delegate: targetDelegate,
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.45,
          minHandPresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        }),
      ]);
      return { face, gesture };
    };

    try {
      const loaded = await createWithDelegate("GPU");
      faceLandmarkerRef.current = loaded.face;
      gestureRecognizerRef.current = loaded.gesture;
    } catch {
      const loaded = await createWithDelegate("CPU");
      faceLandmarkerRef.current = loaded.face;
      gestureRecognizerRef.current = loaded.gesture;
    }
  }, []);

  const runLoop = useCallback(() => {
    const tick = () => {
      const video = videoRef.current;
      const faceLandmarker = faceLandmarkerRef.current;
      const gestureRecognizer = gestureRecognizerRef.current;

      if (
        video &&
        faceLandmarker &&
        gestureRecognizer &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.videoHeight > 0
      ) {
        const now = performance.now();
        const ts =
          now > lastVideoTimestampRef.current
            ? now
            : lastVideoTimestampRef.current + 1;
        lastVideoTimestampRef.current = ts;

        const faceRes = faceLandmarker.detectForVideo(video, ts);
        const handRes = gestureRecognizer.recognizeForVideo(video, ts);

        const rawFace = faceRes.faceLandmarks?.[0] ?? [];
        const faceLandmarks = rawFace.map(toPoint3D);
        const faceBox = computeFaceBox(faceLandmarks);
        const aspectRatio = video.videoWidth / Math.max(1, video.videoHeight);

        const rawBlendshapes: BlendshapeMap = {};
        const categories = faceRes.faceBlendshapes?.[0]?.categories;
        if (categories) {
          for (const cat of categories) {
            rawBlendshapes[cat.categoryName] = cat.score;
          }
        }
        const blendshapes = smootherRef.current.smooth(rawBlendshapes);

        const matrix = faceRes.facialTransformationMatrixes?.[0]?.data;
        const headPose = matrix ? extractHeadPose(matrix) : null;
        const noseDropRatio = computeNoseDropRatio(faceLandmarks, faceBox);

        const rawHands = handRes.landmarks ?? [];
        if (rawHands.length === 0) {
          shapeTrackerRef.current.reset();
        }
        const extractedHands = rawHands
          .map((lmList, idx) => {
            const handedness =
              handRes.handedness?.[idx]?.[0]?.categoryName ?? "Unknown";
            const topGesture = handRes.gestures?.[idx]?.[0];
            return {
              rawIdx: idx,
              features: extractHandFeatures(
                lmList.map(toPoint3D),
                faceLandmarks,
                faceBox,
                handedness,
                {
                  aspectRatio,
                  worldLandmarks: handRes.worldLandmarks?.[idx]?.map(toPoint3D),
                  mlGesture: topGesture?.categoryName,
                  mlScore: topGesture?.score,
                }
              ),
            };
          })
          .sort((a, b) => a.features.palmCenter.x - b.features.palmCenter.x);

        const hands = extractedHands.map((entry, slotIdx) => ({
          ...entry.features,
          shape: shapeTrackerRef.current.vote(
            `slot-${slotIdx}`,
            entry.features.shape
          ),
        }));

        let tongueRednessRatio = 0;
        const jawBase = baselineRef.current?.averages.jawOpen ?? 0;
        const jawDelta = Math.max(0, (blendshapes.jawOpen ?? 0) - jawBase);
        if (jawDelta > 0.14 && faceLandmarks.length > 415) {
          if (!offscreenCanvasRef.current) {
            offscreenCanvasRef.current = document.createElement("canvas");
            offscreenCanvasRef.current.width = 160;
            offscreenCanvasRef.current.height = 120;
          }
          const offCtx = offscreenCanvasRef.current.getContext("2d", {
            willReadFrequently: true,
          });
          if (offCtx) {
            offCtx.drawImage(video, 0, 0, 160, 120);
            tongueRednessRatio = computeTongueRednessRatio(
              offCtx,
              160,
              120,
              faceLandmarks
            );
          }
        }

        const currentBaseline = baselineRef.current;
        if (!currentBaseline?.isCalibrated && faceLandmarks.length > 0) {
          const updated = calibratorRef.current.addSample(
            blendshapes,
            ts,
            headPose,
            noseDropRatio
          );
          baselineRef.current = updated;
          if (ts - lastCalibrationEmitRef.current > 80 || updated.isCalibrated) {
            lastCalibrationEmitRef.current = ts;
            setCalibrationProgress(updated.progress);
            if (updated.isCalibrated) {
              setStatus("tracking");
            }
          }
        }

        const match = classifyVisionFrame(
          {
            blendshapes,
            faceLandmarks,
            faceBox,
            headPose,
            hands,
            tongueRednessRatio,
            timestampMs: ts,
            aspectRatio,
            noseDropRatio,
            sensitivity: "balanced",
          },
          baselineRef.current
        );

        const nextMeme = baselineRef.current?.isCalibrated
          ? stabilizerRef.current.update(match.memeId, ts)
          : stabilizerRef.current.getState();

        setActiveMemeId((prev) =>
          prev === nextMeme.memeId ? prev : nextMeme.memeId
        );
        setActiveFile((prev) =>
          prev === nextMeme.selectedFile ? prev : nextMeme.selectedFile
        );

        if (overlayCanvasRef.current) {
          drawTrackingOverlay(
            overlayCanvasRef.current,
            video.videoWidth,
            video.videoHeight,
            rawHands,
            faceBox
          );
        }
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
    }
    rafIdRef.current = requestAnimationFrame(tick);
  }, []);

  const startSession = useCallback(async () => {
    try {
      setErrorMessage(null);
      setStatus("loading_models");
      await ensureModels();

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Webcam API is unavailable. Please open this page over HTTPS or localhost."
        );
      }

      setStatus("requesting_camera");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      smootherRef.current.reset();
      shapeTrackerRef.current.reset();
      calibratorRef.current.reset();
      baselineRef.current = null;
      const resetMeme = stabilizerRef.current.reset();
      setActiveMemeId(resetMeme.memeId);
      setActiveFile(resetMeme.selectedFile);
      setCalibrationProgress(0);
      setStatus("calibrating");
      runLoop();
    } catch (err) {
      stopSession();
      const message =
        err instanceof Error
          ? err.message
          : "Unable to initialize webcam or vision models.";
      setErrorMessage(message);
      setStatus("error");
    }
  }, [ensureModels, runLoop, stopSession]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
      }
      faceLandmarkerRef.current?.close();
      gestureRecognizerRef.current?.close();
    };
  }, []);

  return {
    videoRef,
    overlayCanvasRef,
    status,
    errorMessage,
    calibrationProgress,
    activeMemeId,
    activeFile,
    startSession,
  };
}
