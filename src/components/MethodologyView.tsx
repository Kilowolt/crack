import { AlertTriangle, CheckCircle2, Layers, ShieldCheck } from 'lucide-react';
import { CLASSIFICATION_META } from '../lib/classificationMeta';
import type { DamageClassification } from '../types/inspection';
import { ClassificationIndicator } from './ClassificationIndicator';

const CLASSES: DamageClassification[] = ['RED', 'YELLOW', 'GREEN', 'GRAY'];

export function MethodologyView() {
  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
          Safety Framework & Visual Classification Methodology
        </h1>
        <p className="text-sm text-slate-600 mt-1 leading-relaxed max-w-3xl">
          Structural AI Inspector is an educational and preliminary visual screening platform.
          Understanding what photograph-based AI analysis can and cannot establish is essential for
          responsible infrastructure documentation.
        </p>
      </div>

      {/* Four Preliminary Damage Categories */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Four Preliminary Visual Damage Categories
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Categories describe visible photographic cues only — never structural failure or
            collapse probabilities
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {CLASSES.map((code) => (
            <ClassificationIndicator
              key={code}
              classification={code}
              variant="detailed"
            />
          ))}
        </div>
      </section>

      {/* Core Engineering Reliability Guardrails */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-slate-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <h3 className="text-sm font-semibold">No Collapse Prediction</h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            A 2D photograph cannot reveal subsurface rebar corrosion, foundation settlement,
            internal concrete delamination, or live load margins. Model confidence reflects visual
            clarity of the image feature, never probability of failure.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-slate-900">
            <Layers className="w-4 h-4 text-[#1D375E] shrink-0" />
            <h3 className="text-sm font-semibold">Validated Coordinate Overlays</h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Bounding boxes are drawn on the Canvas exclusively when Gemini returns valid normalized
            coordinates within strict geometric bounds. When a photo is blurry, dark, or ambiguous,
            overlays are suppressed and explained transparently.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-slate-900">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <h3 className="text-sm font-semibold">Qualified Engineer Verification</h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Not every crack is structurally dangerous, and the absence of visible cracks never
            proves a structure is safe. All structural safety decisions require hands-on evaluation
            by a licensed structural engineer (PE / SE).
          </p>
        </div>
      </section>

      {/* Photography Capture Checklist */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900 mb-3">
          Field Photography Best Practices for Preliminary Screening
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-700">
          {[
            'Capture evenly lit daytime photographs without harsh glare or heavy backlighting.',
            'Keep the camera square to the structural face to reduce perspective distortion.',
            'Include surrounding structural context (joints, bearings, corners) alongside close-ups.',
            'Avoid motion blur, rain droplets on the lens, or heavy foliage obscuring the surface.',
          ].map((tip, idx) => (
            <div key={idx} className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <CheckCircle2 className="w-4 h-4 text-[#1D375E] shrink-0 mt-0.5" />
              <span className="leading-relaxed">{tip}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
