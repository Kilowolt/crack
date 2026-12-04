import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  RefreshCw,
  ScanSearch,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  InspectionRecord,
  SampleInspectionImage,
  StructuralAnalysisResult,
} from '../types/inspection';
import {
  loadSampleForInspection,
  prepareFileForInspection,
  type PreparedImage,
} from '../lib/imageProcessing';
import { SAMPLE_INSPECTION_IMAGES } from '../lib/samples';

interface NewInspectionViewProps {
  preselectedSample: SampleInspectionImage | null;
  onClearPreselectedSample: () => void;
  isSignedIn: boolean;
  onAnalysisComplete: (
    analysis: StructuralAnalysisResult,
    prepared: PreparedImage,
    userNotes: string
  ) => Promise<InspectionRecord>;
}

const STRUCTURE_OPTIONS = [
  '',
  'Concrete bridge or overpass pier',
  'Reinforced concrete building facade',
  'Masonry / brick exterior wall',
  'Roadway pavement or deck slab',
  'Concrete retaining wall or abutment',
  'Parking structure column or beam',
  'Other civil infrastructure',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function NewInspectionView({
  preselectedSample,
  onClearPreselectedSample,
  isSignedIn,
  onAnalysisComplete,
}: NewInspectionViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [preparedImage, setPreparedImage] = useState<PreparedImage | null>(null);
  const [structureHint, setStructureHint] = useState('');
  const [userNotes, setUserNotes] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileSelection = useCallback(async (file: File) => {
    setErrorMsg(null);
    try {
      const prepared = await prepareFileForInspection(file);
      setPreparedImage(prepared);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process selected image.');
    }
  }, []);

  const handleLoadSample = useCallback(async (sample: SampleInspectionImage) => {
    setErrorMsg(null);
    setLoadingSampleId(sample.id);
    try {
      const prepared = await loadSampleForInspection(sample);
      setPreparedImage(prepared);
      setStructureHint(sample.structureHint);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load sample image.');
    } finally {
      setLoadingSampleId(null);
    }
  }, []);

  useEffect(() => {
    if (preselectedSample) {
      void handleLoadSample(preselectedSample);
      onClearPreselectedSample();
    }
  }, [preselectedSample, handleLoadSample, onClearPreselectedSample]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFileSelection(file);
    }
  };

  const handleRemoveImage = () => {
    setPreparedImage(null);
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmitAnalysis = async () => {
    if (!preparedImage || analyzing) return;
    setErrorMsg(null);
    setAnalyzing(true);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          imageBase64: preparedImage.analysisBase64,
          mimeType: preparedImage.mimeType,
          structureHint: structureHint.trim() || undefined,
          userNotes: userNotes.trim() || undefined,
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
        throw new Error(
          looksLikeHtml
            ? 'The inspection server is momentarily busy or timed out. Please retry in a few seconds.'
            : `Unexpected response from inspection server (HTTP ${response.status}).`
        );
      }

      if (!response.ok || !data?.analysis) {
        throw new Error(data?.error || `Server returned HTTP ${response.status}`);
      }

      await onAnalysisComplete(data.analysis, preparedImage, userNotes);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Structural visual analysis could not be completed. Please try again.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            New Structural Visual Inspection
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Upload a clear JPG or PNG photograph of a structure to run server-side Gemini visual
            defect screening and Canvas overlay localization.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3 text-sm text-red-800"
        >
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Inspection Error</p>
            <p className="mt-0.5 text-red-700">{errorMsg}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Primary Upload & Submission Form */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,image/jpeg,image/png"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void handleFileSelection(file);
              }
            }}
          />

          {!preparedImage ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`border-2 border-dashed rounded-xl px-6 py-16 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[#1D375E] bg-slate-50'
                  : 'border-slate-300 hover:border-[#1D375E] hover:bg-slate-50/70'
              }`}
            >
              <div className="w-12 h-12 mx-auto rounded-xl bg-[#0B1628] text-white flex items-center justify-center mb-4">
                <Upload className="w-5 h-5" />
              </div>
              <p className="text-base font-semibold text-slate-900">
                Drop an infrastructure photograph here, or click to browse
              </p>
              <p className="text-xs text-slate-500 mt-2">
                Accepted formats: JPG, JPEG, PNG · Maximum file size: 10 MB
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {preparedImage.fileName}
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                    {preparedImage.width} × {preparedImage.height} px ·{' '}
                    {formatBytes(preparedImage.fileSizeBytes)} · {preparedImage.mimeType}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Replace Image
                  </button>
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={handleRemoveImage}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              </div>

              <div className="bg-[#0B1628] rounded-xl overflow-hidden flex items-center justify-center p-4 max-h-[420px]">
                <img
                  src={preparedImage.previewDataUrl}
                  alt={`Preview of ${preparedImage.fileName}`}
                  referrerPolicy="no-referrer"
                  className="max-h-[380px] w-auto max-w-full object-contain rounded"
                />
              </div>
            </div>
          )}

          {/* Optional Inspection Context */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
            <div>
              <label
                htmlFor="structure-hint"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Structure Context (Optional)
              </label>
              <select
                id="structure-hint"
                value={STRUCTURE_OPTIONS.includes(structureHint) ? structureHint : ''}
                onChange={(e) => setStructureHint(e.target.value)}
                disabled={analyzing}
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D375E]/30 focus:border-[#1D375E]"
              >
                <option value="">Auto-detect from photograph</option>
                {STRUCTURE_OPTIONS.filter(Boolean).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="field-notes"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Field Notes (Optional, max 500 chars)
              </label>
              <input
                id="field-notes"
                type="text"
                maxLength={500}
                value={userNotes}
                onChange={(e) => setUserNotes(e.target.value)}
                disabled={analyzing}
                placeholder="e.g., North abutment pier, east elevation after rain"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D375E]/30 focus:border-[#1D375E]"
              />
            </div>
          </div>

          {/* Submit Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-200">
            <p className="text-xs text-slate-500 max-w-md">
              {isSignedIn
                ? 'Validated reports are saved automatically to your private Firebase Firestore history.'
                : 'You are in guest mode. Analysis runs live via Gemini; sign in with Google to save reports permanently.'}
            </p>

            <button
              type="button"
              disabled={!preparedImage || analyzing}
              onClick={handleSubmitAnalysis}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0B1628] rounded-lg hover:bg-[#132542] disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Analyzing with Gemini Vision...
                </>
              ) : (
                <>
                  <ScanSearch className="w-4 h-4" />
                  Submit for AI Analysis
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right: Built-In Field Samples & Safety Scope */}
        <div className="lg:col-span-4 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900">Sample Test Photographs</h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Load any built-in sample image to test real Gemini analysis across damaged, intact,
              and low-clarity photography.
            </p>

            <div className="mt-4 space-y-2.5">
              {SAMPLE_INSPECTION_IMAGES.map((sample) => {
                const isBusy = loadingSampleId === sample.id;
                const isLoaded = preparedImage?.fileName === sample.fileName;
                return (
                  <button
                    key={sample.id}
                    type="button"
                    disabled={analyzing || isBusy}
                    onClick={() => void handleLoadSample(sample)}
                    className={`w-full text-left p-2.5 rounded-lg border transition-colors flex items-center gap-3 ${
                      isLoaded
                        ? 'border-[#1D375E] bg-slate-50'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/70'
                    }`}
                  >
                    <img
                      src={sample.assetUrl}
                      alt={sample.title}
                      referrerPolicy="no-referrer"
                      className="w-16 h-12 rounded object-cover border border-slate-200 shrink-0 bg-slate-100"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {sample.title}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                        {sample.expectedScenario}
                      </p>
                    </div>
                    {isBusy && <Loader2 className="w-4 h-4 text-slate-500 animate-spin shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center gap-2 text-slate-900 mb-2">
              <ShieldAlert className="w-4 h-4 text-slate-700 shrink-0" />
              <h2 className="text-sm font-semibold">Inspection Scope & Limitations</h2>
            </div>
            <ul className="space-y-2 text-xs text-slate-600 leading-relaxed list-disc pl-4">
              <li>
                Provides educational and preliminary visual defect screening only—never a certified
                structural safety verdict.
              </li>
              <li>
                Never estimates collapse probability or unmeasured crack depths from a photograph.
              </li>
              <li>
                Blurry, dark, or obstructed photos are classified as GRAY (Inconclusive) without
                synthetic bounding boxes.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
