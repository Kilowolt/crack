import { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, Download, Eye, EyeOff, ImageOff, Info, Layers } from 'lucide-react';
import type { DamageClassification, InspectionFinding, OverlayColor } from '../types/inspection';

interface AnnotatedImageViewerProps {
  imageSrc: string;
  imageAlt: string;
  fileName: string;
  classification: DamageClassification;
  localizationReliable: boolean;
  localizationNote: string;
  findings: InspectionFinding[];
  selectedFindingId: string | null;
  onSelectFinding?: (findingId: string | null) => void;
}

const OVERLAY_STYLES: Record<
  Exclude<OverlayColor, 'NONE'>,
  { stroke: string; fill: string; activeFill: string; labelBg: string; dashed: boolean }
> = {
  RED: {
    stroke: '#DC2626',
    fill: 'rgba(220, 38, 38, 0.16)',
    activeFill: 'rgba(220, 38, 38, 0.28)',
    labelBg: '#991B1B',
    dashed: false,
  },
  YELLOW: {
    stroke: '#D97706',
    fill: 'rgba(217, 119, 6, 0.16)',
    activeFill: 'rgba(217, 119, 6, 0.28)',
    labelBg: '#92400E',
    dashed: false,
  },
  GREEN: {
    stroke: '#16A34A',
    fill: 'rgba(22, 163, 74, 0.12)',
    activeFill: 'rgba(22, 163, 74, 0.22)',
    labelBg: '#166534',
    dashed: true,
  },
};

export function AnnotatedImageViewer({
  imageSrc,
  imageAlt,
  fileName,
  classification,
  localizationReliable,
  localizationNote,
  findings,
  selectedFindingId,
  onSelectFinding,
}: AnnotatedImageViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);

  const [viewMode, setViewMode] = useState<'split' | 'annotated' | 'original'>('split');
  const [showLabels, setShowLabels] = useState(true);
  const [imageLoadError, setImageLoadError] = useState(false);
  const [imageReady, setImageReady] = useState(false);

  const mappedFindings = useMemo(() => {
    if (!localizationReliable || classification === 'GRAY') {
      return [];
    }
    return findings.filter(
      (f) => f.boundingBox && f.boundingBox.length === 4 && f.overlayColor !== 'NONE'
    );
  }, [findings, localizationReliable, classification]);

  const hasReliableOverlays = mappedFindings.length > 0;

  useEffect(() => {
    setImageLoadError(false);
    setImageReady(false);
    if (!imageSrc) {
      setImageLoadError(true);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedImageRef.current = img;
      setImageReady(true);
    };
    img.onerror = () => {
      loadedImageRef.current = null;
      setImageLoadError(true);
    };
    img.src = imageSrc;
  }, [imageSrc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const img = loadedImageRef.current;
    if (!canvas || !img || !imageReady) {
      return;
    }

    const width = img.naturalWidth || 800;
    const height = img.naturalHeight || 600;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    if (!hasReliableOverlays) {
      return;
    }

    const scaleFactor = Math.max(1, Math.min(width, height) / 720);
    const lineWidth = Math.max(2, Math.round(2.5 * scaleFactor));
    const fontSize = Math.max(13, Math.round(14 * scaleFactor));
    const bracketLen = Math.max(12, Math.round(16 * scaleFactor));

    for (const finding of mappedFindings) {
      if (!finding.boundingBox || finding.overlayColor === 'NONE') {
        continue;
      }

      const [ymin, xmin, ymax, xmax] = finding.boundingBox;
      const x = (xmin / 1000) * width;
      const y = (ymin / 1000) * height;
      const boxW = ((xmax - xmin) / 1000) * width;
      const boxH = ((ymax - ymin) / 1000) * height;

      const style = OVERLAY_STYLES[finding.overlayColor];
      const isSelected = selectedFindingId === finding.id;

      ctx.save();
      ctx.fillStyle = isSelected ? style.activeFill : style.fill;
      ctx.fillRect(x, y, boxW, boxH);

      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = isSelected ? lineWidth * 1.5 : lineWidth;
      if (style.dashed) {
        ctx.setLineDash([8 * scaleFactor, 6 * scaleFactor]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.strokeRect(x, y, boxW, boxH);

      // Corner precision brackets for engineering clarity
      ctx.setLineDash([]);
      ctx.lineWidth = Math.max(3, lineWidth * 1.35);
      const bLen = Math.min(bracketLen, boxW * 0.25, boxH * 0.25);

      ctx.beginPath();
      // Top-left
      ctx.moveTo(x, y + bLen);
      ctx.lineTo(x, y);
      ctx.lineTo(x + bLen, y);
      // Top-right
      ctx.moveTo(x + boxW - bLen, y);
      ctx.lineTo(x + boxW, y);
      ctx.lineTo(x + boxW, y + bLen);
      // Bottom-left
      ctx.moveTo(x, y + boxH - bLen);
      ctx.lineTo(x, y + boxH);
      ctx.lineTo(x + bLen, y + boxH);
      // Bottom-right
      ctx.moveTo(x + boxW - bLen, y + boxH);
      ctx.lineTo(x + boxW, y + boxH);
      ctx.lineTo(x + boxW, y + boxH - bLen);
      ctx.stroke();

      if (showLabels) {
        const shortType =
          finding.defectType.length > 26
            ? `${finding.defectType.slice(0, 24)}…`
            : finding.defectType;
        const labelText = `${finding.id} · ${shortType}`;
        ctx.font = `600 ${fontSize}px "IBM Plex Mono", monospace`;
        const metrics = ctx.measureText(labelText);
        const padX = Math.round(8 * scaleFactor);
        const padY = Math.round(5 * scaleFactor);
        const tagW = metrics.width + padX * 2;
        const tagH = fontSize + padY * 2;

        const tagX = Math.max(4, Math.min(x, width - tagW - 4));
        const tagY = y - tagH - 4 >= 4 ? y - tagH - 4 : y + 4;

        ctx.fillStyle = style.labelBg;
        ctx.fillRect(tagX, tagY, tagW, tagH);

        ctx.fillStyle = '#FFFFFF';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, tagX + padX, tagY + tagH / 2);
      }

      ctx.restore();
    }
  }, [imageReady, mappedFindings, hasReliableOverlays, showLabels, selectedFindingId, viewMode]);

  const handleCanvasClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSelectFinding || !hasReliableOverlays || !canvasRef.current) {
      return;
    }
    const rect = canvasRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return;
    }
    const normX = ((event.clientX - rect.left) / rect.width) * 1000;
    const normY = ((event.clientY - rect.top) / rect.height) * 1000;

    const hit = mappedFindings.find((f) => {
      if (!f.boundingBox) return false;
      const [ymin, xmin, ymax, xmax] = f.boundingBox;
      return normY >= ymin && normY <= ymax && normX >= xmin && normX <= xmax;
    });

    onSelectFinding(hit ? (hit.id === selectedFindingId ? null : hit.id) : null);
  };

  const handleExportAnnotated = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    const baseName = fileName.replace(/\.[^.]+$/, '');
    link.download = `${baseName}_annotated.png`;
    link.href = dataUrl;
    link.click();
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Viewer Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Visual Comparison & Overlay Detection
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {hasReliableOverlays
              ? `${mappedFindings.length} validated region${mappedFindings.length === 1 ? '' : 's'} mapped from model coordinates · Click any highlighted box to inspect`
              : 'Original photograph displayed without synthetic overlays'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          {/* Interactive View Switcher */}
          <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'split'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              Side by Side
            </button>
            <button
              type="button"
              onClick={() => setViewMode('annotated')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'annotated'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Annotated
            </button>
            <button
              type="button"
              onClick={() => setViewMode('original')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'original'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Original
            </button>
          </div>

          {hasReliableOverlays && viewMode !== 'original' && (
            <button
              type="button"
              onClick={() => setShowLabels((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              {showLabels ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showLabels ? 'Hide Labels' : 'Show Labels'}
            </button>
          )}

          {imageReady && viewMode !== 'original' && (
            <button
              type="button"
              onClick={handleExportAnnotated}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0B1628] rounded-lg hover:bg-[#132542] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export PNG
            </button>
          )}
        </div>
      </div>

      {/* Image Panels */}
      {imageLoadError ? (
        <div className="p-12 flex flex-col items-center justify-center text-center bg-slate-50">
          <ImageOff className="w-8 h-8 text-slate-400 mb-3" />
          <p className="text-sm font-medium text-slate-800">Inspection photograph unavailable</p>
          <p className="text-xs text-slate-500 mt-1">{fileName}</p>
        </div>
      ) : (
        <div
          className={`grid gap-px bg-slate-200 ${
            viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {/* Original Image Panel */}
          {viewMode !== 'annotated' && (
            <div className="bg-[#0B1628] flex flex-col">
              <div className="px-4 py-2 bg-[#081120] border-b border-white/10 flex items-center justify-between text-xs text-slate-300">
                <span className="font-medium">Original Uploaded Photograph</span>
                <span className="font-mono text-slate-400 truncate max-w-[200px]">{fileName}</span>
              </div>
              <div className="flex-1 flex items-center justify-center p-4 min-h-[280px]">
                <img
                  src={imageSrc}
                  alt={imageAlt}
                  referrerPolicy="no-referrer"
                  className="max-h-[480px] w-auto max-w-full object-contain rounded"
                />
              </div>
            </div>
          )}

          {/* Canvas Annotated Panel */}
          {viewMode !== 'original' && (
            <div className="bg-[#0B1628] flex flex-col">
              <div className="px-4 py-2 bg-[#081120] border-b border-white/10 flex items-center justify-between text-xs text-slate-300">
                <span className="font-medium">
                  {hasReliableOverlays
                    ? 'Annotated Detection Overlay (Canvas)'
                    : 'Unaltered Reference View (No Mapped Coordinates)'}
                </span>
                <span className="font-mono text-slate-400 tabular-nums">
                  {hasReliableOverlays ? `${mappedFindings.length} mapped` : '0 mapped'}
                </span>
              </div>
              <div className="flex-1 flex items-center justify-center p-4 min-h-[280px]">
                <canvas
                  ref={canvasRef}
                  onClick={handleCanvasClick}
                  className={`max-h-[480px] w-auto max-w-full rounded ${
                    hasReliableOverlays ? 'cursor-pointer' : 'cursor-default'
                  }`}
                  aria-label="Annotated structural inspection canvas"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Overlay Legend / Unmappable Explanation Footer */}
      <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
        {hasReliableOverlays ? (
          <>
            <div className="flex flex-wrap items-center gap-4 text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs border-2 border-red-600 bg-red-600/20 inline-block" />
                <span>RED: Critical-looking visible region</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs border-2 border-amber-600 bg-amber-500/20 inline-block" />
                <span>YELLOW: Moderate visible region</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs border-2 border-dashed border-emerald-600 bg-emerald-600/15 inline-block" />
                <span>GREEN: Intact visible reference (when supported)</span>
              </span>
            </div>
            <span className="text-slate-500">{localizationNote}</span>
          </>
        ) : (
          <div className="flex items-start gap-2.5 text-slate-700">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-slate-900">
                Spatial damage coordinates could not be reliably mapped:{' '}
              </span>
              <span>{localizationNote}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
