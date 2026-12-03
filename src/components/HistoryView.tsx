import { useMemo, useState } from 'react';
import { FileSearch, LogIn, Plus, Search, Trash2 } from 'lucide-react';
import type { DamageClassification, InspectionRecord } from '../types/inspection';
import { formatInspectionDate } from '../lib/classificationMeta';
import { ClassificationIndicator } from './ClassificationIndicator';

interface HistoryViewProps {
  inspections: InspectionRecord[];
  loading: boolean;
  isSignedIn: boolean;
  firestoreError: string | null;
  onSignIn: () => void;
  onStartNewInspection: () => void;
  onOpenReport: (record: InspectionRecord) => void;
  onDeleteReport: (inspectionId: string) => Promise<void>;
}

type FilterOption = 'ALL' | DamageClassification;

export function HistoryView({
  inspections,
  loading,
  isSignedIn,
  firestoreError,
  onSignIn,
  onStartNewInspection,
  onOpenReport,
  onDeleteReport,
}: HistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<FilterOption>('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return inspections.filter((item) => {
      if (filter !== 'ALL' && item.classification !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        item.structureType.toLowerCase().includes(q) ||
        item.imageFileName.toLowerCase().includes(q) ||
        item.overallAssessment.toLowerCase().includes(q) ||
        item.userNotes.toLowerCase().includes(q)
      );
    });
  }, [inspections, searchQuery, filter]);

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteReport(id);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
            Inspection History
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {isSignedIn
              ? 'Private inspection reports stored in Firebase Firestore for your Google account.'
              : 'Sign in with Google to persist inspection records across sessions and devices.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onStartNewInspection}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1628] rounded-lg hover:bg-[#132542] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Inspection
        </button>
      </div>

      {!isSignedIn && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Enable Cloud Inspection Persistence
            </h2>
            <p className="text-xs text-slate-600 mt-1 max-w-xl leading-relaxed">
              Sign in with Google to automatically archive every AI analysis, annotated coordinate
              set, image thumbnail, and inspector field note in Firebase Firestore.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1628] rounded-lg hover:bg-[#132542] transition-colors whitespace-nowrap shrink-0"
          >
            <LogIn className="w-4 h-4" />
            Sign In with Google
          </button>
        </div>
      )}

      {firestoreError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-800"
        >
          <p className="font-semibold">Firestore Sync Error</p>
          <p className="text-xs mt-1 font-mono break-all">{firestoreError}</p>
        </div>
      )}

      {/* Search & Classification Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by structure, file name, or notes..."
            className="w-full pl-9 pr-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D375E]/25 focus:border-[#1D375E]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(['ALL', 'RED', 'YELLOW', 'GREEN', 'GRAY'] as FilterOption[]).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setFilter(opt)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === opt
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt === 'ALL' ? 'All Reports' : opt}
            </button>
          ))}
        </div>
      </div>

      {/* History Data Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-100 p-6 space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 px-6 text-center flex flex-col items-center">
            <FileSearch className="w-8 h-8 text-slate-400 mb-3" />
            <h3 className="text-sm font-semibold text-slate-900">
              {inspections.length === 0
                ? 'No inspection records recorded yet'
                : 'No inspections match your current filter'}
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm">
              {inspections.length === 0
                ? 'Run your first visual inspection to populate your engineering history log.'
                : 'Try clearing the search query or selecting All Reports.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 pl-6 pr-3">Photograph & Structure</th>
                  <th className="py-3 px-3">Classification</th>
                  <th className="py-3 px-3 text-right">Suspected</th>
                  <th className="py-3 px-3">Overlays</th>
                  <th className="py-3 px-3 text-right">Date Analyzed</th>
                  <th className="py-3 pl-3 pr-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((record) => (
                  <tr key={record.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 pl-6 pr-3">
                      <button
                        type="button"
                        onClick={() => onOpenReport(record)}
                        className="flex items-center gap-3 text-left group min-w-[220px]"
                      >
                        <img
                          src={record.imageThumbnail}
                          alt={record.structureType}
                          referrerPolicy="no-referrer"
                          className="w-14 h-10 rounded object-cover border border-slate-200 shrink-0 bg-slate-100"
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 group-hover:text-[#1D375E] truncate max-w-[240px]">
                            {record.structureType}
                          </p>
                          <p className="text-xs text-slate-500 font-mono truncate max-w-[240px]">
                            {record.imageFileName}
                          </p>
                        </div>
                      </button>
                    </td>
                    <td className="py-3.5 px-3">
                      <ClassificationIndicator classification={record.classification} />
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-xs text-slate-800 tabular-nums">
                      {record.suspectedDamageCount}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                      {record.localizationReliable ? 'Mapped' : 'Unmapped'}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatInspectionDate(record.analyzedAt)}
                    </td>
                    <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                      {confirmDeleteId === record.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingId === record.id}
                            onClick={() => void handleConfirmDelete(record.id)}
                            className="px-2.5 py-1 text-xs font-semibold text-white bg-red-700 rounded hover:bg-red-800"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenReport(record)}
                            className="px-3 py-1.5 text-xs font-medium text-[#1D375E] bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                          >
                            View Report
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${record.structureType}`}
                            onClick={() => setConfirmDeleteId(record.id)}
                            className="p-1.5 text-slate-400 hover:text-red-700 rounded transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
