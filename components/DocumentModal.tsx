'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  useVault,
  selectOrderedBranches,
  selectAllBranches,
  selectExperiences,
} from '@/store/useVault';
import {
  Branch,
  BRANCH_PALETTE,
  VaultDocument,
  VaultDocumentKind,
} from '@/types';
import { AnimatedBottomSheet } from '@/components/AnimatedBottomSheet';
import {
  DOCUMENT_KINDS_ORDERED,
  LEGAL_DOCUMENT_KINDS_ORDERED,
  VAULT_DOCUMENT_KIND_META,
  isLegalDocumentKind,
  isProjectKind,
} from '@/lib/experienceMeta';
import {
  isAllowedDocumentFile,
  formatFileSize,
  readFileAsUint8Array,
  computeSha256,
} from '@/lib/files';
import { setCachedBlob } from '@/lib/cache';
import { showToast } from '@/components/ToastContainer';
import { Upload, FileText, Globe, AlertCircle, Plus } from 'lucide-react';
import clsx from 'clsx';

interface DocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingDocument?: VaultDocument | null;
  defaultBranchId?: string | null;
  defaultExperienceId?: string | null;
  defaultKind?: VaultDocumentKind;
  /** Lock modal to career docs (Offer Letter/LOR) or confidential Legal/Govt records */
  lockedSection?: 'career' | 'legal';
  onSaved?: (doc: VaultDocument) => void;
}

export function DocumentModal({
  isOpen,
  onClose,
  editingDocument = null,
  defaultBranchId = null,
  defaultExperienceId = null,
  defaultKind,
  lockedSection,
  onSaved,
}: DocumentModalProps) {
  const manifest = useVault((s) => s.manifest);
  const addDocument = useVault((s) => s.addDocument);
  const updateDocument = useVault((s) => s.updateDocument);
  const replaceDocument = useVault((s) => s.replaceDocument);
  const addBranch = useVault((s) => s.addBranch);
  const effectiveSection: 'career' | 'legal' =
    lockedSection ??
    (editingDocument && isLegalDocumentKind(editingDocument.kind) ? 'legal' : 'career');
  const isLegal = effectiveSection === 'legal';
  const branchScope = isLegal ? 'legal' : 'experience';
  const kindList = isLegal ? LEGAL_DOCUMENT_KINDS_ORDERED : DOCUMENT_KINDS_ORDERED;
  const resolvedDefaultKind: VaultDocumentKind =
    defaultKind ?? (isLegal ? 'govt-id' : 'offer-letter');

  const scopedBranches = useMemo(
    () => selectOrderedBranches(manifest, false, branchScope),
    [manifest, branchScope]
  );
  const allBranches = useMemo(() => selectAllBranches(manifest, false), [manifest]);
  const branches = useMemo(() => {
    const map = new Map<string, Branch>(scopedBranches.map((b) => [b.id, b]));
    const extraIds = new Set<string>([
      ...(editingDocument?.trackIds || []),
      ...(defaultBranchId && defaultBranchId !== 'all' ? [defaultBranchId] : []),
    ]);
    for (const id of extraIds) {
      if (!map.has(id)) {
        const legacy = allBranches.find((b) => b.id === id);
        if (legacy) map.set(id, legacy);
      }
    }
    return Array.from(map.values());
  }, [scopedBranches, allBranches, editingDocument, defaultBranchId]);

  const [isCreatingBranch, setIsCreatingBranch] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchColor, setNewBranchColor] = useState<string>(BRANCH_PALETTE[1]);
  const [isAddingBranch, setIsAddingBranch] = useState(false);
  const allExperiences = useMemo(
    () => selectExperiences(manifest, { includeShared: true }),
    [manifest]
  );

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [kind, setKind] = useState<VaultDocumentKind>(resolvedDefaultKind);
  const [title, setTitle] = useState('');
  const [issuer, setIssuer] = useState('');
  const [issuedDate, setIssuedDate] = useState('');
  const [experienceId, setExperienceId] = useState<string>('');
  const [isSharedAcrossAll, setIsSharedAcrossAll] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    setSelectedFile(null);
    setFileError(null);

    if (editingDocument) {
      setKind(editingDocument.kind);
      setTitle(editingDocument.title);
      setIssuer(editingDocument.issuer || '');
      setIssuedDate(editingDocument.issueDate || '');
      setExperienceId(isLegal ? '' : editingDocument.experienceId || '');
      const shared = !editingDocument.trackIds || editingDocument.trackIds.length === 0;
      setIsSharedAcrossAll(shared);
      setSelectedTrackIds(editingDocument.trackIds || []);
      setNote(editingDocument.notes || '');
    } else {
      setKind(resolvedDefaultKind);
      setTitle('');
      setIssuer('');
      setIssuedDate('');
      setExperienceId(isLegal ? '' : defaultExperienceId || '');
      if (defaultBranchId && defaultBranchId !== 'all') {
        setIsSharedAcrossAll(false);
        setSelectedTrackIds([defaultBranchId]);
      } else {
        setIsSharedAcrossAll(true);
        setSelectedTrackIds([]);
      }
      setNote('');
    }
  }, [isOpen, editingDocument, defaultBranchId, defaultExperienceId, resolvedDefaultKind, isLegal]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = isAllowedDocumentFile(file);
    if (!validation.ok) {
      setSelectedFile(null);
      setFileError(validation.error || 'Unsupported file format');
      return;
    }

    setFileError(null);
    setSelectedFile(file);

    // Pre-fill title cleanly from filename if blank
    if (!title.trim()) {
      const stripped = file.name.replace(/\.(pdf|docx|png|jpe?g|webp)$/i, '');
      setTitle(stripped.replace(/[_-]+/g, ' ').trim());
    }
  };

  const toggleTrackId = (id: string) => {
    setIsSharedAcrossAll(false);
    setSelectedTrackIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCreateBranchInline = async () => {
    const cleanName = newBranchName.trim().toLowerCase().replace(/\s+/g, '-');
    if (!cleanName || isAddingBranch) return;
    setIsAddingBranch(true);
    try {
      const created = await addBranch({
        name: cleanName,
        emoji: '',
        color: newBranchColor,
        scope: branchScope,
      });
      setIsSharedAcrossAll(false);
      setSelectedTrackIds((prev) =>
        prev.includes(created.id) ? prev : [...prev, created.id]
      );
      setNewBranchName('');
      setIsCreatingBranch(false);
      showToast({ type: 'success', message: `Branch "${created.name}" created` });
    } catch {
      showToast({ type: 'error', message: 'Failed to create branch' });
    } finally {
      setIsAddingBranch(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      showToast({ type: 'error', message: 'Please enter a document title' });
      return;
    }

    if (!editingDocument && !selectedFile) {
      setFileError('Please select a PDF, DOCX, PNG, JPG, or WebP file.');
      return;
    }

    const finalTrackIds = isSharedAcrossAll ? [] : selectedTrackIds;
    const cleanExperienceId = isLegal
      ? null
      : experienceId.trim()
      ? experienceId.trim()
      : null;

    setIsSaving(true);
    try {
      if (editingDocument) {
        if (selectedFile) {
          const validation = isAllowedDocumentFile(selectedFile);
          if (!validation.ok || !validation.ext || !validation.mime) {
            setFileError(validation.error || 'Unsupported file');
            setIsSaving(false);
            return;
          }
          const bytes = await readFileAsUint8Array(selectedFile);
          const sha256 = await computeSha256(bytes);
          const newFilePath = `files/docs/${crypto.randomUUID()}.${validation.ext}`;
          await setCachedBlob(newFilePath, bytes);

          await replaceDocument(editingDocument.id, {
            kind,
            title: cleanTitle,
            issuer: issuer.trim() || undefined,
            issueDate: issuedDate.trim() || undefined,
            notes: note.trim() || undefined,
            experienceId: cleanExperienceId,
            trackIds: finalTrackIds,
            fileName: selectedFile.name,
            mime: validation.mime,
            sizeBytes: selectedFile.size,
            sha256,
            filePath: newFilePath,
          });
        } else {
          await updateDocument(editingDocument.id, {
            kind,
            title: cleanTitle,
            issuer: issuer.trim() || undefined,
            issueDate: issuedDate.trim() || undefined,
            notes: note.trim() || undefined,
            experienceId: cleanExperienceId,
            trackIds: finalTrackIds,
          });
        }

        showToast({ type: 'success', message: 'Supporting document updated' });
        onClose();
        return;
      }

      // Create new supporting document
      const file = selectedFile!;
      const validation = isAllowedDocumentFile(file);
      if (!validation.ok || !validation.ext || !validation.mime) {
        setFileError(validation.error || 'Unsupported file format');
        setIsSaving(false);
        return;
      }

      const bytes = await readFileAsUint8Array(file);
      const sha256 = await computeSha256(bytes);
      const docFileId = crypto.randomUUID();
      const filePath = `files/docs/${docFileId}.${validation.ext}`;

      await setCachedBlob(filePath, bytes);

      const savedDoc = await addDocument({
        kind,
        title: cleanTitle,
        issuer: issuer.trim() || undefined,
        fileName: file.name,
        mime: validation.mime,
        sizeBytes: file.size,
        sha256,
        filePath,
        issueDate: issuedDate.trim() || undefined,
        notes: note.trim() || undefined,
        experienceId: cleanExperienceId,
        trackIds: finalTrackIds,
      });

      showToast({
        type: 'success',
        message: `${VAULT_DOCUMENT_KIND_META[kind].label} saved to vault`,
      });
      if (onSaved) onSaved(savedDoc);
      onClose();
    } catch (err) {
      showToast({
        type: 'error',
        message: `Failed to save document: ${(err as Error).message}`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AnimatedBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        isLegal
          ? editingDocument
            ? 'Edit Legal / Govt Record'
            : 'Add Legal / Govt Record'
          : editingDocument
          ? 'Edit Supporting Document'
          : 'Add Offer Letter / LOR'
      }
      maxHeight="max-h-[90vh]"
    >
      <form onSubmit={handleSubmit} className="space-y-4 pb-2">
        {/* Document Type */}
        <div>
          <label className="block text-[11px] font-mono font-semibold text-zinc-600 uppercase tracking-wider mb-1.5">
            Document Type
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {kindList.map((itemKind) => {
              const meta = VAULT_DOCUMENT_KIND_META[itemKind];
              const isSelected = kind === itemKind;
              return (
                <button
                  key={itemKind}
                  type="button"
                  onClick={() => setKind(itemKind)}
                  className={clsx(
                    'px-2.5 py-2 rounded-xl border text-xs font-mono transition-all min-h-[44px] truncate',
                    isSelected
                      ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                  )}
                >
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* File Picker */}
        <div>
          <label
            htmlFor="doc-file-input"
            className="block text-[11px] font-mono font-semibold text-zinc-600 uppercase tracking-wider mb-1.5"
          >
            {editingDocument ? 'Replace File (Optional)' : 'Select Document File *'}
          </label>
          <input
            id="doc-file-input"
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.png,.jpg,.jpeg,.webp"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={clsx(
              'w-full px-3.5 py-3 rounded-xl border border-dashed text-left transition-colors flex items-center gap-3 min-h-[56px]',
              fileError
                ? 'border-red-300 bg-red-50/40'
                : 'border-zinc-300 bg-zinc-50/60 hover:bg-zinc-100/70'
            )}
          >
            <div className="w-9 h-9 rounded-lg bg-white border border-zinc-200 flex items-center justify-center shrink-0 text-zinc-700">
              {selectedFile || editingDocument ? <FileText size={16} /> : <Upload size={16} />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-mono font-semibold text-zinc-900 truncate">
                {selectedFile
                  ? selectedFile.name
                  : editingDocument
                  ? `Current: ${editingDocument.fileName}`
                  : 'Choose PDF, DOCX, PNG, JPG, or WebP'}
              </p>
              <p className="text-[10px] font-mono text-zinc-500">
                {selectedFile
                  ? formatFileSize(selectedFile.size)
                  : editingDocument
                  ? `${formatFileSize(editingDocument.sizeBytes)} • Tap to replace`
                  : 'Max 25 MB • Stored encrypted in private GitHub repo'}
              </p>
            </div>
          </button>
          {fileError && (
            <p className="mt-1.5 text-[11px] font-mono text-red-600 flex items-center gap-1">
              <AlertCircle size={12} />
              <span>{fileError}</span>
            </p>
          )}
        </div>

        {/* Title & Issuer */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="doc-title-input"
              className="block text-[11px] font-mono font-semibold text-zinc-600 uppercase tracking-wider mb-1"
            >
              Document Title *
            </label>
            <input
              id="doc-title-input"
              type="text"
              required
              placeholder={
                isLegal
                  ? 'e.g. Passport, W-2 2025, I-797A Notice'
                  : 'e.g. Stripe SWE Offer Letter'
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
            />
          </div>

          <div>
            <label
              htmlFor="doc-issuer-input"
              className="block text-[11px] font-mono font-semibold text-zinc-600 uppercase tracking-wider mb-1"
            >
              {isLegal ? 'Issuing Authority / Entity' : 'Issuer / Recommender'}
            </label>
            <input
              id="doc-issuer-input"
              type="text"
              placeholder={
                isLegal
                  ? 'e.g. Dept. of State, IRS, USCIS'
                  : 'e.g. Stripe, Prof. Alan Smith'
              }
              value={issuer}
              onChange={(e) => setIssuer(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
            />
          </div>
        </div>

        {/* Link to Experience/Project (career docs only) & Issue Date */}
        <div className={clsx('grid gap-3', isLegal ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2')}>
          {!isLegal && (
            <div>
              <label
                htmlFor="doc-exp-select"
                className="block text-[11px] font-mono font-semibold text-zinc-600 uppercase tracking-wider mb-1"
              >
                Attach to Role / Project (Optional)
              </label>
              <select
                id="doc-exp-select"
                value={experienceId}
                onChange={(e) => setExperienceId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
              >
                <option value="">Standalone (No linked role)</option>
                {allExperiences.map((exp) => (
                  <option key={exp.id} value={exp.id}>
                    {isProjectKind(exp.kind) ? '[Project]' : '[Role]'} {exp.title} — {exp.organization}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="doc-date-input"
              className="block text-[11px] font-mono font-semibold text-zinc-600 uppercase tracking-wider mb-1"
            >
              Issued Date (Optional)
            </label>
            <input
              id="doc-date-input"
              type="date"
              value={issuedDate}
              onChange={(e) => setIssuedDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-mono focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
            />
          </div>
        </div>

        {/* Scoped Vault Branches */}
        <div>
          <label className="block text-[11px] font-mono font-semibold text-zinc-600 uppercase tracking-wider mb-1.5">
            {isLegal ? 'Legal Vault Branches (Optional)' : 'Experience Branches (Optional)'}
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setIsSharedAcrossAll(true);
                setSelectedTrackIds([]);
              }}
              className={clsx(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-mono transition-all min-h-[44px]',
                isSharedAcrossAll
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
              )}
            >
              <Globe size={12} />
              <span>All Branches (Shared)</span>
            </button>

            {branches.map((branch) => {
              const isSelected = !isSharedAcrossAll && selectedTrackIds.includes(branch.id);
              return (
                <button
                  key={branch.id}
                  type="button"
                  onClick={() => toggleTrackId(branch.id)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-mono transition-all min-h-[44px]',
                    isSelected
                      ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                  )}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: branch.color }}
                  />
                  <span>{branch.name}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setIsCreatingBranch((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-zinc-800 text-xs font-mono transition-all min-h-[44px]"
            >
              <Plus size={12} />
              <span>New Branch</span>
            </button>
          </div>

          {isCreatingBranch && (
            <div className="mt-2 p-3 rounded-xl border border-zinc-200 bg-zinc-50/80 space-y-2.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="New document branch name"
                  placeholder={
                    isLegal
                      ? 'e.g. identity, tax-filings, immigration'
                      : 'e.g. internships, backend-roles'
                  }
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg bg-white border border-zinc-200 text-xs font-mono focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[40px]"
                />
                <button
                  type="button"
                  onClick={handleCreateBranchInline}
                  disabled={!newBranchName.trim() || isAddingBranch}
                  className="px-3.5 py-2 rounded-lg bg-zinc-950 text-white text-xs font-mono font-semibold hover:bg-zinc-800 disabled:opacity-40 min-h-[40px] shrink-0"
                >
                  {isAddingBranch ? 'Adding…' : 'Create'}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-zinc-500">Color:</span>
                {BRANCH_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewBranchColor(c)}
                    style={{ backgroundColor: c }}
                    aria-label={`Select color ${c}`}
                    className={clsx(
                      'w-5 h-5 rounded-full transition-transform',
                      newBranchColor === c
                        ? 'scale-125 ring-2 ring-zinc-950 ring-offset-1'
                        : 'hover:scale-110'
                    )}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Note */}
        <div>
          <label
            htmlFor="doc-note-input"
            className="block text-[11px] font-mono font-semibold text-zinc-600 uppercase tracking-wider mb-1"
          >
            Private Note (Optional)
          </label>
          <textarea
            id="doc-note-input"
            rows={2}
            placeholder={
              isLegal
                ? 'Document ID suffix, expiration date, renewal reminder…'
                : 'Compensation notes, verifier email, expiration details…'
            }
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950"
          />
        </div>

        {/* Submit */}
        <div className="flex gap-2 pt-2 border-t border-zinc-100">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 px-4 rounded-xl border border-zinc-200 text-xs font-mono font-medium hover:bg-zinc-50 min-h-[44px]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="flex-1 py-2.5 px-4 rounded-xl bg-zinc-950 text-white text-xs font-mono font-semibold hover:bg-zinc-800 disabled:opacity-50 min-h-[44px]"
          >
            {isSaving ? 'Saving…' : editingDocument ? 'Save Changes' : 'Save Document'}
          </button>
        </div>
      </form>
    </AnimatedBottomSheet>
  );
}
