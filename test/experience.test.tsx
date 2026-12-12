import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { useVault, createDefaultManifest, selectExperiences, selectTrashExperiences } from '@/store/useVault';
import {
  formatExperienceDate,
  formatExperienceRange,
  compareExperiencesDesc,
} from '@/lib/dates';
import {
  formatExperiencesForAI,
  formatSingleExperienceMarkdown,
  estimateExportMetrics,
} from '@/lib/experienceExport';
import {
  hasSemanticManifestDiff,
  mergeManifests,
  purgeExpiredTrash,
  sync,
  THIRTY_DAYS_MS,
} from '@/lib/sync';
import * as github from '@/lib/github';
import * as configLib from '@/lib/config';
import {
  setCachedManifest,
  setCachedOutbox,
  getCachedOutbox,
} from '@/lib/cache';
import { ExperienceTimeline } from '@/components/ExperienceTimeline';
import { AICopyHub } from '@/components/AICopyHub';
import { ExperienceModal } from '@/components/ExperienceModal';
import HomePage from '@/app/page';
import { Branch, Experience, Manifest } from '@/types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    back: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/components/ToastContainer', () => ({
  showToast: vi.fn(),
}));

describe('Branch-Wise Career Experience Vault & AI Copy Hub', () => {
  const sdeBranch: Branch = {
    id: 'branch-sde',
    name: 'SDE',
    color: '#18181B',
    order: 0,
    archived: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  const aiBranch: Branch = {
    id: 'branch-ai',
    name: 'applied-ai',
    color: '#2563EB',
    order: 1,
    archived: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  const baseSeedExperiences: Experience[] = [
    {
      id: 'exp-sde-1',
      trackIds: ['branch-sde'],
      kind: 'full-time',
      title: 'Backend Software Engineer',
      organization: 'Acme Cloud',
      location: 'Remote',
      startDate: '2025-05',
      endDate: null,
      isCurrent: true,
      summary: 'Built Go RPC scheduler reducing p99 latency by 42%\nAutomated multi-region PostgreSQL failover drills',
      skills: ['Go', 'PostgreSQL', 'gRPC'],
      links: [{ id: 'l1', label: 'Architecture Blog', url: 'https://acme.example.com/rpc' }],
      subProjects: [
        {
          id: 'sp-1',
          name: 'Edge Rate Limiter',
          description: 'Distributed sliding-window quota engine across 14 regions',
          url: 'https://github.com/acme/limiter',
        },
      ],
      createdAt: '2026-11-05T00:00:00.000Z',
      updatedAt: '2026-11-05T00:00:00.000Z',
      deletedAt: null,
    },
    {
      id: 'exp-ai-only',
      trackIds: ['branch-ai'],
      kind: 'research',
      title: 'Applied ML Research Intern',
      organization: 'Deep Lab',
      startDate: '2024-06',
      endDate: '2024-09',
      isCurrent: false,
      summary: 'Trained hybrid dense-sparse retriever scoring 0.89 MRR@10',
      skills: ['Python', 'PyTorch', 'FAISS'],
      links: [{ id: 'l2', label: 'Paper', url: 'https://arxiv.org/abs/2401.00001' }],
      subProjects: [],
      createdAt: '2026-11-04T00:00:00.000Z',
      updatedAt: '2026-11-04T00:00:00.000Z',
      deletedAt: null,
    },
    {
      id: 'exp-shared-proj',
      trackIds: [], // Shared across all branches
      kind: 'open-source',
      title: 'Mustel Security Scanner',
      organization: 'Open Source',
      startDate: '2025-01',
      endDate: '2025-04',
      isCurrent: false,
      summary: 'Created static security linter supporting 25 Python and JS ecosystems',
      skills: ['Python', 'AST', 'CLI'],
      links: [{ id: 'l3', label: 'GitHub', url: 'https://github.com/Ameya79/mustel' }],
      subProjects: [],
      createdAt: '2026-11-03T00:00:00.000Z',
      updatedAt: '2026-11-03T00:00:00.000Z',
      deletedAt: null,
    },
  ];

  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();

    writeTextMock = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const manifest: Manifest = {
      schema: 1,
      updatedAt: '2026-11-05T00:00:00.000Z',
      tracks: [sdeBranch, aiBranch],
      versions: [],
      purgedVersionIds: [],
      purgedTrackIds: [],
      purgedExperienceIds: [],
      applications: [],
      experiences: baseSeedExperiences.map((e) => structuredClone(e)),
      links: {
        linkedin: 'https://linkedin.com/in/ameya-dev',
        github: 'https://github.com/Ameya79',
        portfolio: 'https://ameya.dev',
        twitter: '',
        custom: [{ id: 'c1', label: 'PyPI', url: 'https://pypi.org/user/ameya' }],
      },
    };

    await setCachedManifest(manifest);
    await setCachedOutbox([]);
    useVault.setState({
      manifest,
      manifestSha: 'sha-exp-init',
      outbox: [],
      syncStatus: 'synced',
      lastSyncAt: null,
      isHydrated: true,
      activeBranchId: sdeBranch.id,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Timeline Dates & Chronological Sorting', () => {
    it('formats YYYY-MM dates and ranges accurately without off-by-one shifts', () => {
      expect(formatExperienceDate('2025-05')).toBe('May 2025');
      expect(formatExperienceDate('2024-01-15')).toBe('Jan 2024');
      expect(formatExperienceRange('2025-05', null, true)).toBe('May 2025 - Present');
      expect(formatExperienceRange('2024-06', '2024-09', false)).toBe('Jun 2024 - Sep 2024');
      expect(formatExperienceRange('2025-03', '2025-03', false)).toBe('Mar 2025');
    });

    it('sorts ongoing roles first, then completed items by descending endDate', () => {
      const sorted = [...baseSeedExperiences].sort(compareExperiencesDesc);
      expect(sorted.map((e) => e.id)).toEqual([
        'exp-sde-1', // isCurrent: true
        'exp-shared-proj', // ended 2025-04
        'exp-ai-only', // ended 2024-09
      ]);
    });
  });

  describe('2. Branch-Wise Filtering, Store CRUD & Branch Deletion Safety', () => {
    it('selectExperiences includes branch-tagged + shared items and excludes unrelated branch items', () => {
      const manifest = useVault.getState().manifest;
      const sdeItems = selectExperiences(manifest, { branchId: 'branch-sde' });
      expect(sdeItems.map((e) => e.id)).toEqual(['exp-sde-1', 'exp-shared-proj']);

      const aiItems = selectExperiences(manifest, { branchId: 'branch-ai' });
      expect(aiItems.map((e) => e.id)).toEqual(['exp-shared-proj', 'exp-ai-only']);

      const allItems = selectExperiences(manifest, { branchId: null });
      expect(allItems).toHaveLength(3);
    });

    it('addExperience & updateExperience commit synchronously and enqueue UPSERT_EXPERIENCE outbox op', async () => {
      const created = await useVault.getState().addExperience({
        trackIds: ['branch-sde', 'branch-ai'],
        kind: 'internship',
        title: 'Platform Engineering Intern',
        organization: 'Stripe',
        location: 'San Francisco',
        startDate: '2024-01',
        endDate: '2024-04',
        isCurrent: false,
        summary: 'Shipped idempotency key store tests',
        skills: ['Ruby', 'Go'],
        links: [{ id: 'lx', label: 'Demo', url: 'https://stripe.com' }],
        subProjects: [],
      });

      expect(created.id).toBeTruthy();
      expect(selectExperiences(useVault.getState().manifest, { branchId: 'branch-sde' })).toHaveLength(3);
      expect(useVault.getState().outbox.some((op) => op.type === 'UPSERT_EXPERIENCE' && op.id === created.id)).toBe(true);

      await useVault.getState().updateExperience(created.id, {
        title: 'Systems Platform Intern',
        trackIds: ['branch-sde'],
      });

      const updated = useVault.getState().manifest?.experiences?.find((e) => e.id === created.id);
      expect(updated?.title).toBe('Systems Platform Intern');
      expect(selectExperiences(useVault.getState().manifest, { branchId: 'branch-ai' }).some((e) => e.id === created.id)).toBe(false);
    });

    it('deleting a branch preserves multi-branch entries and migrates sole-branch entries cleanly', async () => {
      // Tag exp-sde-1 to both SDE and applied-ai
      await useVault.getState().updateExperience('exp-sde-1', {
        trackIds: ['branch-sde', 'branch-ai'],
      });

      const res = await useVault.getState().deleteBranch('branch-ai');
      expect(res.success).toBe(true);

      const exps = useVault.getState().manifest?.experiences || [];
      const multi = exps.find((e) => e.id === 'exp-sde-1');
      const soleAi = exps.find((e) => e.id === 'exp-ai-only');

      // Removed deleted branch while retaining SDE
      expect(multi?.trackIds).toEqual(['branch-sde']);
      // Sole-branch entry migrated safely to fallback SDE branch rather than disappearing
      expect(soleAi?.trackIds).toEqual(['branch-sde']);
    });

    it('supports softDeleteExperience, restoreExperience, and purgeExperience with tombstones', async () => {
      await useVault.getState().softDeleteExperience('exp-ai-only');
      expect(selectExperiences(useVault.getState().manifest).some((e) => e.id === 'exp-ai-only')).toBe(false);
      expect(selectTrashExperiences(useVault.getState().manifest).map((e) => e.id)).toEqual(['exp-ai-only']);

      await useVault.getState().restoreExperience('exp-ai-only');
      expect(selectExperiences(useVault.getState().manifest).some((e) => e.id === 'exp-ai-only')).toBe(true);

      await useVault.getState().purgeExperience('exp-ai-only');
      const state = useVault.getState();
      expect(state.manifest?.purgedExperienceIds).toContain('exp-ai-only');
      expect(state.outbox.some((op) => op.type === 'PURGE_EXPERIENCE' && op.experienceId === 'exp-ai-only')).toBe(true);
    });
  });

  describe('3. Sync Engine, Three-Way Merge & Tombstone Protection', () => {
    it('detects semantic diffs accurately while remaining backward-compatible with legacy manifests', () => {
      const legacyRemote = createDefaultManifest();
      delete legacyRemote.experiences;
      delete legacyRemote.purgedExperienceIds;
      const freshLocal = createDefaultManifest();

      // Empty array vs undefined must NOT cause noisy false-positive sync diffs
      expect(hasSemanticManifestDiff(freshLocal, legacyRemote)).toBe(false);

      const current = useVault.getState().manifest!;
      const cloned = structuredClone(current);
      expect(hasSemanticManifestDiff(current, cloned)).toBe(false);

      cloned.experiences![0].summary = 'Updated impact bullet';
      expect(hasSemanticManifestDiff(current, cloned)).toBe(true);
    });

    it('mergeManifests uses LWW, prevents purged resurrection, and flushes UPSERT_EXPERIENCE in sync()', async () => {
      const local = useVault.getState().manifest!;
      const remote = structuredClone(local);

      // Simulate Device B updating exp-ai-only later
      remote.experiences![1].title = 'Senior ML Research Intern';
      remote.experiences![1].updatedAt = '2026-11-10T00:00:00.000Z';

      // Device A purged exp-shared-proj
      const merged = mergeManifests(local, remote, new Set(), new Set(), new Set(['exp-shared-proj']));
      expect(merged.purgedExperienceIds).toContain('exp-shared-proj');
      expect(merged.experiences?.some((e) => e.id === 'exp-shared-proj')).toBe(false);
      expect(merged.experiences?.find((e) => e.id === 'exp-ai-only')?.title).toBe('Senior ML Research Intern');

      // Test live sync() cold-boot offline protection when localSha is null but outbox has UPSERT_EXPERIENCE
      vi.spyOn(configLib, 'getConfig').mockReturnValue({ owner: 'u', repo: 'r', token: 't' });
      vi.spyOn(github, 'getManifest').mockResolvedValue({ sha: 'remote-sha-1', manifest: createDefaultManifest() });
      const putSpy = vi.spyOn(github, 'putFile').mockResolvedValue('remote-sha-2');

      useVault.setState({ manifestSha: null, outbox: [] });
      await useVault.getState().addExperience({
        trackIds: ['branch-sde'],
        kind: 'project',
        title: 'Offline Created Project',
        organization: 'Personal',
        startDate: '2026-01',
        endDate: null,
        isCurrent: true,
        summary: 'Created offline before first pull',
        skills: ['TypeScript'],
        links: [],
        subProjects: [],
      });

      await sync({ silent: false });
      expect(putSpy).toHaveBeenCalledTimes(1);
      const uploadedJson = JSON.parse(new TextDecoder().decode(putSpy.mock.calls[0][1]));
      expect(uploadedJson.experiences.some((e: Experience) => e.title === 'Offline Created Project')).toBe(true);
      expect((await getCachedOutbox()).length).toBe(0);
    });

    it('purgeExpiredTrash auto-purges soft-deleted experiences older than 30 days', () => {
      const manifest = useVault.getState().manifest!;
      const oldDate = new Date(Date.now() - THIRTY_DAYS_MS - 5000).toISOString();
      manifest.experiences![0].deletedAt = oldDate;

      const { manifest: next, purgedOps } = purgeExpiredTrash(manifest);
      expect(purgedOps).toContainEqual({ type: 'PURGE_EXPERIENCE', experienceId: 'exp-sde-1' });
      expect(next.purgedExperienceIds).toContain('exp-sde-1');
      expect(next.experiences?.some((e) => e.id === 'exp-sde-1')).toBe(false);
    });
  });

  describe('4. AI Context Exporter (Markdown / Claude-GPT Prompt / JSON)', () => {
    it('exports clean, emoji-free Markdown & AI Prompt including jobs, sub-projects, links & profile links', () => {
      const manifest = useVault.getState().manifest!;
      const sdeExps = selectExperiences(manifest, { branchId: 'branch-sde' });

      const aiPrompt = formatExperiencesForAI(sdeExps, manifest.tracks, {
        format: 'ai-prompt',
        branchName: 'SDE',
        includeProfileLinks: true,
        profileLinks: manifest.links,
      });

      expect(aiPrompt).toContain('<career_experience>');
      expect(aiPrompt).toContain(
        'Here is my experience and projects context (focusing on "SDE")'
      );
      expect(aiPrompt).not.toMatch(
        /tailored specifically for|draft a.*resume|make a resume/i
      );
      expect(aiPrompt).toContain('Career Experience Context (Branch: SDE)');
      expect(aiPrompt).toContain('## Career Profile Links');
      expect(aiPrompt).toContain('LinkedIn: https://linkedin.com/in/ameya-dev');
      expect(aiPrompt).toContain('Backend Software Engineer | Acme Cloud (Full-Time)');
      expect(aiPrompt).toContain('May 2025 - Present');
      expect(aiPrompt).toContain('Edge Rate Limiter');
      expect(aiPrompt).toContain('Mustel Security Scanner | Open Source (Open Source)');
      expect(aiPrompt).not.toContain('Applied ML Research Intern');

      // Strictly zero emojis in generated text
      const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
      expect(emojiRegex.test(aiPrompt)).toBe(false);

      const jsonText = formatExperiencesForAI(sdeExps, manifest.tracks, {
        format: 'json',
        branchName: 'SDE',
        includeProfileLinks: false,
      });
      const parsed = JSON.parse(jsonText);
      expect(parsed.totalEntries).toBe(2);
      expect(parsed.profileLinks).toBeUndefined();

      const metrics = estimateExportMetrics(aiPrompt);
      expect(metrics.words).toBeGreaterThan(20);
      expect(metrics.approxTokens).toBeGreaterThan(20);
    });
  });

  describe('5. UI Components, AI Copy Action & Home Switcher Integration', () => {
    it('AICopyHub stays collapsed by default, hides empty token counts, copies scoped experience in 1 click, and opens options/preview on demand', async () => {
      render(<AICopyHub selectedBranchId="branch-sde" />);

      // Drawer is collapsed by default for clean mobile chrome reduction
      expect(screen.queryByRole('group', { name: 'Export format' })).not.toBeInTheDocument();

      const copyBtn = screen.getByRole('button', { name: /Copy SDE/i });
      expect(copyBtn.className).toContain('min-h-[44px]');

      await act(async () => {
        fireEvent.click(copyBtn);
      });

      expect(writeTextMock).toHaveBeenCalledTimes(1);
      const copiedPayload = writeTextMock.mock.calls[0][0] as string;
      expect(copiedPayload).toContain('Backend Software Engineer');
      expect(copiedPayload).toContain('Mustel Security Scanner');
      expect(copiedPayload).not.toContain('Applied ML Research Intern');

      // Expand Export options drawer
      const tuneBtn = screen.getByRole('button', { name: /Export options and preview/i });
      fireEvent.click(tuneBtn);
      expect(screen.getByRole('group', { name: 'Export format' })).toBeInTheDocument();

      // Switch to All Branches scope and toggle preview
      const allBranchesBtn = screen.getByRole('button', { name: /All Branches/i });
      await act(async () => {
        fireEvent.click(allBranchesBtn);
      });

      const previewToggle = screen.getByRole('button', { name: /Preview Output/i });
      fireEvent.click(previewToggle);

      await waitFor(() => {
        expect(screen.getByText(/Clipboard preview/i)).toBeInTheDocument();
        expect(screen.getByText(/Applied ML Research Intern/i)).toBeInTheDocument();
      });

      // Empty vault suppresses token badge & disables Copy button cleanly
      await act(async () => {
        useVault.setState((s) => ({
          ...s,
          manifest: s.manifest ? { ...s.manifest, experiences: [] } : null,
        }));
      });
      expect(screen.queryAllByText(/tokens/i)).toHaveLength(0);
      expect(screen.getByText(/Add roles or projects to export/i)).toBeInTheDocument();
      const firstActionBtn = screen.getAllByRole('button')[0];
      expect(firstActionBtn).toBeDisabled();
    });

    it('ExperienceTimeline switches branch and type filters, supports inline delete confirmation, and opens modal', async () => {
      render(<ExperienceTimeline />);

      // Default view starts cleanly on All Branches (all 3 items visible)
      expect(screen.getByText('Backend Software Engineer')).toBeInTheDocument();
      expect(screen.getByText('Mustel Security Scanner')).toBeInTheDocument();
      expect(screen.getByText('Applied ML Research Intern')).toBeInTheDocument();

      // Switch to SDE filter -> excludes applied-ai item
      const sdeFilterBtn = screen.getByRole('button', { name: 'SDE' });
      fireEvent.click(sdeFilterBtn);
      expect(screen.getByText('Backend Software Engineer')).toBeInTheDocument();
      expect(screen.getByText('Mustel Security Scanner')).toBeInTheDocument();
      expect(screen.queryByText('Applied ML Research Intern')).not.toBeInTheDocument();

      // Filter by type using clean single-row select
      const typeSelect = screen.getByLabelText(/Filter experience type/i);
      fireEvent.change(typeSelect, { target: { value: 'project' } });
      expect(screen.queryByText('Backend Software Engineer')).not.toBeInTheDocument();
      expect(screen.getByText('Mustel Security Scanner')).toBeInTheDocument();
      fireEvent.change(typeSelect, { target: { value: 'all' } });

      // Switch to applied-ai filter
      const aiFilterBtn = screen.getByRole('button', { name: 'applied-ai' });
      fireEvent.click(aiFilterBtn);
      expect(screen.getByText('Applied ML Research Intern')).toBeInTheDocument();
      expect(screen.queryByText('Backend Software Engineer')).not.toBeInTheDocument();

      // Inline two-step delete confirmation without window.confirm
      const deleteBtn = screen.getByRole('button', { name: 'Delete Applied ML Research Intern' });
      fireEvent.click(deleteBtn);
      expect(screen.getByText(/Move "Applied ML Research Intern" to Trash\?/i)).toBeInTheDocument();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Move to Trash' }));
      });
      expect(screen.queryByText('Applied ML Research Intern')).not.toBeInTheDocument();
    });

    it('ExperienceModal creates a new job with sub-project, link, and skills cleanly', async () => {
      const onClose = vi.fn();
      render(
        <ExperienceModal
          isOpen={true}
          onClose={onClose}
          defaultBranchId="branch-sde"
        />
      );

      // Select Internship kind
      fireEvent.click(screen.getByRole('button', { name: 'Internship' }));

      fireEvent.change(screen.getByLabelText(/Role \/ Job Title/i), {
        target: { value: 'Cloud Infrastructure Intern' },
      });
      fireEvent.change(screen.getByLabelText(/Company \/ Organization/i), {
        target: { value: 'Vercel' },
      });
      fireEvent.change(screen.getByLabelText(/What You Did/i), {
        target: { value: 'Optimized edge routing latency by 30%' },
      });

      // Add Skill
      fireEvent.change(screen.getByLabelText(/Skills & Tech Stack/i), {
        target: { value: 'TypeScript, Rust' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));

      // Add Nested Project
      fireEvent.click(screen.getByRole('button', { name: /Add Project/i }));
      fireEvent.change(screen.getByPlaceholderText(/Project name/i), {
        target: { value: 'Edge Cache Proxy' },
      });

      // Add Reference Link
      fireEvent.click(screen.getByRole('button', { name: /Add Link/i }));
      fireEvent.change(screen.getByPlaceholderText(/Label \(e\.g\. GitHub, Demo\)/i), {
        target: { value: 'Case Study' },
      });
      fireEvent.change(screen.getByPlaceholderText('https://...'), {
        target: { value: 'https://vercel.com/blog/edge' },
      });

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Save Experience/i }));
      });

      expect(onClose).toHaveBeenCalledTimes(1);
      const saved = useVault
        .getState()
        .manifest?.experiences?.find((e) => e.title === 'Cloud Infrastructure Intern');
      expect(saved).toBeDefined();
      expect(saved?.kind).toBe('internship');
      expect(saved?.organization).toBe('Vercel');
      expect(saved?.trackIds).toEqual(['branch-sde']);
      expect(saved?.skills).toEqual(['TypeScript', 'Rust']);
      expect(saved?.subProjects?.[0].name).toBe('Edge Cache Proxy');
      expect(saved?.links?.[0].url).toBe('https://vercel.com/blog/edge');
    });

    it('HomePage keeps clean Tree and Focused toggle without cramped 4-tab mobile clutter', async () => {
      const { container } = render(<HomePage />);

      const treeTab = screen.getByRole('button', { name: /^Tree$/i });
      const focusTab = screen.getByRole('button', { name: /^Focused$/i });
      expect(treeTab).toBeInTheDocument();
      expect(focusTab).toBeInTheDocument();
      expect(treeTab.className).toContain('min-h-[44px]');
      expect(focusTab.className).toContain('min-h-[44px]');

      // Tracker and Experience moved to dedicated top-level routes cleanly
      expect(screen.queryByRole('button', { name: /^Experience$/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Tracker$/i })).toBeNull();

      const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
      expect(emojiRegex.test(container.textContent || '')).toBe(false);
    });
  });
});
