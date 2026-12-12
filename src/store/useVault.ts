import { create } from 'zustand';
import {
  Manifest,
  Branch,
  BranchScope,
  Version,
  Application,
  Experience,
  VaultDocument,
  ProfileLinks,
  OutboxOp,
  SyncStatus,
  BRANCH_PALETTE,
} from '@/types';
import {
  getCachedManifest,
  setCachedManifest,
  getCachedManifestSha,
  setCachedManifestSha,
  getCachedOutbox,
  setCachedOutbox,
  getLastSyncAt,
  setLastSyncAt,
  deleteCachedBlob,
  readSyncCacheSnapshot,
} from '@/lib/cache';
import { compareVersionsDesc, compareExperiencesDesc, latest } from '@/lib/dates';
import { isLegalDocumentKind } from '@/lib/experienceMeta';
import { restoreConfigFromIndexedDB } from '@/lib/config';

interface VaultState {
  manifest: Manifest | null;
  manifestSha: string | null;
  outbox: OutboxOp[];
  syncStatus: SyncStatus;
  lastSyncAt: string | null;
  isHydrated: boolean;
  activeBranchId: string | null;

  // Lifecycle
  hydrate: () => Promise<void>;
  setSyncStatus: (status: SyncStatus) => void;
  setManifestAndSha: (manifest: Manifest, sha: string | null) => Promise<void>;
  setLastSyncAtTime: (time: string) => Promise<void>;
  setActiveBranchId: (id: string) => void;

  // Branch actions (alias Track)
  addBranch: (branch: { name: string; emoji?: string; color: string; scope?: BranchScope }) => Promise<Branch>;
  addTrack: (track: { name: string; emoji?: string; color: string; scope?: BranchScope }) => Promise<Branch>;
  updateBranch: (id: string, updates: Partial<Pick<Branch, 'name' | 'emoji' | 'color' | 'archived'>>) => Promise<void>;
  updateTrack: (id: string, updates: Partial<Pick<Branch, 'name' | 'emoji' | 'color' | 'archived'>>) => Promise<void>;
  reorderBranches: (orderedIds: string[]) => Promise<void>;
  reorderTracks: (orderedIds: string[]) => Promise<void>;
  archiveBranch: (id: string, archived: boolean) => Promise<void>;
  archiveTrack: (id: string, archived: boolean) => Promise<void>;
  deleteBranch: (id: string, options?: { deleteResumes?: boolean }) => Promise<{ success: boolean; error?: string }>;
  deleteTrack: (id: string, options?: { deleteResumes?: boolean }) => Promise<{ success: boolean; error?: string }>;

  // Version actions
  addVersion: (version: {
    trackId: string;
    label: string;
    note?: string;
    tags?: string[];
    versionDate: string;
    fileName: string;
    mime: string;
    sizeBytes: number;
    sha256: string;
    filePath: string;
    thumbPath: string | null;
  }) => Promise<Version>;
  updateVersion: (id: string, updates: Partial<Pick<Version, 'label' | 'note' | 'versionDate' | 'trackId'>>) => Promise<void>;
  replaceVersion: (
    id: string,
    replacement: {
      label: string;
      fileName: string;
      mime: string;
      sizeBytes: number;
      sha256: string;
      filePath: string;
      thumbPath: string | null;
      note?: string;
      tags?: string[];
      versionDate?: string;
    }
  ) => Promise<Version>;
  moveVersion: (id: string, newBranchId: string) => Promise<void>;
  softDeleteVersion: (id: string) => Promise<void>;
  restoreVersion: (id: string) => Promise<void>;
  purgeVersion: (id: string) => Promise<void>;
  emptyAllTrash: () => Promise<void>;

  // Applications
  addApplication: (appData: Omit<Application, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Application>;
  updateApplication: (id: string, updates: Partial<Omit<Application, 'id' | 'createdAt'>>) => Promise<void>;
  deleteApplication: (id: string) => Promise<void>;

  // Experiences
  addExperience: (
    expData: Omit<Experience, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ) => Promise<Experience>;
  updateExperience: (
    id: string,
    updates: Partial<Omit<Experience, 'id' | 'createdAt'>>
  ) => Promise<void>;
  softDeleteExperience: (id: string) => Promise<void>;
  restoreExperience: (id: string) => Promise<void>;
  purgeExperience: (id: string) => Promise<void>;

  // Supporting Documents (Offer Letters, LORs, Certificates, Transcripts)
  addDocument: (
    docData: Omit<VaultDocument, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ) => Promise<VaultDocument>;
  updateDocument: (
    id: string,
    updates: Partial<Omit<VaultDocument, 'id' | 'createdAt'>>
  ) => Promise<void>;
  replaceDocument: (
    id: string,
    replacement: {
      fileName: string;
      mime: string;
      sizeBytes: number;
      sha256: string;
      filePath: string;
      title?: string;
      kind?: VaultDocument['kind'];
      issuer?: string;
      issueDate?: string;
      notes?: string;
      experienceId?: string | null;
      trackIds?: string[];
    }
  ) => Promise<VaultDocument>;
  softDeleteDocument: (id: string) => Promise<void>;
  restoreDocument: (id: string) => Promise<void>;
  purgeDocument: (id: string) => Promise<void>;

  // Profile Links
  updateProfileLinks: (links: ProfileLinks) => Promise<void>;

  // Outbox management
  appendOutboxOp: (op: OutboxOp) => Promise<void>;
  removeOutboxOps: (opIndicesOrFilter: (op: OutboxOp) => boolean) => Promise<void>;
}

// Pluggable sync scheduler callback
let syncScheduler: (() => void) | null = null;
export function registerSyncTrigger(fn: () => void) {
  syncScheduler = fn;
}

function requestDebouncedSync() {
  if (syncScheduler) {
    syncScheduler();
  }
}

export const DEFAULT_BRANCH_IDS = {
  MAIN: 'b7332903-131f-4994-8f65-cf8c09ddf15d',
};

export const createDefaultManifest = (): Manifest => ({
  schema: 1,
  updatedAt: new Date().toISOString(),
  tracks: [
    {
      id: DEFAULT_BRANCH_IDS.MAIN,
      name: 'main',
      emoji: '',
      color: BRANCH_PALETTE[0], // #18181B Graphite
      order: 0,
      archived: false,
      createdAt: '2026-11-06T08:00:00.000Z',
      updatedAt: '2026-11-06T08:00:00.000Z',
    },
  ],
  versions: [],
  purgedVersionIds: [],
  purgedTrackIds: [],
  purgedExperienceIds: [],
  purgedDocumentIds: [],
  applications: [],
  experiences: [],
  documents: [],
  links: {
    linkedin: '',
    github: '',
    portfolio: '',
    twitter: '',
    custom: [],
  },
});

const normalizeManifestPurges = (raw: Manifest): Manifest => {
  const copy = { ...raw };
  if (copy.purgedVersionIds && copy.purgedVersionIds.length > 0) {
    const purgedSet = new Set(copy.purgedVersionIds);
    copy.versions = copy.versions.filter((v) => !purgedSet.has(v.id));
  }
  if (copy.purgedExperienceIds && copy.purgedExperienceIds.length > 0) {
    const purgedExpSet = new Set(copy.purgedExperienceIds);
    copy.experiences = (copy.experiences || []).filter((e) => !purgedExpSet.has(e.id));
  }
  if (copy.purgedDocumentIds && copy.purgedDocumentIds.length > 0) {
    const purgedDocSet = new Set(copy.purgedDocumentIds);
    copy.documents = (copy.documents || []).filter((d) => !purgedDocSet.has(d.id));
  }
  return copy;
};

export const useVault = create<VaultState>((set, get) => ({
  manifest: null,
  manifestSha: null,
  outbox: [],
  syncStatus: 'synced',
  lastSyncAt: null,
  isHydrated: false,
  activeBranchId: null,

  hydrate: async () => {
    try {
      // Frame-1 synchronous cache snapshot: eliminates blank skeleton stall while IndexedDB opens
      const syncSnap = readSyncCacheSnapshot();
      let syncCommitted = false;
      if (syncSnap.manifest && !get().manifest) {
        const fastManifest = normalizeManifestPurges(syncSnap.manifest);
        const fastBranch =
          fastManifest.tracks.find(
            (t) => (t.scope || 'resumes') === 'resumes' && !t.deletedAt && !t.archived
          )?.id || null;
        set({
          manifest: fastManifest,
          manifestSha: syncSnap.manifestSha || null,
          outbox: syncSnap.outbox || [],
          lastSyncAt: syncSnap.lastSyncAt || null,
          activeBranchId: get().activeBranchId || fastBranch,
          isHydrated: true,
        });
        syncCommitted = true;
      }

      // Run config recovery and deep IndexedDB verification concurrently
      const [, manifest, manifestSha, outbox, lastSyncAt] = await Promise.all([
        restoreConfigFromIndexedDB(),
        getCachedManifest(),
        getCachedManifestSha(),
        getCachedOutbox(),
        getLastSyncAt(),
      ]);

      const idbManifest = manifest ? normalizeManifestPurges(manifest) : null;
      const currentManifest = get().manifest;

      // Avoid overwriting live/sync-cached manifest with stale IDB data unless IDB is strictly newer or no manifest was loaded
      const shouldApplyManifest =
        !currentManifest ||
        !syncCommitted ||
        (idbManifest &&
          (idbManifest.updatedAt || '') > (currentManifest.updatedAt || ''));

      const finalManifest = shouldApplyManifest
        ? idbManifest || currentManifest || createDefaultManifest()
        : currentManifest!;

      const initialBranch =
        get().activeBranchId ||
        finalManifest.tracks.find(
          (t) => (t.scope || 'resumes') === 'resumes' && !t.deletedAt && !t.archived
        )?.id ||
        null;

      const nextOutbox =
        get().outbox.length > 0 ? get().outbox : outbox || [];

      if (
        !get().isHydrated ||
        shouldApplyManifest ||
        (!get().manifestSha && manifestSha) ||
        (outbox.length > 0 && get().outbox.length === 0)
      ) {
        set({
          manifest: finalManifest,
          manifestSha: manifestSha || get().manifestSha || null,
          outbox: nextOutbox,
          lastSyncAt: lastSyncAt || get().lastSyncAt || null,
          activeBranchId: initialBranch,
          isHydrated: true,
        });
      }
    } catch {
      set({ isHydrated: true });
    }
  },

  setSyncStatus: (status) => set({ syncStatus: status }),

  setLastSyncAtTime: async (time) => {
    await setLastSyncAt(time);
    set({ lastSyncAt: time });
  },

  setManifestAndSha: async (manifest, sha) => {
    await Promise.all([setCachedManifest(manifest), sha ? setCachedManifestSha(sha) : Promise.resolve()]);
    set({ manifest, manifestSha: sha });
  },

  setActiveBranchId: (id) => set({ activeBranchId: id }),

  appendOutboxOp: async (op: OutboxOp) => {
    const nextOutbox = [...get().outbox, op];
    await setCachedOutbox(nextOutbox);
    set({ outbox: nextOutbox });
    requestDebouncedSync();
  },

  removeOutboxOps: async (predicate) => {
    const nextOutbox = get().outbox.filter((op) => !predicate(op));
    await setCachedOutbox(nextOutbox);
    set({ outbox: nextOutbox });
  },

  addBranch: async ({ name, emoji, color, scope }) => {
    const current = get().manifest || createDefaultManifest();
    const now = new Date().toISOString();
    const newBranch: Branch = {
      id: crypto.randomUUID(),
      name: name.trim(),
      emoji: (emoji || '').trim(),
      color: color.trim(),
      scope: scope || 'resumes',
      order: current.tracks.length,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      tracks: [...current.tracks, newBranch],
    };

    const op: OutboxOp = { type: 'UPSERT_TRACK', track: newBranch, id: newBranch.id };
    const nextOutbox = [...get().outbox, op];

    // Synchronously commit to Zustand store so concurrent callers see the updated manifest
    set({ manifest: nextManifest, outbox: nextOutbox });

    // Persist to offline IndexedDB
    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
    return newBranch;
  },
  addTrack: async (track) => get().addBranch(track),

  updateBranch: async (id, updates) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    let updatedBranch: Branch | null = null;
    const tracks = current.tracks.map((t) => {
      if (t.id === id) {
        updatedBranch = {
          ...t,
          ...updates,
          name: updates.name ? updates.name.trim() : t.name,
          updatedAt: now,
        };
        return updatedBranch;
      }
      return t;
    });

    if (!updatedBranch) return;

    const nextManifest: Manifest = { ...current, updatedAt: now, tracks };
    const op: OutboxOp = { type: 'UPSERT_TRACK', track: updatedBranch, id };
    const nextOutbox = [...get().outbox, op];

    // Synchronous state commit first
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },
  updateTrack: async (id, updates) => get().updateBranch(id, updates),

  reorderBranches: async (orderedIds) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    const orderMap = new Map<string, number>();
    orderedIds.forEach((id, idx) => orderMap.set(id, idx));

    const updatedTracks = current.tracks.map((t) => {
      if (orderMap.has(t.id)) {
        return { ...t, order: orderMap.get(t.id)!, updatedAt: now };
      }
      return t;
    });

    const nextManifest: Manifest = { ...current, updatedAt: now, tracks: updatedTracks };
    const newOps: OutboxOp[] = updatedTracks.map((track) => ({
      type: 'UPSERT_TRACK',
      track,
      id: track.id,
    }));
    const nextOutbox = [...get().outbox, ...newOps];

    // Synchronous state commit first
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },
  reorderTracks: async (orderedIds) => get().reorderBranches(orderedIds),

  archiveBranch: async (id, archived) => {
    return get().updateBranch(id, { archived });
  },
  archiveTrack: async (id, archived) => get().archiveBranch(id, archived),

  deleteBranch: async (id, options) => {
    const current = get().manifest;
    if (!current) return { success: false, error: 'Vault manifest not loaded' };

    const branchToDelete = current.tracks.find((t) => t.id === id && !t.deletedAt);
    if (!branchToDelete) {
      return { success: false, error: 'Branch does not exist.' };
    }

    const targetScope: BranchScope = branchToDelete.scope || 'resumes';
    const remainingInScope = current.tracks.filter(
      (t) =>
        t.id !== id &&
        !t.archived &&
        !t.deletedAt &&
        (t.scope || 'resumes') === targetScope
    );

    // Resumes require at least one active branch for upload & HEAD tracking; Experience & Projects may start or return to 0 branches
    if (targetScope === 'resumes' && remainingInScope.length === 0) {
      return { success: false, error: 'Cannot delete the only remaining branch.' };
    }

    const fallbackBranch =
      targetScope === 'resumes'
        ? remainingInScope.find((b) => b.name === 'main') || remainingInScope[0]
        : null;
    const fallbackBranchId = fallbackBranch ? fallbackBranch.id : '';

    const now = new Date().toISOString();
    const deleteResumes = options?.deleteResumes ?? false;

    let nextVersions = current.versions;
    const additionalOps: OutboxOp[] = [];

    if (targetScope === 'resumes') {
      if (deleteResumes) {
        nextVersions = current.versions.map((v) => {
          if (v.trackId === id && !v.deletedAt) {
            additionalOps.push({ type: 'SOFT_DELETE_VERSION', versionId: v.id, deletedAt: now });
            return { ...v, deletedAt: now, updatedAt: now };
          }
          return v;
        });
      } else {
        nextVersions = current.versions.map((v) => {
          if (v.trackId === id) {
            const updated = { ...v, trackId: fallbackBranchId, updatedAt: now };
            additionalOps.push({ type: 'UPSERT_VERSION', version: updated, id: v.id });
            return updated;
          }
          return v;
        });
      }
    }

    // Mark branch with deletedAt tombstone so sync preserves deletion across devices
    let deletedTrack: Branch | null = null;
    const updatedTracks = current.tracks.map((t) => {
      if (t.id === id) {
        deletedTrack = { ...t, deletedAt: now, updatedAt: now };
        return deletedTrack;
      }
      return t;
    });

    if (deletedTrack) {
      additionalOps.push({ type: 'UPSERT_TRACK', track: deletedTrack, id });
    }

    // Reassign or strip deleted branch ID from experience entries without dropping career history
    const nextExperiences = (current.experiences || []).map((exp) => {
      if (!exp.deletedAt && exp.trackIds?.includes(id)) {
        const remainingTrackIds = exp.trackIds.filter((tid) => tid !== id);
        const reassignedTrackIds =
          remainingTrackIds.length > 0
            ? remainingTrackIds
            : fallbackBranchId
            ? [fallbackBranchId]
            : [];
        const updatedExp: Experience = {
          ...exp,
          trackIds: reassignedTrackIds,
          updatedAt: now,
        };
        additionalOps.push({ type: 'UPSERT_EXPERIENCE', experience: updatedExp, id: updatedExp.id });
        return updatedExp;
      }
      return exp;
    });

    // Reassign or strip deleted branch ID from supporting documents
    const nextDocuments = (current.documents || []).map((doc) => {
      if (!doc.deletedAt && doc.trackIds?.includes(id)) {
        const remainingTrackIds = doc.trackIds.filter((tid) => tid !== id);
        const reassignedTrackIds =
          remainingTrackIds.length > 0
            ? remainingTrackIds
            : fallbackBranchId
            ? [fallbackBranchId]
            : [];
        const updatedDoc: VaultDocument = {
          ...doc,
          trackIds: reassignedTrackIds,
          updatedAt: now,
        };
        additionalOps.push({ type: 'UPSERT_DOCUMENT', document: updatedDoc, id: updatedDoc.id });
        return updatedDoc;
      }
      return doc;
    });

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      tracks: updatedTracks,
      versions: nextVersions,
      experiences: nextExperiences,
      documents: nextDocuments,
    };

    const nextOutbox = [...get().outbox, ...additionalOps];
    const nextActiveId =
      targetScope === 'resumes' && get().activeBranchId === id
        ? fallbackBranchId || null
        : get().activeBranchId;

    // Synchronous state commit first
    set({
      manifest: nextManifest,
      outbox: nextOutbox,
      activeBranchId: nextActiveId,
    });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
    return { success: true };
  },
  deleteTrack: async (id, options) => get().deleteBranch(id, options),

  addVersion: async (versionData) => {
    const current = get().manifest || createDefaultManifest();
    const now = new Date().toISOString();
    const newVersion: Version = {
      id: crypto.randomUUID(),
      ...versionData,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      versions: [newVersion, ...current.versions],
    };

    const ops: OutboxOp[] = [
      { type: 'UPLOAD_BLOB', path: newVersion.filePath, key: newVersion.filePath },
    ];
    if (newVersion.thumbPath) {
      ops.push({ type: 'UPLOAD_BLOB', path: newVersion.thumbPath, key: newVersion.thumbPath });
    }
    ops.push({ type: 'UPSERT_VERSION', version: newVersion, id: newVersion.id });

    const nextOutbox = [...get().outbox, ...ops];

    // Synchronously commit to Zustand store so concurrent callers see the updated manifest
    set({ manifest: nextManifest, outbox: nextOutbox });

    // Persist to offline IndexedDB
    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
    return newVersion;
  },

  updateVersion: async (id, updates) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    let updatedVersion: Version | null = null;
    const versions = current.versions.map((v) => {
      if (v.id === id) {
        updatedVersion = { ...v, ...updates, updatedAt: now };
        return updatedVersion;
      }
      return v;
    });

    if (!updatedVersion) return;

    const nextManifest: Manifest = { ...current, updatedAt: now, versions };
    const op: OutboxOp = { type: 'UPSERT_VERSION', version: updatedVersion, id };
    const nextOutbox = [...get().outbox, op];

    // Synchronous state commit first
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  replaceVersion: async (id, replacement) => {
    const current = get().manifest;
    if (!current) throw new Error('Manifest not loaded');
    const existing = current.versions.find((v) => v.id === id);
    if (!existing) throw new Error(`Version with ID "${id}" not found`);

    const now = new Date().toISOString();
    const oldFilePath = existing.filePath;
    const oldThumbPath = existing.thumbPath;

    const updatedVersion: Version = {
      ...existing,
      label: replacement.label.trim(),
      fileName: replacement.fileName,
      mime: replacement.mime,
      sizeBytes: replacement.sizeBytes,
      sha256: replacement.sha256,
      filePath: replacement.filePath,
      thumbPath: replacement.thumbPath,
      note: replacement.note !== undefined ? replacement.note : existing.note,
      tags: replacement.tags !== undefined ? replacement.tags : existing.tags,
      versionDate: replacement.versionDate || existing.versionDate,
      updatedAt: now,
    };

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      versions: current.versions.map((v) => (v.id === id ? updatedVersion : v)),
    };

    // Filter out any unsynced UPLOAD_BLOB for old paths if still pending in outbox
    const cleanedOutbox = get().outbox.filter(
      (op) =>
        !(
          op.type === 'UPLOAD_BLOB' &&
          (op.path === oldFilePath || (oldThumbPath && op.path === oldThumbPath))
        )
    );

    const ops: OutboxOp[] = [
      { type: 'UPLOAD_BLOB', path: updatedVersion.filePath, key: updatedVersion.filePath },
    ];
    if (updatedVersion.thumbPath) {
      ops.push({ type: 'UPLOAD_BLOB', path: updatedVersion.thumbPath, key: updatedVersion.thumbPath });
    }
    if (oldFilePath && oldFilePath !== updatedVersion.filePath) {
      ops.push({ type: 'DELETE_BLOB', path: oldFilePath });
    }
    if (oldThumbPath && oldThumbPath !== updatedVersion.thumbPath) {
      ops.push({ type: 'DELETE_BLOB', path: oldThumbPath });
    }
    ops.push({ type: 'UPSERT_VERSION', version: updatedVersion, id: updatedVersion.id });

    const nextOutbox = [...cleanedOutbox, ...ops];

    // Synchronously update Zustand state
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    // Clean up local cache for old blobs if path changed
    if (oldFilePath && oldFilePath !== updatedVersion.filePath) {
      deleteCachedBlob(oldFilePath).catch(() => {});
    }
    if (oldThumbPath && oldThumbPath !== updatedVersion.thumbPath) {
      deleteCachedBlob(oldThumbPath).catch(() => {});
    }

    requestDebouncedSync();
    return updatedVersion;
  },

  moveVersion: async (id, newBranchId) => {
    return get().updateVersion(id, { trackId: newBranchId });
  },

  softDeleteVersion: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    const versions = current.versions.map((v) => {
      if (v.id === id) {
        return { ...v, deletedAt: now, updatedAt: now };
      }
      return v;
    });

    const nextManifest: Manifest = { ...current, updatedAt: now, versions };
    const op: OutboxOp = { type: 'SOFT_DELETE_VERSION', versionId: id, deletedAt: now };
    const nextOutbox = [...get().outbox, op];

    // Synchronous state commit first
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  restoreVersion: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    // Verify track still exists and is not deleted
    const activeTracks = current.tracks.filter((t) => !t.deletedAt);
    const fallbackTrackId =
      activeTracks.find((t) => t.name === 'main')?.id || activeTracks[0]?.id || '';

    const versions = current.versions.map((v) => {
      if (v.id === id) {
        const branchExists = activeTracks.some((t) => t.id === v.trackId);
        const resolvedTrackId = branchExists ? v.trackId : fallbackTrackId;
        return { ...v, trackId: resolvedTrackId, deletedAt: null, updatedAt: now };
      }
      return v;
    });

    const nextPurged = (current.purgedVersionIds || []).filter((pId) => pId !== id);

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      versions,
      purgedVersionIds: nextPurged,
    };

    const op: OutboxOp = { type: 'RESTORE_VERSION', versionId: id, updatedAt: now };
    const nextOutbox = [...get().outbox, op];

    // Synchronous state commit first
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  purgeVersion: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const version = current.versions.find((v) => v.id === id);
    if (!version) return;

    const now = new Date().toISOString();
    const versions = current.versions.filter((v) => v.id !== id);
    const existingPurged = current.purgedVersionIds || [];
    const nextPurged = Array.from(new Set([...existingPurged, id]));

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      versions,
      purgedVersionIds: nextPurged,
    };

    const ops: OutboxOp[] = [
      { type: 'PURGE_VERSION', versionId: id },
      { type: 'DELETE_BLOB', path: version.filePath },
    ];
    if (version.thumbPath) {
      ops.push({ type: 'DELETE_BLOB', path: version.thumbPath });
    }

    const nextOutbox = [...get().outbox, ...ops];

    // Synchronous state commit first
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  emptyAllTrash: async () => {
    const current = get().manifest;
    if (!current) return;

    const trashVersions = current.versions.filter((v) => v.deletedAt !== null);
    const trashExperiences = (current.experiences || []).filter((e) => e.deletedAt !== null);
    const trashDocuments = (current.documents || []).filter((d) => d.deletedAt !== null);
    if (trashVersions.length === 0 && trashExperiences.length === 0 && trashDocuments.length === 0) {
      return;
    }

    const now = new Date().toISOString();
    const trashVersionIds = new Set(trashVersions.map((v) => v.id));
    const versions = current.versions.filter((v) => !trashVersionIds.has(v.id));

    const existingPurgedVersions = current.purgedVersionIds || [];
    const nextPurgedVersions = Array.from(new Set([...existingPurgedVersions, ...trashVersionIds]));

    const trashExpIds = new Set(trashExperiences.map((e) => e.id));
    const experiences = (current.experiences || []).filter((e) => !trashExpIds.has(e.id));
    const existingPurgedExps = current.purgedExperienceIds || [];
    const nextPurgedExps = Array.from(new Set([...existingPurgedExps, ...trashExpIds]));

    const trashDocIds = new Set(trashDocuments.map((d) => d.id));
    const trashDocPaths = new Set(trashDocuments.map((d) => d.filePath));
    // Unlink any surviving documents attached to purged experiences
    const documents = (current.documents || [])
      .filter((d) => !trashDocIds.has(d.id))
      .map((d) =>
        d.experienceId && trashExpIds.has(d.experienceId)
          ? { ...d, experienceId: null, updatedAt: now }
          : d
      );
    const existingPurgedDocs = current.purgedDocumentIds || [];
    const nextPurgedDocs = Array.from(new Set([...existingPurgedDocs, ...trashDocIds]));

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      versions,
      purgedVersionIds: nextPurgedVersions,
      experiences,
      purgedExperienceIds: nextPurgedExps,
      documents,
      purgedDocumentIds: nextPurgedDocs,
    };

    const ops: OutboxOp[] = [];
    for (const v of trashVersions) {
      ops.push({ type: 'PURGE_VERSION', versionId: v.id });
      ops.push({ type: 'DELETE_BLOB', path: v.filePath });
      if (v.thumbPath) {
        ops.push({ type: 'DELETE_BLOB', path: v.thumbPath });
      }
    }
    for (const exp of trashExperiences) {
      ops.push({ type: 'PURGE_EXPERIENCE', experienceId: exp.id });
    }
    for (const doc of trashDocuments) {
      ops.push({ type: 'PURGE_DOCUMENT', documentId: doc.id });
      ops.push({ type: 'DELETE_BLOB', path: doc.filePath });
      deleteCachedBlob(doc.filePath).catch(() => {});
    }

    // Strip un-synced UPLOAD_BLOB ops for purged documents so they are never uploaded after purge
    const filteredOutbox = get().outbox.filter(
      (op) => !(op.type === 'UPLOAD_BLOB' && trashDocPaths.has(op.path))
    );
    const nextOutbox = [...filteredOutbox, ...ops];

    // Synchronous state commit first
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  addApplication: async (appData) => {
    const current = get().manifest || createDefaultManifest();
    const now = new Date().toISOString();
    const newApp: Application = {
      id: crypto.randomUUID(),
      ...appData,
      createdAt: now,
      updatedAt: now,
    };

    const nextApplications = [newApp, ...(current.applications || [])];
    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      applications: nextApplications,
    };

    // Synchronous state commit first
    set({ manifest: nextManifest });

    await setCachedManifest(nextManifest);
    requestDebouncedSync();
    return newApp;
  },

  updateApplication: async (id, updates) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    let found = false;
    const nextApplications = (current.applications || []).map((app) => {
      if (app.id === id) {
        found = true;
        return { ...app, ...updates, updatedAt: now };
      }
      return app;
    });

    if (!found) return;

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      applications: nextApplications,
    };

    set({ manifest: nextManifest });
    await setCachedManifest(nextManifest);
    requestDebouncedSync();
  },

  deleteApplication: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    const nextApplications = (current.applications || []).filter((app) => app.id !== id);
    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      applications: nextApplications,
    };

    set({ manifest: nextManifest });
    await setCachedManifest(nextManifest);
    requestDebouncedSync();
  },

  addExperience: async (expData) => {
    const current = get().manifest || createDefaultManifest();
    const now = new Date().toISOString();
    const newExperience: Experience = {
      id: crypto.randomUUID(),
      ...expData,
      trackIds: Array.isArray(expData.trackIds) ? Array.from(new Set(expData.trackIds)) : [],
      title: expData.title.trim(),
      organization: expData.organization.trim(),
      location: expData.location?.trim() || undefined,
      summary: expData.summary.trim(),
      skills: (expData.skills || []).map((s) => s.trim()).filter(Boolean),
      links: (expData.links || []).filter((l) => l.url.trim()),
      subProjects: (expData.subProjects || []).filter((p) => p.name.trim()),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    const nextExperiences = [newExperience, ...(current.experiences || [])];
    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      experiences: nextExperiences,
    };

    const op: OutboxOp = { type: 'UPSERT_EXPERIENCE', experience: newExperience, id: newExperience.id };
    const nextOutbox = [...get().outbox, op];

    // Synchronously commit state before awaiting cache persistence
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
    return newExperience;
  },

  updateExperience: async (id, updates) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    let updatedExp: Experience | null = null;
    const nextExperiences = (current.experiences || []).map((exp) => {
      if (exp.id === id) {
        updatedExp = {
          ...exp,
          ...updates,
          title: updates.title !== undefined ? updates.title.trim() : exp.title,
          organization:
            updates.organization !== undefined ? updates.organization.trim() : exp.organization,
          location:
            updates.location !== undefined ? updates.location?.trim() || undefined : exp.location,
          summary: updates.summary !== undefined ? updates.summary.trim() : exp.summary,
          trackIds:
            updates.trackIds !== undefined
              ? Array.from(new Set(updates.trackIds))
              : exp.trackIds,
          skills:
            updates.skills !== undefined
              ? updates.skills.map((s) => s.trim()).filter(Boolean)
              : exp.skills,
          links:
            updates.links !== undefined
              ? updates.links.filter((l) => l.url.trim())
              : exp.links,
          subProjects:
            updates.subProjects !== undefined
              ? updates.subProjects.filter((p) => p.name.trim())
              : exp.subProjects,
          updatedAt: now,
        };
        return updatedExp;
      }
      return exp;
    });

    if (!updatedExp) return;

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      experiences: nextExperiences,
    };

    const op: OutboxOp = { type: 'UPSERT_EXPERIENCE', experience: updatedExp, id };
    const nextOutbox = [...get().outbox, op];

    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  softDeleteExperience: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    let deletedExp: Experience | null = null;
    const nextExperiences = (current.experiences || []).map((exp) => {
      if (exp.id === id) {
        deletedExp = { ...exp, deletedAt: now, updatedAt: now };
        return deletedExp;
      }
      return exp;
    });

    if (!deletedExp) return;

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      experiences: nextExperiences,
    };

    const op: OutboxOp = { type: 'UPSERT_EXPERIENCE', experience: deletedExp, id };
    const nextOutbox = [...get().outbox, op];

    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  restoreExperience: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    const activeTrackIds = new Set(
      current.tracks.filter((t) => !t.deletedAt).map((t) => t.id)
    );
    const fallbackTrackId =
      current.tracks.find((t) => !t.deletedAt && t.name === 'main')?.id ||
      current.tracks.find((t) => !t.deletedAt)?.id ||
      '';

    let restoredExp: Experience | null = null;
    const nextExperiences = (current.experiences || []).map((exp) => {
      if (exp.id === id) {
        const hadTracks = (exp.trackIds || []).length > 0;
        const validTrackIds = (exp.trackIds || []).filter((tid) => activeTrackIds.has(tid));
        const resolvedTrackIds = !hadTracks
          ? []
          : validTrackIds.length > 0
          ? validTrackIds
          : fallbackTrackId
          ? [fallbackTrackId]
          : [];
        restoredExp = {
          ...exp,
          trackIds: resolvedTrackIds,
          deletedAt: null,
          updatedAt: now,
        };
        return restoredExp;
      }
      return exp;
    });

    if (!restoredExp) return;

    const nextPurged = (current.purgedExperienceIds || []).filter((pid) => pid !== id);
    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      experiences: nextExperiences,
      purgedExperienceIds: nextPurged,
    };

    const op: OutboxOp = { type: 'UPSERT_EXPERIENCE', experience: restoredExp, id };
    const nextOutbox = [...get().outbox, op];

    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  purgeExperience: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const expExists = (current.experiences || []).some((e) => e.id === id);
    if (!expExists) return;

    const now = new Date().toISOString();
    const nextExperiences = (current.experiences || []).filter((e) => e.id !== id);
    const existingPurged = current.purgedExperienceIds || [];
    const nextPurged = Array.from(new Set([...existingPurged, id]));

    // Preserve attached Offer Letters / LORs independently by unlinking experienceId
    const unlinkedDocOps: OutboxOp[] = [];
    const nextDocuments = (current.documents || []).map((doc) => {
      if (doc.experienceId === id) {
        const updatedDoc: VaultDocument = { ...doc, experienceId: null, updatedAt: now };
        unlinkedDocOps.push({ type: 'UPSERT_DOCUMENT', document: updatedDoc, id: updatedDoc.id });
        return updatedDoc;
      }
      return doc;
    });

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      experiences: nextExperiences,
      purgedExperienceIds: nextPurged,
      documents: nextDocuments,
    };

    const op: OutboxOp = { type: 'PURGE_EXPERIENCE', experienceId: id };
    const nextOutbox = [...get().outbox, op, ...unlinkedDocOps];

    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  addDocument: async (docData) => {
    const current = get().manifest || createDefaultManifest();
    const now = new Date().toISOString();
    const newDoc: VaultDocument = {
      id: crypto.randomUUID(),
      ...docData,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const nextDocuments = [newDoc, ...(current.documents || [])];
    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      documents: nextDocuments,
    };

    // Upload blob BEFORE updating manifest metadata so sync two-phase commit stays safe
    const ops: OutboxOp[] = [
      { type: 'UPLOAD_BLOB', path: newDoc.filePath, key: newDoc.filePath },
      { type: 'UPSERT_DOCUMENT', document: newDoc, id: newDoc.id },
    ];
    const nextOutbox = [...get().outbox, ...ops];

    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
    return newDoc;
  },

  updateDocument: async (id, updates) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    let updatedDoc: VaultDocument | null = null;
    const nextDocuments = (current.documents || []).map((doc) => {
      if (doc.id === id) {
        updatedDoc = { ...doc, ...updates, updatedAt: now };
        return updatedDoc;
      }
      return doc;
    });

    if (!updatedDoc) return;

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      documents: nextDocuments,
    };

    const op: OutboxOp = { type: 'UPSERT_DOCUMENT', document: updatedDoc, id };
    const nextOutbox = [...get().outbox, op];

    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  replaceDocument: async (id, replacement) => {
    const current = get().manifest;
    if (!current) throw new Error('Manifest not loaded');
    const existing = (current.documents || []).find((d) => d.id === id);
    if (!existing) throw new Error(`Document with ID "${id}" not found`);

    const now = new Date().toISOString();
    const oldFilePath = existing.filePath;

    const updatedDoc: VaultDocument = {
      ...existing,
      title:
        replacement.title !== undefined
          ? replacement.title.trim() || existing.title
          : existing.title,
      kind: replacement.kind !== undefined ? replacement.kind : existing.kind,
      issuer: replacement.issuer !== undefined ? replacement.issuer : existing.issuer,
      issueDate:
        replacement.issueDate !== undefined ? replacement.issueDate : existing.issueDate,
      notes: replacement.notes !== undefined ? replacement.notes : existing.notes,
      experienceId:
        replacement.experienceId !== undefined
          ? replacement.experienceId
          : existing.experienceId,
      trackIds: replacement.trackIds !== undefined ? replacement.trackIds : existing.trackIds,
      fileName: replacement.fileName,
      mime: replacement.mime,
      sizeBytes: replacement.sizeBytes,
      sha256: replacement.sha256,
      filePath: replacement.filePath,
      updatedAt: now,
    };

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      documents: (current.documents || []).map((d) => (d.id === id ? updatedDoc : d)),
    };

    // Strip any unsynced UPLOAD_BLOB for the superseded path so sync never pushes stale bytes
    const cleanedOutbox = get().outbox.filter(
      (op) => !(op.type === 'UPLOAD_BLOB' && op.path === oldFilePath)
    );

    const ops: OutboxOp[] = [
      { type: 'UPLOAD_BLOB', path: updatedDoc.filePath, key: updatedDoc.filePath },
    ];
    if (oldFilePath && oldFilePath !== updatedDoc.filePath) {
      ops.push({ type: 'DELETE_BLOB', path: oldFilePath });
    }
    ops.push({ type: 'UPSERT_DOCUMENT', document: updatedDoc, id: updatedDoc.id });

    const nextOutbox = [...cleanedOutbox, ...ops];

    // Synchronous Zustand commit first
    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    if (oldFilePath && oldFilePath !== updatedDoc.filePath) {
      deleteCachedBlob(oldFilePath).catch(() => {});
    }

    requestDebouncedSync();
    return updatedDoc;
  },

  softDeleteDocument: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    let updatedDoc: VaultDocument | null = null;
    const nextDocuments = (current.documents || []).map((doc) => {
      if (doc.id === id) {
        updatedDoc = { ...doc, deletedAt: now, updatedAt: now };
        return updatedDoc;
      }
      return doc;
    });

    if (!updatedDoc) return;

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      documents: nextDocuments,
    };

    const op: OutboxOp = { type: 'UPSERT_DOCUMENT', document: updatedDoc, id };
    const nextOutbox = [...get().outbox, op];

    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  restoreDocument: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const now = new Date().toISOString();

    let updatedDoc: VaultDocument | null = null;
    const nextDocuments = (current.documents || []).map((doc) => {
      if (doc.id === id) {
        updatedDoc = { ...doc, deletedAt: null, updatedAt: now };
        return updatedDoc;
      }
      return doc;
    });

    if (!updatedDoc) return;

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      documents: nextDocuments,
    };

    const op: OutboxOp = { type: 'UPSERT_DOCUMENT', document: updatedDoc, id };
    const nextOutbox = [...get().outbox, op];

    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  purgeDocument: async (id) => {
    const current = get().manifest;
    if (!current) return;
    const targetDoc = (current.documents || []).find((d) => d.id === id);
    if (!targetDoc) return;

    const now = new Date().toISOString();
    const nextDocuments = (current.documents || []).filter((d) => d.id !== id);
    const existingPurged = current.purgedDocumentIds || [];
    const nextPurged = Array.from(new Set([...existingPurged, id]));

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      documents: nextDocuments,
      purgedDocumentIds: nextPurged,
    };

    // Cancel any queued local upload for this blob so it is never pushed after purge
    const filteredOutbox = get().outbox.filter(
      (op) => !(op.type === 'UPLOAD_BLOB' && op.path === targetDoc.filePath)
    );
    const nextOutbox: OutboxOp[] = [
      ...filteredOutbox,
      { type: 'PURGE_DOCUMENT', documentId: id },
      { type: 'DELETE_BLOB', path: targetDoc.filePath },
    ];

    deleteCachedBlob(targetDoc.filePath).catch(() => {});

    set({ manifest: nextManifest, outbox: nextOutbox });

    await Promise.all([
      setCachedManifest(nextManifest),
      setCachedOutbox(nextOutbox),
    ]);

    requestDebouncedSync();
  },

  updateProfileLinks: async (links) => {
    const current = get().manifest || createDefaultManifest();
    const now = new Date().toISOString();

    const nextLinks: ProfileLinks = {
      ...(current.links || {}),
      ...links,
    };

    const nextManifest: Manifest = {
      ...current,
      updatedAt: now,
      links: nextLinks,
    };

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('stor.links', JSON.stringify(nextLinks));
      } catch {}
    }

    set({ manifest: nextManifest });
    await setCachedManifest(nextManifest);
    requestDebouncedSync();
  },
}));

// Selectors
export function selectOrderedTracks(
  manifest: Manifest | null,
  includeArchived = false,
  scope: BranchScope | 'all' = 'resumes'
): Branch[] {
  if (!manifest) return [];
  const tracks = manifest.tracks.filter((t) => {
    if (t.deletedAt) return false;
    if (!includeArchived && t.archived) return false;
    if (scope !== 'all' && (t.scope || 'resumes') !== scope) return false;
    return true;
  });
  return tracks.sort((a, b) => a.order - b.order);
}

export const selectBranches = selectOrderedTracks;
export const selectOrderedBranches = selectOrderedTracks;

export function selectAllBranches(
  manifest: Manifest | null,
  includeArchived = false
): Branch[] {
  return selectOrderedTracks(manifest, includeArchived, 'all');
}

export function selectVersionsByTrack(manifest: Manifest | null, branchId: string): Version[] {
  if (!manifest) return [];
  const purgedSet = new Set(manifest.purgedVersionIds || []);
  const versions = manifest.versions.filter(
    (v) => !v.deletedAt && v.trackId === branchId && !purgedSet.has(v.id)
  );
  return versions.sort(compareVersionsDesc);
}

export const selectBranchVersions = selectVersionsByTrack;
export const selectVersionsByBranch = selectVersionsByTrack;

export function selectLatestByTrack(manifest: Manifest | null, branchId: string): Version | null {
  if (!manifest) return null;
  return latest(manifest.versions, branchId);
}

export const selectLatestByBranch = selectLatestByTrack;

export function selectTrashVersions(manifest: Manifest | null): Version[] {
  if (!manifest) return [];
  const purgedSet = new Set(manifest.purgedVersionIds || []);
  const trash = manifest.versions.filter(
    (v) => v.deletedAt !== null && !purgedSet.has(v.id)
  );
  return trash.sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
}

export function selectSearchResults(
  manifest: Manifest | null,
  query: string
): { version: Version; track: Branch | undefined }[] {
  if (!manifest || !query.trim()) return [];
  const q = query.toLowerCase().trim();
  const trackMap = new Map(manifest.tracks.map((t) => [t.id, t]));

  return manifest.versions
    .filter((v) => !v.deletedAt)
    .filter((v) => {
      const track = trackMap.get(v.trackId);
      const trackNameMatch = track ? track.name.toLowerCase().includes(q) : false;
      const labelMatch = v.label.toLowerCase().includes(q);
      const noteMatch = v.note ? v.note.toLowerCase().includes(q) : false;
      const fileNameMatch = v.fileName.toLowerCase().includes(q);
      return labelMatch || noteMatch || trackNameMatch || fileNameMatch;
    })
    .sort(compareVersionsDesc)
    .map((version) => ({
      version,
      track: trackMap.get(version.trackId),
    }));
}

export interface BranchTreeLane {
  branch: Branch;
  versions: Version[];
  latestVersion: Version | null;
  totalVersions: number;
}

export function selectBranchTreeData(manifest: Manifest | null): BranchTreeLane[] {
  if (!manifest) return [];
  const ordered = selectOrderedBranches(manifest);
  return ordered.map((branch) => {
    const versions = selectVersionsByBranch(manifest, branch.id);
    const latestVersion = versions[0] || null;
    return {
      branch,
      versions,
      latestVersion,
      totalVersions: versions.length,
    };
  });
}

export function selectApplicationsByVersion(
  manifest: Manifest | null,
  versionId: string
): Application[] {
  if (!manifest || !manifest.applications) return [];
  return manifest.applications
    .filter((a) => a.versionId === versionId)
    .sort((a, b) => (b.appliedDate || '').localeCompare(a.appliedDate || ''));
}

export function selectAllApplications(manifest: Manifest | null): Application[] {
  if (!manifest || !manifest.applications) return [];
  return manifest.applications
    .slice()
    .sort((a, b) => (b.appliedDate || '').localeCompare(a.appliedDate || ''));
}

export function selectProfileLinks(manifest: Manifest | null): ProfileLinks {
  if (manifest?.links) return manifest.links;
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('stor.links');
      if (stored) return JSON.parse(stored);
    } catch {}
  }
  return {
    linkedin: '',
    github: '',
    portfolio: '',
    twitter: '',
    custom: [],
  };
}

export function selectExperiences(
  manifest: Manifest | null,
  options?: {
    branchId?: string | null;
    includeShared?: boolean;
    includeDeleted?: boolean;
  }
): Experience[] {
  if (!manifest || !manifest.experiences) return [];
  const purgedSet = new Set(manifest.purgedExperienceIds || []);
  const branchId = options?.branchId ?? null;
  const includeShared = options?.includeShared ?? true;
  const includeDeleted = options?.includeDeleted ?? false;

  return manifest.experiences
    .filter((exp) => {
      if (!exp || !exp.id) return false;
      if (purgedSet.has(exp.id)) return false;
      if (!includeDeleted && exp.deletedAt) return false;
      if (branchId) {
        const isShared = !exp.trackIds || exp.trackIds.length === 0;
        if (isShared) return includeShared;
        return exp.trackIds.includes(branchId);
      }
      return true;
    })
    .slice()
    .sort(compareExperiencesDesc);
}

export function selectTrashExperiences(manifest: Manifest | null): Experience[] {
  if (!manifest || !manifest.experiences) return [];
  const purgedSet = new Set(manifest.purgedExperienceIds || []);
  return manifest.experiences
    .filter((exp) => exp && !purgedSet.has(exp.id) && exp.deletedAt !== null)
    .slice()
    .sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
}

export function selectDocuments(
  manifest: Manifest | null,
  options?: {
    branchId?: string | null;
    experienceId?: string;
    includeShared?: boolean;
    includeDeleted?: boolean;
    category?: 'career' | 'legal' | 'all';
  }
): VaultDocument[] {
  if (!manifest || !manifest.documents) return [];
  const purgedSet = new Set(manifest.purgedDocumentIds || []);
  const branchId = options?.branchId ?? null;
  const experienceId = options?.experienceId;
  const includeShared = options?.includeShared ?? true;
  const includeDeleted = options?.includeDeleted ?? false;
  const category = options?.category ?? 'all';

  return manifest.documents
    .filter((doc) => {
      if (!doc || !doc.id) return false;
      if (purgedSet.has(doc.id)) return false;
      if (!includeDeleted && doc.deletedAt) return false;
      if (category === 'career' && isLegalDocumentKind(doc.kind)) return false;
      if (category === 'legal' && !isLegalDocumentKind(doc.kind)) return false;
      if (experienceId !== undefined && doc.experienceId !== experienceId) return false;
      if (branchId) {
        const isShared = !doc.trackIds || doc.trackIds.length === 0;
        if (isShared) return includeShared;
        return doc.trackIds.includes(branchId);
      }
      return true;
    })
    .slice()
    .sort((a, b) => {
      const dateCompare = (b.issueDate || '').localeCompare(a.issueDate || '');
      if (dateCompare !== 0) return dateCompare;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
}

export function selectTrashDocuments(manifest: Manifest | null): VaultDocument[] {
  if (!manifest || !manifest.documents) return [];
  const purgedSet = new Set(manifest.purgedDocumentIds || []);
  return manifest.documents
    .filter((doc) => doc && !purgedSet.has(doc.id) && doc.deletedAt !== null)
    .slice()
    .sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
}

