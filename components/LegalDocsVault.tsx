'use client';

import React, { useState, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import {
  useVault,
  selectOrderedBranches,
  selectAllBranches,
  selectDocuments,
} from '@/store/useVault';
import { Branch, VaultDocument, VaultDocumentKind } from '@/types';
import {
  LEGAL_DOCUMENT_KINDS_ORDERED,
  VAULT_DOCUMENT_KIND_META,
} from '@/lib/experienceMeta';
import { formatFileSize } from '@/lib/files';
import {
  downloadVaultDocument,
  replaceVaultDocumentFile,
} from '@/lib/documentActions';
import { DocumentModal } from '@/components/DocumentModal';
import { CreateBranchModal, DeleteBranchModal } from '@/components/BranchModal';
import { showToast } from '@/components/ToastContainer';
import {
  Plus,
  ShieldCheck,
  Lock,
  Edit2,
  Trash2,
  Eye,
  Download,
  RefreshCw,
  GitBranch,
  X,
} from 'lucide-react';
import clsx from 'clsx';

const DocumentViewerModal = dynamic(
  () => import('@/components/DocumentViewerModal').then((m) => m.DocumentViewerModal),
  { ssr: false }
);

interface LegalDocsVaultProps {
  searchQuery?: string;
}

export function LegalDocsVault({ searchQuery = '' }: LegalDocsVaultProps) {
  const manifest = useVault((s) => s.manifest);
  const softDeleteDocument = useVault((s) => s.softDeleteDocument);
  const restoreDocument = useVault((s) => s.restoreDocument);
  const replaceDocument = useVault((s) => s.replaceDocument);

  const branches = useMemo(
    () => selectOrderedBranches(manifest, false, 'legal'),
    [manifest]
  );
  const allBranches = useMemo(() => selectAllBranches(manifest, true), [manifest]);
  const branchMap = useMemo(
    () => new Map(allBranches.map((b) => [b.id, b])),
    [allBranches]
  );

  const [selectedBranchId, setSelectedBranchId] = useState<string | 'all'>('all');
  const [kindFilter, setKindFilter] = useState<VaultDocumentKind | 'all'>('all');

  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<VaultDocument | null>(null);
  const [viewingDoc, setViewingDoc] = useState<VaultDocument | null>(null);
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const [replacingDocId, setReplacingDocId] = useState<string | null>(null);

  const [isCreateBranchOpen, setIsCreateBranchOpen] = useState(false);
  const [branchToDelete, setBranchToDelete] = useState<Branch | null>(null);

  const replaceDocInputRef = useRef<HTMLInputElement>(null);
  const pendingReplaceDocRef = useRef<VaultDocument | null>(null);

  // Active branch falls back to 'all' if deleted
  const effectiveBranchId = useMemo(() => {
    if (selectedBranchId === 'all') return 'all';
    return branches.some((b) => b.id === selectedBranchId) ? selectedBranchId : 'all';
  }, [branches, selectedBranchId]);

  const branchDocuments = useMemo(
    () =>
      selectDocuments(manifest, {
        branchId: effectiveBranchId === 'all' ? null : effectiveBranchId,
        includeShared: true,
        category: 'legal',
      }),
    [manifest, effectiveBranchId]
  );

  const visibleDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branchDocuments.filter((doc) => {
      if (kindFilter !== 'all' && doc.kind !== kindFilter) return false;
      if (!q) return true;
      const metaLabel = VAULT_DOCUMENT_KIND_META[doc.kind]?.label.toLowerCase() || '';
      const haystack = [
        doc.title,
        doc.issuer || '',
        doc.fileName,
        doc.notes || '',
        doc.issueDate || '',
        metaLabel,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [branchDocuments, kindFilter, searchQuery]);

  const handleOpenAddModal = () => {
    setEditingDoc(null);
    setIsDocModalOpen(true);
  };

  const handleOpenEditModal = (doc: VaultDocument) => {
    setEditingDoc(doc);
    setIsDocModalOpen(true);
  };

  const handleQuickDownload = async (doc: VaultDocument) => {
    if (downloadingDocId) return;
    setDownloadingDocId(doc.id);
    try {
      const result = await downloadVaultDocument(doc);
      if (result.ok) {
        showToast({ type: 'success', message: `Downloaded ${doc.fileName}` });
      } else {
        showToast({
          type: 'error',
          message: result.error || 'Could not download document',
        });
      }
    } finally {
      setDownloadingDocId(null);
    }
  };

  const handleTriggerReplace = (doc: VaultDocument) => {
    if (replacingDocId) return;
    pendingReplaceDocRef.current = doc;
    replaceDocInputRef.current?.click();
  };

  const handleReplaceFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    const targetDoc = pendingReplaceDocRef.current;
    if (!file || !targetDoc || replacingDocId) {
      e.target.value = '';
      return;
    }

    setReplacingDocId(targetDoc.id);
    try {
      const result = await replaceVaultDocumentFile(targetDoc, file, replaceDocument);
      if (result.ok) {
        showToast({
          type: 'success',
          message: `Replaced "${targetDoc.title}" with ${file.name}`,
        });
      } else {
        showToast({
          type: 'error',
          message: result.error || 'Failed to replace document',
        });
      }
    } finally {
      e.target.value = '';
      setReplacingDocId(null);
      pendingReplaceDocRef.current = null;
    }
  };

  const handleDeleteConfirm = async (doc: VaultDocument) => {
    setConfirmDeleteDocId(null);
    await softDeleteDocument(doc.id);
    showToast({
      type: 'info',
      message: `Moved "${doc.title}" to Trash`,
      actionLabel: 'Undo',
      onAction: () => {
        restoreDocument(doc.id);
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="bg-white rounded-2xl border border-zinc-200 p-4 sm:p-5 shadow-subtle space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-zinc-950 text-white flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-zinc-950 tracking-tight truncate">
                  Govt &amp; Legal Vault
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-100 border border-zinc-200 text-[10px] font-mono text-zinc-700 shrink-0">
                  <Lock size={10} />
                  <span>Excluded from AI exports</span>
                </span>
              </div>
              <p className="text-xs font-sans text-zinc-500 mt-0.5">
                Store passports, tax records, visas, and legal agreements privately in your own GitHub repo.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenAddModal}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-zinc-950 text-white text-xs font-mono font-semibold hover:bg-zinc-800 transition-colors shadow-xs min-h-[44px] w-full sm:w-auto shrink-0"
          >
            <Plus size={14} />
            <span>Add Legal Doc</span>
          </button>
        </div>

        {/* Independent Legal Branches (starts at 0 branches) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedBranchId('all')}
            className={clsx(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-mono transition-colors shrink-0 min-h-[40px]',
              effectiveBranchId === 'all'
                ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-zinc-400'
            )}
          >
            <GitBranch size={12} />
            <span>All Records</span>
            <span className="text-[10px] opacity-75 tabular-nums">
              ({branchDocuments.length})
            </span>
          </button>

          {branches.map((branch) => {
            const isActive = effectiveBranchId === branch.id;
            return (
              <div
                key={branch.id}
                className={clsx(
                  'inline-flex items-center rounded-xl border transition-colors shrink-0 min-h-[40px]',
                  isActive
                    ? 'bg-zinc-950 text-white border-zinc-950'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                )}
              >
                <button
                  type="button"
                  onClick={() => setSelectedBranchId(branch.id)}
                  className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 text-xs font-mono font-medium min-h-[40px]"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: branch.color }}
                  />
                  <span>{branch.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBranchToDelete(branch)}
                  aria-label={`Delete branch ${branch.name}`}
                  className={clsx(
                    'pr-2 pl-1 py-1.5 rounded-r-xl transition-colors min-h-[40px] flex items-center justify-center',
                    isActive
                      ? 'text-zinc-400 hover:text-white'
                      : 'text-zinc-400 hover:text-red-600'
                  )}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setIsCreateBranchOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 text-xs font-mono transition-colors shrink-0 min-h-[40px]"
          >
            <Plus size={12} />
            <span>New Branch</span>
          </button>
        </div>

        {/* Category Pills */}
        {branchDocuments.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => setKindFilter('all')}
              className={clsx(
                'px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors shrink-0 min-h-[36px]',
                kindFilter === 'all'
                  ? 'bg-zinc-900 text-white border-zinc-900 font-semibold'
                  : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:text-zinc-900'
              )}
            >
              All Types
            </button>
            {LEGAL_DOCUMENT_KINDS_ORDERED.map((itemKind) => {
              const meta = VAULT_DOCUMENT_KIND_META[itemKind];
              const isSelected = kindFilter === itemKind;
              return (
                <button
                  key={itemKind}
                  type="button"
                  onClick={() => setKindFilter(itemKind)}
                  className={clsx(
                    'px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors shrink-0 min-h-[36px]',
                    isSelected
                      ? 'bg-zinc-900 text-white border-zinc-900 font-semibold'
                      : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:text-zinc-900'
                  )}
                >
                  {meta.shortLabel}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Empty State or Document Cards */}
      {visibleDocuments.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-zinc-300 p-8 text-center space-y-3">
          <div className="w-11 h-11 mx-auto rounded-2xl bg-zinc-100 border border-zinc-200 flex items-center justify-center text-zinc-700">
            <ShieldCheck size={20} />
          </div>
          <div className="space-y-1 max-w-sm mx-auto">
            <h3 className="text-sm font-bold text-zinc-950">
              {searchQuery.trim() || kindFilter !== 'all'
                ? 'No matching legal documents'
                : 'No govt or legal records yet'}
            </h3>
            <p className="text-xs font-sans text-zinc-500 leading-relaxed">
              {searchQuery.trim() || kindFilter !== 'all'
                ? 'Try clearing your search or selecting All Types.'
                : 'Keep IDs, tax forms, visas, and contracts organized by branch with 1-click download and replacement. Never included in AI prompts.'}
            </p>
          </div>
          {!searchQuery.trim() && kindFilter === 'all' && (
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-zinc-950 text-white text-xs font-mono font-semibold hover:bg-zinc-800 transition-colors min-h-[44px]"
            >
              <Plus size={14} />
              <span>Add Legal Record</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {visibleDocuments.map((doc) => {
            const kindMeta = VAULT_DOCUMENT_KIND_META[doc.kind];
            const isConfirmingDelete = confirmDeleteDocId === doc.id;
            const isBusyDownload = downloadingDocId === doc.id;
            const isBusyReplace = replacingDocId === doc.id;
            const docBranches = (doc.trackIds || [])
              .map((id) => branchMap.get(id))
              .filter((b): b is Branch => Boolean(b));

            return (
              <div
                key={doc.id}
                className="bg-white rounded-2xl border border-zinc-200 p-4 shadow-subtle flex flex-col justify-between gap-3 min-w-0"
              >
                <div className="space-y-2.5 min-w-0">
                  {/* Top Meta Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0 pt-0.5">
                      <span
                        className={clsx(
                          'inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold uppercase tracking-wide shrink-0',
                          kindMeta.badgeClass
                        )}
                      >
                        {kindMeta.shortLabel}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-400 shrink-0 tabular-nums">
                        {formatFileSize(doc.sizeBytes)}
                      </span>
                      {docBranches.map((b) => (
                        <span
                          key={b.id}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-100 text-[10px] font-mono text-zinc-700 truncate max-w-[110px]"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: b.color }}
                          />
                          <span className="truncate">{b.name}</span>
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0 -mr-1 -mt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(doc)}
                        aria-label={`Edit ${doc.title}`}
                        className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl text-zinc-400 hover:text-zinc-950 hover:bg-zinc-100 flex items-center justify-center transition-colors"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteDocId(isConfirmingDelete ? null : doc.id)
                        }
                        aria-label={`Delete ${doc.title}`}
                        className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl text-zinc-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Title & Issuer */}
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-zinc-950 truncate">
                      {doc.title}
                    </h3>
                    <p className="text-[11px] font-sans text-zinc-500 truncate">
                      {doc.issuer || doc.fileName}
                      {doc.issueDate ? ` • ${doc.issueDate}` : ''}
                    </p>
                    {doc.notes && (
                      <p className="text-[11px] font-sans text-zinc-600 line-clamp-2 mt-1 leading-snug">
                        {doc.notes}
                      </p>
                    )}
                  </div>
                </div>

                {/* 1-Click Actions */}
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-zinc-100">
                    <button
                      type="button"
                      onClick={() => setViewingDoc(doc)}
                      aria-label={`View ${doc.title}`}
                      className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl border border-zinc-200 bg-zinc-50/60 hover:bg-zinc-100 hover:border-zinc-300 text-[11px] font-mono font-medium text-zinc-800 transition-colors min-h-[44px]"
                    >
                      <Eye size={13} />
                      <span>View</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleQuickDownload(doc)}
                      disabled={isBusyDownload}
                      aria-label={`Download ${doc.title}`}
                      className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl border border-zinc-200 bg-zinc-50/60 hover:bg-zinc-100 hover:border-zinc-300 text-[11px] font-mono font-medium text-zinc-800 disabled:opacity-50 transition-colors min-h-[44px]"
                    >
                      <Download size={13} />
                      <span>{isBusyDownload ? 'Saving…' : 'Download'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTriggerReplace(doc)}
                      disabled={Boolean(replacingDocId)}
                      aria-label={`Replace ${doc.title}`}
                      className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl border border-zinc-200 bg-zinc-50/60 hover:bg-zinc-100 hover:border-zinc-300 text-[11px] font-mono font-medium text-zinc-800 disabled:opacity-50 transition-colors min-h-[44px]"
                    >
                      <RefreshCw
                        size={13}
                        className={clsx(isBusyReplace && 'animate-spin')}
                      />
                      <span>{isBusyReplace ? 'Replacing…' : 'Replace'}</span>
                    </button>
                  </div>

                  {isConfirmingDelete && (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 text-xs">
                      <span className="text-rose-900 font-sans truncate">
                        Move to Trash?
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDocId(null)}
                          className="px-2.5 py-1 rounded bg-white border border-zinc-200 text-zinc-700 font-mono text-[11px] min-h-[36px]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteConfirm(doc)}
                          className="px-2.5 py-1 rounded bg-rose-600 text-white font-mono text-[11px] font-semibold min-h-[36px]"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Hidden file picker for 1-click document replacement */}
      <input
        ref={replaceDocInputRef}
        type="file"
        accept=".pdf,.docx,.png,.jpg,.jpeg,.webp"
        onChange={handleReplaceFileChange}
        className="hidden"
        aria-label="Replace legal document file input"
      />

      {/* Add / Edit Legal Document Modal */}
      <DocumentModal
        isOpen={isDocModalOpen}
        onClose={() => {
          setIsDocModalOpen(false);
          setEditingDoc(null);
        }}
        lockedSection="legal"
        editingDocument={editingDoc}
        defaultBranchId={effectiveBranchId !== 'all' ? effectiveBranchId : null}
      />

      {/* Preview / Download Document Modal */}
      {viewingDoc && (
        <DocumentViewerModal
          document={viewingDoc}
          onClose={() => setViewingDoc(null)}
        />
      )}

      {/* Create Legal Branch Modal */}
      <CreateBranchModal
        isOpen={isCreateBranchOpen}
        onClose={() => setIsCreateBranchOpen(false)}
        scope="legal"
        onCreated={(newBranch) => setSelectedBranchId(newBranch.id)}
      />

      {/* Delete Legal Branch Modal */}
      <DeleteBranchModal
        isOpen={Boolean(branchToDelete)}
        branch={branchToDelete}
        onClose={() => setBranchToDelete(null)}
        onDeleted={() => setSelectedBranchId('all')}
      />
    </div>
  );
}
