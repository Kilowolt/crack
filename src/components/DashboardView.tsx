import { ArrowRight, Camera, FileSearch, Plus, ShieldAlert } from 'lucide-react';
import type { DamageClassification, InspectionRecord, SampleInspectionImage } from '../types/inspection';
import { CLASSIFICATION_META, formatInspectionDate } from '../lib/classificationMeta';
import { SAMPLE_INSPECTION_IMAGES } from '../lib/samples';
import { ClassificationIndicator } from './ClassificationIndicator';

interface DashboardViewProps {
  inspections: InspectionRecord[];
  loading: boolean;
  isSignedIn: boolean;
  onStartNewInspection: () => void;
  onSelectSampleForInspection: (sample: SampleInspectionImage) => void;
  onOpenReport: (record: InspectionRecord) => void;
  onOpenHistory: () => void;
  onSignIn: () => void;
}

const ORDERED_CLASSES: DamageClassification[] = ['RED', 'YELLOW', 'GREEN', 'GRAY'];

export function DashboardView({
  inspections,
  loading,
  isSignedIn,
  onStartNewInspection,
  onSelectSampleForInspection,
  onOpenReport,
  onOpenHistory,
  onSignIn,
}: DashboardViewProps) {
  const totalAnalyzed = inspections.length;
  const totalSuspectedDetections = inspections.reduce(
    (sum, item) => sum + (item.suspectedDamageCount || 0),
    0
  );

  const counts: Record<DamageClassification, number> = {
    RED: 0,
    YELLOW: 0,
    GREEN: 0,
    GRAY: 0,
  };
  for (const item of inspections) {
    if (item.classification in counts) {
      counts[item.classification] += 1;
    }
  }

  const recentReports = inspections.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Primary Overview Header */}
      <section className="bg-[#0B1628] text-white rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-slate-300 tracking-wide mb-2">
            Preliminary Infrastructure Visual Screening
          </p>
          <h1
            className="text-2xl sm:text-3xl font-semibold tracking-tight text-white leading-tight"
            style={{ textWrap: 'balance' }}
          >
            Structural AI Inspection Command Center
          </h1>
          <p className="text-sm text-slate-300 mt-2.5 leading-relaxed max-w-xl">
            Upload photographs of bridges, buildings, retaining walls, or roadways for structured
            Gemini visual defect screening, color-coded Canvas overlays, and archived engineering
            documentation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onStartNewInspection}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0B1628] bg-white rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Start New Inspection
          </button>
          {!isSignedIn && (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-white/10 border border-white/20 rounded-lg hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
            >
              Sign In to Sync History
            </button>
          )}
        </div>
      </section>

      {/* 4-Column Quantitative KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Inspection Metrics">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Images Analyzed</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {loading ? '—' : totalAnalyzed}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {isSignedIn ? 'Synced to Firebase Firestore' : 'Active browser session'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Suspected Damage Detections</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {loading ? '—' : totalSuspectedDetections}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Visible cracks, spalling & deterioration
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Critical-Looking (RED)</p>
            <span className="font-mono text-xs font-semibold text-red-700" aria-hidden="true">
              ▲ RED
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-red-700 tabular-nums">
            {loading ? '—' : counts.RED}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Flagged for urgent PE assessment</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Moderate Visible (YELLOW)</p>
            <span className="font-mono text-xs font-semibold text-amber-700" aria-hidden="true">
              ◆ YEL
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-amber-700 tabular-nums">
            {loading ? '—' : counts.YELLOW}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Flagged for follow-up inspection</p>
        </div>
      </section>

      {/* Main Two-Column Analytical Workspace */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Recent Inspection Reports */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Recent Inspection Reports</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Preliminary visual assessments ordered by most recent analysis
              </p>
            </div>
            {inspections.length > 0 && (
              <button
                type="button"
                onClick={onOpenHistory}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1D375E] hover:text-[#0B1628] whitespace-nowrap shrink-0"
              >
                View All
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex-1">
            {loading ? (
              <div className="divide-y divide-slate-100 px-6 py-2">
                {[1, 2, 3, 4].map((row) => (
                  <div key={row} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-9 rounded bg-slate-100 animate-pulse" />
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-40 bg-slate-100 rounded animate-pulse" />
                        <div className="h-3 w-28 bg-slate-100 rounded animate-pulse" />
                      </div>
                    </div>
                    <div className="h-6 w-28 bg-slate-100 rounded animate-pulse" />
                  </div>
                ))}
              </div>
            ) : recentReports.length === 0 ? (
              <div className="px-6 py-14 text-center flex flex-col items-center">
                <div className="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 mb-3">
                  <FileSearch className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">No inspection reports yet</h3>
                <p className="text-xs text-slate-500 mt-1.5 max-w-sm leading-relaxed">
                  Upload a structural photograph or launch one of the built-in field test images
                  below to generate your first Gemini visual inspection report.
                </p>
                <button
                  type="button"
                  onClick={onStartNewInspection}
                  className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1628] rounded-lg hover:bg-[#132542] transition-colors whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Upload Structure Photo
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 pl-6 pr-3">Structure & Image</th>
                      <th className="py-2.5 px-3">Classification</th>
                      <th className="py-2.5 px-3 text-right">Detections</th>
                      <th className="py-2.5 pl-3 pr-6 text-right">Analyzed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {recentReports.map((record) => (
                      <tr
                        key={record.id}
                        onClick={() => onOpenReport(record)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <td className="py-3 pl-6 pr-3">
                          <div className="flex items-center gap-3 min-w-[200px]">
                            <img
                              src={record.imageThumbnail}
                              alt={record.structureType}
                              referrerPolicy="no-referrer"
                              className="w-12 h-9 rounded object-cover border border-slate-200 shrink-0 bg-slate-100"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 truncate max-w-[220px]">
                                {record.structureType}
                              </p>
                              <p className="text-xs text-slate-500 font-mono truncate max-w-[220px]">
                                {record.imageFileName}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <ClassificationIndicator classification={record.classification} />
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {record.suspectedDamageCount}
                        </td>
                        <td className="py-3 pl-3 pr-6 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatInspectionDate(record.analyzedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right: Damage Classification Statistics */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Damage Classification Statistics
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Preliminary visual categories — not structural collapse probabilities
            </p>
          </div>

          <div className="p-6 space-y-5 flex-1">
            {ORDERED_CLASSES.map((code) => {
              const meta = CLASSIFICATION_META[code];
              const count = counts[code];
              const pct = totalAnalyzed > 0 ? Math.round((count / totalAnalyzed) * 100) : 0;

              return (
                <div key={code} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`font-mono font-semibold ${meta.textClass}`}>
                        {meta.markerSymbol} {meta.code}
                      </span>
                      <span className="text-slate-700 font-medium truncate">{meta.shortLabel}</span>
                    </div>
                    <div className="font-mono text-slate-600 tabular-nums shrink-0">
                      {count} <span className="text-slate-400">({pct}%)</span>
                    </div>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${meta.barClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">{meta.description}</p>
                </div>
              );
            })}
          </div>

          <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-600">
            <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <span>
              Educational and preliminary screening tool only. Always engage a qualified licensed
              structural engineer to assess structural safety.
            </span>
          </div>
        </div>
      </section>

      {/* Quick-Launch Field Test Photographs */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Field Validation Test Library
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select a sample photograph to run real server-side Gemini visual analysis across
              critical, moderate, intact, and unclear image conditions
            </p>
          </div>
          <button
            type="button"
            onClick={onStartNewInspection}
            className="text-xs font-medium text-[#1D375E] hover:text-[#0B1628] whitespace-nowrap"
          >
            Or upload custom JPG / PNG →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {SAMPLE_INSPECTION_IMAGES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => onSelectSampleForInspection(sample)}
              className="group text-left border border-slate-200 rounded-lg overflow-hidden hover:border-[#1D375E] transition-colors bg-white flex flex-col"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                <img
                  src={sample.assetUrl}
                  alt={sample.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                />
              </div>
              <div className="p-3.5 flex-1 flex flex-col justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900 group-hover:text-[#1D375E]">
                    {sample.title}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{sample.subtitle}</p>
                </div>
                <p className="text-xs font-medium text-[#1D375E] mt-3">
                  Load & Analyze →
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
