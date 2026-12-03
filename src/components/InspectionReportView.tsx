import { useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Check,
  CloudUpload,
  Printer,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { InspectionFinding, InspectionRecord } from '../types/inspection';
import {
  CATEGORY_LABELS,
  CONFIDENCE_LABELS,
  formatInspectionDate,
  SEVERITY_LABELS,
} from '../lib/classificationMeta';
import { AnnotatedImageViewer } from './AnnotatedImageViewer';
import { ClassificationIndicator } from './ClassificationIndicator';

interface InspectionReportViewProps {
  record: InspectionRecord;
  highResPreviewUrl?: string | null;
  isSignedIn: boolean;
  onBack: () => void;
  onSaveNotes: (inspectionId: string, notes: string) => Promise<void>;
  onArchive: (inspectionId: string) => Promise<void>;
  onDelete: (inspectionId: string) => Promise<void>;
  onSignInAndSave?: () => Promise<void>;
  onSaveGuestToCloud?: (record: InspectionRecord) => Promise<void>;
}

const OVERLAY_TAG_STYLES: Record<InspectionFinding['overlayColor'], string> = {
  RED: 'bg-red-50 text-red-800 border-red-200',
  YELLOW: 'bg-amber-50 text-amber-800 border-amber-200',
  GREEN: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  NONE: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function InspectionReportView({
  record,
  highResPreviewUrl,
  isSignedIn,
  onBack,
  onSaveNotes,
  onArchive,
  onDelete,
  onSignInAndSave,
  onSaveGuestToCloud,
}: InspectionReportViewProps) {
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState(record.userNotes || '');
  const [notesSaving, setNotesSaving] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const displayImageSrc = highResPreviewUrl || record.imageThumbnail;
  const isGuestRecord = record.id.startsWith('session_');
  const isArchived = record.status === 'archived';

  const handleSaveNotes = async () => {
    setNotesSaving(true);
    setActionError(null);
    setNotesSaved(false);
    try {
      await onSaveNotes(record.id, notesDraft);
      setNotesSaved(true);
      setTimeout(() => setNotesSaved(false), 2500);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save field notes.');
    } finally {
      setNotesSaving(false);
    }
  };

  const handleArchive = async () => {
    setActionBusy(true);
    setActionError(null);
    try {
      await onArchive(record.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to archive inspection.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDelete = async () => {
    setActionBusy(true);
    setActionError(null);
    try {
      await onDelete(record.id);
      onBack();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete inspection.');
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Report Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Inspections
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {isGuestRecord && isSignedIn && onSaveGuestToCloud && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={async () => {
                setActionBusy(true);
                setActionError(null);
                try {
                  await onSaveGuestToCloud(record);
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : 'Failed to save to cloud.');
                } finally {
                  setActionBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1628] rounded-lg hover:bg-[#132542] disabled:opacity-50 whitespace-nowrap"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              Save to Firestore History
            </button>
          )}

          {isGuestRecord && !isSignedIn && onSignInAndSave && (
            <button
              type="button"
              onClick={() => void onSignInAndSave()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1628] rounded-lg hover:bg-[#132542] whitespace-nowrap"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              Sign In to Save Report
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Report
          </button>

          {!isArchived && !isGuestRecord && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleArchive()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Archive className="w-3.5 h-3.5" />
              Archive
            </button>
          )}

          {!confirmDelete ? (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">
              <span className="text-xs font-medium text-red-800 whitespace-nowrap">Delete report?</span>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleDelete()}
                className="px-2 py-1 text-xs font-semibold text-white bg-red-700 rounded hover:bg-red-800 whitespace-nowrap"
              >
                Confirm
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setConfirmDelete(false)}
                className="px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800"
        >
          {actionError}
        </div>
      )}

      {/* Mandatory Engineering Safety Disclaimer */}
      <section className="bg-[#0B1628] text-white rounded-xl p-5 flex items-start gap-3.5">
        <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm leading-relaxed">
          <p className="font-semibold text-white">
            Preliminary AI Visual Observation — Not a Certified Engineering Assessment
          </p>
          <p className="text-slate-300 mt-1">
            This report reflects AI-generated visual screening from a single photograph. It does not
            establish structural safety, load capacity, or collapse probability. A qualified licensed
            structural engineer must perform an on-site evaluation to determine actual structural
            integrity.
          </p>
        </div>
      </section>

      {/* Report Header & Classification Summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
              <span>Report {record.id}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatInspectionDate(record.analyzedAt)}</span>
              <span aria-hidden="true">·</span>
              <span>{record.userDisplayName}</span>
              {isArchived && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-700">Archived (Read-Only)</span>
                </>
              )}
            </div>
            <h1 className="text-2xl font-semibold text-slate-900 mt-2 tracking-tight">
              {record.structureType}
            </h1>
            <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
              Source Image: {record.imageFileName} ({record.imageWidth} × {record.imageHeight} px) ·
              Photographic Clarity: {record.imageQualityAssessment.replace('_', ' ')}
            </p>
          </div>

          <div className="shrink-0">
            <ClassificationIndicator classification={record.classification} />
          </div>
        </div>

        <ClassificationIndicator classification={record.classification} variant="detailed" />

        <div>
          <h2 className="text-sm font-semibold text-slate-900 mb-2">
            AI Preliminary Visual Explanation
          </h2>
          <p className="text-sm text-slate-700 leading-relaxed">{record.overallAssessment}</p>
        </div>
      </section>

      {/* Side-by-Side Original vs Canvas Annotated Image Viewer */}
      <AnnotatedImageViewer
        imageSrc={displayImageSrc}
        imageAlt={record.structureType}
        fileName={record.imageFileName}
        classification={record.classification}
        localizationReliable={record.localizationReliable}
        localizationNote={record.localizationNote}
        findings={record.findings}
        selectedFindingId={selectedFindingId}
        onSelectFinding={setSelectedFindingId}
      />

      {/* Structured Findings Breakdown */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Detected Visual Observations ({record.findings.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Observation confidence indicates visual clarity in the photograph — never probability
              of structural failure
            </p>
          </div>
          {selectedFindingId && (
            <button
              type="button"
              onClick={() => setSelectedFindingId(null)}
              className="text-xs font-medium text-[#1D375E] hover:text-[#0B1628]"
            >
              Clear Highlight ({selectedFindingId})
            </button>
          )}
        </div>

        {record.findings.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-600">
            No localized structural defects were identified in this photograph. Refer to the
            preliminary assessment and photographic limitations below.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {record.findings.map((finding) => {
              const isSelected = selectedFindingId === finding.id;
              return (
                <div
                  key={finding.id}
                  onClick={() =>
                    setSelectedFindingId(isSelected ? null : finding.id)
                  }
                  className={`p-5 transition-colors cursor-pointer ${
                    isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-mono text-xs font-semibold px-2 py-0.5 rounded border ${
                            OVERLAY_TAG_STYLES[finding.overlayColor]
                          }`}
                        >
                          {finding.id}
                        </span>
                        <h3 className="text-sm font-semibold text-slate-900">
                          {finding.defectType}
                        </h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>{CATEGORY_LABELS[finding.category]}</span>
                        <span aria-hidden="true">·</span>
                        <span>Severity: {SEVERITY_LABELS[finding.severity]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{CONFIDENCE_LABELS[finding.confidence]}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          {finding.boundingBox ? 'Overlay mapped' : 'Location described in text'}
                        </span>
                      </div>
                    </div>

                    <span className="text-xs text-slate-600 font-medium">
                      Location: {finding.location}
                    </span>
                  </div>

                  <p className="mt-3 text-sm text-slate-700 leading-relaxed">
                    {finding.description}
                  </p>

                  <p className="mt-2.5 text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">Recommended Action: </span>
                    {finding.recommendedAction}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recommended Next Steps & Uncertainties / Limitations */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            Recommended Next Steps
          </h2>
          <ol className="space-y-2.5 text-sm text-slate-700 list-decimal pl-5 leading-relaxed">
            {record.recommendedNextSteps.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ol>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-3">
            Uncertainties & Photographic Limitations
          </h2>
          <ul className="space-y-2.5 text-sm text-slate-700 list-disc pl-5 leading-relaxed">
            {record.limitations.map((limitation, idx) => (
              <li key={idx}>{limitation}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* Inspector Field Notes (Firestore action-based update) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Inspector Field Notes</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isArchived
                ? 'This report is archived and locked against edits.'
                : 'Add site location, weather conditions, or follow-up engineering referral notes (max 600 chars).'}
            </p>
          </div>
          {!isArchived && (
            <button
              type="button"
              disabled={notesSaving || notesDraft.trim() === (record.userNotes || '').trim()}
              onClick={() => void handleSaveNotes()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1628] rounded-lg hover:bg-[#132542] disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {notesSaved ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Saved
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  {notesSaving ? 'Saving...' : 'Save Notes'}
                </>
              )}
            </button>
          )}
        </div>

        <textarea
          value={notesDraft}
          onChange={(e) => setNotesDraft(e.target.value)}
          disabled={isArchived || notesSaving}
          maxLength={600}
          rows={3}
          placeholder="Document elevation, orientation, access constraints, or licensed PE contact details..."
          className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D375E]/30 focus:border-[#1D375E] disabled:bg-slate-50 disabled:text-slate-500"
        />
      </section>
    </div>
  );
}
