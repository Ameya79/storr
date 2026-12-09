'use client';

import React, { useState, useMemo } from 'react';
import {
  useVault,
  selectOrderedBranches,
  selectExperiences,
  selectProfileLinks,
} from '@/store/useVault';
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
} from 'lucide-react';
import clsx from 'clsx';

interface AICopyHubProps {
  /** Branch currently focused in timeline or route ('all' shows all branches) */
  selectedBranchId: string | 'all';
  /** Disable scope switcher when locked inside /branch/[id] */
  lockToBranch?: boolean;
}

export function AICopyHub({
  selectedBranchId,
  lockToBranch = false,
}: AICopyHubProps) {
  const { manifest } = useVault();
  const branches = useMemo(() => selectOrderedBranches(manifest), [manifest]);
  const profileLinks = selectProfileLinks(manifest);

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
    return selectExperiences(manifest, {
      branchId: targetBranch ? targetBranch.id : null,
      includeShared: true,
    });
  }, [manifest, targetBranch]);

  const exportText = useMemo(() => {
    return formatExperiencesForAI(scopedExperiences, branches, {
      format: exportFormat,
      branchName: targetBranch?.name || null,
      includeProfileLinks,
      profileLinks,
    });
  }, [
    scopedExperiences,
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
    try {
      await navigator.clipboard.writeText(exportText);
      setCopied(true);
      showToast({
        type: 'success',
        message: targetBranch
          ? `Copied ${scopedExperiences.length} entries (${targetBranch.name}) for AI`
          : `Copied entire career experience (${scopedExperiences.length} entries) for AI`,
      });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      showToast({
        type: 'error',
        message: 'Clipboard copy failed. Please copy from preview below.',
      });
      setShowPreview(true);
    }
  };

  return (
    <div className="rounded-2xl bg-white border border-zinc-200/90 shadow-subtle p-4 sm:p-5 space-y-3.5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-zinc-950 text-white flex items-center justify-center shrink-0 shadow-2xs mt-0.5 sm:mt-0">
            <Terminal size={15} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs sm:text-sm font-bold text-zinc-950 tracking-tight">
                AI Context Exporter (Claude / ChatGPT)
              </h3>
              <span className="px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-200 text-[10px] font-mono text-zinc-700">
                {scopedExperiences.length}{' '}
                {scopedExperiences.length === 1 ? 'entry' : 'entries'} • ~
                {metrics.approxTokens} tokens
              </span>
            </div>
            <p className="text-[11px] font-sans text-zinc-500 mt-0.5 leading-snug">
              Copy your structured roles, projects, dates, and links in one click to draft tailored resumes with AI.
            </p>
          </div>
        </div>

        {/* Primary 1-Click Copy CTA */}
        <button
          type="button"
          onClick={handleCopyAll}
          disabled={scopedExperiences.length === 0}
          className={clsx(
            'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-mono font-semibold transition-all min-h-[44px] shrink-0 shadow-xs active:scale-98',
            copied
              ? 'bg-emerald-600 text-white'
              : 'bg-zinc-950 text-white hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed'
          )}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          <span>
            {copied
              ? 'Copied Entire Experience'
              : targetBranch
              ? `Copy ${targetBranch.name} for AI`
              : 'Copy Entire Experience'}
          </span>
        </button>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100">
        <div className="flex flex-wrap items-center gap-2">
          {/* Format Switcher */}
          <div
            role="group"
            aria-label="Export format"
            className="inline-flex items-center p-1 rounded-xl bg-zinc-100 border border-zinc-200/80"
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
                  'px-2.5 py-2 rounded-lg text-[11px] font-mono transition-all min-h-[44px]',
                  exportFormat === fmt.id
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                )}
              >
                {fmt.label}
              </button>
            ))}
          </div>

          {/* Branch Scope Toggle when a branch is active and not locked */}
          {!lockToBranch && selectedBranchId !== 'all' && (
            <div
              role="group"
              aria-label="Export branch scope"
              className="inline-flex items-center p-1 rounded-xl bg-zinc-100 border border-zinc-200/80"
            >
              <button
                type="button"
                onClick={() => setScopeOverride('active')}
                className={clsx(
                  'px-2.5 py-2 rounded-lg text-[11px] font-mono transition-all flex items-center gap-1 min-h-[44px]',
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
                  'px-2.5 py-2 rounded-lg text-[11px] font-mono transition-all min-h-[44px]',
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
            <span>Profile Links {includeProfileLinks ? 'On' : 'Off'}</span>
          </button>
        </div>

        {/* Collapsible Preview Button */}
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          aria-label={showPreview ? 'Hide Preview' : 'Preview Output'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 text-[11px] font-mono transition-colors min-h-[44px] whitespace-nowrap"
        >
          {showPreview ? <EyeOff size={13} /> : <Eye size={13} />}
          <span className="sm:hidden">{showPreview ? 'Hide' : 'Preview'}</span>
          <span className="hidden sm:inline">
            {showPreview ? 'Hide Preview' : 'Preview Output'}
          </span>
        </button>
      </div>

      {/* Expandable Live Output Preview */}
      {showPreview && (
        <div className="pt-1">
          <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 pb-1.5 px-1">
            <span>
              Clipboard payload ({metrics.words} words • {metrics.chars} chars)
            </span>
            <span>Ready for Claude / ChatGPT</span>
          </div>
          <pre className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 text-[11px] font-mono text-zinc-800 whitespace-pre-wrap break-words max-h-72 overflow-y-auto leading-relaxed">
            {exportText}
          </pre>
        </div>
      )}
    </div>
  );
}
