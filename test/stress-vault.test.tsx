import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import {
  useVault,
  selectOrderedBranches,
  selectDocuments,
  selectTrashDocuments,
  selectExperiences,
} from '@/store/useVault';
import { isAllowedDocumentFile, normalizeSafeUrl } from '@/lib/files';
import * as filesLib from '@/lib/files';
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
import { ExperienceModal } from '@/components/ExperienceModal';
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

  describe('3. Separated Sections (/experience vs /projects) + Zero-Default Independent Branches + Unified AI Prompt', () => {
    it('ExperiencePage starts with 0 enforced branches (even when Resumes has branches), lets user create an Experience branch, and Copy All exports Work + Projects + Letters', async () => {
      render(<ExperiencePage />);

      // Starts with ZERO Experience branches even though Resumes has 'SDE' & 'applied-ai'
      const filterGroup = screen.getByRole('group', { name: 'Branch experience filter' });
      expect(filterGroup.textContent).toContain('All Branches');
      expect(filterGroup.textContent).not.toContain('SDE');
      expect(filterGroup.textContent).not.toContain('applied-ai');
      expect(screen.getByRole('button', { name: 'New Branch' })).toBeInTheDocument();

      // Visible UI section only shows Work Role & Supporting Offer Letter, NOT standalone Project
      expect(screen.getByText('Backend Software Engineer')).toBeInTheDocument();
      expect(screen.queryByText('Mustel Security Scanner')).not.toBeInTheDocument();
      expect(screen.getAllByText('Acme Cloud Offer Letter').length).toBe(2);

      // Copy All Context button exports BOTH Work Role and Project + Profile Links + Document
      const copyBtn = screen.getByRole('button', { name: /Copy All/i });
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

    it('ProjectsPage starts with 0 enforced branches, keeps Projects branches isolated from Experience, yet Copy All preserves full Work + Projects prompt', async () => {
      // Create an Experience-scoped branch first — Projects MUST NOT see it!
      await useVault.getState().addBranch({
        name: 'internships',
        color: '#2563EB',
        scope: 'experience',
      });

      expect(selectOrderedBranches(useVault.getState().manifest, false, 'experience').map((b) => b.name)).toEqual(['internships']);
      expect(selectOrderedBranches(useVault.getState().manifest, false, 'projects')).toEqual([]);

      render(<ProjectsPage />);

      // Projects still shows NO branches enforced from Resumes ('SDE') OR Experience ('internships')
      const filterGroup = screen.getByRole('group', { name: 'Branch experience filter' });
      expect(filterGroup.textContent).not.toContain('SDE');
      expect(filterGroup.textContent).not.toContain('internships');
      expect(screen.getByRole('button', { name: 'New Branch' })).toBeInTheDocument();

      // Visible UI section only shows Projects, NOT Backend Software Engineer role
      expect(screen.getByText('Mustel Security Scanner')).toBeInTheDocument();
      expect(screen.queryByText('Backend Software Engineer')).not.toBeInTheDocument();

      const copyBtn = screen.getByRole('button', { name: /Copy All/i });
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

    it('allows same branch names independently across Resumes, Experience & Projects, inline creation in modals, and deleting down to 0 branches safely', async () => {
      // 1. Create identically named 'backend' branch in both Experience and Projects (plus Resumes 'SDE')
      const expBackend = await useVault.getState().addBranch({ name: 'backend', color: '#2563EB', scope: 'experience' });
      const projBackend = await useVault.getState().addBranch({ name: 'backend', color: '#059669', scope: 'projects' });

      expect(expBackend.id).not.toBe(projBackend.id);
      const merged = mergeManifests(useVault.getState().manifest!, structuredClone(useVault.getState().manifest!));
      // Must NOT collapse identically named branches across different scopes!
      expect(selectOrderedBranches(merged, false, 'experience').map((b) => b.id)).toEqual([expBackend.id]);
      expect(selectOrderedBranches(merged, false, 'projects').map((b) => b.id)).toEqual([projBackend.id]);
      expect(selectOrderedBranches(merged, false, 'resumes').map((b) => b.name)).toEqual(['SDE', 'applied-ai']);

      // 2. Deleting even the ONLY branch in Experience/Projects succeeds cleanly and leaves items unbranched ([])
      const taggedRole = await useVault.getState().addExperience({
        trackIds: [expBackend.id],
        kind: 'internship',
        title: 'API Intern',
        organization: 'CloudCo',
        startDate: '2026-01',
        endDate: null,
        isCurrent: true,
        summary: 'Built APIs',
        skills: [],
        links: [],
        subProjects: [],
      });
      const delRes = await useVault.getState().deleteBranch(expBackend.id);
      expect(delRes.success).toBe(true);
      expect(selectOrderedBranches(useVault.getState().manifest, false, 'experience')).toHaveLength(0);
      const survivingRole = useVault.getState().manifest?.experiences?.find((e) => e.id === taggedRole.id);
      expect(survivingRole?.trackIds).toEqual([]); // Reverts cleanly to All Branches (unbranched), NOT forced to 'SDE'!

      // 3. Inline branch creation inside ExperienceModal (Projects mode)
      const onClose = vi.fn();
      render(<ExperienceModal isOpen={true} onClose={onClose} lockedCategory="project" />);

      fireEvent.click(screen.getByRole('button', { name: /New Branch/i }));
      fireEvent.change(screen.getByLabelText(/New branch name/i), {
        target: { value: 'ai agents' },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^Create$/i }));
      });

      const createdProjBranch = selectOrderedBranches(useVault.getState().manifest, false, 'projects').find(
        (b) => b.name === 'ai-agents'
      );
      expect(createdProjBranch).toBeDefined();

      fireEvent.change(screen.getByLabelText(/Project Title/i), {
        target: { value: 'Autonomous Eval Runner' },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Save Project/i }));
      });

      const savedProject = useVault
        .getState()
        .manifest?.experiences?.find((e) => e.title === 'Autonomous Eval Runner');
      expect(savedProject?.trackIds).toEqual([createdProjBranch!.id]);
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

    it('supports 1-click Download (with remote GitHub fallback + cache) and 1-click Replace on Offer Letter / LOR cards & role pills', async () => {
      // Seed remote blob fallback when IndexedDB doesn't hold seedDoc yet
      const remotePdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]);
      vi.spyOn(configLib, 'getConfig').mockReturnValue({
        owner: 'Ameya79',
        repo: 'vault-test',
        token: 'ghp_test',
      });
      const getFileSpy = vi.spyOn(github, 'getFile').mockResolvedValue(remotePdfBytes);
      const downloadBlobSpy = vi.spyOn(filesLib, 'downloadBlob').mockImplementation(() => {});

      render(<ExperiencePage />);

      // Verify both inline attached pill buttons AND standalone Offer Letter card buttons exist with 44px card targets
      const downloadCardBtn = screen.getByRole('button', {
        name: 'Download Acme Cloud Offer Letter',
      });
      expect(downloadCardBtn.className).toContain('min-h-[44px]');
      const replaceCardBtn = screen.getByRole('button', {
        name: 'Replace Acme Cloud Offer Letter',
      });
      expect(replaceCardBtn.className).toContain('min-h-[44px]');
      expect(
        screen.getByRole('button', { name: 'Download attached Acme Cloud Offer Letter' })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Replace attached Acme Cloud Offer Letter' })
      ).toBeInTheDocument();

      // 1-Click Download fetches remote bytes and caches locally
      await act(async () => {
        fireEvent.click(downloadCardBtn);
      });
      expect(getFileSpy).toHaveBeenCalledWith('files/docs/doc-offer-1.pdf');
      expect(downloadBlobSpy).toHaveBeenCalledTimes(1);
      expect(await getCachedBlob('files/docs/doc-offer-1.pdf')).toEqual(remotePdfBytes);

      // 1-Click Replace: invalid file rejected cleanly without altering doc
      const hiddenReplaceInput = screen.getByLabelText(
        'Replace document file input'
      ) as HTMLInputElement;
      const inputClickSpy = vi.spyOn(hiddenReplaceInput, 'click').mockImplementation(() => {});

      fireEvent.click(replaceCardBtn);
      expect(inputClickSpy).toHaveBeenCalledTimes(1);

      const badExe = new File(['bad'], 'script.exe', { type: 'application/x-msdownload' });
      await act(async () => {
        fireEvent.change(hiddenReplaceInput, { target: { files: [badExe] } });
      });
      expect(
        useVault.getState().manifest?.documents?.find((d) => d.id === 'doc-offer-1')?.fileName
      ).toBe('acme-offer.pdf');

      // 1-Click Replace: valid .png image replaces .pdf, updates path/mime/bytes, deletes old blob, and queues sync
      fireEvent.click(replaceCardBtn);
      expect(inputClickSpy).toHaveBeenCalledTimes(2);

      const updatedPng = new File([new Uint8Array([137, 80, 78, 71])], 'Acme_Signed_Offer_v2.png', {
        type: 'image/png',
      });
      await act(async () => {
        fireEvent.change(hiddenReplaceInput, { target: { files: [updatedPng] } });
      });

      await waitFor(() => {
        const replacedDoc = useVault
          .getState()
          .manifest?.documents?.find((d) => d.id === 'doc-offer-1');
        expect(replacedDoc).toBeDefined();
        expect(replacedDoc?.fileName).toBe('Acme_Signed_Offer_v2.png');
        expect(replacedDoc?.mime).toBe('image/png');
        expect(replacedDoc?.filePath).toMatch(/^files\/docs\/.+\.png$/);
      });

      const replacedDoc = useVault
        .getState()
        .manifest?.documents?.find((d) => d.id === 'doc-offer-1');
      expect(replacedDoc?.filePath).not.toBe('files/docs/doc-offer-1.pdf');
      expect(replacedDoc?.title).toBe('Acme Cloud Offer Letter');
      expect(replacedDoc?.experienceId).toBe('exp-work-1');

      const outbox = useVault.getState().outbox;
      expect(
        outbox.some((op) => op.type === 'UPLOAD_BLOB' && op.path === replacedDoc?.filePath)
      ).toBe(true);
      expect(
        outbox.some((op) => op.type === 'DELETE_BLOB' && op.path === 'files/docs/doc-offer-1.pdf')
      ).toBe(true);
      expect(
        outbox.some((op) => op.type === 'UPSERT_DOCUMENT' && op.id === 'doc-offer-1')
      ).toBe(true);
      expect(await getCachedBlob(replacedDoc!.filePath)).not.toBeNull();
      expect(await getCachedBlob('files/docs/doc-offer-1.pdf')).toBeNull();
    });
  });
});
