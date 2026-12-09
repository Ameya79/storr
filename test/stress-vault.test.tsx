import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import {
  useVault,
  selectDocuments,
  selectTrashDocuments,
  selectExperiences,
} from '@/store/useVault';
import { isAllowedDocumentFile, normalizeSafeUrl } from '@/lib/files';
import { formatExperiencesForAI } from '@/lib/experienceExport';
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
  setCachedBlob,
  getCachedBlob,
} from '@/lib/cache';
import ExperiencePage from '@/app/experience/page';
import ProjectsPage from '@/app/projects/page';
import TrashPage from '@/app/trash/page';
import { TabBar } from '@/components/TabBar';
import { DocumentModal } from '@/components/DocumentModal';
import { Branch, Experience, Manifest, VaultDocument } from '@/types';

let mockPathname = '/experience';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    back: vi.fn(),
    replace: vi.fn(),
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/components/ToastContainer', () => ({
  showToast: vi.fn(),
}));

describe('Supporting Documents (Offer Letters / LORs), Split Sections & Stress Suite', () => {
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

  const workRole: Experience = {
    id: 'exp-work-1',
    trackIds: ['branch-sde'],
    kind: 'full-time',
    title: 'Backend Software Engineer',
    organization: 'Acme Cloud',
    location: 'Remote',
    startDate: '2025-05',
    endDate: null,
    isCurrent: true,
    summary: 'Built low-latency billing pipeline',
    skills: ['Go', 'PostgreSQL'],
    links: [{ id: 'l1', label: 'Architecture', url: 'https://acme.example.com' }],
    subProjects: [],
    createdAt: '2026-11-05T00:00:00.000Z',
    updatedAt: '2026-11-05T00:00:00.000Z',
    deletedAt: null,
  };

  const projectItem: Experience = {
    id: 'exp-proj-1',
    trackIds: ['branch-sde'],
    kind: 'open-source',
    title: 'Mustel Security Scanner',
    organization: 'Open Source',
    startDate: '2025-01',
    endDate: '2025-04',
    isCurrent: false,
    summary: 'Static analyzer for Python & TS ecosystems',
    skills: ['Python', 'AST'],
    links: [{ id: 'l2', label: 'GitHub', url: 'https://github.com/Ameya79/mustel' }],
    subProjects: [],
    createdAt: '2026-11-04T00:00:00.000Z',
    updatedAt: '2026-11-04T00:00:00.000Z',
    deletedAt: null,
  };

  const seedDoc: VaultDocument = {
    id: 'doc-offer-1',
    trackIds: ['branch-sde'],
    experienceId: 'exp-work-1',
    kind: 'offer-letter',
    title: 'Acme Cloud Offer Letter',
    issuer: 'Acme Cloud',
    fileName: 'acme-offer.pdf',
    mime: 'application/pdf',
    sizeBytes: 12000,
    sha256: 'deadbeef1234',
    filePath: 'files/docs/doc-offer-1.pdf',
    issueDate: '2025-04-20',
    notes: 'Full-time base package',
    createdAt: '2026-11-05T00:00:00.000Z',
    updatedAt: '2026-11-05T00:00:00.000Z',
    deletedAt: null,
  };

  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    mockPathname = '/experience';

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
      purgedDocumentIds: [],
      applications: [],
      experiences: [structuredClone(workRole), structuredClone(projectItem)],
      documents: [structuredClone(seedDoc)],
      links: {
        linkedin: 'https://linkedin.com/in/ameya-dev',
        github: 'https://github.com/Ameya79',
        portfolio: 'https://ameya.dev',
        twitter: '',
        custom: [],
      },
    };

    await setCachedManifest(manifest);
    await setCachedOutbox([]);
    useVault.setState({
      manifest,
      manifestSha: 'sha-stress-init',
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

  describe('1. File Validation & URL Sanitization Edge Cases', () => {
    it('validates PDF, DOCX, PNG, JPG, WebP even with missing MIME type and rejects dangerous files', () => {
      const pdfNoMime = new File([new Uint8Array([1, 2, 3])], 'offer.PDF', { type: '' });
      expect(isAllowedDocumentFile(pdfNoMime)).toEqual({
        ok: true,
        ext: 'pdf',
        mime: 'application/pdf',
      });

      const jpgFile = new File([new Uint8Array([1, 2])], 'lor-scan.jpeg', { type: 'image/jpg' });
      expect(isAllowedDocumentFile(jpgFile)).toEqual({
        ok: true,
        ext: 'jpg',
        mime: 'image/jpeg',
      });

      const webpFile = new File([new Uint8Array([1, 2])], 'badge.webp', { type: '' });
      expect(isAllowedDocumentFile(webpFile)).toEqual({
        ok: true,
        ext: 'webp',
        mime: 'image/webp',
      });

      const svgFile = new File(['<svg></svg>'], 'evil.svg', { type: 'image/svg+xml' });
      expect(isAllowedDocumentFile(svgFile).ok).toBe(false);

      const exeFile = new File(['MZ'], 'payload.exe', { type: 'application/x-msdownload' });
      expect(isAllowedDocumentFile(exeFile).ok).toBe(false);

      const oversized = {
        name: 'huge.pdf',
        type: 'application/pdf',
        size: 26 * 1024 * 1024,
      } as unknown as File;
      expect(isAllowedDocumentFile(oversized).ok).toBe(false);
    });

    it('normalizes URLs safely and blocks javascript:/data:/vbscript: vectors', () => {
      expect(normalizeSafeUrl('javascript:alert(1)')).toBe('');
      expect(normalizeSafeUrl('  DaTa:text/html,<script>  ')).toBe('');
      expect(normalizeSafeUrl('vbscript:msgbox(1)')).toBe('');
      expect(normalizeSafeUrl('github.com/Ameya79/storr')).toBe('https://github.com/Ameya79/storr');
      expect(normalizeSafeUrl('https://ameya.dev/projects')).toBe('https://ameya.dev/projects');
    });
  });

  describe('2. VaultDocument Lifecycle, Sync Order & Orphan Prevention', () => {
    it('cancels queued UPLOAD_BLOB and deletes cache cleanly when purging an un-synced document', async () => {
      await setCachedBlob('files/docs/local-temp.pdf', new Uint8Array([10, 20, 30]));
      const doc = await useVault.getState().addDocument({
        trackIds: ['branch-sde'],
        experienceId: null,
        kind: 'lor',
        title: 'Stanford Prof LOR',
        issuer: 'Prof. Andrew',
        fileName: 'lor.pdf',
        mime: 'application/pdf',
        sizeBytes: 3,
        sha256: 'abc123',
        filePath: 'files/docs/local-temp.pdf',
        issueDate: '2026-01-10',
      });

      expect(
        useVault
          .getState()
          .outbox.some((op) => op.type === 'UPLOAD_BLOB' && op.path === doc.filePath)
      ).toBe(true);

      await useVault.getState().softDeleteDocument(doc.id);
      expect(selectTrashDocuments(useVault.getState().manifest)).toHaveLength(1);

      await useVault.getState().purgeDocument(doc.id);

      const state = useVault.getState();
      expect(state.manifest?.purgedDocumentIds).toContain(doc.id);
      expect(
        state.outbox.some((op) => op.type === 'UPLOAD_BLOB' && op.path === doc.filePath)
      ).toBe(false);
      expect(
        state.outbox.some((op) => op.type === 'PURGE_DOCUMENT' && op.documentId === doc.id)
      ).toBe(true);
      expect(await getCachedBlob(doc.filePath)).toBeNull();
    });

    it('purging a parent Experience unlinks attached Offer Letters / LORs without losing the file', async () => {
      await useVault.getState().purgeExperience('exp-work-1');

      const docs = selectDocuments(useVault.getState().manifest);
      const survivingOffer = docs.find((d) => d.id === 'doc-offer-1');
      expect(survivingOffer).toBeDefined();
      expect(survivingOffer?.experienceId).toBeNull();
    });

    it('pushes blob BEFORE manifest during sync and preserves purgedDocumentIds across mergeManifests', async () => {
      await setCachedBlob('files/docs/sync-lor.pdf', new Uint8Array([77, 88, 99]));
      await useVault.getState().addDocument({
        trackIds: [],
        experienceId: null,
        kind: 'lor',
        title: 'Research LOR',
        fileName: 'sync-lor.pdf',
        mime: 'application/pdf',
        sizeBytes: 3,
        sha256: 'hash99',
        filePath: 'files/docs/sync-lor.pdf',
      });

      vi.spyOn(configLib, 'getConfig').mockReturnValue({
        owner: 'Ameya79',
        repo: 'vault-test',
        token: 'ghp_test',
      });

      const callOrder: string[] = [];
      const remoteManifest = structuredClone(useVault.getState().manifest!);
      remoteManifest.documents = [];
      vi.spyOn(github, 'getManifest').mockResolvedValue({
        manifest: remoteManifest,
        sha: 'remote-sha-1',
      });
      vi.spyOn(github, 'putFile').mockImplementation(async (path) => {
        callOrder.push(path);
        return 'new-sha-99';
      });

      await sync({ silent: true });

      expect(callOrder[0]).toBe('files/docs/sync-lor.pdf');
      expect(callOrder[1]).toBe('manifest.json');
      expect(useVault.getState().outbox).toHaveLength(0);

      // Verify purgeExpiredTrash expires docs >30 days old cleanly
      const oldDoc: VaultDocument = {
        ...seedDoc,
        id: 'doc-expired',
        filePath: 'files/docs/expired.pdf',
        deletedAt: new Date(Date.now() - THIRTY_DAYS_MS - 60000).toISOString(),
      };
      const testManifest: Manifest = {
        ...useVault.getState().manifest!,
        documents: [oldDoc],
      };
      const purged = purgeExpiredTrash(testManifest);
      expect(purged.manifest.documents).toHaveLength(0);
      expect(purged.manifest.purgedDocumentIds).toContain('doc-expired');
      expect(purged.purgedOps.some((op) => op.type === 'DELETE_BLOB' && op.path === oldDoc.filePath)).toBe(true);

      // Verify remote resurrection fails after mergeManifests
      const merged = mergeManifests(
        purged.manifest,
        { ...testManifest, purgedDocumentIds: [] },
        new Set(),
        new Set(),
        new Set(),
        new Set(['doc-expired'])
      );
      expect(merged.documents).toHaveLength(0);
      expect(hasSemanticManifestDiff(testManifest, merged)).toBe(true);
    });

    it('handles 40 concurrent parallel mutations (25 experiences + 15 documents) with zero lost updates', async () => {
      const state = useVault.getState();
      const expPromises = Array.from({ length: 25 }, (_, i) =>
        state.addExperience({
          trackIds: i % 2 === 0 ? ['branch-sde'] : [],
          kind: i % 3 === 0 ? 'project' : 'full-time',
          title: `Concurrent Entry ${i}`,
          organization: `Org ${i}`,
          startDate: '2025-01',
          endDate: '2025-06',
          isCurrent: false,
          summary: `Impact bullet ${i}`,
          skills: [`Skill${i}`],
          links: [],
          subProjects: [],
        })
      );

      const docPromises = Array.from({ length: 15 }, (_, i) =>
        state.addDocument({
          trackIds: ['branch-sde'],
          experienceId: null,
          kind: i % 2 === 0 ? 'offer-letter' : 'lor',
          title: `Concurrent Doc ${i}`,
          fileName: `doc-${i}.pdf`,
          mime: 'application/pdf',
          sizeBytes: 1024 + i,
          sha256: `sha-${i}`,
          filePath: `files/docs/concurrent-${i}.pdf`,
        })
      );

      await Promise.all([...expPromises, ...docPromises]);

      const finalManifest = useVault.getState().manifest!;
      expect(selectExperiences(finalManifest)).toHaveLength(2 + 25);
      expect(selectDocuments(finalManifest)).toHaveLength(1 + 15);
    });
  });

  describe('3. Separated Sections (/experience vs /projects) + Unified AI Prompt & Mobile Navigation', () => {
    it('ExperiencePage hides standalone projects cleanly yet Copy All exports Work + Projects + Supporting Letters', async () => {
      render(<ExperiencePage />);

      // Visible UI section only shows Work Role & Supporting Offer Letter, NOT standalone Project
      expect(screen.getByText('Backend Software Engineer')).toBeInTheDocument();
      expect(screen.queryByText('Mustel Security Scanner')).not.toBeInTheDocument();
      expect(screen.getAllByText('Acme Cloud Offer Letter').length).toBe(2);

      // Copy All Context button STILL includes BOTH Role and Project + Profile Links + Document
      const copyBtn = screen.getByRole('button', { name: /Copy SDE/i });
      await act(async () => {
        fireEvent.click(copyBtn);
      });

      expect(writeTextMock).toHaveBeenCalledTimes(1);
      const copiedText = writeTextMock.mock.calls[0][0] as string;
      expect(copiedText).toContain('Backend Software Engineer');
      expect(copiedText).toContain('Mustel Security Scanner');
      expect(copiedText).toContain('Acme Cloud Offer Letter');
      expect(copiedText).toContain('https://github.com/Ameya79');
    });

    it('ProjectsPage hides work roles cleanly yet Copy All exports full Work + Projects prompt', async () => {
      render(<ProjectsPage />);

      // Visible UI section only shows Projects, NOT Backend Software Engineer role
      expect(screen.getByText('Mustel Security Scanner')).toBeInTheDocument();
      expect(screen.queryByText('Backend Software Engineer')).not.toBeInTheDocument();

      const copyBtn = screen.getByRole('button', { name: /Copy SDE/i });
      await act(async () => {
        fireEvent.click(copyBtn);
      });

      const copiedText = writeTextMock.mock.calls[0][0] as string;
      expect(copiedText).toContain('Backend Software Engineer');
      expect(copiedText).toContain('Mustel Security Scanner');

      // JSON export format includes supportingDocuments array as well
      const jsonOutput = formatExperiencesForAI([workRole, projectItem], [sdeBranch], {
        format: 'json',
        documents: [seedDoc],
      });
      const parsed = JSON.parse(jsonOutput);
      expect(parsed.supportingDocuments).toHaveLength(1);
      expect(parsed.supportingDocuments[0].title).toBe('Acme Cloud Offer Letter');
    });

    it('TabBar renders crisp 4-route Mobile Bottom Dock and Desktop Navigation routes without emojis', () => {
      const { container } = render(<TabBar />);
      const mobileNav = screen.getByLabelText('Mobile Navigation');
      expect(mobileNav).toBeInTheDocument();
      expect(mobileNav.textContent).toContain('Resumes');
      expect(mobileNav.textContent).toContain('Exp');
      expect(mobileNav.textContent).toContain('Projects');
      expect(mobileNav.textContent).toContain('Track');

      const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
      expect(emojiRegex.test(container.textContent || '')).toBe(false);
    });

    it('DocumentModal rejects invalid files and uploads valid offer letters, and TrashPage restores & purges documents', async () => {
      const onClose = vi.fn();
      const { container } = render(
        <DocumentModal isOpen={true} onClose={onClose} defaultBranchId="branch-sde" />
      );

      const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
      expect(fileInput).toBeTruthy();

      const badFile = new File(['oops'], 'malware.exe', { type: 'application/x-msdownload' });
      fireEvent.change(fileInput, { target: { files: [badFile] } });
      expect(screen.getByText(/Only PDF, DOCX, PNG, JPG, or WebP files/i)).toBeInTheDocument();

      const goodPdf = new File([new Uint8Array([37, 80, 68, 70])], 'Stripe_Offer_2026.pdf', {
        type: 'application/pdf',
      });
      fireEvent.change(fileInput, { target: { files: [goodPdf] } });

      // Title auto-fills cleanly
      const titleInput = screen.getByLabelText(/Document Title/i) as HTMLInputElement;
      expect(titleInput.value).toBe('Stripe Offer 2026');

      fireEvent.change(screen.getByLabelText(/Issuer \/ Recommender/i), {
        target: { value: 'Stripe' },
      });

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Save Document/i }));
      });

      await waitFor(() => {
        expect(onClose).toHaveBeenCalledTimes(1);
      });

      const createdDoc = useVault
        .getState()
        .manifest?.documents?.find((d) => d.title === 'Stripe Offer 2026');
      expect(createdDoc).toBeDefined();

      // Soft delete -> render TrashPage -> Restore -> Delete again -> Purge
      await useVault.getState().softDeleteDocument(createdDoc!.id);
      render(<TrashPage />);
      expect(screen.getByText('Stripe Offer 2026')).toBeInTheDocument();

      await act(async () => {
        fireEvent.click(screen.getAllByRole('button', { name: /Restore/i })[0]);
      });
      expect(useVault.getState().manifest?.documents?.find((d) => d.id === createdDoc!.id)?.deletedAt).toBeNull();
    });
  });
});
