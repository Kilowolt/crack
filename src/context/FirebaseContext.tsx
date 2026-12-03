import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import type { InspectionRecord, StructuralAnalysisResult } from '../types/inspection';
import { auth, googleProvider } from '../lib/firebase';
import {
  archiveInspectionRecord,
  deleteInspectionRecord,
  saveInspectionRecord,
  subscribeUserInspections,
  syncUserProfile,
  updateInspectionNotes,
  type SaveInspectionMeta,
} from '../lib/inspectionsService';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  inspections: InspectionRecord[];
  inspectionsLoading: boolean;
  firestoreError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  saveInspection: (
    analysis: StructuralAnalysisResult,
    meta: SaveInspectionMeta,
    userNotes: string
  ) => Promise<InspectionRecord>;
  saveGuestInspectionLocally: (
    analysis: StructuralAnalysisResult,
    meta: SaveInspectionMeta,
    userNotes: string
  ) => InspectionRecord;
  updateNotes: (inspectionId: string, notes: string) => Promise<void>;
  archiveInspection: (inspectionId: string) => Promise<void>;
  removeInspection: (inspectionId: string) => Promise<void>;
  clearAuthError: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [cloudInspections, setCloudInspections] = useState<InspectionRecord[]>([]);
  const [guestInspections, setGuestInspections] = useState<InspectionRecord[]>([]);
  const [inspectionsLoading, setInspectionsLoading] = useState(false);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      setAuthError(null);
      if (firebaseUser) {
        syncUserProfile(firebaseUser).catch((err) => {
          console.error('Failed to sync user profile:', err);
        });
      }
    });
    return () => unsubscribe();
  }, []);

  // Only attach onSnapshot listener when auth is ready and user is authenticated
  useEffect(() => {
    if (!authReady || !user) {
      setCloudInspections([]);
      setInspectionsLoading(false);
      setFirestoreError(null);
      return;
    }

    setInspectionsLoading(true);
    setFirestoreError(null);

    const unsubscribe = subscribeUserInspections(
      user.uid,
      (records) => {
        setCloudInspections(records);
        setInspectionsLoading(false);
      },
      (err) => {
        setInspectionsLoading(false);
        setFirestoreError(err.message);
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to sign in with Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOut(auth);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Unable to sign out.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const saveInspection = useCallback(
    async (
      analysis: StructuralAnalysisResult,
      meta: SaveInspectionMeta,
      userNotes: string
    ): Promise<InspectionRecord> => {
      if (!user) {
        throw new Error('Sign in with Google to save inspection reports to Firebase Firestore.');
      }
      return saveInspectionRecord(user, analysis, meta, userNotes);
    },
    [user]
  );

  const saveGuestInspectionLocally = useCallback(
    (
      analysis: StructuralAnalysisResult,
      meta: SaveInspectionMeta,
      userNotes: string
    ): InspectionRecord => {
      const suspectedDamageCount = analysis.findings.filter(
        (f) => f.severity === 'critical' || f.severity === 'moderate' || f.severity === 'minor'
      ).length;
      const record: InspectionRecord = {
        id: `session_${Date.now()}`,
        userId: 'guest_session',
        userDisplayName: 'Guest Session (Unsaved)',
        imageFileName: meta.fileName,
        imageMimeType: meta.mimeType,
        imageWidth: meta.width,
        imageHeight: meta.height,
        imageThumbnail: meta.thumbnailDataUrl,
        structureType: analysis.structureType,
        classification: analysis.classification,
        overallAssessment: analysis.overallAssessment,
        imageQualityAssessment: analysis.imageQualityAssessment,
        localizationReliable: analysis.localizationReliable,
        localizationNote: analysis.localizationNote,
        findingsCount: analysis.findings.length,
        suspectedDamageCount,
        findings: analysis.findings,
        recommendedNextSteps: analysis.recommendedNextSteps,
        limitations: analysis.limitations,
        userNotes: userNotes.trim(),
        status: 'completed',
        analyzedAt: analysis.analyzedAt,
        createdAt: analysis.analyzedAt,
        updatedAt: analysis.analyzedAt,
      };
      setGuestInspections((prev) => [record, ...prev]);
      return record;
    },
    []
  );

  const updateNotes = useCallback(
    async (inspectionId: string, notes: string) => {
      if (inspectionId.startsWith('session_')) {
        setGuestInspections((prev) =>
          prev.map((item) =>
            item.id === inspectionId
              ? { ...item, userNotes: notes, updatedAt: new Date().toISOString() }
              : item
          )
        );
        return;
      }
      await updateInspectionNotes(inspectionId, notes);
    },
    []
  );

  const archiveInspection = useCallback(async (inspectionId: string) => {
    if (inspectionId.startsWith('session_')) {
      setGuestInspections((prev) =>
        prev.map((item) => (item.id === inspectionId ? { ...item, status: 'archived' } : item))
      );
      return;
    }
    await archiveInspectionRecord(inspectionId);
  }, []);

  const removeInspection = useCallback(async (inspectionId: string) => {
    if (inspectionId.startsWith('session_')) {
      setGuestInspections((prev) => prev.filter((item) => item.id !== inspectionId));
      return;
    }
    await deleteInspectionRecord(inspectionId);
  }, []);

  const inspections = useMemo(() => {
    return user ? cloudInspections : guestInspections;
  }, [user, cloudInspections, guestInspections]);

  const value = useMemo<FirebaseContextValue>(
    () => ({
      user,
      authReady,
      authBusy,
      authError,
      inspections,
      inspectionsLoading,
      firestoreError,
      signInWithGoogle,
      signOutUser,
      saveInspection,
      saveGuestInspectionLocally,
      updateNotes,
      archiveInspection,
      removeInspection,
      clearAuthError: () => setAuthError(null),
    }),
    [
      user,
      authReady,
      authBusy,
      authError,
      inspections,
      inspectionsLoading,
      firestoreError,
      signInWithGoogle,
      signOutUser,
      saveInspection,
      saveGuestInspectionLocally,
      updateNotes,
      archiveInspection,
      removeInspection,
    ]
  );

  return <FirebaseContext.Provider value={value}>{children}</FirebaseContext.Provider>;
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used within FirebaseProvider');
  }
  return ctx;
}
