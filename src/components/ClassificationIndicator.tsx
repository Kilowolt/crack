import type { DamageClassification } from '../types/inspection';
import { CLASSIFICATION_META } from '../lib/classificationMeta';

interface ClassificationIndicatorProps {
  classification: DamageClassification;
  variant?: 'compact' | 'detailed';
}

export function ClassificationIndicator({
  classification,
  variant = 'compact',
}: ClassificationIndicatorProps) {
  const meta = CLASSIFICATION_META[classification];

  if (variant === 'detailed') {
    return (
      <div
        className={`rounded-lg border p-4 ${meta.bgClass} ${meta.borderClass}`}
        role="status"
        aria-label={meta.fullLabel}
      >
        <div className="flex items-center gap-2.5 mb-1.5">
          <span
            className={`font-mono text-xs font-semibold tracking-wide ${meta.textClass}`}
            aria-hidden="true"
          >
            {meta.markerSymbol}
          </span>
          <span className={`font-display text-sm font-semibold ${meta.textClass}`}>
            {meta.fullLabel}
          </span>
        </div>
        <p className="text-sm text-slate-700 leading-relaxed">{meta.description}</p>
      </div>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
    >
      <span className="font-mono text-[10px]" aria-hidden="true">
        {meta.markerSymbol}
      </span>
      <span className="font-mono font-semibold">{meta.code}</span>
      <span className="text-slate-400" aria-hidden="true">
        ·
      </span>
      <span>{meta.shortLabel}</span>
    </span>
  );
}
