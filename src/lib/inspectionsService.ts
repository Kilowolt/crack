import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  InspectionFinding,
  InspectionRecord,
  StructuralAnalysisResult,
} from '../types/inspection';
import { db, handleFirestoreError, OperationType } from './firebase';

// Blueprint-synchronized volumetric limits (matching firebase-blueprint.json verbatim)
const LIMITS = {
  DISPLAY_NAME: 120,
  EMAIL: 254,
  PHOTO_URL: 500,
  FILE_NAME: 200,
  THUMBNAIL: 140000,
  STRUCTURE_TYPE: 160,
  OVERALL_ASSESSMENT: 2000,
  LOCALIZATION_NOTE: 600,
  USER_NOTES: 600,
  ANALYZED_AT: 40,
  MAX_FINDINGS: 20,
  MAX_STEPS: 12,
  MAX_LIMITATIONS: 12,
  STEP_OR_LIMITATION_LEN: 350,
  DEFECT_TYPE_LEN: 140,
  DESCRIPTION_LEN: 600,
  LOCATION_LEN: 200,
  ACTION_LEN: 300,
} as const;

function clampStr(value: string, maxLen: number, fallback = ''): string {
  const trimmed = (value || '').trim();
  const base = trimmed.length > 0 ? trimmed : fallback;
  return base.slice(0, maxLen);
}

function generateValidDocId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export async function syncUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Inspector', LIMITS.DISPLAY_NAME, 'Inspector');
    const email = clampStr(user.email || 'user@example.com', LIMITS.EMAIL, 'user@example.com');
    const photoURL = clampStr(user.photoURL || '', LIMITS.PHOTO_URL, '');

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export interface SaveInspectionMeta {
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  thumbnailDataUrl: string;
}

export async function saveInspectionRecord(
  user: User,
  analysis: StructuralAnalysisResult,
  meta: SaveInspectionMeta,
  userNotes: string
): Promise<InspectionRecord> {
  const inspectionId = generateValidDocId('insp');
  const docPath = `inspections/${inspectionId}`;

  const sanitizedFindings: InspectionFinding[] = analysis.findings
    .slice(0, LIMITS.MAX_FINDINGS)
    .map((f, idx) => {
      const cleaned: InspectionFinding = {
        id: clampStr(f.id || `F${idx + 1}`, 16, `F${idx + 1}`),
        defectType: clampStr(f.defectType, LIMITS.DEFECT_TYPE_LEN, 'Observed feature'),
        category: f.category,
        description: clampStr(f.description, LIMITS.DESCRIPTION_LEN, 'No description provided.'),
        severity: f.severity,
        overlayColor: f.overlayColor,
        location: clampStr(f.location, LIMITS.LOCATION_LEN, 'Visible frame'),
        confidence: f.confidence,
        recommendedAction: clampStr(
          f.recommendedAction,
          LIMITS.ACTION_LEN,
          'Consult a qualified structural engineer.'
        ),
      };
      if (f.boundingBox && f.boundingBox.length === 4) {
        cleaned.boundingBox = [
          Math.round(f.boundingBox[0]),
          Math.round(f.boundingBox[1]),
          Math.round(f.boundingBox[2]),
          Math.round(f.boundingBox[3]),
        ];
      }
      return cleaned;
    });

  const suspectedDamageCount = sanitizedFindings.filter(
    (f) => f.severity === 'critical' || f.severity === 'moderate' || f.severity === 'minor'
  ).length;

  const recommendedNextSteps = analysis.recommendedNextSteps
    .slice(0, LIMITS.MAX_STEPS)
    .map((s) => clampStr(s, LIMITS.STEP_OR_LIMITATION_LEN, 'Request professional assessment.'));

  if (recommendedNextSteps.length === 0) {
    recommendedNextSteps.push('Engage a qualified structural engineer for on-site verification.');
  }

  const limitations = analysis.limitations
    .slice(0, LIMITS.MAX_LIMITATIONS)
    .map((s) => clampStr(s, LIMITS.STEP_OR_LIMITATION_LEN, 'A photograph cannot establish structural safety.'));

  if (limitations.length === 0) {
    limitations.push('A photograph alone cannot establish structural safety.');
  }

  const safeThumbnail =
    meta.thumbnailDataUrl.length <= LIMITS.THUMBNAIL
      ? meta.thumbnailDataUrl
      : meta.thumbnailDataUrl.slice(0, LIMITS.THUMBNAIL);

  const payload = {
    userId: user.uid,
    userDisplayName: clampStr(
      user.displayName || user.email?.split('@')[0] || 'Inspector',
      LIMITS.DISPLAY_NAME,
      'Inspector'
    ),
    imageFileName: clampStr(meta.fileName, LIMITS.FILE_NAME, 'inspection.jpg'),
    imageMimeType: meta.mimeType,
    imageWidth: Math.max(1, Math.min(20000, Math.round(meta.width))),
    imageHeight: Math.max(1, Math.min(20000, Math.round(meta.height))),
    imageThumbnail: safeThumbnail,
    structureType: clampStr(analysis.structureType, LIMITS.STRUCTURE_TYPE, 'Infrastructure element'),
    classification: analysis.classification,
    overallAssessment: clampStr(
      analysis.overallAssessment,
      LIMITS.OVERALL_ASSESSMENT,
      'Preliminary visual assessment completed.'
    ),
    imageQualityAssessment: analysis.imageQualityAssessment,
    localizationReliable: Boolean(analysis.localizationReliable),
    localizationNote: clampStr(
      analysis.localizationNote,
      LIMITS.LOCALIZATION_NOTE,
      'Spatial mapping status recorded.'
    ),
    findingsCount: sanitizedFindings.length,
    suspectedDamageCount,
    findings: sanitizedFindings,
    recommendedNextSteps,
    limitations,
    userNotes: clampStr(userNotes, LIMITS.USER_NOTES, ''),
    status: 'completed' as const,
    analyzedAt: clampStr(analysis.analyzedAt || new Date().toISOString(), LIMITS.ANALYZED_AT),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'inspections', inspectionId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  return {
    id: inspectionId,
    ...payload,
    createdAt: payload.analyzedAt,
    updatedAt: payload.analyzedAt,
  };
}

function timestampToIso(val: unknown, fallback: string): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') {
    return val;
  }
  return fallback;
}

export function subscribeUserInspections(
  userId: string,
  onData: (records: InspectionRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'inspections';
  const q = query(collection(db, path), where('userId', '==', userId), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const records: InspectionRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const analyzedAt = typeof d.analyzedAt === 'string' ? d.analyzedAt : new Date().toISOString();
        return {
          id: docSnap.id,
          userId: String(d.userId ?? ''),
          userDisplayName: String(d.userDisplayName ?? 'Inspector'),
          imageFileName: String(d.imageFileName ?? 'inspection.jpg'),
          imageMimeType: d.imageMimeType === 'image/png' ? 'image/png' : 'image/jpeg',
          imageWidth: Number(d.imageWidth ?? 800),
          imageHeight: Number(d.imageHeight ?? 600),
          imageThumbnail: String(d.imageThumbnail ?? ''),
          structureType: String(d.structureType ?? 'Unknown structure'),
          classification: d.classification ?? 'GRAY',
          overallAssessment: String(d.overallAssessment ?? ''),
          imageQualityAssessment: d.imageQualityAssessment ?? 'clear',
          localizationReliable: Boolean(d.localizationReliable),
          localizationNote: String(d.localizationNote ?? ''),
          findingsCount: Number(d.findingsCount ?? 0),
          suspectedDamageCount: Number(d.suspectedDamageCount ?? 0),
          findings: Array.isArray(d.findings) ? (d.findings as InspectionFinding[]) : [],
          recommendedNextSteps: Array.isArray(d.recommendedNextSteps)
            ? (d.recommendedNextSteps as string[])
            : [],
          limitations: Array.isArray(d.limitations) ? (d.limitations as string[]) : [],
          userNotes: String(d.userNotes ?? ''),
          status: d.status === 'archived' ? 'archived' : 'completed',
          analyzedAt,
          createdAt: timestampToIso(d.createdAt, analyzedAt),
          updatedAt: timestampToIso(d.updatedAt, analyzedAt),
        };
      });

      records.sort((a, b) => new Date(b.analyzedAt).getTime() - new Date(a.analyzedAt).getTime());
      onData(records);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateInspectionNotes(
  inspectionId: string,
  userNotes: string
): Promise<void> {
  const path = `inspections/${inspectionId}`;
  try {
    await updateDoc(doc(db, 'inspections', inspectionId), {
      userNotes: clampStr(userNotes, LIMITS.USER_NOTES, ''),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function archiveInspectionRecord(inspectionId: string): Promise<void> {
  const path = `inspections/${inspectionId}`;
  try {
    await updateDoc(doc(db, 'inspections', inspectionId), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInspectionRecord(inspectionId: string): Promise<void> {
  const path = `inspections/${inspectionId}`;
  try {
    await deleteDoc(doc(db, 'inspections', inspectionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
