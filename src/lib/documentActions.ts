import { VaultDocument } from '@/types';
import { getCachedBlob, setCachedBlob } from '@/lib/cache';
import { getFile } from '@/lib/github';
import {
  isAllowedDocumentFile,
  readFileAsUint8Array,
  computeSha256,
  createBlobFromBytes,
  downloadBlob,
} from '@/lib/files';

export interface DocumentDownloadResult {
  ok: boolean;
  error?: string;
}

export interface DocumentReplaceResult {
  ok: boolean;
  updated?: VaultDocument;
  error?: string;
}

/**
 * Fetches bytes from local IndexedDB cache or GitHub remote and triggers browser download.
 */
export async function downloadVaultDocument(
  doc: VaultDocument
): Promise<DocumentDownloadResult> {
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
      return { ok: false, error: 'Document file is unavailable offline' };
    }
    const blob = createBlobFromBytes(bytes, doc.mime);
    downloadBlob(blob, doc.fileName);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: (err as Error)?.message || 'Could not download document',
    };
  }
}

/**
 * Validates, hashes, caches, and updates a VaultDocument with a newly uploaded replacement file.
 */
export async function replaceVaultDocumentFile(
  targetDoc: VaultDocument,
  file: File,
  replaceDocument: (
    id: string,
    updates: {
      fileName: string;
      mime: string;
      sizeBytes: number;
      sha256: string;
      filePath: string;
    }
  ) => Promise<VaultDocument>
): Promise<DocumentReplaceResult> {
  const validation = isAllowedDocumentFile(file);
  if (!validation.ok || !validation.ext || !validation.mime) {
    return {
      ok: false,
      error:
        validation.error || 'Only PDF, DOCX, PNG, JPG, or WebP files are supported.',
    };
  }

  try {
    const bytes = await readFileAsUint8Array(file);
    const sha256 = await computeSha256(bytes);
    const newFilePath = `files/docs/${crypto.randomUUID()}.${validation.ext}`;

    await setCachedBlob(newFilePath, bytes);
    const updated = await replaceDocument(targetDoc.id, {
      fileName: file.name,
      mime: validation.mime,
      sizeBytes: file.size,
      sha256,
      filePath: newFilePath,
    });

    return { ok: true, updated };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to replace document: ${(err as Error).message}`,
    };
  }
}
