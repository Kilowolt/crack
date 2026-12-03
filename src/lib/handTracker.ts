/**
 * Local 60 FPS MediaPipe Hands loader & 3D wireframe cuboid projection utilities.
 * Loads all WASM and TFLite model weights locally from /mediapipe/hands/ (zero external CDN calls).
 */

export interface HandLandmark {
  x: number;
  y: number;
  z: number;
}

export interface MediaPipeHandsResults {
  multiHandLandmarks?: HandLandmark[][];
  multiHandedness?: Array<{
    index: number;
    score: number;
    label: 'Left' | 'Right';
  }>;
}

interface MediaPipeHandsInstance {
  setOptions(options: {
    selfieMode?: boolean;
    maxNumHands?: number;
    modelComplexity?: 0 | 1;
    minDetectionConfidence?: number;
    minTrackingConfidence?: number;
  }): void;
  onResults(cb: (results: MediaPipeHandsResults) => void): void;
  send(input: { image: HTMLVideoElement | HTMLCanvasElement }): Promise<void>;
  close(): Promise<void>;
}

interface MediaPipeHandsConstructor {
  new (config?: { locateFile?: (file: string) => string }): MediaPipeHandsInstance;
}

declare global {
  interface Window {
    Hands?: MediaPipeHandsConstructor;
  }
}

let scriptLoadPromise: Promise<MediaPipeHandsConstructor> | null = null;

function loadLocalHandsScript(): Promise<MediaPipeHandsConstructor> {
  if (typeof window !== 'undefined' && window.Hands) {
    return Promise.resolve(window.Hands);
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/mediapipe/hands/hands.js';
    script.async = true;
    script.onload = () => {
      if (window.Hands) {
        resolve(window.Hands);
      } else {
        scriptLoadPromise = null;
        reject(new Error('Local hand tracking runtime loaded without exposing Hands constructor.'));
      }
    };
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error('Could not load local hand tracking assets from /mediapipe/hands/hands.js.'));
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

export async function createLocalHandTracker(
  onResults: (results: MediaPipeHandsResults) => void
): Promise<MediaPipeHandsInstance> {
  const HandsCtor = await loadLocalHandsScript();
  const hands = new HandsCtor({
    locateFile: (file: string) => `/mediapipe/hands/${file}`,
  });

  hands.setOptions({
    selfieMode: false,
    maxNumHands: 2,
    modelComplexity: 0, // Fast 2MB lite model for smooth 60 FPS real-time tracking
    minDetectionConfidence: 0.6,
    minTrackingConfidence: 0.55,
  });

  hands.onResults(onResults);
  return hands;
}

export interface TrackedHandBox {
  key: string;
  label: string;
  score: number;
  /** Normalized 0..1 coordinates in display space (already mirrored if selfie camera) */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Normalized depth estimate for 3D cuboid extrusion */
  depthRatio: number;
  /** Hand openness from 0.0 (closed fist) to 1.0 (fully open hand) */
  openness: number;
  /** Screen-space landmarks (normalized 0..1 in display space) */
  landmarks: HandLandmark[];
  lastSeenMs: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function dist2D(a: HandLandmark, b: HandLandmark, aspectRatio: number): number {
  const dx = (a.x - b.x) * aspectRatio;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Computes scale-invariant, rotation-invariant hand openness in [0, 1]:
 * 0.0 = closed fist, 1.0 = fully open hand.
 */
function computeHandOpenness(landmarks: HandLandmark[], aspectRatio: number): number {
  if (landmarks.length < 21) return 0.5;
  const wrist = landmarks[0];

  // Four main fingers: [MCP knuckle index, fingertip index]
  const fingers: Array<[number, number]> = [
    [5, 8],
    [9, 12],
    [13, 16],
    [17, 20],
  ];

  let ratioSum = 0;
  let palmScaleSum = 0;
  for (const [mcpIdx, tipIdx] of fingers) {
    const dMcp = Math.max(1e-4, dist2D(wrist, landmarks[mcpIdx], aspectRatio));
    const dTip = dist2D(wrist, landmarks[tipIdx], aspectRatio);
    ratioSum += dTip / dMcp;
    palmScaleSum += dMcp;
  }

  const avgFingerRatio = ratioSum / fingers.length;
  const palmScale = Math.max(1e-4, palmScaleSum / fingers.length);

  // Closed fist typically has avgFingerRatio ~ 0.90–1.10; open palm ~ 1.85–2.10
  const fingerOpenness = clamp01((avgFingerRatio - 1.08) / (1.88 - 1.08));

  // Thumb extension relative to pinky knuckle
  const thumbSpan = dist2D(landmarks[4], landmarks[17], aspectRatio) / palmScale;
  const thumbOpenness = clamp01((thumbSpan - 0.65) / (1.40 - 0.65));

  return clamp01(fingerOpenness * 0.82 + thumbOpenness * 0.18);
}

export const HAND_SKELETON_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export function extractHandBoxesFromResults(
  results: MediaPipeHandsResults,
  isMirrored: boolean,
  nowMs: number,
  aspectRatio = 16 / 9
): TrackedHandBox[] {
  const landmarksList = results.multiHandLandmarks ?? [];
  const handednessList = results.multiHandedness ?? [];
  const boxes: TrackedHandBox[] = [];

  for (let i = 0; i < landmarksList.length; i++) {
    const rawLandmarks = landmarksList[i];
    if (!rawLandmarks || rawLandmarks.length === 0) continue;

    const handInfo = handednessList[i];
    const rawLabel = handInfo?.label ?? (i === 0 ? 'Right' : 'Left');
    // In front selfie mode, MediaPipe's non-selfieMode handedness is flipped relative to viewer
    const displayLabel = isMirrored
      ? rawLabel === 'Left'
        ? 'Right Hand'
        : 'Left Hand'
      : `${rawLabel} Hand`;

    const displayLandmarks: HandLandmark[] = rawLandmarks.map((pt) => ({
      x: isMirrored ? 1 - pt.x : pt.x,
      y: pt.y,
      z: pt.z,
    }));

    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const pt of displayLandmarks) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }

    const spanX = Math.max(0.05, maxX - minX);
    const spanY = Math.max(0.05, maxY - minY);
    const padX = spanX * 0.14;
    const padY = spanY * 0.14;

    const zSpread = Math.min(0.35, Math.max(0.04, maxZ - minZ));
    const depthRatio = Math.min(0.28, Math.max(0.12, 0.14 + zSpread * 0.55));
    const openness = computeHandOpenness(displayLandmarks, aspectRatio);

    boxes.push({
      key: `${displayLabel}_${i}`,
      label: displayLabel,
      score: handInfo?.score ?? 0.9,
      minX: Math.max(0.005, minX - padX),
      minY: Math.max(0.005, minY - padY),
      maxX: Math.min(0.995, maxX + padX),
      maxY: Math.min(0.995, maxY + padY),
      depthRatio,
      openness,
      landmarks: displayLandmarks,
      lastSeenMs: nowMs,
    });
  }

  return boxes;
}

export function smoothHandBoxes(
  previous: Map<string, TrackedHandBox>,
  incoming: TrackedHandBox[],
  nowMs: number,
  alpha = 0.45
): TrackedHandBox[] {
  const nextKeys = new Set<string>();

  for (const box of incoming) {
    nextKeys.add(box.key);
    const prev = previous.get(box.key);
    if (!prev) {
      previous.set(box.key, box);
    } else {
      const lerp = (a: number, b: number) => a + (b - a) * alpha;
      previous.set(box.key, {
        ...box,
        minX: lerp(prev.minX, box.minX),
        minY: lerp(prev.minY, box.minY),
        maxX: lerp(prev.maxX, box.maxX),
        maxY: lerp(prev.maxY, box.maxY),
        depthRatio: lerp(prev.depthRatio, box.depthRatio),
        openness: prev.openness + (box.openness - prev.openness) * 0.35,
      });
    }
  }

  // Expire hands that haven't been seen for >180ms so boxes disappear cleanly
  for (const [key, item] of previous.entries()) {
    if (!nextKeys.has(key) && nowMs - item.lastSeenMs > 180) {
      previous.delete(key);
    }
  }

  return Array.from(previous.values());
}

/**
 * Renders 3D perspective wireframe cuboid bounding boxes (like autonomous-vision 3D boxes)
 * directly over an object-cover live camera canvas.
 */
export function draw3DHandBoxes(
  ctx: CanvasRenderingContext2D,
  cw: number,
  ch: number,
  vw: number,
  vh: number,
  hands: TrackedHandBox[],
  options: { show3D: boolean; showSkeleton: boolean }
) {
  ctx.clearRect(0, 0, cw, ch);
  if (hands.length === 0) return;

  const scale = Math.max(cw / vw, ch / vh);
  const renderedW = vw * scale;
  const renderedH = vh * scale;
  const offsetX = (cw - renderedW) / 2;
  const offsetY = (ch - renderedH) / 2;

  const vanishX = cw * 0.5;
  const vanishY = ch * 0.48;

  for (let idx = 0; idx < hands.length; idx++) {
    const hand = hands[idx];
    const open = clamp01(hand.openness);
    // Smoothly interpolate from Dark Green (closed fist: rgb(16, 94, 44)) to Light Green (open hand: rgb(156, 255, 178))
    const r = Math.round(16 + (156 - 16) * open);
    const g = Math.round(94 + (255 - 94) * open);
    const b = Math.round(44 + (178 - 44) * open);

    const primaryColor = `rgb(${r}, ${g}, ${b})`;
    const backColor = `rgba(${r}, ${g}, ${b}, 0.78)`;
    const railColor = `rgba(${r}, ${g}, ${b}, 0.90)`;
    const planeFill = `rgba(${r}, ${g}, ${b}, ${0.14 - open * 0.05})`;
    const labelBg = `rgba(${Math.round(8 + 12 * open)}, ${Math.round(36 + 38 * open)}, ${Math.round(18 + 20 * open)}, 0.90)`;

    const x1 = offsetX + hand.minX * renderedW;
    const y1 = offsetY + hand.minY * renderedH;
    const x2 = offsetX + hand.maxX * renderedW;
    const y2 = offsetY + hand.maxY * renderedH;
    const boxW = x2 - x1;
    const boxH = y2 - y1;

    ctx.save();

    if (options.show3D) {
      // Project each front corner toward camera vanishing point to create true 3D cuboid perspective
      const t = hand.depthRatio;
      const project = (px: number, py: number): [number, number] => [
        px + (vanishX - px) * t,
        py + (vanishY - py) * t,
      ];

      // Subtle outer reference depth frame (crisp thin white wireframe like reference photo)
      const outerPad = Math.max(6, Math.min(14, boxW * 0.04));
      const [obTLx, obTLy] = project(x1 - outerPad, y1 - outerPad);
      const [obTRx, obTRy] = project(x2 + outerPad, y1 - outerPad);
      const [obBRx, obBRy] = project(x2 + outerPad, y2 + outerPad);
      const [obBLx, obBLy] = project(x1 - outerPad, y2 + outerPad);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(obTLx, obTLy);
      ctx.lineTo(obTRx, obTRy);
      ctx.lineTo(obBRx, obBRy);
      ctx.lineTo(obBLx, obBLy);
      ctx.closePath();
      ctx.stroke();

      // Rear face corners of the 3D cuboid
      const [bTLx, bTLy] = project(x1, y1);
      const [bTRx, bTRy] = project(x2, y1);
      const [bBRx, bBRy] = project(x2, y2);
      const [bBLx, bBLy] = project(x1, y2);

      // Subtle volumetric shading on side/back planes
      ctx.fillStyle = planeFill;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(bTLx, bTLy);
      ctx.lineTo(bBLx, bBLy);
      ctx.lineTo(x1, y2);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(x2, y1);
      ctx.lineTo(bTRx, bTRy);
      ctx.lineTo(bBRx, bBRy);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.fill();

      // Draw rear face wireframe
      ctx.strokeStyle = backColor;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      ctx.moveTo(bTLx, bTLy);
      ctx.lineTo(bTRx, bTRy);
      ctx.lineTo(bBRx, bBRy);
      ctx.lineTo(bBLx, bBLy);
      ctx.closePath();
      ctx.stroke();

      // Draw 4 connecting depth edges (front corners -> rear corners)
      ctx.strokeStyle = railColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(bTLx, bTLy);
      ctx.moveTo(x2, y1);
      ctx.lineTo(bTRx, bTRy);
      ctx.moveTo(x2, y2);
      ctx.lineTo(bBRx, bBRy);
      ctx.moveTo(x1, y2);
      ctx.lineTo(bBLx, bBLy);
      ctx.stroke();
    }

    // Draw bold front face rectangle
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 3.2;
    ctx.strokeRect(x1, y1, boxW, boxH);

    // Optional 21-point hand skeleton overlay inside the 3D box
    if (options.showSkeleton && hand.landmarks.length === 21) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (const [a, b] of HAND_SKELETON_CONNECTIONS) {
        const pa = hand.landmarks[a];
        const pb = hand.landmarks[b];
        ctx.moveTo(offsetX + pa.x * renderedW, offsetY + pa.y * renderedH);
        ctx.lineTo(offsetX + pb.x * renderedW, offsetY + pb.y * renderedH);
      }
      ctx.stroke();

      ctx.fillStyle = primaryColor;
      for (const pt of hand.landmarks) {
        const lx = offsetX + pt.x * renderedW;
        const ly = offsetY + pt.y * renderedH;
        ctx.beginPath();
        ctx.arc(lx, ly, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Crisp engineering label tag anchored above front face
    const openPct = Math.round(open * 100);
    const posture = open <= 0.30 ? 'Fist' : open >= 0.70 ? 'Open' : 'Partial';
    const labelText = `${hand.label} · ${posture} ${openPct}%`;
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    const textW = ctx.measureText(labelText).width;
    const padX = 8;
    const tagH = 22;
    const tagW = textW + padX * 2;
    const tagX = Math.max(8, Math.min(x1, cw - tagW - 8));
    const tagY = y1 - tagH - 6 >= 60 ? y1 - tagH - 6 : Math.min(y1 + 6, ch - tagH - 8);

    ctx.fillStyle = labelBg;
    ctx.fillRect(tagX, tagY, tagW, tagH);
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(tagX, tagY, tagW, tagH);

    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, tagX + padX, tagY + tagH / 2);

    ctx.restore();
  }
}
