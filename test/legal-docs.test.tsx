import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import {
  useVault,
  createDefaultManifest,
  selectOrderedBranches,
  selectDocuments,
  selectTrashDocuments,
} from '@/store/useVault';
import {
  LEGAL_DOCUMENT_KINDS_ORDERED,
  DOCUMENT_KINDS_ORDERED,
  isLegalDocumentKind,
  VAULT_DOCUMENT_KIND_META,
} from '@/lib/experienceMeta';
import { formatExperiencesForAI } from '@/lib/experienceExport';
import * as github from '@/lib/github';
import * as cache from '@/lib/cache';
import * as files from '@/lib/files';
import { AICopyHub } from '@/components/AICopyHub';
import { LegalDocsVault } from '@/components/LegalDocsVault';
import { DocumentModal } from '@/components/DocumentModal';
import { Manifest, VaultDocument } from '@/types';

vi.mock('@/components/ToastContainer', () => ({
  showToast: vi.fn(),
}));

const writeTextMock = vi.fn().mockResolvedValue(undefined);

function buildSeededManifest(): Manifest {
  const base = createDefaultManifest();
  const now = '2026-12-10T10:00:00.000Z';

  base.tracks.push(
    {
      id: 'branch-exp-1',
      name: 'swe-roles',
      emoji: '',
      color: '#18181B',
      scope: 'experience',
      order: 0,
      archived: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'branch-proj-1',
      name: 'systems',
      emoji: '',
      color: '#10B981',
      scope: 'projects',
      order: 0,
      archived: false,
      createdAt: now,
      updatedAt: now,
    }
  );

  base.experiences = [
    {
      id: 'exp-1',
      kind: 'full-time',
      title: 'Systems Engineer',
      organization: 'Acme Corp',
      startDate: '2024-06',
      isCurrent: true,
      summary: '- Built low-latency sync engine',
      skills: ['TypeScript', 'Next.js'],
      trackIds: ['branch-exp-1'],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
  ];

  base.documents = [
    {
      id: 'doc-career-1',
      kind: 'offer-letter',
      title: 'Acme Offer Letter',
      issuer: 'Acme Corp',
      fileName: 'acme-offer.pdf',
      mime: 'application/pdf',
      sizeBytes: 2048,
      sha256: 'career-sha',
      filePath: 'files/docs/acme-offer.pdf',
      experienceId: 'exp-1',
      trackIds: ['branch-exp-1'],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'doc-legal-1',
      kind: 'govt-id',
      title: 'US Passport Scan',
      issuer: 'Dept. of State',
      fileName: 'passport-2026.pdf',
      mime: 'application/pdf',
      sizeBytes: 4096,
      sha256: 'passport-sha-1',
      filePath: 'files/docs/passport-2026.pdf',
      notes: 'CONFIDENTIAL_PASSPORT_NUMBER_9988',
      trackIds: [],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    {
      id: 'doc-legal-2',
      kind: 'tax-doc',
      title: 'W-2 2025 Filing',
      issuer: 'IRS / Acme Payroll',
      fileName: 'w2-2025.pdf',
      mime: 'application/pdf',
      sizeBytes: 8192,
      sha256: 'tax-sha-1',
      filePath: 'files/docs/w2-2025.pdf',
      trackIds: [],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
  ];

  return base;
}

describe('Govt & Legal Docs Vault Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
      writable: true,
    });
    writeTextMock.mockClear();

    useVault.setState({
      manifest: buildSeededManifest(),
      manifestSha: 'sha-legal-seed',
      outbox: [],
      syncStatus: 'synced',
      lastSyncAt: '2026-12-10T10:00:00.000Z',
      isHydrated: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts legal scope with 0 branches, creates legal branches independently, and deletes down to 0', async () => {
    const manifest = useVault.getState().manifest!;
    expect(selectOrderedBranches(manifest, false, 'legal')).toHaveLength(0);
    expect(selectOrderedBranches(manifest, false, 'experience')).toHaveLength(1);
    expect(selectOrderedBranches(manifest, false, 'projects')).toHaveLength(1);

    const taxBranch = await useVault.getState().addBranch({
      name: 'tax-filings',
      emoji: '',
      color: '#6366F1',
      scope: 'legal',
    });

    const afterCreate = useVault.getState().manifest!;
    expect(selectOrderedBranches(afterCreate, false, 'legal').map((b) => b.name)).toEqual([
      'tax-filings',
    ]);
    // Unchanged in other scopes
    expect(selectOrderedBranches(afterCreate, false, 'experience')).toHaveLength(1);
    expect(selectOrderedBranches(afterCreate, false, 'projects')).toHaveLength(1);

    // Legal branches can be deleted cleanly down to zero
    const delRes = await useVault.getState().deleteBranch(taxBranch.id);
    expect(delRes.success).toBe(true);
    expect(selectOrderedBranches(useVault.getState().manifest!, false, 'legal')).toHaveLength(0);
  });

  it('strictly separates career vs legal document kinds and filters selectors properly', () => {
    for (const kind of LEGAL_DOCUMENT_KINDS_ORDERED) {
      expect(isLegalDocumentKind(kind)).toBe(true);
      expect(VAULT_DOCUMENT_KIND_META[kind].category).toBe('legal');
    }
    for (const kind of DOCUMENT_KINDS_ORDERED) {
      expect(isLegalDocumentKind(kind)).toBe(false);
      expect(VAULT_DOCUMENT_KIND_META[kind].category).toBe('career');
    }

    const manifest = useVault.getState().manifest!;
    const careerDocs = selectDocuments(manifest, { category: 'career', includeShared: true });
    const legalDocs = selectDocuments(manifest, { category: 'legal', includeShared: true });

    expect(careerDocs.map((d) => d.id)).toEqual(['doc-career-1']);
    expect(legalDocs.map((d) => d.id)).toEqual(['doc-legal-1', 'doc-legal-2']);
  });

  it('excludes all legal/govt records from AI Prompt, Markdown, JSON exports, and AICopyHub clipboard', async () => {
    const manifest = useVault.getState().manifest!;

    for (const format of ['ai-prompt', 'markdown', 'json'] as const) {
      const output = formatExperiencesForAI(manifest.experiences!, manifest.tracks, {
        format,
        branchName: 'swe-roles',
        includeProfileLinks: true,
        profileLinks: manifest.links,
        documents: manifest.documents,
      });

      expect(output).toContain('Acme Offer Letter');
      expect(output).not.toContain('US Passport Scan');
      expect(output).not.toContain('W-2 2025 Filing');
      expect(output).not.toContain('CONFIDENTIAL_PASSPORT_NUMBER_9988');
    }

    // Also ensure AICopyHub clipboard never exposes legal docs even with all documents in manifest
    render(<AICopyHub selectedBranchId="all" />);
    const copyBtn = screen.getByRole('button', { name: /Copy All/i });
    await act(async () => {
      fireEvent.click(copyBtn);
    });
    expect(writeTextMock).toHaveBeenCalledTimes(1);
    const copied = writeTextMock.mock.calls[0][0] as string;
    expect(copied).toContain('Here is my experience and projects context');
    expect(copied).toContain('Systems Engineer');
    expect(copied).not.toContain('US Passport Scan');
    expect(copied).not.toContain('W-2 2025 Filing');
    expect(copied).not.toMatch(/tailored specifically for|draft a.*resume|make a resume/i);
  });

  it('supports 1-click Download (remote GitHub fallback -> IDB cache), 1-click Replace, and Trash restore/purge on LegalDocsVault', async () => {
    const samplePdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]);
    const replacementPngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

    vi.spyOn(cache, 'getCachedBlob').mockResolvedValue(null);
    const setCachedBlobSpy = vi.spyOn(cache, 'setCachedBlob').mockResolvedValue(undefined);
    const getFileSpy = vi.spyOn(github, 'getFile').mockResolvedValue(samplePdfBytes);
    const downloadBlobSpy = vi.spyOn(files, 'downloadBlob').mockImplementation(() => {});

    render(<LegalDocsVault />);

    expect(screen.getByText('US Passport Scan')).toBeInTheDocument();
    expect(screen.getByText('W-2 2025 Filing')).toBeInTheDocument();
    expect(screen.queryByText('Acme Offer Letter')).not.toBeInTheDocument();

    // Category filter test
    fireEvent.click(screen.getByRole('button', { name: 'Tax Doc' }));
    expect(screen.getByText('W-2 2025 Filing')).toBeInTheDocument();
    expect(screen.queryByText('US Passport Scan')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All Types' }));
    expect(screen.getByText('US Passport Scan')).toBeInTheDocument();

    // 1-click Download
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download US Passport Scan' }));
    });
    expect(getFileSpy).toHaveBeenCalledWith('files/docs/passport-2026.pdf');
    expect(setCachedBlobSpy).toHaveBeenCalledWith('files/docs/passport-2026.pdf', samplePdfBytes);
    expect(downloadBlobSpy).toHaveBeenCalledTimes(1);

    // 1-click Replace (.pdf -> .png)
    const fileInput = screen.getByLabelText('Replace legal document file input') as HTMLInputElement;
    const replaceBtn = screen.getByRole('button', { name: 'Replace US Passport Scan' });
    fireEvent.click(replaceBtn);

    const newPng = new File([replacementPngBytes], 'passport-front.png', { type: 'image/png' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [newPng] } });
    });

    await waitFor(() => {
      const updated = useVault
        .getState()
        .manifest?.documents?.find((d) => d.id === 'doc-legal-1');
      expect(updated?.fileName).toBe('passport-front.png');
      expect(updated?.mime).toBe('image/png');
      expect(updated?.filePath).toMatch(/^files\/docs\/.*\.png$/);
    });

    const outbox = useVault.getState().outbox;
    expect(outbox.some((op) => op.type === 'UPLOAD_BLOB' && op.path.endsWith('.png'))).toBe(true);
    expect(
      outbox.some((op) => op.type === 'DELETE_BLOB' && op.path === 'files/docs/passport-2026.pdf')
    ).toBe(true);

    // Delete & Restore
    await useVault.getState().softDeleteDocument('doc-legal-2');
    expect(selectTrashDocuments(useVault.getState().manifest!).map((d) => d.id)).toContain(
      'doc-legal-2'
    );
    await useVault.getState().restoreDocument('doc-legal-2');
    expect(selectTrashDocuments(useVault.getState().manifest!)).toHaveLength(0);
  });

  it('locks DocumentModal in legal mode: defaults to govt-id, hides Role selector, and creates legal branches inline', async () => {
    render(<DocumentModal isOpen={true} onClose={vi.fn()} lockedSection="legal" />);

    expect(screen.getByText('Add Legal / Govt Record')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Govt ID / Passport' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Visa / Work Auth' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Offer Letter' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Attach to Role/i)).not.toBeInTheDocument();

    // Create an inline legal branch
    fireEvent.click(screen.getByRole('button', { name: /New Branch/i }));
    const branchInput = screen.getByLabelText('New document branch name');
    fireEvent.change(branchInput, { target: { value: 'immigration' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    });

    await waitFor(() => {
      const legalBranches = selectOrderedBranches(useVault.getState().manifest, false, 'legal');
      expect(legalBranches.map((b) => b.name)).toContain('immigration');
    });
  });

  it('contains strictly zero emojis across Legal Docs Vault UI & navigation files', async () => {
    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const fs = await import('fs');
    const path = await import('path');

    const filesToCheck = [
      'components/LegalDocsVault.tsx',
      'app/legal/page.tsx',
      'src/lib/documentActions.ts',
      'components/DocumentModal.tsx',
      'components/TabBar.tsx',
      'components/MultiBranchTreeGraph.tsx',
      'components/AppShell.tsx',
      'public/sw.js',
    ];

    for (const rel of filesToCheck) {
      const fullPath = path.resolve(process.cwd(), rel);
      const content = fs.readFileSync(fullPath, 'utf8');
      expect(emojiRegex.test(content)).toBe(false);
    }
  });
});
