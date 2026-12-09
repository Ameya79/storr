'use client';

import React, { useState, useEffect } from 'react';
import { VaultDocument } from '@/types';
import { AnimatedBottomSheet } from '@/components/AnimatedBottomSheet';
import { VAULT_DOCUMENT_KIND_META } from '@/lib/experienceMeta';
import {
  createBlobFromBytes,
  downloadBlob,
  shareBlob,
  formatFileSize,
} from '@/lib/files';
import { getCachedBlob, setCachedBlob } from '@/lib/cache';
import { getFile } from '@/lib/github';
import { showToast } from '@/components/ToastContainer';
import { Download, Share2, FileText, ExternalLink, Loader2 } from 'lucide-react';

interface DocumentViewerModalProps {
  document: VaultDocument | null;
  onClose: () => void;
}

export function DocumentViewerModal({ document, onClose }: DocumentViewerModalProps) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!document) {
      setBlob(null);
      setObjectUrl(null);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    let activeUrl: string | null = null;

    async function loadDocumentBytes() {
      if (!document) return;
      setIsLoading(true);
      setLoadError(null);

      try {
        let bytes = await getCachedBlob(document.filePath);
        if (!bytes) {
          const remoteBytes = await getFile(document.filePath);
          if (!remoteBytes) {
            throw new Error('Document file could not be fetched from cache or GitHub.');
          }
          bytes = remoteBytes;
          await setCachedBlob(document.filePath, bytes);
        }

        if (cancelled) return;
        const createdBlob = createBlobFromBytes(bytes, document.mime);
        activeUrl = URL.createObjectURL(createdBlob);
        setBlob(createdBlob);
        setObjectUrl(activeUrl);
      } catch (err) {
        if (!cancelled) {
          setLoadError((err as Error).message || 'Unable to load document');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    loadDocumentBytes();

    return () => {
      cancelled = true;
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [document]);

  if (!document) return null;

  const isImage = document.mime.startsWith('image/');
  const isPdf = document.mime === 'application/pdf';
  const kindMeta = VAULT_DOCUMENT_KIND_META[document.kind];

  const handleDownload = () => {
    if (!blob) return;
    downloadBlob(blob, document.fileName);
    showToast({ type: 'success', message: `Downloading ${document.fileName}` });
  };

  const handleShare = async () => {
    if (!blob) return;
    await shareBlob(blob, document.fileName, document.title);
  };

  return (
    <AnimatedBottomSheet
      isOpen={Boolean(document)}
      onClose={onClose}
      title={document.title}
      maxHeight="max-h-[92vh]"
    >
      <div className="space-y-4">
        {/* Document Metadata */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-500">
          <span className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-800 border border-zinc-200 font-semibold">
            {kindMeta.shortLabel}
          </span>
          {document.issuer && <span>Issued by {document.issuer}</span>}
          {document.issueDate && <span>• {document.issueDate}</span>}
          <span>• {formatFileSize(document.sizeBytes)}</span>
        </div>

        {document.notes && (
          <p className="text-xs font-sans text-zinc-600 bg-zinc-50 border border-zinc-200/80 rounded-xl p-3">
            {document.notes}
          </p>
        )}

        {/* Action Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownload}
            disabled={!blob || isLoading}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 disabled:opacity-50 text-xs font-mono font-semibold min-h-[44px]"
          >
            <Download size={14} />
            <span>Download</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            disabled={!blob || isLoading}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-50 text-zinc-800 text-xs font-mono font-medium min-h-[44px]"
          >
            <Share2 size={14} />
            <span>Share</span>
          </button>

          {isPdf && objectUrl && (
            <a
              href={objectUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800 text-xs font-mono font-medium min-h-[44px]"
            >
              <ExternalLink size={14} />
              <span>Open Tab</span>
            </a>
          )}
        </div>

        {/* Preview Canvas */}
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 overflow-hidden">
          {isLoading ? (
            <div className="h-64 flex flex-col items-center justify-center gap-2 text-zinc-500">
              <Loader2 size={22} className="animate-spin" />
              <span className="text-xs font-mono">Loading document…</span>
            </div>
          ) : loadError ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-xs font-mono text-red-600">{loadError}</p>
            </div>
          ) : isImage && objectUrl ? (
            <div className="p-2 flex justify-center bg-zinc-900/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={objectUrl}
                alt={document.title}
                className="max-h-[55vh] w-auto object-contain rounded-lg"
              />
            </div>
          ) : isPdf && objectUrl ? (
            <iframe
              src={objectUrl}
              title={document.title}
              className="w-full h-[55vh] bg-white"
            />
          ) : (
            <div className="p-8 text-center space-y-2">
              <FileText size={28} className="mx-auto text-zinc-400" />
              <p className="text-xs font-mono font-semibold text-zinc-800">
                {document.fileName}
              </p>
              <p className="text-[11px] font-sans text-zinc-500">
                Inline preview is unavailable for this format. Use Download above to open locally.
              </p>
            </div>
          )}
        </div>
      </div>
    </AnimatedBottomSheet>
  );
}
