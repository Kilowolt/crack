import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Box,
  Camera,
  Download,
  Hand,
  ImagePlus,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  SwitchCamera,
  Wrench,
} from 'lucide-react';
import type {
  CrackType,
  InspectionFinding,
  StructuralAnalysisResult,
} from '../types/inspection';
import {
  CLASSIFICATION_META,
  CONFIDENCE_LABELS,
} from '../lib/classificationMeta';
import {
  CRACK_TYPE_DEFINITIONS,
  PRIMARY_CRACK_TYPES,
  URGENCY_META,
  getCrackColorPalette,
  resolveCollapseWarningLevel,
  resolveCrackType,
} from '../lib/crackClassification';
import {
  createLocalHandTracker,
  draw3DHandBoxes,
  extractHandBoxesFromResults,
  smoothHandBoxes,
  type MediaPipeHandsResults,
  type TrackedHandBox,
} from '../lib/handTracker';

type CameraState = 'requesting' | 'active' | 'denied' | 'unavailable';
type InspectorMode = 'structure' | 'hand_test';
type BottomTab = 'advice' | 'regions';

export function CameraInspector() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const handCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const capturedImgRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Refs for 60 FPS real-time hand tracking loop
  const smoothedBoxesRef = useRef<Map<string, TrackedHandBox>>(new Map());
  const latestRenderedHandsRef = useRef<TrackedHandBox[]>([]);
  const isMirroredRef = useRef(false);
  const show3DRef = useRef(true);
  const showSkeletonRef = useRef(false);

  // Default to Crack Inspector mode with environment camera (gracefully falls back to webcam on desktop)
  const [mode, setMode] = useState<InspectorMode>('structure');
  const [cameraState, setCameraState] = useState<CameraState>('requesting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);

  // Real-time 3D hand tracking state
  const [trackerReady, setTrackerReady] = useState(false);
  const [trackerError, setTrackerError] = useState<string | null>(null);
  const [detectedHandCount, setDetectedHandCount] = useState(0);
  const [show3DWireframe, setShow3DWireframe] = useState(true);
  const [showSkeleton, setShowSkeleton] = useState(false);

  // Structural crack inspection state
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<StructuralAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [activeTypeFilter, setActiveTypeFilter] = useState<CrackType | 'all'>('all');
  const [bottomExpanded, setBottomExpanded] = useState(false);
  const [activeBottomTab, setActiveBottomTab] = useState<BottomTab>('advice');

  const isMirrored = facingMode === 'user';

  useEffect(() => {
    isMirroredRef.current = isMirrored;
  }, [isMirrored]);

  useEffect(() => {
    show3DRef.current = show3DWireframe;
  }, [show3DWireframe]);

  useEffect(() => {
    showSkeletonRef.current = showSkeleton;
  }, [showSkeleton]);

  const stopActiveStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (targetFacing: 'environment' | 'user') => {
      stopActiveStream();
      setCameraState('requesting');
      setCameraError(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraState('unavailable');
        setCameraError('Camera access is not supported in this browser or context.');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        setCameraState('active');

        if (navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices.filter((d) => d.kind === 'videoinput');
          setHasMultipleCameras(videoInputs.length > 1);
        }
      } catch (err) {
        const errorName = err instanceof DOMException ? err.name : '';
        if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
          setCameraState('denied');
          setCameraError(
            'Camera permission was denied. Allow camera access in your browser settings or load a wall photo below.'
          );
        } else if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError') {
          setCameraState('unavailable');
          setCameraError('No camera device was detected. You can still load a concrete wall photo to inspect.');
        } else {
          setCameraState('unavailable');
          setCameraError(
            err instanceof Error
              ? err.message
              : 'Unable to start camera stream. You can still load a wall photo to inspect.'
          );
        }
      }
    },
    [stopActiveStream]
  );

  useEffect(() => {
    void startCamera(facingMode);
    return () => {
      stopActiveStream();
    };
  }, [facingMode, startCamera, stopActiveStream]);

  // Real-time 60 FPS local hand tracker & 3D wireframe bounding-box loop
  useEffect(() => {
    if (mode !== 'hand_test' || cameraState !== 'active') {
      smoothedBoxesRef.current.clear();
      latestRenderedHandsRef.current = [];
      setDetectedHandCount(0);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let sending = false;
    let tracker: Awaited<ReturnType<typeof createLocalHandTracker>> | null = null;

    setTrackerError(null);
    setTrackerReady(false);

    const handleResults = (results: MediaPipeHandsResults) => {
      if (cancelled) return;
      const nowMs = performance.now();
      const video = videoRef.current;
      const aspectRatio =
        video && video.videoWidth > 0 && video.videoHeight > 0
          ? video.videoWidth / video.videoHeight
          : 16 / 9;
      const rawBoxes = extractHandBoxesFromResults(
        results,
        isMirroredRef.current,
        nowMs,
        aspectRatio
      );
      const smoothed = smoothHandBoxes(smoothedBoxesRef.current, rawBoxes, nowMs, 0.48);
      latestRenderedHandsRef.current = smoothed;
      setDetectedHandCount((prev) => (prev === smoothed.length ? prev : smoothed.length));
    };

    const drawLoop = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = handCanvasRef.current;

      if (video && canvas && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        const dpr = window.devicePixelRatio || 1;
        const cw = canvas.clientWidth || window.innerWidth;
        const ch = canvas.clientHeight || window.innerHeight;
        if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
          canvas.width = Math.round(cw * dpr);
          canvas.height = Math.round(ch * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          draw3DHandBoxes(
            ctx,
            cw,
            ch,
            video.videoWidth,
            video.videoHeight,
            latestRenderedHandsRef.current,
            {
              show3D: show3DRef.current,
              showSkeleton: showSkeletonRef.current,
            }
          );
        }

        if (tracker && !sending) {
          sending = true;
          tracker
            .send({ image: video })
            .catch(() => {
              // Ignore transient frame drop during resize or camera flip
            })
            .finally(() => {
              sending = false;
            });
        }
      }

      rafId = window.requestAnimationFrame(drawLoop);
    };

    void createLocalHandTracker(handleResults)
      .then((instance) => {
        if (cancelled) {
          void instance.close();
          return;
        }
        tracker = instance;
        setTrackerReady(true);
        rafId = window.requestAnimationFrame(drawLoop);
      })
      .catch((err) => {
        if (cancelled) return;
        setTrackerError(
          err instanceof Error ? err.message : 'Unable to initialize real-time hand tracker.'
        );
      });

    return () => {
      cancelled = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      smoothedBoxesRef.current.clear();
      latestRenderedHandsRef.current = [];
      if (tracker) {
        void tracker.close().catch(() => {});
      }
    };
  }, [mode, cameraState]);

  // Draw captured structural image + color-coded multi-type severity-darkening boundary boxes
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || !capturedDataUrl) return;

    const renderCanvas = (img: HTMLImageElement) => {
      const width = img.naturalWidth || 1280;
      const height = img.naturalHeight || 720;
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      if (!analysis || !analysis.localizationReliable || analysis.classification === 'GRAY') {
        return;
      }

      const mappedFindings = analysis.findings.filter((f) => {
        if (!f.boundingBox || f.boundingBox.length !== 4 || f.overlayColor === 'NONE') {
          return false;
        }
        const resolvedType = resolveCrackType(f.crackType, f.category, f.defectType);
        if (activeTypeFilter !== 'all' && resolvedType !== activeTypeFilter) {
          return false;
        }
        return true;
      });

      // Draw secondary / lower-severity boxes first, primary MAIN crack and selected box on top
      const sortedFindings = [...mappedFindings].sort((a, b) => {
        const typeA = resolveCrackType(a.crackType, a.category, a.defectType);
        const typeB = resolveCrackType(b.crackType, b.category, b.defectType);
        const lvlA = resolveCollapseWarningLevel(a.collapseWarningLevel, a.severity, typeA);
        const lvlB = resolveCollapseWarningLevel(b.collapseWarningLevel, b.severity, typeB);
        if (selectedFindingId === a.id) return 1;
        if (selectedFindingId === b.id) return -1;
        if (a.isPrimary && !b.isPrimary) return 1;
        if (!a.isPrimary && b.isPrimary) return -1;
        return lvlA - lvlB;
      });

      const scaleFactor = Math.max(1, Math.min(width, height) / 720);
      const baseLineWidth = Math.max(2.5, Math.round(3 * scaleFactor));
      const fontSize = Math.max(13, Math.round(14 * scaleFactor));
      const bracketLen = Math.max(14, Math.round(18 * scaleFactor));

      const placedLabelRects: Array<{ x: number; y: number; w: number; h: number }> = [];

      for (const finding of sortedFindings) {
        if (!finding.boundingBox) continue;
        const [ymin, xmin, ymax, xmax] = finding.boundingBox;
        const x = (xmin / 1000) * width;
        const y = (ymin / 1000) * height;
        const boxW = ((xmax - xmin) / 1000) * width;
        const boxH = ((ymax - ymin) / 1000) * height;

        const crackType = resolveCrackType(finding.crackType, finding.category, finding.defectType);
        const typeDef = CRACK_TYPE_DEFINITIONS[crackType];
        const warningLevel = resolveCollapseWarningLevel(
          finding.collapseWarningLevel,
          finding.severity,
          crackType
        );
        const palette = getCrackColorPalette(crackType, warningLevel);
        const isSelected = selectedFindingId === finding.id;
        const isDimmed = selectedFindingId !== null && !isSelected;

        ctx.save();
        if (isDimmed) {
          ctx.globalAlpha = 0.32;
        }

        // Subtle tinted fill that darkens as collapse-warning intensity rises
        ctx.fillStyle = palette.fill;
        ctx.fillRect(x, y, boxW, boxH);

        // Outer high-contrast halo for dark severe colors on dark concrete
        const isPrimaryBox = Boolean(finding.isPrimary) && crackType !== 'intact_concrete';
        const strokeWidth =
          (isSelected ? baseLineWidth * 1.45 : isPrimaryBox ? baseLineWidth * 1.25 : baseLineWidth) *
          palette.strokeWeightMultiplier;

        ctx.strokeStyle = isPrimaryBox ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = strokeWidth + Math.max(2, Math.round((isPrimaryBox ? 3 : 2) * scaleFactor));
        ctx.setLineDash(typeDef.dashed ? [9 * scaleFactor, 6 * scaleFactor] : []);
        ctx.strokeRect(x, y, boxW, boxH);

        // Main severity-darkened crack-type boundary box
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = strokeWidth;
        ctx.strokeRect(x, y, boxW, boxH);

        // Subtle 3D depth-offset back edge for strong structural/spalling boxes to visually separate overlapping types
        if (crackType !== 'intact_concrete' && (isPrimaryBox || warningLevel >= 0.45)) {
          const depthOffset = Math.max(5, Math.min(14 * scaleFactor, boxW * 0.06, boxH * 0.06));
          const bx = x + depthOffset;
          const by = y - depthOffset;
          if (by >= 4 && bx + boxW <= width - 4) {
            ctx.save();
            ctx.setLineDash([]);
            ctx.strokeStyle = palette.depthRail;
            ctx.lineWidth = Math.max(1.5, strokeWidth * 0.45);
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(bx, by);
            ctx.lineTo(bx + boxW, by);
            ctx.lineTo(x + boxW, y);
            ctx.moveTo(bx + boxW, by);
            ctx.lineTo(bx + boxW, by + boxH);
            ctx.lineTo(x + boxW, y + boxH);
            ctx.stroke();
            ctx.restore();
          }
        }

        // Reinforced corner brackets
        ctx.setLineDash([]);
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = Math.max(3.5, strokeWidth * 1.3);
        const bLen = Math.min(bracketLen, boxW * 0.25, boxH * 0.25);

        ctx.beginPath();
        ctx.moveTo(x, y + bLen);
        ctx.lineTo(x, y);
        ctx.lineTo(x + bLen, y);

        ctx.moveTo(x + boxW - bLen, y);
        ctx.lineTo(x + boxW, y);
        ctx.lineTo(x + boxW, y + bLen);

        ctx.moveTo(x, y + boxH - bLen);
        ctx.lineTo(x, y + boxH);
        ctx.lineTo(x + bLen, y + boxH);

        ctx.moveTo(x + boxW - bLen, y + boxH);
        ctx.lineTo(x + boxW, y + boxH);
        ctx.lineTo(x + boxW, y + boxH - bLen);
        ctx.stroke();

        // Non-overlapping label tag with MAIN prefix for the primary crack, crack-type symbol, ID, name, and warning percentage
        const severitySuffix =
          crackType === 'intact_concrete' ? '' : ` · ${palette.levelPercent}%`;
        const primaryPrefix = isPrimaryBox ? 'MAIN · ' : '';
        const label = `${primaryPrefix}${typeDef.markerSymbol} ${finding.id} · ${typeDef.shortName}${severitySuffix}`;
        ctx.font = `700 ${fontSize}px "IBM Plex Mono", monospace`;
        const textW = ctx.measureText(label).width;
        const padX = Math.round(9 * scaleFactor);
        const padY = Math.round(5 * scaleFactor);
        const tagW = textW + padX * 2;
        const tagH = fontSize + padY * 2;
        const tagX = Math.max(6, Math.min(x, width - tagW - 6));
        let tagY = y - tagH - 6 >= 6 ? y - tagH - 6 : y + 6;

        // Avoid stacked labels colliding when multiple crack types sit close together
        for (let attempt = 0; attempt < 6; attempt++) {
          const overlaps = placedLabelRects.some(
            (r) =>
              tagX < r.x + r.w + 4 &&
              tagX + tagW + 4 > r.x &&
              tagY < r.y + r.h + 4 &&
              tagY + tagH + 4 > r.y
          );
          if (!overlaps) break;
          tagY = Math.min(height - tagH - 6, tagY + tagH + 4);
        }
        placedLabelRects.push({ x: tagX, y: tagY, w: tagW, h: tagH });

        ctx.fillStyle = palette.tagBg;
        ctx.fillRect(tagX, tagY, tagW, tagH);

        ctx.strokeStyle = palette.tagBorder;
        ctx.lineWidth = Math.max(1.5, 1.5 * scaleFactor);
        ctx.strokeRect(tagX, tagY, tagW, tagH);

        ctx.fillStyle = palette.tagText;
        ctx.textBaseline = 'middle';
        ctx.fillText(label, tagX + padX, tagY + tagH / 2);
        ctx.restore();
      }
    };

    if (capturedImgRef.current && capturedImgRef.current.src === capturedDataUrl) {
      renderCanvas(capturedImgRef.current);
      return;
    }

    const img = new Image();
    img.onload = () => {
      capturedImgRef.current = img;
      renderCanvas(img);
    };
    img.src = capturedDataUrl;
  }, [capturedDataUrl, analysis, selectedFindingId, activeTypeFilter]);

  const runAnalysisOnDataUrl = async (dataUrl: string, mimeType: 'image/jpeg' | 'image/png') => {
    const base64 = dataUrl.replace(/^data:image\/(jpeg|png);base64,/, '');

    capturedImgRef.current = null;
    setCapturedDataUrl(dataUrl);
    setAnalysis(null);
    setAnalysisError(null);
    setSelectedFindingId(null);
    setActiveTypeFilter('all');
    setBottomExpanded(false);
    setActiveBottomTab('advice');
    setAnalyzing(true);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
        }),
      });

      const rawText = await response.text();
      let data: { analysis?: StructuralAnalysisResult; error?: string } | null = null;
      try {
        data = JSON.parse(rawText) as {
          analysis?: StructuralAnalysisResult;
          error?: string;
        };
      } catch {
        const looksLikeHtml = /^\s*<(!doctype|html)/i.test(rawText);
        if (looksLikeHtml) {
          throw new Error(
            response.status === 502 || response.status === 503 || response.status === 504
              ? 'The inspection server is momentarily busy or timed out. Please tap Retry Analysis in a few seconds.'
              : `The inspection API returned an HTML page instead of JSON (HTTP ${response.status}). Please refresh or tap Retry Analysis.`
          );
        }
        throw new Error(
          `Unexpected response from inspection server (HTTP ${response.status}). Please tap Retry Analysis.`
        );
      }

      if (!response.ok || !data?.analysis) {
        throw new Error(data?.error || `Server returned HTTP ${response.status}`);
      }

      setAnalysis(data.analysis);
    } catch (err) {
      setAnalysisError(
        err instanceof Error ? err.message : 'Unable to analyze frame. Please try again.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCaptureAndAnalyze = async () => {
    const video = videoRef.current;
    if (!video || cameraState !== 'active' || analyzing) return;

    const rawW = video.videoWidth || 1280;
    const rawH = video.videoHeight || 720;
    const scale = Math.min(1, 1280 / Math.max(rawW, rawH));
    const width = Math.max(1, Math.round(rawW * scale));
    const height = Math.max(1, Math.round(rawH * scale));

    const captureCanvas = document.createElement('canvas');
    captureCanvas.width = width;
    captureCanvas.height = height;
    const ctx = captureCanvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = captureCanvas.toDataURL('image/jpeg', 0.84);
    await runAnalysisOnDataUrl(dataUrl, 'image/jpeg');
  };

  const handlePhotoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || analyzing) return;

    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setAnalysisError('Please choose a JPG or PNG image.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (!rawDataUrl) return;

      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, width, height);
        const normalizedUrl = c.toDataURL('image/jpeg', 0.84);
        void runAnalysisOnDataUrl(normalizedUrl, 'image/jpeg');
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleResumeLiveCamera = () => {
    setCapturedDataUrl(null);
    setAnalysis(null);
    setAnalysisError(null);
    setSelectedFindingId(null);
    setActiveTypeFilter('all');
    setBottomExpanded(false);
    capturedImgRef.current = null;
  };

  const handleSwitchMode = (nextMode: InspectorMode) => {
    if (nextMode === mode) return;
    handleResumeLiveCamera();
    setMode(nextMode);
    if (nextMode === 'hand_test' && facingMode !== 'user') {
      setFacingMode('user');
    } else if (nextMode === 'structure' && facingMode !== 'environment') {
      setFacingMode('environment');
    }
  };

  const handleFlipCamera = () => {
    handleResumeLiveCamera();
    smoothedBoxesRef.current.clear();
    latestRenderedHandsRef.current = [];
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleExportFrame = () => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `crack_inspection_${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const classificationMeta = analysis ? CLASSIFICATION_META[analysis.classification] : null;

  // Summarize all distinct crack types present in this image along with their highest collapse-warning level
  const detectedTypeSummary = useMemo(() => {
    if (!analysis) return [];
    const map = new Map<CrackType, { count: number; maxWarning: number }>();
    for (const f of analysis.findings) {
      const cType = resolveCrackType(f.crackType, f.category, f.defectType);
      const lvl = resolveCollapseWarningLevel(f.collapseWarningLevel, f.severity, cType);
      const existing = map.get(cType);
      if (existing) {
        existing.count += 1;
        existing.maxWarning = Math.max(existing.maxWarning, lvl);
      } else {
        map.set(cType, { count: 1, maxWarning: lvl });
      }
    }
    return Array.from(map.entries())
      .map(([crackType, stats]) => ({
        crackType,
        count: stats.count,
        maxWarning: stats.maxWarning,
        def: CRACK_TYPE_DEFINITIONS[crackType],
        palette: getCrackColorPalette(crackType, stats.maxWarning),
      }))
      .sort((a, b) => b.maxWarning - a.maxWarning);
  }, [analysis]);

  const mappedFindingsCount = analysis
    ? analysis.findings.filter((f) => f.boundingBox && f.overlayColor !== 'NONE').length
    : 0;

  const isSplitInspectionView = mode === 'structure' && Boolean(capturedDataUrl);

  return (
    <div className="w-screen h-[100dvh] bg-[#081120] text-white overflow-hidden flex flex-col select-none">
      {/* Hidden JPG/PNG input for testing wall/crack images directly inside the camera workspace */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png"
        onChange={handlePhotoUpload}
        className="hidden"
      />

      {/* Top Camera Stage (Full-screen when live, or top half when an analyzed image shows the Advice & Solution box below) */}
      <div className="relative flex-1 min-h-0 w-full overflow-hidden bg-[#060D1A]">
        {/* Live Video Stream */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
            isMirrored ? '-scale-x-100' : ''
          } ${
            capturedDataUrl || cameraState !== 'active'
              ? 'opacity-0 pointer-events-none'
              : 'opacity-100'
          }`}
        />

        {/* Live 60 FPS 3D Wireframe Hand Bounding-Box Canvas */}
        {mode === 'hand_test' && cameraState === 'active' && !capturedDataUrl && (
          <canvas
            ref={handCanvasRef}
            className="pointer-events-none absolute inset-0 w-full h-full z-10"
            aria-label="Live 3D hand tracking boundary box overlay"
          />
        )}

        {/* Captured Structural Frame + Multi-Type Color-Darkened Boundary Boxes */}
        {capturedDataUrl && (
          <div className="absolute inset-0 pt-14 pb-2 px-2 sm:px-4 flex items-center justify-center bg-[#060D1A]">
            <canvas
              ref={overlayCanvasRef}
              className="max-w-full max-h-full object-contain rounded-lg border border-white/10 shadow-2xl"
              aria-label="Captured wall frame with color-coded crack bounding boxes"
            />
          </div>
        )}

        {/* Subtle Corner Viewfinder Framing Guides (Live Crack Inspector Mode Only) */}
        {mode === 'structure' && cameraState === 'active' && !capturedDataUrl && (
          <div
            className="pointer-events-none absolute inset-6 sm:inset-14 flex items-center justify-center"
            aria-hidden="true"
          >
            <div className="relative w-full h-full max-w-4xl max-h-[62dvh]">
              <span className="absolute top-0 left-0 w-7 h-7 border-t-2 border-l-2 border-white/50 rounded-tl-sm" />
              <span className="absolute top-0 right-0 w-7 h-7 border-t-2 border-r-2 border-white/50 rounded-tr-sm" />
              <span className="absolute bottom-0 left-0 w-7 h-7 border-b-2 border-l-2 border-white/50 rounded-bl-sm" />
              <span className="absolute bottom-0 right-0 w-7 h-7 border-b-2 border-r-2 border-white/50 rounded-br-sm" />
            </div>
          </div>
        )}

        {/* Compact Top Bar */}
        <header className="absolute top-0 inset-x-0 z-20 px-3 sm:px-5 py-3 bg-gradient-to-b from-[#081120]/90 via-[#081120]/55 to-transparent flex items-center justify-between gap-2">
          <span className="font-display text-sm sm:text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
            Structural AI Inspector
          </span>

          {/* Mode Toggle */}
          <div className="inline-flex items-center p-0.5 bg-[#0B1628]/90 border border-white/15 rounded-lg backdrop-blur-sm shrink-0">
            <button
              type="button"
              onClick={() => handleSwitchMode('structure')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'structure'
                  ? 'bg-white text-[#081120] font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <ScanSearch className="w-3.5 h-3.5" />
              <span>Crack Inspector</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('hand_test')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'hand_test'
                  ? 'bg-[#86EFAC] text-[#081120] font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              <span>Hand 3D Box</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {capturedDataUrl && analysis && (
              <button
                type="button"
                onClick={handleExportFrame}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-white bg-[#0B1628]/85 hover:bg-[#132542] border border-white/20 rounded-lg backdrop-blur-sm transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Save Frame</span>
              </button>
            )}

            {capturedDataUrl && (
              <button
                type="button"
                onClick={handleResumeLiveCamera}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[#081120] bg-white hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Camera</span>
              </button>
            )}

            {(hasMultipleCameras || cameraState === 'active') && !capturedDataUrl && (
              <button
                type="button"
                onClick={handleFlipCamera}
                aria-label="Switch camera"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-white bg-[#0B1628]/85 hover:bg-[#132542] border border-white/20 rounded-lg backdrop-blur-sm transition-colors whitespace-nowrap shrink-0"
              >
                <SwitchCamera className="w-4 h-4" />
                <span className="hidden sm:inline">Flip</span>
              </button>
            )}
          </div>
        </header>

        {/* Camera Requesting / Denied / Unavailable Prompt */}
        {cameraState !== 'active' && !capturedDataUrl && (
          <div className="absolute inset-0 z-10 flex items-center justify-center p-6 bg-[#081120]">
            <div className="max-w-sm w-full text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#132542] border border-white/15 flex items-center justify-center text-white">
                {cameraState === 'requesting' ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <Camera className="w-6 h-6" />
                )}
              </div>

              <div className="space-y-1.5">
                <h1 className="font-display text-lg font-semibold text-white">
                  {cameraState === 'requesting'
                    ? 'Starting Camera'
                    : cameraState === 'denied'
                      ? 'Camera Permission Required'
                      : 'Camera Unavailable'}
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {cameraState === 'requesting'
                    ? 'Allow camera access to scan concrete walls live, or load a photo directly.'
                    : cameraError}
                </p>
              </div>

              {cameraState !== 'requesting' && (
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void startCamera(facingMode)}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#081120] bg-white hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Enable Camera
                  </button>
                  {mode === 'structure' && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#132542] hover:bg-[#1B3359] border border-white/20 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <ImagePlus className="w-4 h-4" />
                      Load Wall Photo
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Analysis Spinner Overlay */}
        {analyzing && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#081120]/65 backdrop-blur-[2px]">
            <div className="bg-[#0B1628]/95 border border-white/15 rounded-xl px-6 py-4 flex items-center gap-3 shadow-2xl">
              <Loader2 className="w-5 h-5 text-white animate-spin shrink-0" />
              <div className="text-left">
                <p className="text-sm font-semibold text-white">
                  Detecting 4 crack types &amp; collapse-warning signs...
                </p>
                <p className="text-xs text-slate-300 mt-0.5">
                  Separating overlapping defects with color-coded boundary boxes
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Live Camera Bottom HUD (Only when NOT showing split inspection panel) */}
        {!isSplitInspectionView && (
          <div className="absolute bottom-0 inset-x-0 z-20 bg-gradient-to-t from-[#081120]/95 via-[#081120]/70 to-transparent pt-8 pb-5 px-4 sm:px-6">
            {mode === 'hand_test' ? (
              /* Live 3D Hand Box Tracking HUD */
              <div className="max-w-xl mx-auto bg-[#0B1628]/85 border border-white/15 rounded-xl px-4 py-3 backdrop-blur-md flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  {trackerError ? (
                    <p className="text-xs text-red-300">{trackerError}</p>
                  ) : !trackerReady ? (
                    <div className="flex items-center gap-2 text-xs text-slate-200">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#86EFAC]" />
                      <span>Loading real-time hand tracker...</span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <span className="font-semibold text-white">
                        {detectedHandCount === 0
                          ? 'Move your hand in front of the camera'
                          : `${detectedHandCount} ${detectedHandCount === 1 ? 'hand' : 'hands'} locked`}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-mono text-slate-200">
                        <span
                          className="w-2.5 h-2.5 rounded-xs border border-white/30 inline-block"
                          style={{ backgroundColor: 'rgb(16, 94, 44)' }}
                        />
                        <span>Fist</span>
                        <span
                          className="w-10 h-2 rounded-xs inline-block"
                          style={{
                            background:
                              'linear-gradient(to right, rgb(16, 94, 44), rgb(86, 175, 111), rgb(156, 255, 178))',
                          }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-xs border border-white/30 inline-block"
                          style={{ backgroundColor: 'rgb(156, 255, 178)' }}
                        />
                        <span>Open</span>
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShow3DWireframe((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      show3DWireframe
                        ? 'bg-[#86EFAC]/15 border-[#86EFAC]/60 text-[#86EFAC]'
                        : 'bg-white/5 border-white/15 text-slate-300 hover:text-white'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    {show3DWireframe ? '3D Cuboid' : '2D Box'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowSkeleton((prev) => !prev)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      showSkeleton
                        ? 'bg-white/15 border-white/40 text-white'
                        : 'bg-white/5 border-white/15 text-slate-300 hover:text-white'
                    }`}
                  >
                    {showSkeleton ? 'Hide Points' : 'Show Points'}
                  </button>
                </div>
              </div>
            ) : (
              /* Live Crack Inspector Controls + 4-Type Color Darkening Legend */
              <div className="max-w-3xl mx-auto space-y-4">
                {/* Compact 4-Type Color Legend */}
                <div className="bg-[#0B1628]/85 border border-white/15 rounded-xl px-3.5 py-2.5 backdrop-blur-md">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
                      4 Learned Concrete Crack Types
                    </span>
                    <span className="text-[11px] font-mono text-slate-300">
                      Light = Early · Dark = Collapse-Warning Signs
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PRIMARY_CRACK_TYPES.map((typeKey) => {
                      const def = CRACK_TYPE_DEFINITIONS[typeKey];
                      const pal = getCrackColorPalette(typeKey, 0.5);
                      return (
                        <div
                          key={typeKey}
                          className="flex flex-col gap-1 bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-1.5"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-white">
                            <span className="font-mono text-[10px]" aria-hidden="true">
                              {def.markerSymbol}
                            </span>
                            <span className="truncate">{def.shortName}</span>
                          </div>
                          <div
                            className="h-1.5 w-full rounded-xs"
                            style={{ background: pal.swatchGradient }}
                            aria-label={`${def.name} light to dark color scale`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Shutter + Load Photo Row */}
                <div className="flex items-center justify-center gap-5">
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-white bg-[#0B1628]/90 hover:bg-[#132542] border border-white/20 rounded-xl backdrop-blur-sm transition-colors whitespace-nowrap"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>Load Photo</span>
                  </button>

                  <button
                    type="button"
                    disabled={cameraState !== 'active' || analyzing}
                    onClick={() => void handleCaptureAndAnalyze()}
                    aria-label="Capture and inspect concrete wall"
                    className="w-[70px] h-[70px] rounded-full border-4 border-white flex items-center justify-center p-1.5 hover:scale-105 active:scale-95 disabled:opacity-40 transition-transform shrink-0"
                  >
                    <span className="w-full h-full rounded-full bg-white block" />
                  </button>

                  <div className="w-[104px] hidden sm:block text-xs text-slate-300 leading-tight">
                    Tap shutter to scan wall cracks
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dedicated Box Below: Multi-Type Separation Filter + Engineering Advice & Suggested Solutions */}
      {isSplitInspectionView && (
        <section
          aria-label="Crack Analysis Advice and Suggested Solutions"
          className={`shrink-0 w-full bg-[#0B1628] border-t border-white/15 flex flex-col transition-[height] duration-200 ${
            bottomExpanded ? 'h-[62dvh]' : 'h-[45dvh] sm:h-[46dvh]'
          }`}
        >
          {analysisError ? (
            <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 max-w-4xl mx-auto w-full my-auto">
              <div className="flex items-start gap-2.5 text-sm text-red-200">
                <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                <span>{analysisError}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {capturedDataUrl && (
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() =>
                      void runAnalysisOnDataUrl(
                        capturedDataUrl,
                        capturedDataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#081120] bg-white hover:bg-slate-100 rounded-lg whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Analysis
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-white/10 hover:bg-white/15 border border-white/15 rounded-lg whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Try Another Photo
                </button>
                <button
                  type="button"
                  onClick={handleResumeLiveCamera}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-white/10 hover:bg-white/15 border border-white/15 rounded-lg whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Back to Camera
                </button>
              </div>
            </div>
          ) : analyzing ? (
            <div className="flex-1 flex items-center justify-center p-6 text-xs text-slate-300">
              Preparing crack-type breakdown, engineering advice, and repair solutions...
            </div>
          ) : analysis && classificationMeta ? (
            <>
              {/* Sticky Header Bar inside the Box Below */}
              <div className="px-4 sm:px-6 py-2.5 border-b border-white/10 bg-[#0D1B31] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold whitespace-nowrap ${classificationMeta.bgClass} ${classificationMeta.textClass} ${classificationMeta.borderClass}`}
                  >
                    <span className="font-mono text-[10px]" aria-hidden="true">
                      {classificationMeta.markerSymbol}
                    </span>
                    <span className="font-mono">{classificationMeta.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{classificationMeta.shortLabel}</span>
                  </span>
                  <h2 className="text-xs sm:text-sm font-semibold text-white truncate">
                    {analysis.structureType}
                  </h2>
                </div>

                {/* Tab Switch + Expand + Load Another Photo */}
                <div className="flex items-center gap-2 shrink-0">
                  <div className="inline-flex items-center p-0.5 bg-[#081120] border border-white/15 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setActiveBottomTab('advice')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        activeBottomTab === 'advice'
                          ? 'bg-white text-[#081120] font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>Advice &amp; Solutions</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveBottomTab('regions')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        activeBottomTab === 'regions'
                          ? 'bg-white text-[#081120] font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Bounding Boxes ({analysis.findings.length})</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Inspect another wall photo"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/15 border border-white/15 rounded-lg whitespace-nowrap"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">New Photo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBottomExpanded((prev) => !prev)}
                    aria-label={bottomExpanded ? 'Collapse advice box' : 'Expand advice box'}
                    className="p-1.5 text-slate-300 hover:text-white bg-white/5 hover:bg-white/15 border border-white/15 rounded-lg"
                  >
                    {bottomExpanded ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Interactive Multi-Type Separation Strip (click a crack type to isolate its bounding boxes!) */}
              {detectedTypeSummary.length > 0 && (
                <div className="px-4 sm:px-6 py-2 border-b border-white/10 bg-[#0A1426] flex items-center gap-2 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTypeFilter('all');
                      setSelectedFindingId(null);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      activeTypeFilter === 'all'
                        ? 'bg-white text-[#081120] border-white font-semibold'
                        : 'bg-white/5 text-slate-300 border-white/15 hover:text-white'
                    }`}
                  >
                    All Detected Types ({analysis.findings.length})
                  </button>

                  {detectedTypeSummary.map((item) => {
                    const isActive = activeTypeFilter === item.crackType;
                    return (
                      <button
                        key={item.crackType}
                        type="button"
                        onClick={() => {
                          setActiveTypeFilter(isActive ? 'all' : item.crackType);
                          setSelectedFindingId(null);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-all whitespace-nowrap shrink-0 ${
                          isActive ? 'ring-2 ring-white/80' : 'opacity-90 hover:opacity-100'
                        }`}
                        style={{
                          backgroundColor: item.palette.tagBg,
                          color: item.palette.tagText,
                          borderColor: item.palette.tagBorder,
                        }}
                      >
                        <span className="font-mono text-[10px]" aria-hidden="true">
                          {item.def.markerSymbol}
                        </span>
                        <span>{item.def.shortName}</span>
                        <span className="font-mono">({item.count})</span>
                        {item.crackType !== 'intact_concrete' && (
                          <span className="font-mono opacity-90">
                            · {item.palette.levelPercent}%
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Scrollable Content Area of the Box Below */}
              <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-3.5 space-y-3.5 text-xs select-text">
                {activeBottomTab === 'advice' ? (
                  <>
                    {/* Highlighted Main Crack Strip (Click to isolate main crack box on canvas) */}
                    {analysis.findings[0] &&
                      resolveCrackType(
                        analysis.findings[0].crackType,
                        analysis.findings[0].category,
                        analysis.findings[0].defectType
                      ) !== 'intact_concrete' &&
                      resolveCrackType(
                        analysis.findings[0].crackType,
                        analysis.findings[0].category,
                        analysis.findings[0].defectType
                      ) !== 'inconclusive' && (() => {
                        const mainFinding = analysis.findings[0];
                        const mainType = resolveCrackType(
                          mainFinding.crackType,
                          mainFinding.category,
                          mainFinding.defectType
                        );
                        const mainDef = CRACK_TYPE_DEFINITIONS[mainType];
                        const mainLevel = resolveCollapseWarningLevel(
                          mainFinding.collapseWarningLevel,
                          mainFinding.severity,
                          mainType
                        );
                        const mainPalette = getCrackColorPalette(mainType, mainLevel);
                        const isMainSelected = selectedFindingId === mainFinding.id;
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedFindingId(isMainSelected ? null : mainFinding.id)
                            }
                            className={`w-full text-left rounded-xl p-3 border transition-colors flex flex-wrap items-center justify-between gap-2 ${
                              isMainSelected
                                ? 'bg-white/12 border-white/60'
                                : 'bg-white/[0.05] border-white/15 hover:bg-white/[0.09]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="px-2 py-0.5 rounded bg-white text-[#081120] font-mono text-[10px] font-bold uppercase tracking-wider shrink-0">
                                Main Crack
                              </span>
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-bold border shrink-0"
                                style={{
                                  backgroundColor: mainPalette.tagBg,
                                  color: mainPalette.tagText,
                                  borderColor: mainPalette.tagBorder,
                                }}
                              >
                                {mainDef.markerSymbol} {mainFinding.id} · {mainDef.shortName} ·{' '}
                                {mainPalette.levelPercent}%
                              </span>
                              <span className="font-semibold text-white truncate">
                                {mainFinding.defectType}
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-300 shrink-0">
                              {isMainSelected ? 'Showing main box' : 'Click to focus box'}
                            </span>
                          </button>
                        );
                      })()}

                    {/* Primary Advice Summary Callout */}
                    <div className="bg-[#11223D] border border-white/15 rounded-xl p-3.5 space-y-1.5">
                      <div className="flex items-center gap-2 text-white font-semibold">
                        <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                        <span>Inspection Advice &amp; Priority Assessment</span>
                      </div>
                      <p className="text-slate-200 leading-relaxed">
                        {analysis.adviceSummary || analysis.overallAssessment}
                      </p>
                      {analysis.adviceSummary &&
                        analysis.overallAssessment &&
                        analysis.adviceSummary !== analysis.overallAssessment && (
                          <p className="text-slate-400 leading-relaxed pt-1 border-t border-white/10">
                            {analysis.overallAssessment}
                          </p>
                        )}
                    </div>

                    {/* Per-Crack-Type Suggested Solutions */}
                    {analysis.suggestedSolutions && analysis.suggestedSolutions.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                          Suggested Solutions by Detected Crack Type
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {analysis.suggestedSolutions.map((sol, idx) => {
                            const def =
                              CRACK_TYPE_DEFINITIONS[sol.crackType] ??
                              CRACK_TYPE_DEFINITIONS.inconclusive;
                            const matchingType = detectedTypeSummary.find(
                              (t) => t.crackType === sol.crackType
                            );
                            const palette = getCrackColorPalette(
                              sol.crackType,
                              matchingType ? matchingType.maxWarning : 0.6
                            );
                            const urgency = URGENCY_META[sol.urgency] ?? URGENCY_META.short_term;

                            return (
                              <div
                                key={`${sol.crackType}-${idx}`}
                                className="bg-white/[0.04] border border-white/12 rounded-xl p-3 space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span
                                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold border"
                                    style={{
                                      backgroundColor: palette.tagBg,
                                      color: palette.tagText,
                                      borderColor: palette.tagBorder,
                                    }}
                                  >
                                    <span className="font-mono text-[10px]" aria-hidden="true">
                                      {def.markerSymbol}
                                    </span>
                                    <span>{def.name}</span>
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap ${urgency.bgClass} ${urgency.textClass} ${urgency.borderClass}`}
                                  >
                                    {urgency.label}
                                  </span>
                                </div>

                                <p className="font-semibold text-white">{sol.title}</p>
                                <p className="text-slate-300 leading-relaxed">
                                  <span className="text-slate-100 font-medium">Advice: </span>
                                  {sol.advice}
                                </p>
                                <p className="text-slate-200 leading-relaxed bg-[#081120]/70 border border-white/10 rounded-lg p-2.5">
                                  <span className="text-emerald-300 font-semibold">
                                    Suggested Solution:{' '}
                                  </span>
                                  {sol.suggestedSolution}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Recommended Immediate Steps */}
                    {analysis.recommendedNextSteps.length > 0 && (
                      <div className="bg-white/[0.03] border border-white/10 rounded-xl p-3 space-y-1.5">
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                          Recommended Follow-Up Checklist
                        </h3>
                        <ul className="space-y-1 text-slate-200 list-disc list-inside">
                          {analysis.recommendedNextSteps.map((step, idx) => (
                            <li key={idx} className="leading-relaxed">
                              {step}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                ) : (
                  /* Bounding Boxes & Per-Region Details Tab */
                  <div className="space-y-2.5">
                    {!analysis.localizationReliable || mappedFindingsCount === 0 ? (
                      <p className="text-slate-300 bg-white/5 border border-white/10 rounded-lg p-3">
                        <span className="font-semibold text-white">Localization Note: </span>
                        {analysis.localizationNote}
                      </p>
                    ) : (
                      <p className="text-slate-300 text-[11px]">
                        Click any region below to highlight its boundary box on the image. Darker
                        shades indicate stronger visible collapse-warning signs.
                      </p>
                    )}

                    {analysis.findings.map((finding: InspectionFinding) => {
                      const crackType = resolveCrackType(
                        finding.crackType,
                        finding.category,
                        finding.defectType
                      );
                      if (activeTypeFilter !== 'all' && crackType !== activeTypeFilter) {
                        return null;
                      }
                      const def = CRACK_TYPE_DEFINITIONS[crackType];
                      const warningLevel = resolveCollapseWarningLevel(
                        finding.collapseWarningLevel,
                        finding.severity,
                        crackType
                      );
                      const palette = getCrackColorPalette(crackType, warningLevel);
                      const isSelected = selectedFindingId === finding.id;

                      return (
                        <button
                          key={finding.id}
                          type="button"
                          onClick={() => setSelectedFindingId(isSelected ? null : finding.id)}
                          className={`w-full text-left p-3 rounded-xl border transition-colors ${
                            isSelected
                              ? 'bg-white/12 border-white/50'
                              : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              {finding.isPrimary && crackType !== 'intact_concrete' && (
                                <span className="px-1.5 py-0.5 rounded bg-white text-[#081120] font-mono text-[10px] font-bold uppercase tracking-wider">
                                  Main Crack
                                </span>
                              )}
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-bold border"
                                style={{
                                  backgroundColor: palette.tagBg,
                                  color: palette.tagText,
                                  borderColor: palette.tagBorder,
                                }}
                              >
                                {def.markerSymbol} {finding.id} · {def.shortName}
                              </span>
                              <span className="font-semibold text-white">{finding.defectType}</span>
                            </div>
                            <span className="font-mono text-[11px] text-slate-300">
                              {palette.warningTier} ({palette.levelPercent}%) ·{' '}
                              {CONFIDENCE_LABELS[finding.confidence]}
                            </span>
                          </div>

                          {/* Light-to-Dark Severity Bar */}
                          {crackType !== 'intact_concrete' && (
                            <div className="mt-2 flex items-center gap-2">
                              <div className="flex-1 h-1.5 rounded-xs bg-white/10 overflow-hidden">
                                <div
                                  className="h-full rounded-xs"
                                  style={{
                                    width: `${Math.max(8, palette.levelPercent)}%`,
                                    backgroundColor: palette.stroke,
                                  }}
                                />
                              </div>
                              <span className="font-mono text-[10px] text-slate-300 shrink-0">
                                {palette.levelPercent}% distress
                              </span>
                            </div>
                          )}

                          <p className="text-slate-200 mt-2 leading-relaxed">
                            {finding.description}
                          </p>

                          {finding.collapseIndicators && finding.collapseIndicators.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {finding.collapseIndicators.map((ind, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 rounded bg-red-950/60 border border-red-400/35 text-[11px] text-red-100"
                                >
                                  {ind}
                                </span>
                              ))}
                            </div>
                          )}

                          <p className="text-slate-400 mt-2">
                            <span className="text-slate-200 font-medium">Location:</span>{' '}
                            {finding.location}
                          </p>
                          <p className="text-emerald-200/95 mt-1">
                            <span className="font-semibold text-emerald-300">Solution:</span>{' '}
                            {finding.suggestedSolution || finding.recommendedAction}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Mandatory Safety Disclaimer */}
                <div className="flex items-start gap-2 text-[11px] text-slate-300 pt-2.5 border-t border-white/10">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Preliminary visual screening only — color darkening highlights visible
                    collapse-warning distress signs, not a certified collapse probability or safety
                    guarantee. A licensed structural engineer must evaluate actual load-bearing
                    safety on site.
                  </span>
                </div>
              </div>
            </>
          ) : null}
        </section>
      )}
    </div>
  );
}
