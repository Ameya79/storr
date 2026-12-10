'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  useVault,
  selectOrderedBranches,
  selectAllBranches,
  selectExperiences,
  selectDocuments,
} from '@/store/useVault';
import { Branch, BranchScope, Experience, VaultDocument } from '@/types';
import { formatExperienceRange } from '@/lib/dates';
import {
  EXPERIENCE_KIND_META,
  VAULT_DOCUMENT_KIND_META,
  isProjectKind,
} from '@/lib/experienceMeta';
import { formatSingleExperienceMarkdown } from '@/lib/experienceExport';
import {
  formatFileSize,
  isAllowedDocumentFile,
  readFileAsUint8Array,
  computeSha256,
  createBlobFromBytes,
  downloadBlob,
} from '@/lib/files';
import { getCachedBlob, setCachedBlob } from '@/lib/cache';
import { getFile } from '@/lib/github';
import { AICopyHub } from '@/components/AICopyHub';
import { ExperienceModal } from '@/components/ExperienceModal';
import { DocumentModal } from '@/components/DocumentModal';
import { DocumentViewerModal } from '@/components/DocumentViewerModal';
import { CreateBranchModal, DeleteBranchModal } from '@/components/BranchModal';
import { showToast } from '@/components/ToastContainer';
import {
  Plus,
  Calendar,
  MapPin,
  Link as LinkIcon,
  ExternalLink,
  Copy,
  Check,
  Edit2,
  Trash2,
  FolderGit2,
  Briefcase,
  FileText,
  Eye,
  Upload,
  Download,
  RefreshCw,
} from 'lucide-react';
import clsx from 'clsx';

interface ExperienceTimelineProps {
  /** When set (e.g. inside /branch/[id]), locks filtering to this branch */
  lockedBranchId?: string | null;
  /** Optional external search filter from page search box */
  searchQuery?: string;
  /** Restricts visible list cleanly to Work Roles ('work'), Projects ('project'), or All ('all') */
  sectionMode?: 'work' | 'project' | 'all';
}

export function ExperienceTimeline({
  lockedBranchId = null,
  searchQuery = '',
  sectionMode = 'all',
}: ExperienceTimelineProps) {
  const manifest = useVault((s) => s.manifest);
  const softDeleteExperience = useVault((s) => s.softDeleteExperience);
  const restoreExperience = useVault((s) => s.restoreExperience);
  const softDeleteDocument = useVault((s) => s.softDeleteDocument);
  const restoreDocument = useVault((s) => s.restoreDocument);
  const replaceDocument = useVault((s) => s.replaceDocument);

  const replaceDocInputRef = useRef<HTMLInputElement>(null);
  const pendingReplaceDocRef = useRef<VaultDocument | null>(null);
  const [replacingDocId, setReplacingDocId] = useState<string | null>(null);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);

  const branchScope: BranchScope =
    sectionMode === 'project'
      ? 'projects'
      : sectionMode === 'work'
      ? 'experience'
      : 'resumes';

  // Section-isolated branches: Experience & Projects each start with 0 branches unless explicitly created
  const branches = useMemo(() => {
    if (sectionMode === 'all') {
      return selectAllBranches(manifest, false);
    }
    return selectOrderedBranches(manifest, false, branchScope);
  }, [manifest, sectionMode, branchScope]);

  const allBranches = useMemo(() => selectAllBranches(manifest, true), [manifest]);
  const branchMap = useMemo(
    () => new Map<string, Branch>(allBranches.map((b) => [b.id, b])),
    [allBranches]
  );

  const [branchFilter, setBranchFilter] = useState<string | 'all'>(() => {
    if (lockedBranchId) return lockedBranchId;
    return 'all';
  });
  const [isCreateBranchOpen, setIsCreateBranchOpen] = useState(false);
  const [branchToDelete, setBranchToDelete] = useState<Branch | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'work' | 'project'>(
    sectionMode
  );
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExperience, setEditingExperience] = useState<Experience | null>(
    null
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Offer Letters / LORs modals & confirmation
  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<VaultDocument | null>(null);
  const [defaultDocExperienceId, setDefaultDocExperienceId] = useState<
    string | null
  >(null);
  const [viewingDoc, setViewingDoc] = useState<VaultDocument | null>(null);
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(
    null
  );

  useEffect(() => {
    setCategoryFilter(sectionMode);
  }, [sectionMode]);

  useEffect(() => {
    if (!lockedBranchId && branchFilter !== 'all' && !branchMap.has(branchFilter)) {
      setBranchFilter('all');
    }
  }, [lockedBranchId, branchFilter, branchMap]);

  const activeFilterBranchId = lockedBranchId || branchFilter;
  const effectiveCategoryFilter = sectionMode !== 'all' ? sectionMode : categoryFilter;

  const branchFilteredExperiences = useMemo(() => {
    return selectExperiences(manifest, {
      branchId: activeFilterBranchId === 'all' ? null : activeFilterBranchId,
      includeShared: true,
    });
  }, [manifest, activeFilterBranchId]);

  const branchFilteredDocuments = useMemo(() => {
    return selectDocuments(manifest, {
      branchId: activeFilterBranchId === 'all' ? null : activeFilterBranchId,
      includeShared: true,
    });
  }, [manifest, activeFilterBranchId]);

  const docsByExperienceId = useMemo(() => {
    const map = new Map<string, VaultDocument[]>();
    for (const doc of branchFilteredDocuments) {
      if (!doc.experienceId) continue;
      const list = map.get(doc.experienceId) || [];
      list.push(doc);
      map.set(doc.experienceId, list);
    }
    return map;
  }, [branchFilteredDocuments]);

  const standaloneDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branchFilteredDocuments.filter((doc) => {
      if (!q) return true;
      const text = [doc.title, doc.issuer || '', doc.fileName, doc.notes || '']
        .join(' ')
        .toLowerCase();
      return text.includes(q);
    });
  }, [branchFilteredDocuments, searchQuery]);

  const visibleExperiences = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branchFilteredExperiences.filter((exp) => {
      if (effectiveCategoryFilter === 'work' && isProjectKind(exp.kind)) return false;
      if (effectiveCategoryFilter === 'project' && !isProjectKind(exp.kind)) return false;
      if (!q) return true;

      const haystack = [
        exp.title,
        exp.organization,
        exp.location || '',
        exp.summary,
        ...(exp.skills || []),
        ...(exp.subProjects || []).map((p) => `${p.name} ${p.description}`),
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [branchFilteredExperiences, effectiveCategoryFilter, searchQuery]);

  const handleSelectBranchFilter = (id: string | 'all') => {
    setBranchFilter(id);
  };

  const selectedSectionBranch =
    branchFilter !== 'all' ? branches.find((b) => b.id === branchFilter) || null : null;

  const openAddModal = () => {
    setEditingExperience(null);
    setIsModalOpen(true);
  };

  const openEditModal = (exp: Experience) => {
    setEditingExperience(exp);
    setIsModalOpen(true);
  };

  const openAddDocModal = (expId: string | null = null) => {
    setEditingDoc(null);
    setDefaultDocExperienceId(expId);
    setIsDocModalOpen(true);
  };

  const openEditDocModal = (doc: VaultDocument) => {
    setEditingDoc(doc);
    setDefaultDocExperienceId(doc.experienceId || null);
    setIsDocModalOpen(true);
  };

  const handleCopySingle = async (exp: Experience) => {
    const md = formatSingleExperienceMarkdown(exp, branchMap);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedId(exp.id);
      showToast({ type: 'success', message: `Copied "${exp.title}" to clipboard` });
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      showToast({ type: 'error', message: 'Failed to copy to clipboard' });
    }
  };

  const handleDeleteConfirm = async (exp: Experience) => {
    await softDeleteExperience(exp.id);
    setConfirmDeleteId(null);
    showToast({
      type: 'info',
      message: `"${exp.title}" moved to Trash`,
      actionLabel: 'Undo',
      onAction: () => {
        restoreExperience(exp.id);
      },
    });
  };

  const handleDeleteDocConfirm = async (doc: VaultDocument) => {
    await softDeleteDocument(doc.id);
    setConfirmDeleteDocId(null);
    showToast({
      type: 'info',
      message: `"${doc.title}" moved to Trash`,
      actionLabel: 'Undo',
      onAction: () => {
        restoreDocument(doc.id);
      },
    });
  };

  const handleQuickDownloadDoc = async (doc: VaultDocument) => {
    if (downloadingDocId) return;
    setDownloadingDocId(doc.id);
    try {
      let bytes = await getCachedBlob(doc.filePath);
      if (!bytes) {
        const remoteBytes = await getFile(doc.filePath);
        if (remoteBytes) {
          bytes = remoteBytes;
          await setCachedBlob(doc.filePath, bytes);
        }
      }
      if (!bytes) {
        showToast({ type: 'error', message: 'Document file is unavailable offline' });
        return;
      }
      const blob = createBlobFromBytes(bytes, doc.mime);
      downloadBlob(blob, doc.fileName);
      showToast({ type: 'success', message: `Downloaded ${doc.fileName}` });
    } catch {
      showToast({ type: 'error', message: 'Could not download document' });
    } finally {
      setDownloadingDocId(null);
    }
  };

  const handleTriggerReplaceDoc = (doc: VaultDocument) => {
    if (replacingDocId) return;
    pendingReplaceDocRef.current = doc;
    replaceDocInputRef.current?.click();
  };

  const handleReplaceDocFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetDoc = pendingReplaceDocRef.current;
    if (!file || !targetDoc || replacingDocId) {
      e.target.value = '';
      return;
    }

    const validation = isAllowedDocumentFile(file);
    if (!validation.ok || !validation.ext || !validation.mime) {
      e.target.value = '';
      pendingReplaceDocRef.current = null;
      showToast({
        type: 'error',
        message: validation.error || 'Only PDF, DOCX, PNG, JPG, or WebP files are supported.',
      });
      return;
    }

    setReplacingDocId(targetDoc.id);
    try {
      const bytes = await readFileAsUint8Array(file);
      const sha256 = await computeSha256(bytes);
      const newFilePath = `files/docs/${crypto.randomUUID()}.${validation.ext}`;

      await setCachedBlob(newFilePath, bytes);
      await replaceDocument(targetDoc.id, {
        fileName: file.name,
        mime: validation.mime,
        sizeBytes: file.size,
        sha256,
        filePath: newFilePath,
      });

      showToast({
        type: 'success',
        message: `Replaced "${targetDoc.title}" with ${file.name}`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        message: `Failed to replace document: ${(err as Error).message}`,
      });
    } finally {
      e.target.value = '';
      setReplacingDocId(null);
      pendingReplaceDocRef.current = null;
    }
  };

  const isSingleItem = visibleExperiences.length === 1;
  const branchName = lockedBranchId
    ? branchMap.get(lockedBranchId)?.name || 'Branch'
    : 'Career';

  const sectionHeading =
    sectionMode === 'project'
      ? lockedBranchId
        ? `${branchName} Projects`
        : 'Projects'
      : sectionMode === 'work'
      ? lockedBranchId
        ? `${branchName} Experience`
        : 'Experience'
      : lockedBranchId
      ? `${branchName} Experience`
      : 'Experience';

  const addLabelShort = sectionMode === 'project' ? 'Project' : 'Role';
  const addLabelDesktop =
    sectionMode === 'project'
      ? 'Add Project'
      : sectionMode === 'work'
      ? 'Add Experience'
      : 'Add Entry';

  const showDocumentsSection = sectionMode === 'work' || sectionMode === 'all';

  return (
    <div className="space-y-3.5">
      {/* Compact Header Row: Title + Count + Add Action */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200/80">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-base font-bold text-zinc-950 tracking-tight truncate">
            {sectionHeading}
          </h2>
          <span className="text-xs font-mono text-zinc-400 tabular-nums shrink-0">
            ({visibleExperiences.length})
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {showDocumentsSection && (
            <button
              type="button"
              onClick={() => openAddDocModal(null)}
              aria-label="Add Offer Letter or LOR"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-900 text-xs font-mono font-medium transition-colors min-h-[44px] whitespace-nowrap"
            >
              <Upload size={13} />
              <span className="sm:hidden">Letter</span>
              <span className="hidden sm:inline">Offer / LOR</span>
            </button>
          )}

          <button
            type="button"
            onClick={openAddModal}
            aria-label={addLabelDesktop}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 text-xs font-mono font-semibold shadow-2xs transition-all active:scale-98 min-h-[44px] whitespace-nowrap"
          >
            <Plus size={14} />
            <span className="sm:hidden">{addLabelShort}</span>
            <span className="hidden sm:inline">{addLabelDesktop}</span>
          </button>
        </div>
      </div>

      {/* Unified Filter Strip: Branch Tabs (+ optional Type Select when sectionMode === 'all') */}
      <div className="flex items-center justify-between gap-2">
        {!lockedBranchId ? (
          <div
            role="group"
            aria-label="Branch experience filter"
            className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
          >
            <button
              type="button"
              onClick={() => handleSelectBranchFilter('all')}
              className={clsx(
                'px-3 py-1.5 rounded-xl border text-xs font-mono transition-all shrink-0 min-h-[44px]',
                branchFilter === 'all'
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
              )}
            >
              All Branches
            </button>

            {branches.map((branch) => {
              const isSelected = branchFilter === branch.id;
              return (
                <button
                  key={branch.id}
                  type="button"
                  onClick={() => handleSelectBranchFilter(branch.id)}
                  className={clsx(
                    'px-3 py-1.5 rounded-xl border text-xs font-mono transition-all flex items-center gap-1.5 shrink-0 min-h-[44px]',
                    isSelected
                      ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                      : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
                  )}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: isSelected
                        ? '#FFFFFF'
                        : branch.color || '#18181B',
                    }}
                  />
                  <span>{branch.name}</span>
                </button>
              );
            })}

            {sectionMode !== 'all' && (
              <button
                type="button"
                onClick={() => setIsCreateBranchOpen(true)}
                aria-label="New Branch"
                className="px-3 py-1.5 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-zinc-800 text-xs font-mono transition-all inline-flex items-center gap-1 shrink-0 min-h-[44px]"
              >
                <Plus size={12} />
                <span>Branch</span>
              </button>
            )}

            {sectionMode !== 'all' && selectedSectionBranch && (
              <button
                type="button"
                onClick={() => setBranchToDelete(selectedSectionBranch)}
                aria-label={`Delete branch ${selectedSectionBranch.name}`}
                title={`Delete branch "${selectedSectionBranch.name}"`}
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border border-zinc-200 bg-white text-zinc-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 flex items-center justify-center shrink-0 transition-colors"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        ) : (
          <div className="text-xs font-mono text-zinc-500 truncate">
            Scoped to {branchName} + shared entries
          </div>
        )}

        {sectionMode === 'all' && (
          <select
            id="experience-category-filter"
            name="experience-category-filter"
            aria-label="Filter experience type"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as 'all' | 'work' | 'project')
            }
            className="px-2.5 py-2 rounded-xl bg-white border border-zinc-200 text-xs font-mono text-zinc-800 focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px] shrink-0"
          >
            <option value="all">All Types</option>
            <option value="work">Jobs</option>
            <option value="project">Projects</option>
          </select>
        )}
      </div>

      {/* Unified AI Copy Exporter: ALWAYS exports Roles + Projects + Links + Docs */}
      <AICopyHub
        selectedBranchId={activeFilterBranchId}
        lockToBranch={Boolean(lockedBranchId)}
        activeSection={sectionMode}
      />

      {/* Chronological Timeline Ledger */}
      {visibleExperiences.length === 0 ? (
        <div className="p-6 sm:p-8 text-center bg-white rounded-2xl border border-dashed border-zinc-200 space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-zinc-100 text-zinc-500 flex items-center justify-center mx-auto">
            {sectionMode === 'project' ? (
              <FolderGit2 size={18} />
            ) : (
              <Briefcase size={18} />
            )}
          </div>
          <h3 className="text-xs font-mono font-bold text-zinc-900 uppercase tracking-wider">
            {sectionMode === 'project'
              ? 'No projects recorded yet'
              : 'No work roles recorded yet'}
          </h3>
          <p className="text-xs font-sans text-zinc-500 max-w-sm mx-auto leading-relaxed">
            {sectionMode === 'project'
              ? 'Save side projects, shipped systems, and open-source links branch-wise. Copy Context above always exports both roles and projects.'
              : 'Save jobs, internships, timelines, links, and optional offer letters or LORs branch-wise.'}
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-zinc-950 text-white text-xs font-mono font-semibold shadow-2xs hover:bg-zinc-800 transition-colors mt-1 min-h-[44px]"
          >
            <Plus size={14} />
            <span>
              {sectionMode === 'project'
                ? 'Add First Project'
                : 'Add First Role'}
            </span>
          </button>
        </div>
      ) : (
        <div className="relative py-1 space-y-3">
          {visibleExperiences.map((exp, index) => {
            const isFirst = index === 0;
            const isLast = index === visibleExperiences.length - 1;
            const kindMeta = EXPERIENCE_KIND_META[exp.kind];
            const dateRange = formatExperienceRange(
              exp.startDate,
              exp.endDate,
              exp.isCurrent
            );
            const assignedBranches = (exp.trackIds || [])
              .map((id) => branchMap.get(id))
              .filter((b): b is Branch => Boolean(b));
            const summaryLines = (exp.summary || '')
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean);
            const attachedDocs = docsByExperienceId.get(exp.id) || [];
            const isConfirmingDelete = confirmDeleteId === exp.id;
            const isCopied = copiedId === exp.id;

            return (
              <div
                key={exp.id}
                className="flex items-stretch gap-3 sm:gap-4 group"
              >
                {/* Unified Mathematical Timeline Stem */}
                <div className="relative flex flex-col items-center justify-center flex-shrink-0 w-4 sm:w-5 self-stretch">
                  <div
                    className={clsx(
                      'w-0.5 flex-1 bg-zinc-200 transition-opacity',
                      isFirst || isSingleItem ? 'opacity-0' : 'opacity-100'
                    )}
                  />
                  <div
                    className={clsx(
                      'w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full border-2 flex items-center justify-center my-1.5 z-10',
                      exp.isCurrent
                        ? 'border-zinc-950 bg-zinc-950'
                        : 'border-zinc-400 bg-white'
                    )}
                  >
                    {exp.isCurrent && (
                      <div className="w-1 h-1 rounded-full bg-white" />
                    )}
                  </div>
                  <div
                    className={clsx(
                      'w-0.5 flex-1 bg-zinc-200 transition-opacity',
                      isLast || isSingleItem ? 'opacity-0' : 'opacity-100'
                    )}
                  />
                </div>

                {/* Experience / Project Card */}
                <div className="flex-1 min-w-0 bg-white rounded-2xl border border-zinc-200/90 hover:border-zinc-300 shadow-2xs transition-all p-4 space-y-2.5">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap pt-1 min-w-0">
                        <span
                          className={clsx(
                            'px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold',
                            kindMeta.badgeClass
                          )}
                        >
                          {kindMeta.label}
                        </span>
                        {exp.isCurrent && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-mono font-semibold">
                            Present
                          </span>
                        )}
                        {!exp.trackIds || exp.trackIds.length === 0 ? (
                          <span className="px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-200 text-zinc-600 text-[10px] font-mono">
                            All Branches
                          </span>
                        ) : (
                          assignedBranches.map((br) => (
                            <span
                              key={br.id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-50 border border-zinc-200 text-zinc-700 text-[10px] font-mono"
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{
                                  backgroundColor: br.color || '#18181B',
                                }}
                              />
                              <span>{br.name}</span>
                            </span>
                          ))
                        )}
                      </div>

                      {/* Compact Action Icons */}
                      <div className="flex items-center gap-0.5 shrink-0 -mr-1 -mt-1">
                        <button
                          type="button"
                          onClick={() => handleCopySingle(exp)}
                          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl text-zinc-400 hover:text-zinc-950 hover:bg-zinc-100 flex items-center justify-center transition-colors"
                          title="Copy this entry"
                          aria-label={`Copy ${exp.title}`}
                        >
                          {isCopied ? (
                            <Check size={14} className="text-emerald-600" />
                          ) : (
                            <Copy size={14} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(exp)}
                          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl text-zinc-400 hover:text-zinc-950 hover:bg-zinc-100 flex items-center justify-center transition-colors"
                          title="Edit entry"
                          aria-label={`Edit ${exp.title}`}
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteId(isConfirmingDelete ? null : exp.id)
                          }
                          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl text-zinc-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors"
                          title="Delete entry"
                          aria-label={`Delete ${exp.title}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <h3 className="text-sm sm:text-base font-bold text-zinc-950 tracking-tight leading-snug">
                      {exp.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-sans text-zinc-600">
                      <span className="font-semibold text-zinc-800">
                        {exp.organization}
                      </span>
                      <span className="text-zinc-300">•</span>
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-500 tabular-nums">
                        <Calendar size={11} />
                        <span>{dateRange}</span>
                      </span>
                      {exp.location && (
                        <>
                          <span className="text-zinc-300">•</span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                            <MapPin size={11} />
                            <span>{exp.location}</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Inline Confirm Delete Bar */}
                  {isConfirmingDelete && (
                    <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <span className="font-sans text-rose-900 font-medium">
                        Move &quot;{exp.title}&quot; to Trash?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-zinc-200 text-zinc-700 font-mono text-xs min-h-[44px]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteConfirm(exp)}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-mono font-semibold text-xs min-h-[44px]"
                        >
                          Move to Trash
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Contributions */}
                  {summaryLines.length > 0 && (
                    <ul className="space-y-1 text-xs font-sans text-zinc-700 leading-relaxed pl-4 list-disc">
                      {summaryLines.map((line, i) => (
                        <li key={i}>
                          {line.replace(/^([-*•]\s+|\d+\.\s+)/, '')}
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Nested Sub-Projects */}
                  {exp.subProjects && exp.subProjects.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                        <FolderGit2 size={11} />
                        <span>Sub-Projects</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {exp.subProjects.map((proj) => (
                          <div
                            key={proj.id}
                            className="p-2.5 rounded-xl bg-zinc-50 border border-zinc-200/80 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-sans font-semibold text-xs text-zinc-900 truncate">
                                {proj.name}
                              </span>
                              {proj.url && (
                                <a
                                  href={proj.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-zinc-400 hover:text-zinc-950 shrink-0 p-1"
                                  aria-label={`Open ${proj.name}`}
                                >
                                  <ExternalLink size={11} />
                                </a>
                              )}
                            </div>
                            {proj.description && (
                              <p className="text-[11px] font-sans text-zinc-600 leading-snug">
                                {proj.description}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Attached Offer Letters / LORs */}
                  {(attachedDocs.length > 0 || showDocumentsSection) && (
                    <div className="pt-1.5 space-y-1.5">
                      {attachedDocs.map((doc) => {
                        const docMeta = VAULT_DOCUMENT_KIND_META[doc.kind];
                        const isBusyReplace = replacingDocId === doc.id;
                        const isBusyDownload = downloadingDocId === doc.id;
                        return (
                          <div
                            key={doc.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-zinc-50 border border-zinc-200/80"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText size={13} className="text-zinc-500 shrink-0" />
                              <span className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 text-[10px] font-mono font-semibold text-zinc-700 shrink-0">
                                {docMeta.shortLabel}
                              </span>
                              <span className="text-xs font-sans font-medium text-zinc-900 truncate">
                                {doc.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setViewingDoc(doc)}
                                aria-label={`View attached ${doc.title}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-zinc-200 hover:border-zinc-400 text-[11px] font-mono text-zinc-800 min-h-[36px]"
                              >
                                <Eye size={12} />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickDownloadDoc(doc)}
                                disabled={isBusyDownload}
                                aria-label={`Download attached ${doc.title}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-zinc-200 hover:border-zinc-400 text-[11px] font-mono text-zinc-800 disabled:opacity-50 min-h-[36px]"
                              >
                                <Download size={12} />
                                <span>{isBusyDownload ? 'Saving…' : 'Download'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTriggerReplaceDoc(doc)}
                                disabled={Boolean(replacingDocId)}
                                aria-label={`Replace attached ${doc.title}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-zinc-200 hover:border-zinc-400 text-[11px] font-mono text-zinc-800 disabled:opacity-50 min-h-[36px]"
                              >
                                <RefreshCw size={12} className={clsx(isBusyReplace && 'animate-spin')} />
                                <span>{isBusyReplace ? 'Updating…' : 'Replace'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {showDocumentsSection && (
                        <button
                          type="button"
                          onClick={() => openAddDocModal(exp.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-500 hover:text-zinc-950 transition-colors min-h-[36px] px-1"
                        >
                          <Plus size={11} />
                          <span>Attach Offer Letter / LOR</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Skills & Reference Links */}
                  {((exp.skills && exp.skills.length > 0) ||
                    (exp.links && exp.links.length > 0)) && (
                    <div className="pt-2 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-2">
                      {exp.skills && exp.skills.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {exp.skills.map((skill) => (
                            <span
                              key={skill}
                              className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 text-[10px] font-mono"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      )}

                      {exp.links && exp.links.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {exp.links.map((link) => (
                            <a
                              key={link.id}
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-zinc-200 hover:border-zinc-400 text-[11px] font-mono text-zinc-800 transition-colors min-h-[44px]"
                            >
                              <LinkIcon size={10} className="text-zinc-500" />
                              <span>{link.label || 'Link'}</span>
                              <ExternalLink
                                size={10}
                                className="text-zinc-400"
                              />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional Supporting Documents Vault (Offer Letters, LORs, Certificates) */}
      {showDocumentsSection && (
        <section
          aria-label="Supporting Offer Letters and LORs"
          className="pt-4 border-t border-zinc-200/80 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-xs font-mono font-bold text-zinc-900 uppercase tracking-wider">
                Offer Letters &amp; LORs ({standaloneDocuments.length})
              </h3>
              <p className="text-[11px] font-sans text-zinc-500">
                Optional private storage for offer letters, recommendation letters, and certificates
              </p>
            </div>
            <button
              type="button"
              onClick={() => openAddDocModal(null)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-mono font-medium text-zinc-800 min-h-[44px] shrink-0"
            >
              <Plus size={13} />
              <span>Add</span>
            </button>
          </div>

          {standaloneDocuments.length === 0 ? (
            <div className="p-4 rounded-xl bg-zinc-50/70 border border-dashed border-zinc-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText size={16} className="text-zinc-400 shrink-0" />
                <p className="text-xs font-sans text-zinc-500 truncate">
                  No offer letters or LORs stored yet (optional).
                </p>
              </div>
              <button
                type="button"
                onClick={() => openAddDocModal(null)}
                className="text-xs font-mono font-semibold text-zinc-900 hover:underline shrink-0 min-h-[44px] px-2"
              >
                Upload
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {standaloneDocuments.map((doc) => {
                const docMeta = VAULT_DOCUMENT_KIND_META[doc.kind];
                const linkedExp = doc.experienceId
                  ? manifest?.experiences?.find((e) => e.id === doc.experienceId)
                  : null;
                const isConfirmingDocDelete = confirmDeleteDocId === doc.id;
                const isBusyReplace = replacingDocId === doc.id;
                const isBusyDownload = downloadingDocId === doc.id;

                return (
                  <div
                    key={doc.id}
                    className="p-3.5 rounded-xl bg-white border border-zinc-200 shadow-2xs space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0 pt-0.5">
                        <span
                          className={clsx(
                            'px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold',
                            docMeta.badgeClass
                          )}
                        >
                          {docMeta.label}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-400">
                          {formatFileSize(doc.sizeBytes)}
                        </span>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0 -mr-1 -mt-1">
                        <button
                          type="button"
                          onClick={() => openEditDocModal(doc)}
                          aria-label={`Edit ${doc.title}`}
                          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl text-zinc-400 hover:text-zinc-950 hover:bg-zinc-100 flex items-center justify-center transition-colors"
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteDocId(isConfirmingDocDelete ? null : doc.id)
                          }
                          aria-label={`Delete ${doc.title}`}
                          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl text-zinc-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-zinc-950 truncate">
                        {doc.title}
                      </h4>
                      <p className="text-[11px] font-sans text-zinc-500 truncate">
                        {doc.issuer || doc.fileName}
                        {doc.issueDate ? ` • ${doc.issueDate}` : ''}
                      </p>
                      {linkedExp && (
                        <p className="text-[10px] font-mono text-zinc-400 truncate mt-0.5">
                          Linked: {linkedExp.title}
                        </p>
                      )}
                    </div>

                    {/* Convenient 1-Click View, Download, and Replace Actions */}
                    <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-zinc-100">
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
                        onClick={() => handleQuickDownloadDoc(doc)}
                        disabled={isBusyDownload}
                        aria-label={`Download ${doc.title}`}
                        className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl border border-zinc-200 bg-zinc-50/60 hover:bg-zinc-100 hover:border-zinc-300 text-[11px] font-mono font-medium text-zinc-800 disabled:opacity-50 transition-colors min-h-[44px]"
                      >
                        <Download size={13} />
                        <span>{isBusyDownload ? 'Saving…' : 'Download'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTriggerReplaceDoc(doc)}
                        disabled={Boolean(replacingDocId)}
                        aria-label={`Replace ${doc.title}`}
                        className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl border border-zinc-200 bg-zinc-50/60 hover:bg-zinc-100 hover:border-zinc-300 text-[11px] font-mono font-medium text-zinc-800 disabled:opacity-50 transition-colors min-h-[44px]"
                      >
                        <RefreshCw size={13} className={clsx(isBusyReplace && 'animate-spin')} />
                        <span>{isBusyReplace ? 'Replacing…' : 'Replace'}</span>
                      </button>
                    </div>

                    {isConfirmingDocDelete && (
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
                            onClick={() => handleDeleteDocConfirm(doc)}
                            className="px-2.5 py-1 rounded bg-rose-600 text-white font-mono text-[11px] font-semibold min-h-[36px]"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Hidden file picker for 1-click document replacement */}
      <input
        ref={replaceDocInputRef}
        type="file"
        accept=".pdf,.docx,.png,.jpg,.jpeg,.webp"
        onChange={handleReplaceDocFileSelected}
        className="hidden"
        aria-label="Replace document file input"
      />

      {/* Add / Edit Experience / Project Modal */}
      <ExperienceModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingExperience(null);
        }}
        initialExperience={editingExperience}
        defaultBranchId={
          lockedBranchId ||
          (activeFilterBranchId !== 'all' ? activeFilterBranchId : null)
        }
        lockedCategory={sectionMode === 'all' ? undefined : sectionMode}
      />

      {/* Add / Edit Supporting Document Modal */}
      <DocumentModal
        isOpen={isDocModalOpen}
        onClose={() => {
          setIsDocModalOpen(false);
          setEditingDoc(null);
          setDefaultDocExperienceId(null);
        }}
        editingDocument={editingDoc}
        defaultBranchId={
          lockedBranchId ||
          (activeFilterBranchId !== 'all' ? activeFilterBranchId : null)
        }
        defaultExperienceId={defaultDocExperienceId}
      />

      {/* Preview / Download Document Modal */}
      <DocumentViewerModal
        document={viewingDoc}
        onClose={() => setViewingDoc(null)}
      />

      {/* Scoped Create Branch Modal */}
      <CreateBranchModal
        isOpen={isCreateBranchOpen}
        onClose={() => setIsCreateBranchOpen(false)}
        scope={branchScope}
        onCreated={(newBranch) => setBranchFilter(newBranch.id)}
      />

      {/* Delete Scoped Branch Modal */}
      <DeleteBranchModal
        isOpen={Boolean(branchToDelete)}
        branch={branchToDelete}
        onClose={() => setBranchToDelete(null)}
        onDeleted={() => setBranchFilter('all')}
      />
    </div>
  );
}
