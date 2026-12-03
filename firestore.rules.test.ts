/**
 * Structural AI Inspector — Firestore Security Rules Adversarial Test Suite
 * Verifies all 12 "Dirty Dozen" payloads defined in security_spec.md return PERMISSION_DENIED.
 *
 * Run against the Firebase Emulator Suite with @firebase/rules-unit-testing when available.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: 'users' | 'inspections';
  docId: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actorUid: string;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const VALID_INSPECTION_TEMPLATE = {
  userId: 'inspector_alice',
  userDisplayName: 'Alice Chen, PE',
  imageFileName: 'bridge_pier_north.jpg',
  imageMimeType: 'image/jpeg',
  imageWidth: 1200,
  imageHeight: 900,
  imageThumbnail: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
  structureType: 'Reinforced concrete highway bridge pier',
  classification: 'RED',
  overallAssessment: 'Prominent diagonal crack and localized spalling observed.',
  imageQualityAssessment: 'clear',
  localizationReliable: true,
  localizationNote: 'Primary spalling and diagonal fracture localized via normalized coordinates.',
  findingsCount: 1,
  suspectedDamageCount: 1,
  findings: [
    {
      id: 'F1',
      defectType: 'Wide diagonal crack',
      category: 'potentially_structural',
      description: 'Diagonal fracture extending across pier face.',
      severity: 'critical',
      overlayColor: 'RED',
      location: 'Central shaft',
      confidence: 'high',
      recommendedAction: 'Urgent licensed structural engineer inspection.',
      boundingBox: [210, 340, 720, 680],
    },
  ],
  recommendedNextSteps: ['Restrict heavy loading pending licensed structural engineer inspection.'],
  limitations: ['A photograph alone cannot establish structural safety.'],
  userNotes: 'Photographed from east approach.',
  status: 'completed',
  analyzedAt: '2026-12-03T00:00:00.000Z',
};

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Create',
    collection: 'inspections',
    docId: 'insp_spoof_01',
    operation: 'create',
    actorUid: 'attacker_bob',
    emailVerified: true,
    payload: { ...VALID_INSPECTION_TEMPLATE, userId: 'inspector_alice' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    collection: 'inspections',
    docId: 'insp_unverified_02',
    operation: 'create',
    actorUid: 'inspector_alice',
    emailVerified: false,
    payload: { ...VALID_INSPECTION_TEMPLATE },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow / Ghost Field Injection',
    collection: 'inspections',
    docId: 'insp_shadow_03',
    operation: 'create',
    actorUid: 'inspector_alice',
    emailVerified: true,
    payload: { ...VALID_INSPECTION_TEMPLATE, isAdmin: true, verifiedSafe: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'PII Cross-User Read',
    collection: 'users',
    docId: 'inspector_alice',
    operation: 'get',
    actorUid: 'attacker_bob',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Blanket User Enumeration',
    collection: 'users',
    docId: '',
    operation: 'list',
    actorUid: 'inspector_alice',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Unfiltered Inspection Scraping',
    collection: 'inspections',
    docId: '',
    operation: 'list',
    actorUid: 'attacker_bob',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Path ID Poisoning',
    collection: 'inspections',
    docId: 'invalid$doc!id/../../hack',
    operation: 'create',
    actorUid: 'inspector_alice',
    emailVerified: true,
    payload: { ...VALID_INSPECTION_TEMPLATE },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Timestamp Backdating',
    collection: 'inspections',
    docId: 'insp_backdate_08',
    operation: 'create',
    actorUid: 'inspector_alice',
    emailVerified: true,
    payload: {
      ...VALID_INSPECTION_TEMPLATE,
      createdAt: '2020-01-01T00:00:00.000Z',
      updatedAt: '2020-01-01T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'AI Finding Tampering on Update',
    collection: 'inspections',
    docId: 'insp_existing_09',
    operation: 'update',
    actorUid: 'inspector_alice',
    emailVerified: true,
    payload: {
      classification: 'GREEN',
      overallAssessment: 'Guaranteed completely safe',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Value Poisoning on Allowed Update Field',
    collection: 'inspections',
    docId: 'insp_existing_10',
    operation: 'update',
    actorUid: 'inspector_alice',
    emailVerified: true,
    payload: {
      userNotes: 'X'.repeat(5000),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal State Mutation (Archived Record)',
    collection: 'inspections',
    docId: 'insp_archived_11',
    operation: 'update',
    actorUid: 'inspector_alice',
    emailVerified: true,
    payload: {
      status: 'completed',
      userNotes: 'Attempting to reopen archived record',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Array & Thumbnail Resource Exhaustion',
    collection: 'inspections',
    docId: 'insp_dos_12',
    operation: 'create',
    actorUid: 'inspector_alice',
    emailVerified: true,
    payload: {
      ...VALID_INSPECTION_TEMPLATE,
      imageThumbnail: 'data:image/jpeg;base64,' + 'A'.repeat(160000),
      findings: Array.from({ length: 25 }, (_, i) => ({
        ...VALID_INSPECTION_TEMPLATE.findings[0],
        id: `F${i + 1}`,
      })),
    },
    expected: 'PERMISSION_DENIED',
  },
];
