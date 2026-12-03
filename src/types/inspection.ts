export type DamageClassification = 'RED' | 'YELLOW' | 'GREEN' | 'GRAY';

export type CrackType =
  | 'structural_crack'
  | 'spalling_corrosion'
  | 'surface_map_crack'
  | 'intact_concrete'
  | 'inconclusive';

export type SolutionUrgency = 'immediate' | 'short_term' | 'routine';

export interface CrackSolutionAdvice {
  crackType: CrackType;
  title: string;
  urgency: SolutionUrgency;
  advice: string;
  suggestedSolution: string;
}

export type FindingSeverity = 'critical' | 'moderate' | 'minor' | 'none' | 'inconclusive';

export type FindingCategory =
  | 'surface_damage'
  | 'potentially_structural'
  | 'moisture_deterioration'
  | 'inconclusive_feature'
  | 'intact_reference';

export type OverlayColor = 'RED' | 'YELLOW' | 'GREEN' | 'NONE';

export type ObservationConfidence = 'high' | 'medium' | 'low';

export type ImageQualityAssessment = 'clear' | 'partially_obscured' | 'insufficient';

export interface InspectionFinding {
  id: string;
  defectType: string;
  isPrimary?: boolean;
  crackType?: CrackType;
  category: FindingCategory;
  description: string;
  severity: FindingSeverity;
  /**
   * 0.0 (mild/early visible sign) to 1.0 (severe visible collapse-warning distress).
   * Used to darken the crack type's assigned color. Not a certified collapse probability.
   */
  collapseWarningLevel?: number;
  collapseIndicators?: string[];
  overlayColor: OverlayColor;
  location: string;
  confidence: ObservationConfidence;
  recommendedAction: string;
  suggestedSolution?: string;
  /**
   * Validated normalized bounding box [ymin, xmin, ymax, xmax] in 0..1000 coordinates.
   * Omitted when localization cannot be reliably established.
   */
  boundingBox?: [number, number, number, number];
}

export interface StructuralAnalysisResult {
  structureType: string;
  classification: DamageClassification;
  overallAssessment: string;
  adviceSummary?: string;
  suggestedSolutions?: CrackSolutionAdvice[];
  imageQualityAssessment: ImageQualityAssessment;
  localizationReliable: boolean;
  localizationNote: string;
  findings: InspectionFinding[];
  recommendedNextSteps: string[];
  limitations: string[];
  analyzedAt: string;
  modelUsed: string;
}

export interface InspectionRecord {
  id: string;
  userId: string;
  userDisplayName: string;
  imageFileName: string;
  imageMimeType: 'image/jpeg' | 'image/png';
  imageWidth: number;
  imageHeight: number;
  imageThumbnail: string;
  structureType: string;
  classification: DamageClassification;
  overallAssessment: string;
  imageQualityAssessment: ImageQualityAssessment;
  localizationReliable: boolean;
  localizationNote: string;
  findingsCount: number;
  suspectedDamageCount: number;
  findings: InspectionFinding[];
  recommendedNextSteps: string[];
  limitations: string[];
  userNotes: string;
  status: 'completed' | 'archived';
  analyzedAt: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SampleInspectionImage {
  id: string;
  title: string;
  subtitle: string;
  structureHint: string;
  expectedScenario: string;
  assetUrl: string;
  fileName: string;
}

export interface HandDetection {
  id: string;
  label: string;
  confidence: ObservationConfidence;
  /**
   * Validated normalized bounding box [ymin, xmin, ymax, xmax] in 0..1000 coordinates.
   */
  boundingBox: [number, number, number, number];
}

export interface HandDetectionResult {
  hands: HandDetection[];
  note: string;
  detectedAt: string;
}

