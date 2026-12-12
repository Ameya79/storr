'use client';

import React, { useState, useMemo } from 'react';
import {
  useVault,
  selectAllBranches,
  selectExperiences,
  selectDocuments,
  selectProfileLinks,
} from '@/store/useVault';
import { isProjectKind } from '@/lib/experienceMeta';
import {
  formatExperiencesForAI,
  estimateExportMetrics,
  ExperienceExportFormat,
} from '@/lib/experienceExport';
import { showToast } from '@/components/ToastContainer';
import {
  Copy,
  Check,
  Terminal,
  Eye,
  EyeOff,
  Link as LinkIcon,
  GitBranch,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import clsx from 'clsx';

interface AICopyHubProps {
  /** Branch currently focused in timeline or route ('all' shows all branches) */
  selectedBranchId: string | 'all';
  /** Disable scope switcher when locked inside /branch/[id] */
  lockToBranch?: boolean;
  /** Section currently displayed ('work' | 'project' | 'all') so filtering a section branch preserves independent entries from the other section */
  activeSection?: 'work' | 'project' | 'all';
}

export function AICopyHub({
  selectedBranchId,
  lockToBranch = false,
  activeSection = 'all',
}: AICopyHubProps) {
  const manifest = useVault((s) => s.manifest);
  const branches = useMemo(() => selectAllBranches(manifest, true), [manifest]);
  const profileLinks = selectProfileLinks(manifest);

  const [showOptions, setShowOptions] = useState(false);
  const [scopeOverride, setScopeOverride] = useState<'active' | 'all'>(
    selectedBranchId === 'all' ? 'all' : 'active'
  );
  const [exportFormat, setExportFormat] =
    useState<ExperienceExportFormat>('ai-prompt');
  const [includeProfileLinks, setIncludeProfileLinks] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const [copied, setCopied] = useState(false);

  const effectiveScope: 'active' | 'all' = lockToBranch
    ? 'active'
    : selectedBranchId === 'all'
    ? 'all'
    : scopeOverride;

  const targetBranch = useMemo(() => {
    if (effectiveScope === 'all' || selectedBranchId === 'all') return null;
    return branches.find((b) => b.id === selectedBranchId) || null;
  }, [branches, effectiveScope, selectedBranchId]);

  const scopedExperiences = useMemo(() => {
    if (!targetBranch) {
      return selectExperiences(manifest, {
        branchId: null,
        includeShared: true,
      });
    }
    const allExps = selectExperiences(manifest, {
      branchId: null,
      includeShared: true,
    });
    return allExps.filter((exp) => {
      const expIsProj = isProjectKind(exp.kind);
      // Do not enforce same branches across Projects and Experience: keep the complementary section intact
      if (activeSection === 'work' && expIsProj) return true;
      if (activeSection === 'project' && !expIsProj) return true;
      const isShared = !exp.trackIds || exp.trackIds.length === 0;
      return isShared || exp.trackIds.includes(targetBranch.id);
    });
  }, [manifest, targetBranch, activeSection]);

  const scopedDocuments = useMemo(() => {
    return selectDocuments(manifest, {
      branchId: targetBranch ? targetBranch.id : null,
      includeShared: true,
      category: 'career',
    });
  }, [manifest, targetBranch]);

  const rolesCount = useMemo(
    () => scopedExperiences.filter((e) => !isProjectKind(e.kind)).length,
    [scopedExperiences]
  );
  const projectsCount = scopedExperiences.length - rolesCount;

  const exportText = useMemo(() => {
    if (scopedExperiences.length === 0 && scopedDocuments.length === 0) return '';
    return formatExperiencesForAI(scopedExperiences, branches, {
      format: exportFormat,
      branchName: targetBranch?.name || null,
      includeProfileLinks,
      profileLinks,
      documents: scopedDocuments,
    });
  }, [
    scopedExperiences,
    scopedDocuments,
    branches,
    exportFormat,
    targetBranch,
    includeProfileLinks,
    profileLinks,
  ]);

  const metrics = useMemo(
    () => estimateExportMetrics(exportText),
    [exportText]
  );

  const handleCopyAll = async () => {
    if (scopedExperiences.length === 0 && scopedDocuments.length === 0) return;
    try {
      await navigator.clipboard.writeText(exportText);
      setCopied(true);
      showToast({
        type: 'success',
        message: targetBranch
          ? `Copied full ${targetBranch.name} career prompt (${rolesCount} roles, ${projectsCount} projects)`
          : `Copied entire career prompt (${rolesCount} roles, ${projectsCount} projects)`,
      });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      showToast({
        type: 'error',
        message: 'Clipboard copy failed. Open Preview to copy manually.',
      });
      setShowOptions(true);
      setShowPreview(true);
    }
  };

  const hasEntries = scopedExperiences.length > 0 || scopedDocuments.length > 0;
  const formatLabel =
    exportFormat === 'ai-prompt'
      ? 'AI Prompt'
      : exportFormat === 'markdown'
      ? 'Markdown'
      : 'JSON';

  return (
    <div className="rounded-xl bg-zinc-50/80 border border-zinc-200/90 px-3 py-2.5 space-y-2.5">
      {/* Compact Single-Row AI Copy Bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-zinc-950 text-white flex items-center justify-center shrink-0">
            <Terminal size={13} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-zinc-900 truncate">
                <span className="sm:hidden">AI Context</span>
                <span className="hidden sm:inline">Copy for Claude / GPT</span>
              </span>
              {hasEntries && (
                <span className="hidden sm:inline text-[11px] font-mono text-zinc-500 tabular-nums shrink-0">
                  • ~{metrics.approxTokens} tokens
                </span>
              )}
            </div>
            <p className="text-[11px] font-sans text-zinc-500 truncate">
              {hasEntries
                ? `${rolesCount} ${rolesCount === 1 ? 'role' : 'roles'} • ${projectsCount} ${
                    projectsCount === 1 ? 'project' : 'projects'
                  } • ${formatLabel}`
                : 'Add roles or projects to export'}
            </p>
          </div>
        </div>

        {/* Paired Actions: 1-Click Copy + Tune Options Drawer Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyAll}
            disabled={!hasEntries}
            className={clsx(
              'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-mono font-semibold transition-all min-h-[44px] whitespace-nowrap active:scale-98',
              copied
                ? 'bg-emerald-600 text-white'
                : hasEntries
                ? 'bg-zinc-950 text-white hover:bg-zinc-800 shadow-2xs'
                : 'bg-zinc-200 text-zinc-400 cursor-not-allowed'
            )}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>
              {copied
                ? 'Copied'
                : targetBranch
                ? `Copy ${targetBranch.name}`
                : 'Copy All'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            aria-label="Export options and preview"
            aria-expanded={showOptions}
            className={clsx(
              'inline-flex items-center justify-center gap-1 px-2.5 rounded-xl border text-xs font-mono transition-colors min-h-[44px] min-w-[44px]',
              showOptions
                ? 'bg-zinc-900 text-white border-zinc-900'
                : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400 hover:text-zinc-950'
            )}
          >
            <SlidersHorizontal size={13} />
            {showOptions ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>
      </div>

      {/* Expandable On-Demand Format, Scope & Preview Drawer */}
      {showOptions && (
        <div className="pt-2.5 border-t border-zinc-200/80 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Format Switcher */}
              <div
                role="group"
                aria-label="Export format"
                className="inline-flex items-center p-1 rounded-xl bg-zinc-200/70"
              >
                {(
                  [
                    { id: 'ai-prompt', label: 'AI Prompt' },
                    { id: 'markdown', label: 'Markdown' },
                    { id: 'json', label: 'JSON' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setExportFormat(fmt.id)}
                    className={clsx(
                      'px-2.5 py-1.5 rounded-lg text-[11px] font-mono transition-all min-h-[36px]',
                      exportFormat === fmt.id
                        ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                        : 'text-zinc-600 hover:text-zinc-950'
                    )}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>

              {/* Optional All-Branches Scope Switch */}
              {!lockToBranch && selectedBranchId !== 'all' && (
                <div
                  role="group"
                  aria-label="Export branch scope"
                  className="inline-flex items-center p-1 rounded-xl bg-zinc-200/70"
                >
                  <button
                    type="button"
                    onClick={() => setScopeOverride('active')}
                    className={clsx(
                      'px-2.5 py-1.5 rounded-lg text-[11px] font-mono transition-all flex items-center gap-1 min-h-[36px]',
                      scopeOverride === 'active'
                        ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                        : 'text-zinc-600 hover:text-zinc-950'
                    )}
                  >
                    <GitBranch size={11} />
                    <span>
                      {branches.find((b) => b.id === selectedBranchId)?.name ||
                        'Branch'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeOverride('all')}
                    className={clsx(
                      'px-2.5 py-1.5 rounded-lg text-[11px] font-mono transition-all min-h-[36px]',
                      scopeOverride === 'all'
                        ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                        : 'text-zinc-600 hover:text-zinc-950'
                    )}
                  >
                    All Branches
                  </button>
                </div>
              )}

              {/* Profile Links Toggle */}
              <button
                type="button"
                onClick={() => setIncludeProfileLinks((v) => !v)}
                className={clsx(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-mono transition-all min-h-[44px]',
                  includeProfileLinks
                    ? 'bg-zinc-900 text-white border-zinc-900 font-semibold'
                    : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
                )}
              >
                <LinkIcon size={11} />
                <span>Links {includeProfileLinks ? 'On' : 'Off'}</span>
              </button>
            </div>

            {hasEntries && (
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                aria-label={showPreview ? 'Hide Preview' : 'Preview Output'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 text-[11px] font-mono transition-colors min-h-[44px] whitespace-nowrap"
              >
                {showPreview ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{showPreview ? 'Hide' : 'Preview'}</span>
              </button>
            )}
          </div>

          {showPreview && hasEntries && (
            <div>
              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 pb-1 px-0.5 tabular-nums">
                <span>
                  {metrics.words} words • {metrics.chars} chars • ~
                  {metrics.approxTokens} tokens
                </span>
                <span>Clipboard preview</span>
              </div>
              <pre className="p-3 rounded-xl bg-white border border-zinc-200 text-[11px] font-mono text-zinc-800 whitespace-pre-wrap break-words max-h-64 overflow-y-auto leading-relaxed">
                {exportText}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
