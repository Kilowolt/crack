import type { DamageClassification, FindingCategory, FindingSeverity, ObservationConfidence } from '../types/inspection';

export interface ClassificationMeta {
  code: DamageClassification;
  shortLabel: string;
  fullLabel: string;
  description: string;
  accentHex: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  barClass: string;
  markerSymbol: string;
}

export const CLASSIFICATION_META: Record<DamageClassification, ClassificationMeta> = {
  RED: {
    code: 'RED',
    shortLabel: 'Critical-Looking',
    fullLabel: 'RED — Critical-Looking Visible Damage',
    description:
      'Severe-looking visible deterioration or cracking observed. Urgent evaluation by a licensed structural engineer is recommended.',
    accentHex: '#DC2626',
    bgClass: 'bg-red-50',
    textClass: 'text-red-800',
    borderClass: 'border-red-200',
    barClass: 'bg-red-600',
    markerSymbol: '▲',
  },
  YELLOW: {
    code: 'YELLOW',
    shortLabel: 'Moderate Visible',
    fullLabel: 'YELLOW — Moderate Visible Damage',
    description:
      'Moderate visible cracking, weathering, or surface distress detected. Further technical inspection is recommended.',
    accentHex: '#D97706',
    bgClass: 'bg-amber-50',
    textClass: 'text-amber-800',
    borderClass: 'border-amber-200',
    barClass: 'bg-amber-500',
    markerSymbol: '◆',
  },
  GREEN: {
    code: 'GREEN',
    shortLabel: 'No Significant Visible',
    fullLabel: 'GREEN — No Significant Visible Damage Detected',
    description:
      'No major visible damage detected in the clear visible regions. Visual screening alone does not guarantee structural safety.',
    accentHex: '#16A34A',
    bgClass: 'bg-emerald-50',
    textClass: 'text-emerald-800',
    borderClass: 'border-emerald-200',
    barClass: 'bg-emerald-600',
    markerSymbol: '●',
  },
  GRAY: {
    code: 'GRAY',
    shortLabel: 'Inconclusive',
    fullLabel: 'GRAY — Inconclusive / Insufficient Information',
    description:
      'Lighting, focus, weather, angle, or visual obstruction prevents reliable preliminary damage classification.',
    accentHex: '#64748B',
    bgClass: 'bg-slate-100',
    textClass: 'text-slate-700',
    borderClass: 'border-slate-300',
    barClass: 'bg-slate-500',
    markerSymbol: '■',
  },
};

export const CATEGORY_LABELS: Record<FindingCategory, string> = {
  surface_damage: 'Visible Surface Damage',
  potentially_structural: 'Potentially Structural',
  moisture_deterioration: 'Moisture / Deterioration',
  inconclusive_feature: 'Inconclusive Feature',
  intact_reference: 'Intact Visible Region',
};

export const SEVERITY_LABELS: Record<FindingSeverity, string> = {
  critical: 'Critical-looking',
  moderate: 'Moderate',
  minor: 'Minor / Surface',
  none: 'No damage',
  inconclusive: 'Inconclusive',
};

export const CONFIDENCE_LABELS: Record<ObservationConfidence, string> = {
  high: 'High visual clarity',
  medium: 'Moderate visual clarity',
  low: 'Low visual clarity',
};

export function formatInspectionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
