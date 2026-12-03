import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import type {
  CrackSolutionAdvice,
  CrackType,
  DamageClassification,
  FindingCategory,
  FindingSeverity,
  HandDetection,
  HandDetectionResult,
  ImageQualityAssessment,
  InspectionFinding,
  ObservationConfidence,
  OverlayColor,
  SolutionUrgency,
  StructuralAnalysisResult,
} from '../src/types/inspection.ts';

const MODEL_NAME = 'gemini-3.1-flash-lite';
const FALLBACK_MODEL_NAME = 'gemini-4-hydrogen';

// Tracks models that returned 429 RESOURCE_EXHAUSTED so we skip them during cooldown
const modelQuotaCooldownUntil = new Map<string, number>();

function isModelInQuotaCooldown(model: string): boolean {
  const until = modelQuotaCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelQuotaCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelQuotaExhausted(model: string, errorMessage: string): void {
  const isDailyLimit = /per day|PerDay|daily/i.test(errorMessage);
  const cooldownMs = isDailyLimit ? 60 * 60 * 1000 : 2 * 60 * 1000;
  modelQuotaCooldownUntil.set(model, Date.now() + cooldownMs);
}

const SAFETY_LIMITATION_BASELINE =
  'A photograph alone cannot establish structural safety, internal reinforcement condition, or load-bearing capacity. A qualified licensed structural engineer must perform an on-site evaluation.';

const CrackTypeEnum = z.enum([
  'structural_crack',
  'spalling_corrosion',
  'surface_map_crack',
  'intact_concrete',
  'inconclusive',
]);

const SolutionUrgencyEnum = z.enum(['immediate', 'short_term', 'routine']);

const RawFindingSchema = z.object({
  defectType: z.string().trim().min(1).max(140),
  isPrimary: z.boolean().optional(),
  crackType: CrackTypeEnum,
  category: z.enum([
    'surface_damage',
    'potentially_structural',
    'moisture_deterioration',
    'inconclusive_feature',
    'intact_reference',
  ]),
  description: z.string().trim().min(1).max(600),
  severity: z.enum(['critical', 'moderate', 'minor', 'none', 'inconclusive']),
  collapseWarningLevel: z.number().finite().min(0).max(1),
  collapseIndicators: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
  overlayColor: z.enum(['RED', 'YELLOW', 'GREEN', 'NONE']),
  location: z.string().trim().min(1).max(200),
  confidence: z.enum(['high', 'medium', 'low']),
  recommendedAction: z.string().trim().min(1).max(300),
  suggestedSolution: z.string().trim().min(1).max(450).optional(),
  boundingBox: z.array(z.number().finite()).length(4).optional(),
});

const RawSolutionAdviceSchema = z.object({
  crackType: CrackTypeEnum,
  title: z.string().trim().min(1).max(120),
  urgency: SolutionUrgencyEnum,
  advice: z.string().trim().min(1).max(450),
  suggestedSolution: z.string().trim().min(1).max(500),
});

const RawAnalysisSchema = z.object({
  structureType: z.string().trim().min(1).max(160),
  classification: z.enum(['RED', 'YELLOW', 'GREEN', 'GRAY']),
  overallAssessment: z.string().trim().min(1).max(2000),
  adviceSummary: z.string().trim().min(1).max(900),
  suggestedSolutions: z.array(RawSolutionAdviceSchema).max(6),
  imageQualityAssessment: z.enum(['clear', 'partially_obscured', 'insufficient']),
  localizationReliable: z.boolean(),
  localizationNote: z.string().trim().min(1).max(600),
  findings: z.array(RawFindingSchema).max(20),
  recommendedNextSteps: z.array(z.string().trim().min(1).max(300)).min(1).max(12),
  limitations: z.array(z.string().trim().min(1).max(350)).min(1).max(12),
});

let cachedAi: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Please verify the key in Settings > Secrets.'
    );
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

function validateBoundingBox(
  box: number[] | undefined
): [number, number, number, number] | undefined {
  if (!box || box.length !== 4) {
    return undefined;
  }
  const [ymin, xmin, ymax, xmax] = box.map((v) => Math.round(v));
  if (
    !Number.isFinite(ymin) ||
    !Number.isFinite(xmin) ||
    !Number.isFinite(ymax) ||
    !Number.isFinite(xmax)
  ) {
    return undefined;
  }
  if (ymin < 0 || xmin < 0 || ymax > 1000 || xmax > 1000) {
    return undefined;
  }
  // Reject tiny or inverted boxes (minimum 1.5% width & height on 0..1000 scale)
  if (ymax - ymin < 15 || xmax - xmin < 15) {
    return undefined;
  }
  // Reject full-frame placeholder boxes that don't actually localize a region
  if (ymin <= 5 && xmin <= 5 && ymax >= 995 && xmax >= 995) {
    return undefined;
  }
  return [ymin, xmin, ymax, xmax];
}

function sanitizeOverlayColor(
  rawColor: OverlayColor,
  severity: FindingSeverity,
  category: FindingCategory,
  classification: DamageClassification,
  crackType: CrackType
): OverlayColor {
  if (classification === 'GRAY' || severity === 'inconclusive' || crackType === 'inconclusive') {
    return 'NONE';
  }
  if (crackType === 'intact_concrete') {
    return rawColor === 'GREEN' || category === 'intact_reference' ? 'GREEN' : 'NONE';
  }
  if (severity === 'critical') {
    return 'RED';
  }
  if (severity === 'moderate' || severity === 'minor') {
    return rawColor === 'RED' ? 'RED' : 'YELLOW';
  }
  return 'YELLOW';
}

const SYSTEM_INSTRUCTION = `You are an educational and preliminary visual civil-infrastructure inspection assistant for "Structural AI Inspector".
Analyze the uploaded photograph of a concrete wall, bridge, pier, girder, road deck, or other structure and return ONLY structured JSON matching the requested schema.

THE 4 LEARNED CONCRETE WALL / STRUCTURE CONDITION TYPES & THEIR COMMON VISUAL SIGNS:
You must classify every detected region into one of these 4 primary concrete condition types (or "inconclusive" only if obscured/unclear):

1. "structural_crack" — Structural / Shear / Bearing Cracks (Color family: Red, light -> dark crimson with collapse-warning distress):
   - Common visual signs: Wide open fractures, diagonal (~45°) shear cracks cutting across walls/beams/girders, vertical or splitting cracks directly over bearing seats or dapped-end corbels, full-depth through-cracks on girders or slabs, offset/displaced crack edges, crushed concrete at joints/supports, extensive wide branching deck fractures.
   - Collapse-warning escalation signs (drives collapseWarningLevel toward 0.80–1.00): Full-depth diagonal shear fracture across a load-bearing member, shattered/crushed bearing seat or corbel, gaping offset displacement, wide fracture intersecting supports/joints.

2. "spalling_corrosion" — Spalling / Delamination & Rebar Corrosion (Color family: Orange, light -> dark burnt rust with collapse-warning distress):
   - Common visual signs: Flaking or missing concrete cover, exposed coarse aggregate and honeycombing, exposed corroded/rusted steel rebar bars or stirrups, dark orange/brown rust bleeding streaks, crumbled deck/curb/beam edges, detached concrete chunks, calcification/white efflorescence around wet spall pockets.
   - Collapse-warning escalation signs (drives collapseWarningLevel toward 0.75–1.00): Deep structural section loss on columns/pier caps/girders, heavily rusted/pitted or buckled exposed main reinforcing cage, loss of bond along full bar lengths, large detached concrete blocks.

3. "surface_map_crack" — Surface / Hairline / Shrinkage & Map Cracking (Color family: Blue, light sky blue -> dark navy blue as distress intensifies):
   - Common visual signs: Thin narrow hairline fissures without edge offset, interconnected polygonal web-like map cracking (crazing / alkali-silica reaction pattern across walls or decks), shallow linear shrinkage cracks on finished concrete, faint moisture halo or mild white efflorescence along narrow lines without exposed rebar.
   - Escalation signs: Usually 0.12–0.45 collapseWarningLevel; rises toward 0.50–0.68 only when dense widening map networks show active rust staining or edge flaking transitioning toward delamination.

4. "intact_concrete" — Intact / No Significant Visible Cracks (Color family: Green):
   - Common visual signs: Smooth uniform concrete walls, decks, piers, girders, or soffits; clean formwork panel lines, tie-rod holes, and straight intentional construction/expansion joints; minor superficial weathering or water shadows without cracks, spalling, or rust staining.
   - collapseWarningLevel stays very low (0.02–0.12).

MAIN CRACK FIRST RULE (HIGHEST PRIORITY — NEVER SKIP THE MAIN CRACK):
- Before looking for small secondary defects, scan the ENTIRE photograph to locate the single MOST PROMINENT, WIDEST, LONGEST, or MOST STRUCTURALLY SIGNIFICANT crack or damaged region (the MAIN CRACK / primary defect).
- You MUST report this main crack FIRST as findings[0] with "isPrimary": true.
- The main crack's boundingBox [ymin, xmin, ymax, xmax] MUST tightly enclose the ENTIRE visible path of that main crack from its start point to its end point (for example, if a major crack runs diagonally or vertically across most of the wall or beam, the box must cover the full crack trajectory — NEVER box only a small corner or fragment of it, and NEVER ignore the obvious main crack to only label minor background cracks, small stains, or secondary edge marks!).
- If the image is clear and intact ("GREEN" / intact_concrete), mark the main visible concrete surface with "isPrimary": true.

MULTI-TYPE SEPARATION RULE (SECOND PASS — AFTER THE MAIN CRACK):
- Multiple crack types frequently appear in the SAME photograph (for example: a wide structural main crack alongside nearby spalling with exposed rebar, or concrete spalling surrounded by surface/map cracking and efflorescence).
- AFTER you have completely boxed the MAIN CRACK ("isPrimary": true), scan for any OTHER clearly distinct crack types or separate damaged zones and add them as separate findings with "isPrimary": false and their own tight, distinct boundingBox coordinates [ymin, xmin, ymax, xmax].
- Never omit the main crack when adding secondary crack types, and do not clutter the image with tiny irrelevant spots or shadows that distract from the main crack.

COLLAPSE-WARNING SEVERITY SCORE (collapseWarningLevel: 0.00 to 1.00):
- This score controls how DARK the crack type's assigned color becomes on screen (light = early/mild, dark = strong visible signs of possible collapse/structural distress).
- 0.00–0.25: Mild/early visible condition (intact surface, fine isolated hairline crack, minor crazing).
- 0.26–0.55: Moderate visible deterioration (widening map cracks, localized shallow spalling without heavy steel loss, moisture/efflorescence along cracks).
- 0.56–0.79: High visible distress (wide structural crack, deep spalling with exposed rusted rebar, crumbled beam/curb edge).
- 0.80–1.00: Severe visible collapse-warning signs (full-depth diagonal shear fracture, crushed bearing/corbel seat, severe column/girder section loss with exposed/buckled main reinforcement cage, offset/gaping structural fracture).
- NEVER frame collapseWarningLevel as a certified mathematical probability of collapse; frame it strictly as visible structural distress / collapse-warning severity requiring licensed structural engineer verification.

ADVICE & SUGGESTED SOLUTIONS (REQUIRED):
- Provide a clear, practical "adviceSummary" tailored to the exact combination of crack types seen in this photograph.
- Populate "suggestedSolutions" with one entry per distinct crackType detected (ordered most urgent first), giving concrete civil-engineering advice and realistic repair/mitigation solutions:
  - Severe structural_crack: Immediate load/traffic restriction or exclusion zone, temporary shoring if load-bearing, urgent licensed structural engineer inspection, crack-width monitoring gauges, structural epoxy injection / FRP carbon-fiber wrap / external post-tensioning or bearing seat reconstruction.
  - spalling_corrosion: Sound/hammer-tap delamination survey, chip back loose concrete past corroded bars, clean/passivate rusted rebar (or splice new reinforcement if section loss is significant), apply corrosion-inhibiting primer + bonding agent + polymer-modified structural repair mortar/shotcrete, address water/chloride drainage source.
  - surface_map_crack: Clean and monitor crack width over time with tell-tale gauges, seal hairline/map cracks with penetrating silane/siloxane sealer or low-viscosity epoxy/polyurethane injection to block moisture and freeze-thaw ingress, improve surface drainage.
  - intact_concrete: Log baseline inspection photos, maintain periodic visual inspection schedule, keep expansion joints and drainage scuppers clear.

CRITICAL SAFETY & LOCALIZATION RULES:
1. Preliminary visual observation ONLY: Never claim a structure is guaranteed safe. Never invent crack widths in millimeters, depths, or hidden internal conditions that cannot be measured from a photograph.
2. Four exact overall preliminary visual classifications:
   - "RED": Critical-looking visible damage requiring urgent professional engineering assessment.
   - "YELLOW": Moderate visible damage requiring further inspection.
   - "GREEN": No significant visible damage detected in the visible area of a clear photograph.
   - "GRAY": Inconclusive image or insufficient visual information (heavy blur, darkness, fog, glare, extreme distance, or non-structural subject).
3. Bounding box localization (0 to 1000 normalized integer coordinates [ymin, xmin, ymax, xmax]):
   - ONLY provide boundingBox when you can reliably pinpoint the exact visible region in the photograph.
   - NEVER fabricate or guess bounding boxes when the image is blurry, dark, obscured, or inconclusive (set localizationReliable = false and omit boundingBox).
   - For "GREEN" intact clear photographs, mark 1 clearly visible intact concrete surface region with crackType "intact_concrete" and overlayColor "GREEN" so the green intact reference box displays cleanly.
   - For "GRAY" inconclusive photographs, set localizationReliable = false, overlayColor = "NONE", crackType = "inconclusive", and omit boundingBox.
4. Always explain uncertainties and photographic limitations honestly in the limitations array.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    structureType: {
      type: Type.STRING,
      description: 'Observed structure or infrastructure type (e.g., Reinforced concrete highway bridge pier, Concrete masonry wall, Bridge girder soffit).',
    },
    classification: {
      type: Type.STRING,
      enum: ['RED', 'YELLOW', 'GREEN', 'GRAY'],
      description: 'Preliminary visual classification: RED, YELLOW, GREEN, or GRAY.',
    },
    overallAssessment: {
      type: Type.STRING,
      description: 'Clear preliminary visual assessment describing the visible crack types and condition without claiming guaranteed safety.',
    },
    adviceSummary: {
      type: Type.STRING,
      description: 'Direct, actionable inspection advice summarizing what the observer should do next based on the specific crack types and collapse-warning signs seen.',
    },
    suggestedSolutions: {
      type: Type.ARRAY,
      description: 'One practical repair/mitigation solution card per distinct crack type found in the image, ordered most urgent first.',
      items: {
        type: Type.OBJECT,
        properties: {
          crackType: {
            type: Type.STRING,
            enum: [
              'structural_crack',
              'spalling_corrosion',
              'surface_map_crack',
              'intact_concrete',
              'inconclusive',
            ],
          },
          title: {
            type: Type.STRING,
            description: 'Short action title (e.g., Immediate Shoring & Structural Assessment, Rebar Passivation & Structural Patching).',
          },
          urgency: {
            type: Type.STRING,
            enum: ['immediate', 'short_term', 'routine'],
          },
          advice: {
            type: Type.STRING,
            description: 'Clear safety and inspection advice specific to this crack type.',
          },
          suggestedSolution: {
            type: Type.STRING,
            description: 'Concrete civil-engineering repair or mitigation method recommended for this defect type.',
          },
        },
        required: ['crackType', 'title', 'urgency', 'advice', 'suggestedSolution'],
      },
    },
    imageQualityAssessment: {
      type: Type.STRING,
      enum: ['clear', 'partially_obscured', 'insufficient'],
    },
    localizationReliable: {
      type: Type.BOOLEAN,
      description: 'True only if visible crack or concrete regions can be reliably localized with bounding boxes in this image.',
    },
    localizationNote: {
      type: Type.STRING,
      description: 'Concise note explaining how separate crack types were bounded or why localization was unavailable.',
    },
    findings: {
      type: Type.ARRAY,
      description: 'Separate entries for each distinct crack type and damaged region so bounding boxes separate multiple crack types cleanly.',
      items: {
        type: Type.OBJECT,
        properties: {
          defectType: {
            type: Type.STRING,
            description: 'Specific observed defect name (e.g., Main Diagonal Shear Crack, Deep Spalling with Exposed Rebar, Polygonal Map Cracking, Intact Concrete Deck).',
          },
          isPrimary: {
            type: Type.BOOLEAN,
            description: 'True ONLY for the single most prominent MAIN crack or primary damaged zone in the image (must be findings[0]). False for secondary/other defects.',
          },
          crackType: {
            type: Type.STRING,
            enum: [
              'structural_crack',
              'spalling_corrosion',
              'surface_map_crack',
              'intact_concrete',
              'inconclusive',
            ],
          },
          category: {
            type: Type.STRING,
            enum: [
              'surface_damage',
              'potentially_structural',
              'moisture_deterioration',
              'inconclusive_feature',
              'intact_reference',
            ],
          },
          description: {
            type: Type.STRING,
            description: 'Objective visual description citing the observed common signs without invented millimeter widths.',
          },
          severity: {
            type: Type.STRING,
            enum: ['critical', 'moderate', 'minor', 'none', 'inconclusive'],
          },
          collapseWarningLevel: {
            type: Type.NUMBER,
            description: '0.0 (mild/early) to 1.0 (severe visible collapse-warning signs). Controls color darkening.',
          },
          collapseIndicators: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Short phrases listing visible structural distress or collapse-warning signs observed in this box (if any).',
          },
          overlayColor: {
            type: Type.STRING,
            enum: ['RED', 'YELLOW', 'GREEN', 'NONE'],
          },
          location: {
            type: Type.STRING,
            description: 'Human-readable location within the photograph.',
          },
          confidence: {
            type: Type.STRING,
            enum: ['high', 'medium', 'low'],
          },
          recommendedAction: {
            type: Type.STRING,
            description: 'Immediate inspection follow-up step for this region.',
          },
          suggestedSolution: {
            type: Type.STRING,
            description: 'Specific repair or mitigation solution tailored to this finding.',
          },
          boundingBox: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
            description: 'Tight normalized [ymin, xmin, ymax, xmax] integer coordinates on a 0 to 1000 scale separating this crack type from other regions. Omit if localization is unreliable.',
          },
        },
        required: [
          'defectType',
          'isPrimary',
          'crackType',
          'category',
          'description',
          'severity',
          'collapseWarningLevel',
          'overlayColor',
          'location',
          'confidence',
          'recommendedAction',
        ],
      },
    },
    recommendedNextSteps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    limitations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    'structureType',
    'classification',
    'overallAssessment',
    'adviceSummary',
    'suggestedSolutions',
    'imageQualityAssessment',
    'localizationReliable',
    'localizationNote',
    'findings',
    'recommendedNextSteps',
    'limitations',
  ],
};

export interface AnalyzeImageInput {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png';
  structureHint?: string;
  userNotes?: string;
}

export async function analyzeStructureImage(
  input: AnalyzeImageInput
): Promise<StructuralAnalysisResult> {
  const ai = getGeminiClient();

  const contextLines: string[] = [
    'Perform a preliminary visual concrete/structural inspection of this photograph using the 4 learned concrete condition types (structural_crack, spalling_corrosion, surface_map_crack, intact_concrete).',
  ];
  if (input.structureHint) {
    contextLines.push(`User-provided structure context: ${input.structureHint}`);
  }
  if (input.userNotes) {
    contextLines.push(`Inspector field notes: ${input.userNotes}`);
  }
  contextLines.push(
    'STEP 1 (MANDATORY): First identify the single MAIN / MOST PROMINENT crack or primary damage in this image, set isPrimary = true, and give it a boundingBox covering the FULL visible extent of that main crack. Never overlook the main crack while focusing on minor spots. STEP 2: After capturing the main crack completely, identify any OTHER distinct crack types in the same image as separate findings (isPrimary = false) with separate tight boundingBox coordinates. Rate each finding\'s collapseWarningLevel (0.0 to 1.0) strictly from visible distress signs, and provide practical engineering advice and suggested solutions. If the image is too blurry, dark, obscured, or non-structural, classify as GRAY with localizationReliable = false and omit boundingBox.'
  );

  let lastError: unknown;
  let primaryTransientError: unknown = null;
  const candidateSequence = [MODEL_NAME, MODEL_NAME, MODEL_NAME, FALLBACK_MODEL_NAME].filter(
    (model) => !isModelInQuotaCooldown(model)
  );
  const modelSequence = candidateSequence.length > 0 ? candidateSequence : [MODEL_NAME];

  for (let attempt = 1; attempt <= modelSequence.length; attempt++) {
    const activeModel = modelSequence[attempt - 1];
    if (isModelInQuotaCooldown(activeModel)) {
      continue;
    }
    try {
      const response = await ai.models.generateContent({
        model: activeModel,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: input.mimeType,
                data: input.imageBase64,
              },
            },
            {
              text: contextLines.join('\n'),
            },
          ],
        },
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty response for this image.');
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        throw new Error('Gemini returned malformed JSON that failed validation.');
      }

      const validated = RawAnalysisSchema.parse(parsedJson);

      // Post-validation safety & localization invariants
      let classification: DamageClassification = validated.classification;
      let imageQualityAssessment: ImageQualityAssessment = validated.imageQualityAssessment;
      let localizationReliable = validated.localizationReliable;
      let localizationNote = validated.localizationNote;

      if (imageQualityAssessment === 'insufficient') {
        classification = 'GRAY';
        localizationReliable = false;
      }
      if (classification === 'GRAY') {
        localizationReliable = false;
      }

      const rawNormalizedFindings: InspectionFinding[] = validated.findings.map((finding, index) => {
        const crackType: CrackType =
          classification === 'GRAY' ? 'inconclusive' : (finding.crackType as CrackType);
        const sanitizedColor = sanitizeOverlayColor(
          finding.overlayColor,
          finding.severity,
          finding.category,
          classification,
          crackType
        );
        const validBox =
          localizationReliable && sanitizedColor !== 'NONE'
            ? validateBoundingBox(finding.boundingBox)
            : undefined;

        const clampedWarning =
          crackType === 'intact_concrete'
            ? Math.min(0.15, Math.max(0, finding.collapseWarningLevel))
            : Math.min(1, Math.max(0, finding.collapseWarningLevel));

        return {
          id: `F${index + 1}`,
          defectType: finding.defectType,
          isPrimary: Boolean(finding.isPrimary),
          crackType,
          category: finding.category as FindingCategory,
          description: finding.description,
          severity: finding.severity as FindingSeverity,
          collapseWarningLevel: Number(clampedWarning.toFixed(2)),
          ...(finding.collapseIndicators && finding.collapseIndicators.length > 0
            ? { collapseIndicators: finding.collapseIndicators }
            : {}),
          overlayColor: sanitizedColor,
          location: finding.location,
          confidence: finding.confidence as ObservationConfidence,
          recommendedAction: finding.recommendedAction,
          ...(finding.suggestedSolution ? { suggestedSolution: finding.suggestedSolution } : {}),
          ...(validBox ? { boundingBox: validBox } : {}),
        };
      });

      // Guarantee exactly one primary main crack/defect ordered first as F1
      let primaryIndex = rawNormalizedFindings.findIndex(
        (f) => f.isPrimary && f.crackType !== 'intact_concrete' && f.crackType !== 'inconclusive'
      );
      if (primaryIndex === -1) {
        primaryIndex = rawNormalizedFindings.findIndex((f) => f.isPrimary);
      }
      if (primaryIndex === -1 && rawNormalizedFindings.length > 0) {
        let bestIdx = 0;
        let bestScore = -1;
        rawNormalizedFindings.forEach((f, idx) => {
          const isDamage = f.crackType !== 'intact_concrete' && f.crackType !== 'inconclusive';
          const boxArea = f.boundingBox
            ? ((f.boundingBox[2] - f.boundingBox[0]) * (f.boundingBox[3] - f.boundingBox[1])) /
              1_000_000
            : 0;
          const score =
            (isDamage ? 2 : 0) +
            (f.collapseWarningLevel ?? 0) * 1.5 +
            Math.min(0.5, boxArea) +
            (f.boundingBox ? 0.35 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestIdx = idx;
          }
        });
        primaryIndex = bestIdx;
      }

      const orderedFindings =
        primaryIndex > 0
          ? [
              rawNormalizedFindings[primaryIndex],
              ...rawNormalizedFindings.filter((_, idx) => idx !== primaryIndex),
            ]
          : rawNormalizedFindings;

      const normalizedFindings: InspectionFinding[] = orderedFindings.map((finding, index) => ({
        ...finding,
        id: `F${index + 1}`,
        isPrimary: index === 0 && classification !== 'GRAY',
      }));

      const hasAnyValidBox = normalizedFindings.some((f) => Boolean(f.boundingBox));
      if (!hasAnyValidBox) {
        localizationReliable = false;
        if (!localizationNote || localizationNote.length < 15) {
          localizationNote =
            'Precise spatial damage coordinates could not be reliably mapped for this photograph. Displaying the original unaltered image for reference.';
        }
      }

      const normalizedSolutions: CrackSolutionAdvice[] = validated.suggestedSolutions.map((item) => ({
        crackType: item.crackType as CrackType,
        title: item.title,
        urgency: item.urgency as SolutionUrgency,
        advice: item.advice,
        suggestedSolution: item.suggestedSolution,
      }));

      // Always ensure core structural safety disclaimer exists in limitations
      const limitations = [...validated.limitations];
      const hasSafetyDisclaimer = limitations.some((item) =>
        /structural safety|qualified|engineer|photograph/i.test(item)
      );
      if (!hasSafetyDisclaimer) {
        limitations.unshift(SAFETY_LIMITATION_BASELINE);
      }

      return {
        structureType: validated.structureType,
        classification,
        overallAssessment: validated.overallAssessment,
        adviceSummary: validated.adviceSummary,
        suggestedSolutions: normalizedSolutions,
        imageQualityAssessment,
        localizationReliable,
        localizationNote,
        findings: normalizedFindings,
        recommendedNextSteps: validated.recommendedNextSteps,
        limitations: limitations.slice(0, 12),
        analyzedAt: new Date().toISOString(),
        modelUsed: activeModel,
      };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isQuotaError = msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429');
      if (isQuotaError) {
        markModelQuotaExhausted(activeModel, msg);
      } else if (activeModel === MODEL_NAME) {
        primaryTransientError = err;
      }

      const isAuthOrBadRequest =
        msg.includes('API_KEY') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('403') ||
        msg.includes('400');

      const hasRemainingAvailableModel = modelSequence
        .slice(attempt)
        .some((model) => !isModelInQuotaCooldown(model));

      if (isAuthOrBadRequest || !hasRemainingAvailableModel) {
        if (isQuotaError && activeModel === FALLBACK_MODEL_NAME && primaryTransientError) {
          throw primaryTransientError;
        }
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, isQuotaError ? 250 : 1000 * attempt));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to complete Gemini structural image analysis.');
}

const RawHandDetectionSchema = z.object({
  hands: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(60),
        confidence: z.enum(['high', 'medium', 'low']),
        boundingBox: z.array(z.number().finite()).length(4),
      })
    )
    .max(10),
  note: z.string().trim().min(1).max(200),
});

const HAND_DETECTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    hands: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: {
            type: Type.STRING,
            description: 'Short label for the detected human hand (e.g., "Left Hand", "Right Hand", or "Hand").',
          },
          confidence: {
            type: Type.STRING,
            enum: ['high', 'medium', 'low'],
            description: 'Visual detection confidence.',
          },
          boundingBox: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
            description: 'Tight normalized [ymin, xmin, ymax, xmax] integer bounding box on a 0 to 1000 scale tightly enclosing the visible hand and fingers.',
          },
        },
        required: ['label', 'confidence', 'boundingBox'],
      },
    },
    note: {
      type: Type.STRING,
      description: 'Short summary note (e.g., "1 hand detected" or "No human hands visible in frame").',
    },
  },
  required: ['hands', 'note'],
};

export async function detectHandsInImage(input: {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png';
}): Promise<HandDetectionResult> {
  const ai = getGeminiClient();

  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: input.mimeType,
            data: input.imageBase64,
          },
        },
        {
          text: 'Detect every visible human hand in this camera frame. Return a tight normalized [ymin, xmin, ymax, xmax] bounding box (0 to 1000 integer coordinates) around each visible hand including fingers and palm. If no human hands are clearly visible, return an empty hands array. Never fabricate boxes.',
        },
      ],
    },
    config: {
      systemInstruction:
        'You are a precise computer-vision hand detector for a camera bounding-box calibration test. Return ONLY valid JSON matching the schema with tight bounding boxes around visible human hands.',
      responseMimeType: 'application/json',
      responseSchema: HAND_DETECTION_SCHEMA,
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.LOW,
      },
    },
  });

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new Error('Empty response from hand detection model.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error('Hand detection returned invalid JSON.');
  }

  const validated = RawHandDetectionSchema.parse(parsedJson);

  const hands: HandDetection[] = [];
  for (let i = 0; i < validated.hands.length; i++) {
    const item = validated.hands[i];
    const validBox = validateBoundingBox(item.boundingBox);
    if (!validBox) continue;
    hands.push({
      id: `H${hands.length + 1}`,
      label: item.label,
      confidence: item.confidence,
      boundingBox: validBox,
    });
  }

  return {
    hands,
    note:
      hands.length > 0
        ? validated.note
        : 'No human hands detected in frame. Hold your hand clearly in front of the camera.',
    detectedAt: new Date().toISOString(),
  };
}

