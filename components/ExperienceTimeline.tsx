'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  useVault,
  selectOrderedBranches,
  selectExperiences,
} from '@/store/useVault';
import { Branch, Experience } from '@/types';
import { formatExperienceRange } from '@/lib/dates';
import { EXPERIENCE_KIND_META, isProjectKind } from '@/lib/experienceMeta';
import { formatSingleExperienceMarkdown } from '@/lib/experienceExport';
import { AICopyHub } from '@/components/AICopyHub';
import { ExperienceModal } from '@/components/ExperienceModal';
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
} from 'lucide-react';
import clsx from 'clsx';

interface ExperienceTimelineProps {
  /** When set (e.g. inside /branch/[id]), locks filtering to this branch */
  lockedBranchId?: string | null;
  /** Optional external search filter from Home search box */
  searchQuery?: string;
}

export function ExperienceTimeline({
  lockedBranchId = null,
  searchQuery = '',
}: ExperienceTimelineProps) {
  const {
    manifest,
    activeBranchId,
    setActiveBranchId,
    softDeleteExperience,
    restoreExperience,
  } = useVault();

  const branches = useMemo(() => selectOrderedBranches(manifest), [manifest]);
  const branchMap = useMemo(
    () => new Map<string, Branch>(branches.map((b) => [b.id, b])),
    [branches]
  );

  const [branchFilter, setBranchFilter] = useState<string | 'all'>(() => {
    if (lockedBranchId) return lockedBranchId;
    return activeBranchId || 'all';
  });
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'work' | 'project'
  >('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExperience, setEditingExperience] = useState<Experience | null>(
    null
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!lockedBranchId && branchFilter !== 'all' && !branchMap.has(branchFilter)) {
      setBranchFilter('all');
    }
  }, [lockedBranchId, branchFilter, branchMap]);

  const activeFilterBranchId = lockedBranchId || branchFilter;

  const branchFilteredExperiences = useMemo(() => {
    return selectExperiences(manifest, {
      branchId: activeFilterBranchId === 'all' ? null : activeFilterBranchId,
      includeShared: true,
    });
  }, [manifest, activeFilterBranchId]);

  const visibleExperiences = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branchFilteredExperiences.filter((exp) => {
      if (categoryFilter === 'work' && isProjectKind(exp.kind)) return false;
      if (categoryFilter === 'project' && !isProjectKind(exp.kind)) return false;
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
  }, [branchFilteredExperiences, categoryFilter, searchQuery]);

  const handleSelectBranchFilter = (id: string | 'all') => {
    setBranchFilter(id);
    if (id !== 'all') {
      setActiveBranchId(id);
    }
  };

  const openAddModal = () => {
    setEditingExperience(null);
    setIsModalOpen(true);
  };

  const openEditModal = (exp: Experience) => {
    setEditingExperience(exp);
    setIsModalOpen(true);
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

  const isSingleItem = visibleExperiences.length === 1;
  const branchName = lockedBranchId
    ? branchMap.get(lockedBranchId)?.name || 'Branch'
    : 'Experience';

  return (
    <div className="space-y-3">
      {/* Compact Single Header Row: Title + Count + Primary Add Action */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200/80">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-base font-bold text-zinc-950 tracking-tight truncate">
            {lockedBranchId ? `${branchName} Experience` : 'Experience'}
          </h2>
          <span className="text-xs font-mono text-zinc-400 tabular-nums shrink-0">
            ({visibleExperiences.length})
          </span>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          aria-label="Add Experience"
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 text-xs font-mono font-semibold shadow-2xs transition-all active:scale-98 min-h-[44px] whitespace-nowrap shrink-0"
        >
          <Plus size={14} />
          <span className="sm:hidden">Add</span>
          <span className="hidden sm:inline">Add Experience</span>
        </button>
      </div>

      {/* Unified Single-Row Filter Strip: Branch Tabs + Type Filter */}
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
          </div>
        ) : (
          <div className="text-xs font-mono text-zinc-500 truncate">
            Scoped to {branchName} + shared entries
          </div>
        )}

        {/* Compact Single Type Select */}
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
      </div>

      {/* Compact Single-Row AI Copy Exporter */}
      <AICopyHub
        selectedBranchId={activeFilterBranchId}
        lockToBranch={Boolean(lockedBranchId)}
      />

      {/* Chronological Timeline Ledger */}
      {visibleExperiences.length === 0 ? (
        <div className="p-6 sm:p-8 text-center bg-white rounded-2xl border border-dashed border-zinc-200 space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-zinc-100 text-zinc-500 flex items-center justify-center mx-auto">
            <Briefcase size={18} />
          </div>
          <h3 className="text-xs font-mono font-bold text-zinc-900 uppercase tracking-wider">
            No experience recorded yet
          </h3>
          <p className="text-xs font-sans text-zinc-500 max-w-sm mx-auto leading-relaxed">
            Save roles, projects, timelines, and links branch-wise, then copy everything cleanly for Claude or ChatGPT.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-zinc-950 text-white text-xs font-mono font-semibold shadow-2xs hover:bg-zinc-800 transition-colors mt-1 min-h-[44px]"
          >
            <Plus size={14} />
            <span>Add First Experience</span>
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

                {/* Experience Card */}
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
                          title="Edit experience"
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
                          title="Delete experience"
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

                  {/* Nested Projects */}
                  {exp.subProjects && exp.subProjects.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                        <FolderGit2 size={11} />
                        <span>Projects</span>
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

      {/* Add / Edit Modal */}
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
      />
    </div>
  );
}
