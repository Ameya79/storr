'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Branch,
  BranchScope,
  BRANCH_PALETTE,
  Experience,
  ExperienceKind,
  ExperienceLink,
  SubProject,
} from '@/types';
import {
  useVault,
  selectOrderedBranches,
  selectAllBranches,
} from '@/store/useVault';
import {
  EXPERIENCE_KIND_META,
  EXPERIENCE_KINDS_ORDERED,
  EXPERIENCE_WORK_KINDS,
  EXPERIENCE_PROJECT_KINDS,
} from '@/lib/experienceMeta';
import { normalizeYearMonth } from '@/lib/dates';
import { normalizeSafeUrl } from '@/lib/files';
import { showToast } from '@/components/ToastContainer';
import {
  Briefcase,
  X,
  Plus,
  Trash2,
  Link as LinkIcon,
  FolderGit2,
  Layers,
  Check,
  Loader2,
  MapPin,
} from 'lucide-react';
import clsx from 'clsx';

interface ExperienceModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialExperience?: Experience | null;
  defaultBranchId?: string | null;
  lockedCategory?: 'work' | 'project';
}

const MONTHS = [
  { value: '01', label: 'Jan' },
  { value: '02', label: 'Feb' },
  { value: '03', label: 'Mar' },
  { value: '04', label: 'Apr' },
  { value: '05', label: 'May' },
  { value: '06', label: 'Jun' },
  { value: '07', label: 'Jul' },
  { value: '08', label: 'Aug' },
  { value: '09', label: 'Sep' },
  { value: '10', label: 'Oct' },
  { value: '11', label: 'Nov' },
  { value: '12', label: 'Dec' },
];

function splitYearMonth(dateStr?: string | null): { year: string; month: string } {
  const norm = normalizeYearMonth(dateStr);
  const now = new Date();
  const defaultYear = String(now.getFullYear());
  const defaultMonth = String(now.getMonth() + 1).padStart(2, '0');
  if (!norm || !norm.includes('-')) {
    return { year: defaultYear, month: defaultMonth };
  }
  const [y, m] = norm.split('-');
  return {
    year: y || defaultYear,
    month: m && MONTHS.some((item) => item.value === m) ? m : defaultMonth,
  };
}

export function ExperienceModal({
  isOpen,
  onClose,
  initialExperience = null,
  defaultBranchId = null,
  lockedCategory,
}: ExperienceModalProps) {
  const manifest = useVault((s) => s.manifest);
  const addExperience = useVault((s) => s.addExperience);
  const updateExperience = useVault((s) => s.updateExperience);
  const addBranch = useVault((s) => s.addBranch);
  const effectiveCategory: 'work' | 'project' =
    lockedCategory ||
    (initialExperience &&
    (initialExperience.kind === 'project' || initialExperience.kind === 'open-source')
      ? 'project'
      : 'work');
  const branchScope: BranchScope =
    effectiveCategory === 'project' ? 'projects' : 'experience';

  const scopedBranches = useMemo(
    () => selectOrderedBranches(manifest, false, branchScope),
    [manifest, branchScope]
  );
  const allBranches = useMemo(() => selectAllBranches(manifest, false), [manifest]);
  // Only expose the independent branches for this scope (starts empty) plus any explicit legacy branch attached to an edited/default entry
  const branches = useMemo(() => {
    const map = new Map<string, Branch>(scopedBranches.map((b) => [b.id, b]));
    const extraIds = new Set<string>([
      ...(initialExperience?.trackIds || []),
      ...(defaultBranchId && defaultBranchId !== 'all' ? [defaultBranchId] : []),
    ]);
    for (const id of extraIds) {
      if (!map.has(id)) {
        const legacy = allBranches.find((b) => b.id === id);
        if (legacy) map.set(id, legacy);
      }
    }
    return Array.from(map.values());
  }, [scopedBranches, allBranches, initialExperience, defaultBranchId]);

  const [isCreatingInlineBranch, setIsCreatingInlineBranch] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchColor, setNewBranchColor] = useState<string>(BRANCH_PALETTE[1]);
  const [isAddingBranch, setIsAddingBranch] = useState(false);

  const currentYear = new Date().getFullYear();
  const years = useMemo(() => {
    const arr: string[] = [];
    for (let y = currentYear + 1; y >= 2005; y--) {
      arr.push(String(y));
    }
    return arr;
  }, [currentYear]);

  const [kind, setKind] = useState<ExperienceKind>('full-time');
  const [title, setTitle] = useState('');
  const [organization, setOrganization] = useState('');
  const [location, setLocation] = useState('');
  const [startMonth, setStartMonth] = useState('01');
  const [startYear, setStartYear] = useState(String(currentYear));
  const [endMonth, setEndMonth] = useState('01');
  const [endYear, setEndYear] = useState(String(currentYear));
  const [isCurrent, setIsCurrent] = useState(false);
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [isShared, setIsShared] = useState(true);
  const [summary, setSummary] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState('');
  const [links, setLinks] = useState<ExperienceLink[]>([]);
  const [subProjects, setSubProjects] = useState<SubProject[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setIsSaving(false);

    if (initialExperience) {
      setKind(initialExperience.kind || 'full-time');
      setTitle(initialExperience.title || '');
      setOrganization(initialExperience.organization || '');
      setLocation(initialExperience.location || '');
      const s = splitYearMonth(initialExperience.startDate);
      setStartYear(s.year);
      setStartMonth(s.month);
      const e = splitYearMonth(initialExperience.endDate || initialExperience.startDate);
      setEndYear(e.year);
      setEndMonth(e.month);
      setIsCurrent(Boolean(initialExperience.isCurrent));

      const hasTracks = Boolean(
        initialExperience.trackIds && initialExperience.trackIds.length > 0
      );
      setIsShared(!hasTracks);
      setSelectedBranchIds(hasTracks ? [...initialExperience.trackIds] : []);
      setSummary(initialExperience.summary || '');
      setSkills(initialExperience.skills ? [...initialExperience.skills] : []);
      setSkillInput('');
      setLinks(
        initialExperience.links
          ? initialExperience.links.map((l) => ({ ...l }))
          : []
      );
      setSubProjects(
        initialExperience.subProjects
          ? initialExperience.subProjects.map((p) => ({ ...p }))
          : []
      );
    } else {
      const s = splitYearMonth(null);
      setKind(lockedCategory === 'project' ? 'project' : 'full-time');
      setTitle('');
      setOrganization('');
      setLocation('');
      setStartYear(s.year);
      setStartMonth(s.month);
      setEndYear(s.year);
      setEndMonth(s.month);
      setIsCurrent(false);

      if (defaultBranchId && defaultBranchId !== 'all') {
        setIsShared(false);
        setSelectedBranchIds([defaultBranchId]);
      } else {
        setIsShared(true);
        setSelectedBranchIds([]);
      }

      setSummary('');
      setSkills([]);
      setSkillInput('');
      setLinks([]);
      setSubProjects([]);
    }
  }, [isOpen, initialExperience, defaultBranchId]);

  const toggleBranch = (branchId: string) => {
    setIsShared(false);
    setSelectedBranchIds((prev) => {
      if (prev.includes(branchId)) {
        const next = prev.filter((id) => id !== branchId);
        if (next.length === 0) {
          setIsShared(true);
        }
        return next;
      }
      return [...prev, branchId];
    });
  };

  const handleSelectShared = () => {
    setIsShared(true);
    setSelectedBranchIds([]);
  };

  const handleCreateInlineBranch = async () => {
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
      setIsShared(false);
      setSelectedBranchIds((prev) =>
        prev.includes(created.id) ? prev : [...prev, created.id]
      );
      setNewBranchName('');
      setIsCreatingInlineBranch(false);
      showToast({ type: 'success', message: `Branch "${created.name}" created` });
    } catch {
      showToast({ type: 'error', message: 'Failed to create branch' });
    } finally {
      setIsAddingBranch(false);
    }
  };

  const handleAddSkill = () => {
    const raw = skillInput.trim();
    if (!raw) return;
    const parts = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setSkills((prev) => Array.from(new Set([...prev, ...parts])));
    setSkillInput('');
  };

  const handleRemoveSkill = (skillToRemove: string) => {
    setSkills((prev) => prev.filter((s) => s !== skillToRemove));
  };

  const handleAddLink = () => {
    setLinks((prev) => [
      ...prev,
      { id: crypto.randomUUID(), label: '', url: '' },
    ]);
  };

  const handleUpdateLink = (
    id: string,
    field: 'label' | 'url',
    value: string
  ) => {
    setLinks((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveLink = (id: string) => {
    setLinks((prev) => prev.filter((item) => item.id !== id));
  };

  const handleAddSubProject = () => {
    setSubProjects((prev) => [
      ...prev,
      { id: crypto.randomUUID(), name: '', description: '', url: '' },
    ]);
  };

  const handleUpdateSubProject = (
    id: string,
    field: 'name' | 'description' | 'url',
    value: string
  ) => {
    setSubProjects((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveSubProject = (id: string) => {
    setSubProjects((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanTitle = title.trim();
    const cleanOrg = organization.trim();

    if (!cleanTitle) {
      setErrorMsg('Role or project title is required.');
      return;
    }

    const startDate = `${startYear}-${startMonth}`;
    const endDate = isCurrent ? null : `${endYear}-${endMonth}`;

    if (!isCurrent && endDate && endDate < startDate) {
      setErrorMsg('End date cannot be earlier than start date.');
      return;
    }

    // Flush any pending unsubmitted skill input cleanly
    const pendingSkills = skillInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedSkills = Array.from(new Set([...skills, ...pendingSkills]));

    const cleanedLinks = links
      .filter((l) => l.url.trim())
      .map((l) => ({
        id: l.id || crypto.randomUUID(),
        label: l.label.trim() || 'Link',
        url: normalizeSafeUrl(l.url),
      }))
      .filter((l) => Boolean(l.url));

    const cleanedSubProjects = subProjects
      .filter((p) => p.name.trim())
      .map((p) => ({
        id: p.id || crypto.randomUUID(),
        name: p.name.trim(),
        description: p.description.trim(),
        url: p.url?.trim() ? normalizeSafeUrl(p.url) || undefined : undefined,
      }));

    const trackIds = isShared ? [] : selectedBranchIds;

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const payload = {
        trackIds,
        kind,
        title: cleanTitle,
        organization:
          cleanOrg ||
          (kind === 'project' || kind === 'open-source'
            ? 'Independent'
            : 'Organization'),
        location: location.trim() || undefined,
        startDate,
        endDate,
        isCurrent,
        summary: summary.trim(),
        skills: mergedSkills,
        links: cleanedLinks,
        subProjects: cleanedSubProjects,
      };

      if (initialExperience) {
        await updateExperience(initialExperience.id, payload);
        showToast({
          type: 'success',
          message: `Updated "${cleanTitle}"`,
        });
      } else {
        await addExperience(payload);
        showToast({
          type: 'success',
          message: `Saved "${cleanTitle}" to experience vault`,
        });
      }
      onClose();
    } catch (err: unknown) {
      setErrorMsg((err as Error)?.message || 'Failed to save experience entry');
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const isProjectSelected =
    EXPERIENCE_KIND_META[kind]?.category === 'project';

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-zinc-950/40 backdrop-blur-xs"
        />

        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40 }}
          transition={{ type: 'spring', damping: 28, stiffness: 350 }}
          className="relative w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-zinc-200 shadow-floating p-5 sm:p-6 z-10 space-y-5 max-h-[92vh] overflow-y-auto"
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-zinc-950 text-white flex items-center justify-center shadow-xs shrink-0">
                <Briefcase size={15} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-zinc-950 tracking-tight">
                  {initialExperience
                    ? lockedCategory === 'project'
                      ? 'Edit Project'
                      : 'Edit Experience Entry'
                    : lockedCategory === 'project'
                    ? 'Add Project'
                    : lockedCategory === 'work'
                    ? 'Add Work Experience'
                    : 'Add Career Experience'}
                </h3>
                <p className="text-[11px] font-sans text-zinc-500">
                  Save roles, projects, dates, links & impact for branch-wise reuse
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
              aria-label="Close experience modal"
            >
              <X size={18} />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Kind / Job Type */}
            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1.5 font-mono">
                Experience / Job Type
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(lockedCategory === 'work'
                  ? EXPERIENCE_WORK_KINDS
                  : lockedCategory === 'project'
                  ? EXPERIENCE_PROJECT_KINDS
                  : EXPERIENCE_KINDS_ORDERED
                ).map((k) => {
                  const meta = EXPERIENCE_KIND_META[k];
                  const active = kind === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKind(k)}
                      className={clsx(
                        'px-3 py-2 rounded-xl border text-xs font-medium transition-all min-h-[44px] flex items-center gap-1.5',
                        active
                          ? 'bg-zinc-950 text-white border-zinc-950 shadow-xs font-semibold'
                          : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:border-zinc-400 hover:bg-white'
                      )}
                    >
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Title & Organization */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="exp-title-input"
                  className="block text-xs font-semibold text-zinc-700 mb-1 font-mono"
                >
                  {isProjectSelected ? 'Project Title' : 'Role / Job Title'}
                </label>
                <input
                  id="exp-title-input"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    isProjectSelected
                      ? 'e.g. Distributed Cache Engine'
                      : 'e.g. Backend Software Engineer'
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 focus:bg-white min-h-[44px]"
                />
              </div>

              <div>
                <label
                  htmlFor="exp-org-input"
                  className="block text-xs font-semibold text-zinc-700 mb-1 font-mono"
                >
                  {isProjectSelected
                    ? 'Context / Repository'
                    : 'Company / Organization'}
                </label>
                <input
                  id="exp-org-input"
                  type="text"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  placeholder={
                    isProjectSelected
                      ? 'e.g. Open Source / Personal'
                      : 'e.g. Acme Labs'
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 focus:bg-white min-h-[44px]"
                />
              </div>
            </div>

            {/* Branch Scoping */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-zinc-700 font-mono">
                  Branch Scope
                </label>
                <span className="text-[11px] font-sans text-zinc-400">
                  {isShared
                    ? branches.length === 0
                      ? 'Unbranched (optional)'
                      : 'Appears in All Branches'
                    : `Tagged to ${selectedBranchIds.length} branch${
                        selectedBranchIds.length === 1 ? '' : 'es'
                      }`}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={handleSelectShared}
                  className={clsx(
                    'px-3 py-2 rounded-xl border text-xs font-mono transition-all min-h-[44px] flex items-center gap-1.5',
                    isShared
                      ? 'bg-zinc-950 text-white border-zinc-950 font-semibold shadow-xs'
                      : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:border-zinc-400'
                  )}
                >
                  <Layers size={13} />
                  <span>All Branches (Shared)</span>
                </button>

                {branches.map((branch: Branch) => {
                  const selected =
                    !isShared && selectedBranchIds.includes(branch.id);
                  return (
                    <button
                      key={branch.id}
                      type="button"
                      onClick={() => toggleBranch(branch.id)}
                      className={clsx(
                        'px-3 py-2 rounded-xl border text-xs font-mono transition-all min-h-[44px] flex items-center gap-2',
                        selected
                          ? 'bg-zinc-900 text-white border-zinc-900 font-semibold shadow-xs'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      )}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: branch.color || '#18181B' }}
                      />
                      <span>{branch.name}</span>
                      {selected && <Check size={12} className="text-white" />}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setIsCreatingInlineBranch((v) => !v)}
                  className="px-3 py-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-zinc-800 text-xs font-mono transition-all min-h-[44px] inline-flex items-center gap-1"
                >
                  <Plus size={12} />
                  <span>New Branch</span>
                </button>
              </div>

              {isCreatingInlineBranch && (
                <div className="mt-2 p-3 rounded-xl border border-zinc-200 bg-zinc-50/80 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label="New branch name"
                      placeholder={
                        branchScope === 'projects'
                          ? 'e.g. ai-agents, open-source'
                          : 'e.g. internships, backend-roles'
                      }
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreateInlineBranch();
                        }
                      }}
                      className="flex-1 px-3 py-2 rounded-lg bg-white border border-zinc-200 text-xs font-mono focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[40px]"
                    />
                    <button
                      type="button"
                      onClick={handleCreateInlineBranch}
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
                        aria-label={`Pick color ${c}`}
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

            {/* Dates & Location Timeline */}
            <div className="p-3.5 rounded-2xl bg-zinc-50 border border-zinc-200/80 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 mb-1 font-mono">
                    Start Date
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Start Month"
                      value={startMonth}
                      onChange={(e) => setStartMonth(e.target.value)}
                      className="px-2.5 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-mono focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
                    >
                      {MONTHS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Start Year"
                      value={startYear}
                      onChange={(e) => setStartYear(e.target.value)}
                      className="px-2.5 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-mono focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold text-zinc-600 font-mono">
                      End Date
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-zinc-800 select-none">
                      <input
                        type="checkbox"
                        checked={isCurrent}
                        onChange={(e) => setIsCurrent(e.target.checked)}
                        className="w-4 h-4 rounded border-zinc-300 text-zinc-950 focus:ring-zinc-950"
                      />
                      <span>Present / Ongoing</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="End Month"
                      disabled={isCurrent}
                      value={endMonth}
                      onChange={(e) => setEndMonth(e.target.value)}
                      className="px-2.5 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-mono focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px] disabled:opacity-40"
                    >
                      {MONTHS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="End Year"
                      disabled={isCurrent}
                      value={endYear}
                      onChange={(e) => setEndYear(e.target.value)}
                      className="px-2.5 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-mono focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px] disabled:opacity-40"
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="exp-location-input"
                  className="block text-[11px] font-semibold text-zinc-600 mb-1 font-mono"
                >
                  Location / Mode (Optional)
                </label>
                <div className="relative">
                  <MapPin
                    size={13}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none"
                  />
                  <input
                    id="exp-location-input"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Remote, Hybrid - Bangalore, San Francisco"
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
                  />
                </div>
              </div>
            </div>

            {/* Summary / What You Did */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="exp-summary-input"
                  className="block text-xs font-semibold text-zinc-700 font-mono"
                >
                  What You Did / Highlights & Metrics
                </label>
                <span className="text-[10px] font-mono text-zinc-400">
                  1 line per bullet
                </span>
              </div>
              <textarea
                id="exp-summary-input"
                rows={4}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Write each key contribution, metric, architecture decision, or outcome on its own line..."
                className="w-full px-3 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-base sm:text-xs font-sans leading-relaxed focus:outline-none focus:ring-1 focus:ring-zinc-950 focus:bg-white min-h-[112px]"
              />
            </div>

            {/* Nested Projects Inside Role */}
            <div className="space-y-2 pt-1 border-t border-zinc-100">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-700 font-mono flex items-center gap-1.5 min-w-0">
                  <FolderGit2 size={13} className="text-zinc-500 shrink-0" />
                  <span className="truncate">Projects in Role (Optional)</span>
                </span>
                <button
                  type="button"
                  onClick={handleAddSubProject}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 text-xs font-mono font-medium transition-colors min-h-[44px] whitespace-nowrap shrink-0"
                >
                  <Plus size={13} />
                  <span>Add Project</span>
                </button>
              </div>

              {subProjects.map((proj, pIdx) => (
                <div
                  key={proj.id}
                  className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      id={`exp-subproj-name-${pIdx}`}
                      name={`subproject-name-${pIdx}`}
                      aria-label={`Project ${pIdx + 1} name`}
                      type="text"
                      value={proj.name}
                      onChange={(e) =>
                        handleUpdateSubProject(proj.id, 'name', e.target.value)
                      }
                      placeholder="Project name (e.g. Real-time Webhook Router)"
                      className="flex-1 px-3 py-2 rounded-lg bg-white border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveSubProject(proj.id)}
                      className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                      aria-label="Remove nested project"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <input
                    id={`exp-subproj-desc-${pIdx}`}
                    name={`subproject-desc-${pIdx}`}
                    aria-label={`Project ${pIdx + 1} description`}
                    type="text"
                    value={proj.description}
                    onChange={(e) =>
                      handleUpdateSubProject(
                        proj.id,
                        'description',
                        e.target.value
                      )
                    }
                    placeholder="Short summary of impact or architecture"
                    className="w-full px-3 py-2 rounded-lg bg-white border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
                  />
                  <input
                    id={`exp-subproj-url-${pIdx}`}
                    name={`subproject-url-${pIdx}`}
                    aria-label={`Project ${pIdx + 1} URL`}
                    type="url"
                    value={proj.url || ''}
                    onChange={(e) =>
                      handleUpdateSubProject(proj.id, 'url', e.target.value)
                    }
                    placeholder="Optional project link (https://...)"
                    className="w-full px-3 py-2 rounded-lg bg-white border border-zinc-200 text-base sm:text-xs font-mono focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
                  />
                </div>
              ))}
            </div>

            {/* Links Repeater */}
            <div className="space-y-2 pt-1 border-t border-zinc-100">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-700 font-mono flex items-center gap-1.5 min-w-0">
                  <LinkIcon size={13} className="text-zinc-500 shrink-0" />
                  <span className="truncate">Reference Links</span>
                </span>
                <button
                  type="button"
                  onClick={handleAddLink}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 text-xs font-mono font-medium transition-colors min-h-[44px] whitespace-nowrap shrink-0"
                >
                  <Plus size={13} />
                  <span>Add Link</span>
                </button>
              </div>

              {links.map((link, lIdx) => (
                <div
                  key={link.id}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2.5 rounded-xl bg-zinc-50 border border-zinc-200"
                >
                  <input
                    id={`exp-link-label-${lIdx}`}
                    name={`link-label-${lIdx}`}
                    aria-label={`Reference link ${lIdx + 1} label`}
                    type="text"
                    value={link.label}
                    onChange={(e) =>
                      handleUpdateLink(link.id, 'label', e.target.value)
                    }
                    placeholder="Label (e.g. GitHub, Demo)"
                    className="sm:w-36 px-3 py-2 rounded-lg bg-white border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
                  />
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      id={`exp-link-url-${lIdx}`}
                      name={`link-url-${lIdx}`}
                      aria-label={`Reference link ${lIdx + 1} URL`}
                      type="url"
                      value={link.url}
                      onChange={(e) =>
                        handleUpdateLink(link.id, 'url', e.target.value)
                      }
                      placeholder="https://..."
                      className="flex-1 px-3 py-2 rounded-lg bg-white border border-zinc-200 text-base sm:text-xs font-mono focus:outline-none focus:ring-1 focus:ring-zinc-950 min-h-[44px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveLink(link.id)}
                      className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                      aria-label="Remove link"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Skills & Stack */}
            <div className="space-y-2 pt-1 border-t border-zinc-100">
              <label
                htmlFor="exp-skills-input"
                className="block text-xs font-semibold text-zinc-700 font-mono"
              >
                Skills & Tech Stack
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="exp-skills-input"
                  type="text"
                  value={skillInput}
                  onChange={(e) => setSkillInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSkill();
                    }
                  }}
                  placeholder="Type skills separated by commas (e.g. Go, React, PostgreSQL)"
                  className="flex-1 px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-base sm:text-xs font-sans focus:outline-none focus:ring-1 focus:ring-zinc-950 focus:bg-white min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={handleAddSkill}
                  className="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 text-xs font-mono font-medium transition-colors min-h-[44px] shrink-0"
                >
                  Add
                </button>
              </div>
              {skills.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {skills.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg bg-zinc-100 border border-zinc-200 text-[11px] font-mono text-zinc-800"
                    >
                      <span>{skill}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveSkill(skill)}
                        className="p-1 rounded text-zinc-400 hover:text-zinc-950"
                        aria-label={`Remove ${skill}`}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-sans text-rose-700">
                {errorMsg}
              </div>
            )}

            {/* Footer Buttons */}
            <div className="flex items-center gap-2.5 pt-3 border-t border-zinc-100">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="flex-1 py-2.5 px-4 rounded-xl border border-zinc-200 bg-white text-zinc-700 text-xs font-mono font-medium hover:bg-zinc-50 transition-colors min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 py-2.5 px-4 rounded-xl bg-zinc-950 text-white text-xs font-mono font-semibold hover:bg-zinc-800 disabled:opacity-50 transition-all min-h-[44px] flex items-center justify-center gap-2 shadow-xs"
              >
                {isSaving ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>
                    {initialExperience
                      ? 'Save Changes'
                      : lockedCategory === 'project'
                      ? 'Save Project'
                      : 'Save Experience'}
                  </span>
                )}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
