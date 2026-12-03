import type { CrackType, FindingCategory, FindingSeverity, SolutionUrgency } from '../types/inspection';

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface CrackTypeDefinition {
  type: CrackType;
  code: string;
  name: string;
  shortName: string;
  markerSymbol: string;
  colorName: string;
  commonSigns: string;
  lightRgb: RgbColor;
  darkRgb: RgbColor;
  dashed: boolean;
}

export const CRACK_TYPE_DEFINITIONS: Record<CrackType, CrackTypeDefinition> = {
  structural_crack: {
    type: 'structural_crack',
    code: 'STR',
    name: 'Structural / Shear Crack',
    shortName: 'Structural Crack',
    markerSymbol: '▲',
    colorName: 'Red',
    commonSigns:
      'Wide open fractures, diagonal 45° shear cracks, vertical/splitting cracks over bearings or corbels, full-depth girder cracks, offset edges, crushed support concrete.',
    lightRgb: { r: 252, g: 165, b: 165 }, // Light Coral Red
    darkRgb: { r: 127, g: 17, b: 29 },    // Deep Dark Crimson
    dashed: false,
  },
  spalling_corrosion: {
    type: 'spalling_corrosion',
    code: 'SPL',
    name: 'Spalling & Rebar Corrosion',
    shortName: 'Spalling / Rebar',
    markerSymbol: '◆',
    colorName: 'Orange',
    commonSigns:
      'Missing/flaking concrete cover, exposed rough aggregate or honeycombing, rusted exposed rebar or stirrups, dark rust streaks, crumbled edges, detached concrete chunks.',
    lightRgb: { r: 253, g: 186, b: 116 }, // Light Apricot Orange
    darkRgb: { r: 124, g: 45, b: 18 },    // Deep Dark Burnt Rust
    dashed: false,
  },
  surface_map_crack: {
    type: 'surface_map_crack',
    code: 'MAP',
    name: 'Surface / Hairline / Map Crack',
    shortName: 'Surface / Map',
    markerSymbol: '●',
    colorName: 'Blue',
    commonSigns:
      'Narrow hairline fissures without offset, interconnected web/polygonal map cracking (shrinkage or ASR), shallow crazing, faint moisture halo or mild white efflorescence.',
    lightRgb: { r: 125, g: 211, b: 252 }, // Light Sky Blue
    darkRgb: { r: 30, g: 58, b: 138 },    // Deep Dark Navy Blue
    dashed: false,
  },
  intact_concrete: {
    type: 'intact_concrete',
    code: 'INT',
    name: 'Intact Concrete Surface',
    shortName: 'Intact Surface',
    markerSymbol: '■',
    colorName: 'Green',
    commonSigns:
      'Uniform concrete wall, pier, deck, or soffit; clean formwork lines, tie-rod holes, and intentional expansion joints with no visible cracking or spalling.',
    lightRgb: { r: 134, g: 239, b: 172 }, // Light Mint Green
    darkRgb: { r: 22, g: 101, b: 52 },    // Deep Forest Green
    dashed: true,
  },
  inconclusive: {
    type: 'inconclusive',
    code: 'INC',
    name: 'Inconclusive Region',
    shortName: 'Inconclusive',
    markerSymbol: '◌',
    colorName: 'Slate',
    commonSigns: 'Shadows, blur, glare, foliage, or unclear marks that require closer inspection.',
    lightRgb: { r: 148, g: 163, b: 184 },
    darkRgb: { r: 71, g: 85, b: 105 },
    dashed: true,
  },
};

export const PRIMARY_CRACK_TYPES: CrackType[] = [
  'structural_crack',
  'spalling_corrosion',
  'surface_map_crack',
  'intact_concrete',
];

export const URGENCY_META: Record<
  SolutionUrgency,
  { label: string; bgClass: string; textClass: string; borderClass: string }
> = {
  immediate: {
    label: 'Urgent Action',
    bgClass: 'bg-red-950/75',
    textClass: 'text-red-200',
    borderClass: 'border-red-500/50',
  },
  short_term: {
    label: 'Repair / Inspect Soon',
    bgClass: 'bg-amber-950/75',
    textClass: 'text-amber-200',
    borderClass: 'border-amber-500/50',
  },
  routine: {
    label: 'Monitor / Routine',
    bgClass: 'bg-emerald-950/70',
    textClass: 'text-emerald-200',
    borderClass: 'border-emerald-500/45',
  },
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function rgbCss(c: RgbColor, alpha?: number): string {
  if (alpha === undefined) {
    return `rgb(${c.r}, ${c.g}, ${c.b})`;
  }
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})`;
}

/**
 * Infers a CrackType for backward compatibility with older records or missing fields.
 */
export function resolveCrackType(
  crackType: CrackType | undefined,
  category: FindingCategory,
  defectType: string
): CrackType {
  if (crackType && crackType in CRACK_TYPE_DEFINITIONS) {
    return crackType;
  }
  const lower = defectType.toLowerCase();
  if (
    lower.includes('spall') ||
    lower.includes('rebar') ||
    lower.includes('corros') ||
    lower.includes('delamin') ||
    lower.includes('rust') ||
    lower.includes('honeycomb')
  ) {
    return 'spalling_corrosion';
  }
  if (category === 'potentially_structural' || lower.includes('shear') || lower.includes('structural')) {
    return 'structural_crack';
  }
  if (category === 'intact_reference') {
    return 'intact_concrete';
  }
  if (category === 'inconclusive_feature') {
    return 'inconclusive';
  }
  return 'surface_map_crack';
}

/**
 * Resolves a numeric collapse-warning severity level in [0, 1] used to darken colors.
 */
export function resolveCollapseWarningLevel(
  level: number | undefined,
  severity: FindingSeverity,
  crackType: CrackType
): number {
  if (typeof level === 'number' && Number.isFinite(level)) {
    return clamp01(level);
  }
  if (crackType === 'intact_concrete') return 0.08;
  switch (severity) {
    case 'critical':
      return 0.88;
    case 'moderate':
      return 0.52;
    case 'minor':
      return 0.22;
    case 'none':
      return 0.08;
    default:
      return 0.25;
  }
}

export interface SeverityColorPalette {
  stroke: string;
  depthRail: string;
  fill: string;
  tagBg: string;
  tagText: string;
  tagBorder: string;
  swatchGradient: string;
  level: number;
  levelPercent: number;
  warningTier: string;
  strokeWeightMultiplier: number;
}

/**
 * Smoothly darkens the assigned color family as collapse-warning distress rises from 0.0 to 1.0.
 */
export function getCrackColorPalette(
  crackType: CrackType,
  collapseWarningLevel: number
): SeverityColorPalette {
  const def = CRACK_TYPE_DEFINITIONS[crackType] ?? CRACK_TYPE_DEFINITIONS.inconclusive;
  const t = clamp01(collapseWarningLevel);

  const mainRgb: RgbColor = {
    r: lerpChannel(def.lightRgb.r, def.darkRgb.r, t),
    g: lerpChannel(def.lightRgb.g, def.darkRgb.g, t),
    b: lerpChannel(def.lightRgb.b, def.darkRgb.b, t),
  };

  // Slightly lighter edge highlight for dark strokes so dark-crimson / dark-rust stay crisp on dark concrete
  const rimRgb: RgbColor = {
    r: Math.min(255, mainRgb.r + Math.round(28 * t)),
    g: Math.min(255, mainRgb.g + Math.round(18 * t)),
    b: Math.min(255, mainRgb.b + Math.round(18 * t)),
  };

  // Perceived luminance for guaranteed badge text legibility
  const luminance = (0.299 * mainRgb.r + 0.587 * mainRgb.g + 0.114 * mainRgb.b) / 255;
  const tagText = luminance > 0.62 ? '#081120' : '#FFFFFF';

  const warningTier =
    crackType === 'intact_concrete'
      ? 'No Visible Distress'
      : t >= 0.78
        ? 'Severe Collapse Warning'
        : t >= 0.55
          ? 'High Distress Warning'
          : t >= 0.3
            ? 'Moderate Distress'
            : 'Early / Mild';

  return {
    stroke: rgbCss(mainRgb),
    depthRail: rgbCss(rimRgb, 0.78),
    fill: rgbCss(mainRgb, 0.16 + t * 0.18),
    tagBg: rgbCss(mainRgb, 0.94),
    tagText,
    tagBorder: luminance < 0.35 ? 'rgba(255, 255, 255, 0.55)' : 'rgba(8, 17, 32, 0.35)',
    swatchGradient: `linear-gradient(to right, ${rgbCss(def.lightRgb)}, ${rgbCss(def.darkRgb)})`,
    level: t,
    levelPercent: Math.round(t * 100),
    warningTier,
    strokeWeightMultiplier: 1 + t * 0.65,
  };
}
