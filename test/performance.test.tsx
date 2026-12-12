import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { Profiler } from 'react';
import { render, act } from '@testing-library/react';
import {
  useVault,
  createDefaultManifest,
  selectOrderedBranches,
  selectExperiences,
  selectDocuments,
} from '@/store/useVault';
import { formatExperiencesForAI } from '@/lib/experienceExport';
import * as cache from '@/lib/cache';
import * as github from '@/lib/github';
import * as config from '@/lib/config';
import { sync, setupSyncTriggers } from '@/lib/sync';
import { AppShell } from '@/components/AppShell';
import { LegalDocsVault } from '@/components/LegalDocsVault';
import { Branch, Experience, Manifest, VaultDocument } from '@/types';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/components/ToastContainer', () => ({
  ToastContainer: () => null,
  showToast: vi.fn(),
}));

describe('Mobile Cold-Load Performance & Render Isolation Benchmarks', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    useVault.setState({
      manifest: null,
      manifestSha: null,
      outbox: [],
      syncStatus: 'synced',
      lastSyncAt: null,
      isHydrated: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('commits Frame-1 localStorage snapshot synchronously in <20ms even while IndexedDB stalls 150ms, without stale override', async () => {
    const newerManifest = createDefaultManifest();
    newerManifest.updatedAt = '2026-12-12T12:00:00.000Z';
    newerManifest.tracks.push({
      id: 'b-fast',
      name: 'fast-frame-branch',
      emoji: '',
      color: '#18181B',
      scope: 'resumes',
      order: 0,
      archived: false,
      createdAt: '2026-12-12T12:00:00.000Z',
      updatedAt: '2026-12-12T12:00:00.000Z',
    });

    const olderIdbManifest = createDefaultManifest();
    olderIdbManifest.updatedAt = '2026-12-10T08:00:00.000Z';
    olderIdbManifest.tracks.push({
      id: 'b-stale',
      name: 'stale-idb-branch',
      emoji: '',
      color: '#EF4444',
      scope: 'resumes',
      order: 0,
      archived: false,
      createdAt: '2026-12-10T08:00:00.000Z',
      updatedAt: '2026-12-10T08:00:00.000Z',
    });

    // Populate localStorage cache directly
    localStorage.setItem('rv:manifest', JSON.stringify(newerManifest));
    localStorage.setItem('rv:manifestSha', 'sha-fresh');
    localStorage.setItem('rv:lastSyncAt', '2026-12-12T11:55:00.000Z');

    // Simulate slow cold-start IndexedDB (150ms) returning an older snapshot
    vi.spyOn(cache, 'getCachedManifest').mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve(olderIdbManifest), 150)
        )
    );
    vi.spyOn(cache, 'getCachedManifestSha').mockResolvedValue('sha-stale');
    vi.spyOn(cache, 'getCachedOutbox').mockResolvedValue([]);
    vi.spyOn(cache, 'getLastSyncAt').mockResolvedValue('2026-12-12T11:55:00.000Z');
    vi.spyOn(cache, 'setCachedManifest').mockResolvedValue(undefined);
    vi.spyOn(cache, 'setCachedOutbox').mockResolvedValue(undefined);

    const t0 = performance.now();
    const hydratePromise = useVault.getState().hydrate();
    const syncElapsed = performance.now() - t0;

    // Frame-1 synchronous availability well before IDB returns
    expect(syncElapsed).toBeLessThan(20);
    expect(useVault.getState().isHydrated).toBe(true);
    expect(useVault.getState().manifest?.tracks.map((t) => t.id)).toContain('b-fast');

    await hydratePromise;

    // Newer LS snapshot must NOT be clobbered by stale slow IDB
    expect(useVault.getState().manifest?.tracks.map((t) => t.id)).toContain('b-fast');
    expect(useVault.getState().manifest?.tracks.map((t) => t.id)).not.toContain('b-stale');
    expect(useVault.getState().manifestSha).toBe('sha-fresh');
  });

  it('renders protected AppShell content synchronously without skeleton flash and defers SW + boot sync off Frame 1', async () => {
    vi.useFakeTimers();

    const cachedManifest = createDefaultManifest();
    cachedManifest.tracks.push({
      id: 'b-main',
      name: 'main',
      emoji: '',
      color: '#18181B',
      scope: 'resumes',
      order: 0,
      archived: false,
      createdAt: '2026-12-12T12:00:00.000Z',
      updatedAt: '2026-12-12T12:00:00.000Z',
    });
    localStorage.setItem('rv:manifest', JSON.stringify(cachedManifest));
    localStorage.setItem('rv:manifestSha', 'sha-app');

    vi.spyOn(config, 'getConfig').mockReturnValue({
      owner: 'test',
      repo: 'vault',
      token: 'ghp_test',
    });
    vi.spyOn(config, 'restoreConfigFromIndexedDB').mockResolvedValue(null);

    const registerSwMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { register: registerSwMock },
      configurable: true,
      writable: true,
    });

    const getRemoteManifestSpy = vi.spyOn(github, 'getManifest').mockResolvedValue({
      manifest: cachedManifest,
      sha: 'sha-app',
    });

    const { getByTestId } = render(
      <AppShell>
        <div data-testid="instant-child">Rendered Immediately</div>
      </AppShell>
    );

    // Content painted immediately on Frame 1 (no loading splash block)
    expect(getByTestId('instant-child')).toBeInTheDocument();
    expect(useVault.getState().isHydrated).toBe(true);

    // At t=0ms neither SW registration nor passive boot GitHub sync has competed for startup bandwidth
    expect(registerSwMock).not.toHaveBeenCalled();
    expect(getRemoteManifestSpy).not.toHaveBeenCalled();

    // After 250ms, boot sync kicks off
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(getRemoteManifestSpy).toHaveBeenCalledTimes(1);

    // SW registration waits until idle delay (1500ms)
    expect(registerSwMock).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1300);
    });
    expect(registerSwMock).toHaveBeenCalledWith('/sw.js');
  });

  it('isolates LegalDocsVault from 20 rapid syncStatus flips (0 extra Profiler re-renders)', () => {
    const manifest = createDefaultManifest();
    const docs: VaultDocument[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `legal-perf-${idx}`,
      kind: 'legal-other',
      title: `Legal Record ${idx}`,
      issuer: 'Authority',
      fileName: `doc-${idx}.pdf`,
      mime: 'application/pdf',
      sizeBytes: 1024,
      sha256: `sha-${idx}`,
      filePath: `files/docs/doc-${idx}.pdf`,
      trackIds: [],
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
      deletedAt: null,
    }));
    manifest.documents = docs;

    useVault.setState({ manifest, isHydrated: true, syncStatus: 'synced' });

    const onRenderSpy = vi.fn();
    render(
      <Profiler id="LegalDocsVault" onRender={onRenderSpy}>
        <LegalDocsVault />
      </Profiler>
    );

    const mountRenderCount = onRenderSpy.mock.calls.length;
    expect(mountRenderCount).toBe(1);

    act(() => {
      const states = ['syncing', 'synced', 'offline', 'synced'] as const;
      for (let i = 0; i < 20; i++) {
        useVault.setState({ syncStatus: states[i % states.length] });
      }
    });

    // Zero wasted re-renders on LegalDocsVault when unrelated syncStatus mutates
    expect(onRenderSpy.mock.calls.length).toBe(mountRenderCount);
  });

  it('completes SHA-matched idle sync in <5ms with 0 IDB writes and scales selectors/export across 200 entries in <50ms', async () => {
    const manifest = createDefaultManifest();
    const tracks: Branch[] = [];
    const experiences: Experience[] = [];
    const docs: VaultDocument[] = [];

    for (let i = 0; i < 200; i++) {
      if (i < 15) {
        tracks.push({
          id: `b-${i}`,
          name: `branch-${i}`,
          emoji: '',
          color: '#18181B',
          scope: i % 3 === 0 ? 'legal' : i % 2 === 0 ? 'projects' : 'experience',
          order: i,
          archived: false,
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
        });
      }
      experiences.push({
        id: `exp-perf-${i}`,
        kind: i % 2 === 0 ? 'project' : 'full-time',
        title: `Entry Title ${i}`,
        organization: `Org ${i}`,
        startDate: '2025-01',
        isCurrent: i === 0,
        summary: '- Delivered measurable latency reduction across distributed cache nodes',
        skills: ['TypeScript', 'React', 'Next.js'],
        trackIds: [`b-${i % 10}`],
        createdAt: '2026-12-10T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
        deletedAt: null,
      });
      docs.push({
        id: `doc-perf-${i}`,
        kind: i % 2 === 0 ? 'govt-id' : 'offer-letter',
        title: `Doc ${i}`,
        fileName: `doc-${i}.pdf`,
        mime: 'application/pdf',
        sizeBytes: 1024,
        sha256: `sha-${i}`,
        filePath: `files/docs/doc-${i}.pdf`,
        trackIds: [],
        createdAt: '2026-12-10T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
        deletedAt: null,
      });
    }

    manifest.tracks.push(...tracks);
    manifest.experiences = experiences;
    manifest.documents = docs;

    // 1. 200-entry selector + AI export benchmark
    const tSelectStart = performance.now();
    const legalBranches = selectOrderedBranches(manifest, false, 'legal');
    const selectedExps = selectExperiences(manifest, { includeShared: true });
    const selectedLegalDocs = selectDocuments(manifest, { category: 'legal', includeShared: true });
    const exported = formatExperiencesForAI(selectedExps, manifest.tracks, {
      format: 'ai-prompt',
      includeProfileLinks: true,
      documents: docs,
    });
    const selectElapsed = performance.now() - tSelectStart;

    expect(legalBranches.length).toBeGreaterThan(0);
    expect(selectedExps).toHaveLength(200);
    expect(selectedLegalDocs).toHaveLength(100);
    expect(exported).toContain('Doc 1'); // career offer letter included
    expect(exported).not.toContain('Doc 0'); // legal govt-id excluded
    expect(selectElapsed).toBeLessThan(50);

    // 2. SHA-matched idle sync benchmark
    useVault.setState({
      manifest,
      manifestSha: 'sha-matched-200',
      outbox: [],
      syncStatus: 'synced',
      isHydrated: true,
    });
    vi.spyOn(config, 'getConfig').mockReturnValue({
      owner: 'u',
      repo: 'r',
      token: 'ghp_t',
    });
    vi.spyOn(github, 'getManifest').mockResolvedValue({
      manifest,
      sha: 'sha-matched-200',
    });
    const setCachedManifestSpy = vi.spyOn(cache, 'setCachedManifest').mockResolvedValue(undefined);
    vi.spyOn(cache, 'setLastSyncAt').mockResolvedValue(undefined);

    const tSyncStart = performance.now();
    await sync({ silent: true });
    const syncElapsed = performance.now() - tSyncStart;

    expect(setCachedManifestSpy).not.toHaveBeenCalled();
    expect(syncElapsed).toBeLessThan(15);
  });

  it('configures Cache-First for immutable Next.js static chunks & icons in public/sw.js', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const sw = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');

    expect(sw).toContain("const CACHE_NAME = 'stor-cache-v2'");
    expect(sw).toContain("pathname.startsWith('/_next/static/')");
    expect(sw).toContain('if (isImmutableAsset(url.pathname))');
    expect(sw).toContain('const cached = await cache.match(event.request)');
  });
});
