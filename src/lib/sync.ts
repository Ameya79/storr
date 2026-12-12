import {
  Manifest,
  OutboxOp,
  Track,
  Version,
  Application,
  Experience,
  VaultDocument,
  ProfileLinks,
} from '@/types';
import {
  getManifest,
  putFile,
  deleteFile,
  getFileMetadata,
  ConflictError,
  AuthError,
  OfflineError,
} from '@/lib/github';
import {
  getCachedBlob,
  deleteCachedBlob,
  setCachedManifest,
  setCachedManifestSha,
  setCachedOutbox,
  setLastSyncAt,
} from '@/lib/cache';
import { useVault, createDefaultManifest, registerSyncTrigger } from '@/store/useVault';
import { getConfig } from '@/lib/config';
import { showToast } from '@/components/Toast';

export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Checks whether two manifests differ semantically in active data,
 * ignoring harmless updatedAt jitter or formatting/order variations.
 */
export function hasSemanticManifestDiff(localOrMerged: Manifest, remote: Manifest): boolean {
  const localTracks = localOrMerged.tracks || [];
  const remoteTracks = remote.tracks || [];

  if (localTracks.length !== remoteTracks.length) return true;

  const remoteTrackMap = new Map<string, Track>();
  for (const t of remoteTracks) {
    remoteTrackMap.set(t.id, t);
  }

  for (const t of localTracks) {
    const rt = remoteTrackMap.get(t.id);
    if (!rt) return true;
    if (
      t.name !== rt.name ||
      t.color !== rt.color ||
      (t.scope || 'resumes') !== (rt.scope || 'resumes') ||
      t.order !== rt.order ||
      t.archived !== rt.archived ||
      (t.deletedAt || null) !== (rt.deletedAt || null)
    ) {
      return true;
    }
  }

  const localVersions = localOrMerged.versions || [];
  const remoteVersions = remote.versions || [];

  if (localVersions.length !== remoteVersions.length) return true;

  const remoteVersionMap = new Map<string, Version>();
  for (const v of remoteVersions) {
    remoteVersionMap.set(v.id, v);
  }

  for (const v of localVersions) {
    const rv = remoteVersionMap.get(v.id);
    if (!rv) return true;
    if (
      v.trackId !== rv.trackId ||
      v.label !== rv.label ||
      (v.note || '') !== (rv.note || '') ||
      v.versionDate !== rv.versionDate ||
      v.fileName !== rv.fileName ||
      v.mime !== rv.mime ||
      v.sizeBytes !== rv.sizeBytes ||
      v.sha256 !== rv.sha256 ||
      v.filePath !== rv.filePath ||
      (v.thumbPath || null) !== (rv.thumbPath || null) ||
      (v.deletedAt || null) !== (rv.deletedAt || null) ||
      (v.tags || []).slice().sort().join(',') !== (rv.tags || []).slice().sort().join(',')
    ) {
      return true;
    }
  }

  const localPurged = (localOrMerged.purgedVersionIds || []).slice().sort().join(',');
  const remotePurged = (remote.purgedVersionIds || []).slice().sort().join(',');
  if (localPurged !== remotePurged) return true;

  const localPurgedTracks = (localOrMerged.purgedTrackIds || []).slice().sort().join(',');
  const remotePurgedTracks = (remote.purgedTrackIds || []).slice().sort().join(',');
  if (localPurgedTracks !== remotePurgedTracks) return true;

  const localApps = localOrMerged.applications || [];
  const remoteApps = remote.applications || [];
  if (localApps.length !== remoteApps.length) return true;
  const remoteAppMap = new Map<string, Application>();
  for (const a of remoteApps) remoteAppMap.set(a.id, a);
  for (const a of localApps) {
    const ra = remoteAppMap.get(a.id);
    if (!ra) return true;
    if (
      a.versionId !== ra.versionId ||
      a.company !== ra.company ||
      a.role !== ra.role ||
      a.status !== ra.status ||
      a.appliedDate !== ra.appliedDate ||
      (a.jobUrl || '') !== (ra.jobUrl || '') ||
      (a.notes || '') !== (ra.notes || '')
    ) {
      return true;
    }
  }

  const localLinks = localOrMerged.links || {};
  const remoteLinks = remote.links || {};
  if (
    (localLinks.linkedin || '') !== (remoteLinks.linkedin || '') ||
    (localLinks.github || '') !== (remoteLinks.github || '') ||
    (localLinks.portfolio || '') !== (remoteLinks.portfolio || '') ||
    (localLinks.twitter || '') !== (remoteLinks.twitter || '')
  ) {
    return true;
  }
  const localCustom = JSON.stringify(localLinks.custom || []);
  const remoteCustom = JSON.stringify(remoteLinks.custom || []);
  if (localCustom !== remoteCustom) return true;

  const localPurgedExps = (localOrMerged.purgedExperienceIds || []).slice().sort().join(',');
  const remotePurgedExps = (remote.purgedExperienceIds || []).slice().sort().join(',');
  if (localPurgedExps !== remotePurgedExps) return true;

  const localExps = localOrMerged.experiences || [];
  const remoteExps = remote.experiences || [];
  if (localExps.length !== remoteExps.length) return true;
  const remoteExpMap = new Map<string, Experience>();
  for (const e of remoteExps) remoteExpMap.set(e.id, e);
  for (const e of localExps) {
    const re = remoteExpMap.get(e.id);
    if (!re) return true;
    if (
      e.kind !== re.kind ||
      e.title !== re.title ||
      e.organization !== re.organization ||
      (e.location || '') !== (re.location || '') ||
      e.startDate !== re.startDate ||
      (e.endDate || null) !== (re.endDate || null) ||
      Boolean(e.isCurrent) !== Boolean(re.isCurrent) ||
      e.summary !== re.summary ||
      (e.deletedAt || null) !== (re.deletedAt || null) ||
      (e.trackIds || []).slice().sort().join(',') !== (re.trackIds || []).slice().sort().join(',') ||
      (e.skills || []).slice().sort().join(',') !== (re.skills || []).slice().sort().join(',') ||
      JSON.stringify(e.links || []) !== JSON.stringify(re.links || []) ||
      JSON.stringify(e.subProjects || []) !== JSON.stringify(re.subProjects || [])
    ) {
      return true;
    }
  }

  const localPurgedDocs = (localOrMerged.purgedDocumentIds || []).slice().sort().join(',');
  const remotePurgedDocs = (remote.purgedDocumentIds || []).slice().sort().join(',');
  if (localPurgedDocs !== remotePurgedDocs) return true;

  const localDocs = localOrMerged.documents || [];
  const remoteDocs = remote.documents || [];
  if (localDocs.length !== remoteDocs.length) return true;
  const remoteDocMap = new Map<string, VaultDocument>();
  for (const d of remoteDocs) remoteDocMap.set(d.id, d);
  for (const d of localDocs) {
    const rd = remoteDocMap.get(d.id);
    if (!rd) return true;
    if (
      d.kind !== rd.kind ||
      d.title !== rd.title ||
      (d.issuer || '') !== (rd.issuer || '') ||
      d.fileName !== rd.fileName ||
      d.mime !== rd.mime ||
      d.sizeBytes !== rd.sizeBytes ||
      d.sha256 !== rd.sha256 ||
      d.filePath !== rd.filePath ||
      (d.issueDate || '') !== (rd.issueDate || '') ||
      (d.notes || '') !== (rd.notes || '') ||
      (d.experienceId || null) !== (rd.experienceId || null) ||
      (d.deletedAt || null) !== (rd.deletedAt || null) ||
      (d.trackIds || []).slice().sort().join(',') !== (rd.trackIds || []).slice().sort().join(',')
    ) {
      return true;
    }
  }

  return false;
}

const parseSafeTime = (dateStr?: string | null): number => {
  if (!dateStr) return 0;
  const t = new Date(dateStr).getTime();
  return isNaN(t) ? 0 : t;
};

/**
 * Three-way manifest merge function:
 * Entity with the newer updatedAt wins.
 * Tracks are deduplicated by ID and normalized branch name.
 * Soft deletes (tombstones) are preserved since deletedAt updates updatedAt.
 * Permanently purged items (allPurgedVersionIds / allPurgedTrackIds) are strictly excluded.
 */
export function mergeManifests(
  local: Manifest,
  remote: Manifest,
  pendingPurgeVersionIds: Set<string> = new Set(),
  pendingPurgeTrackIds: Set<string> = new Set(),
  pendingPurgeExperienceIds: Set<string> = new Set(),
  pendingPurgeDocumentIds: Set<string> = new Set()
): Manifest {
  // Combine all purged IDs from local, remote, and any pending outbox purge ops
  const allPurgedVersionIds = new Set([
    ...(local.purgedVersionIds || []),
    ...(remote.purgedVersionIds || []),
    ...pendingPurgeVersionIds,
  ]);

  const allPurgedTrackIds = new Set([
    ...(local.purgedTrackIds || []),
    ...(remote.purgedTrackIds || []),
    ...pendingPurgeTrackIds,
  ]);

  const allPurgedExperienceIds = new Set([
    ...(local.purgedExperienceIds || []),
    ...(remote.purgedExperienceIds || []),
    ...pendingPurgeExperienceIds,
  ]);

  const allPurgedDocumentIds = new Set([
    ...(local.purgedDocumentIds || []),
    ...(remote.purgedDocumentIds || []),
    ...pendingPurgeDocumentIds,
  ]);

  // Merge Tracks with deduplication by ID and trimmed lowercase name
  const trackMap = new Map<string, Track>();
  const nameToId = new Map<string, string>();

  const insertOrMergeTrack = (track: Track) => {
    if (!track || !track.id || !track.name) return;
    if (allPurgedTrackIds.has(track.id)) return;

    const normName = `${track.scope || 'resumes'}::${track.name.trim().toLowerCase()}`;
    const existingId = trackMap.has(track.id) ? track.id : nameToId.get(normName);

    if (!existingId) {
      trackMap.set(track.id, track);
      nameToId.set(normName, track.id);
      return;
    }

    const existing = trackMap.get(existingId)!;
    const existingTime = parseSafeTime(existing.updatedAt);
    const newTime = parseSafeTime(track.updatedAt);

    if (newTime > existingTime) {
      // Keep existingId so references stay stable, but update data
      trackMap.set(existingId, {
        ...existing,
        ...track,
        id: existingId,
      });
    } else if (newTime === existingTime) {
      // Equal timestamps: tombstone (deletedAt) wins over non-deleted
      if (track.deletedAt && !existing.deletedAt) {
        trackMap.set(existingId, {
          ...existing,
          ...track,
          id: existingId,
        });
      }
    } else if (existing.deletedAt && !track.deletedAt) {
      // Preserve existing tombstone if incoming older object lacks it
      trackMap.set(existingId, existing);
    }
  };

  for (const track of remote.tracks || []) {
    insertOrMergeTrack(track);
  }

  for (const localTrack of local.tracks || []) {
    insertOrMergeTrack(localTrack);
  }

  // Merge Versions
  const versionMap = new Map<string, Version>();

  for (const version of remote.versions || []) {
    if (!version || !version.id) continue;
    if (allPurgedVersionIds.has(version.id)) continue;
    versionMap.set(version.id, version);
  }

  for (const localVersion of local.versions || []) {
    if (!localVersion || !localVersion.id) continue;
    if (allPurgedVersionIds.has(localVersion.id)) continue;

    const existing = versionMap.get(localVersion.id);
    if (!existing) {
      versionMap.set(localVersion.id, localVersion);
    } else {
      const localTime = parseSafeTime(localVersion.updatedAt);
      const remoteTime = parseSafeTime(existing.updatedAt);
      if (localTime > remoteTime) {
        versionMap.set(localVersion.id, localVersion);
      } else if (remoteTime > localTime) {
        // Remote wins
      } else {
        // Equal timestamps: tombstone (deletedAt) wins over non-deleted
        if (localVersion.deletedAt && !existing.deletedAt) {
          versionMap.set(localVersion.id, localVersion);
        }
      }
    }
  }

  const mergedTracks = Array.from(trackMap.values()).sort((a, b) => a.order - b.order);
  const mergedVersions = Array.from(versionMap.values());

  // Merge Applications with deduplication by ID and Last-Write-Wins (updatedAt)
  const appMap = new Map<string, Application>();
  for (const app of remote.applications || []) {
    if (!app || !app.id) continue;
    if (allPurgedVersionIds.has(app.versionId)) continue;
    appMap.set(app.id, app);
  }

  for (const app of local.applications || []) {
    if (!app || !app.id) continue;
    if (allPurgedVersionIds.has(app.versionId)) continue;
    const existing = appMap.get(app.id);
    if (!existing) {
      appMap.set(app.id, app);
    } else {
      const localTime = parseSafeTime(app.updatedAt);
      const remoteTime = parseSafeTime(existing.updatedAt);
      if (localTime >= remoteTime) {
        appMap.set(app.id, app);
      }
    }
  }

  // Merge ProfileLinks
  const pickLink = (localVal?: string, remoteVal?: string) => {
    if (localVal && localVal.trim()) return localVal.trim();
    if (remoteVal && remoteVal.trim()) return remoteVal.trim();
    return '';
  };

  const mergedLinks: ProfileLinks = {
    linkedin: pickLink(local.links?.linkedin, remote.links?.linkedin),
    github: pickLink(local.links?.github, remote.links?.github),
    portfolio: pickLink(local.links?.portfolio, remote.links?.portfolio),
    twitter: pickLink(local.links?.twitter, remote.links?.twitter),
    custom: (local.links?.custom && local.links.custom.length > 0)
      ? local.links.custom
      : (remote.links?.custom || []),
  };

  const mergedApplications = Array.from(appMap.values());

  // Merge Experiences with ID deduplication and Last-Write-Wins (updatedAt)
  const expMap = new Map<string, Experience>();
  for (const exp of remote.experiences || []) {
    if (!exp || !exp.id) continue;
    if (allPurgedExperienceIds.has(exp.id)) continue;
    expMap.set(exp.id, exp);
  }

  for (const exp of local.experiences || []) {
    if (!exp || !exp.id) continue;
    if (allPurgedExperienceIds.has(exp.id)) continue;
    const existing = expMap.get(exp.id);
    if (!existing) {
      expMap.set(exp.id, exp);
    } else {
      const localTime = parseSafeTime(exp.updatedAt);
      const remoteTime = parseSafeTime(existing.updatedAt);
      if (localTime > remoteTime) {
        expMap.set(exp.id, exp);
      } else if (remoteTime === localTime) {
        if (exp.deletedAt && !existing.deletedAt) {
          expMap.set(exp.id, exp);
        }
      }
    }
  }

  const mergedExperiences = Array.from(expMap.values());

  // Merge Supporting Documents with ID deduplication and Last-Write-Wins (updatedAt)
  const docMap = new Map<string, VaultDocument>();
  for (const doc of remote.documents || []) {
    if (!doc || !doc.id) continue;
    if (allPurgedDocumentIds.has(doc.id)) continue;
    docMap.set(doc.id, doc);
  }

  for (const doc of local.documents || []) {
    if (!doc || !doc.id) continue;
    if (allPurgedDocumentIds.has(doc.id)) continue;
    const existing = docMap.get(doc.id);
    if (!existing) {
      docMap.set(doc.id, doc);
    } else {
      const localTime = parseSafeTime(doc.updatedAt);
      const remoteTime = parseSafeTime(existing.updatedAt);
      if (localTime > remoteTime) {
        docMap.set(doc.id, doc);
      } else if (remoteTime === localTime) {
        if (doc.deletedAt && !existing.deletedAt) {
          docMap.set(doc.id, doc);
        }
      }
    }
  }

  const mergedDocuments = Array.from(docMap.values());

  return {
    schema: 1,
    updatedAt: new Date().toISOString(),
    tracks: mergedTracks,
    versions: mergedVersions,
    purgedVersionIds: Array.from(allPurgedVersionIds),
    purgedTrackIds: Array.from(allPurgedTrackIds),
    purgedExperienceIds: Array.from(allPurgedExperienceIds),
    purgedDocumentIds: Array.from(allPurgedDocumentIds),
    applications: mergedApplications,
    experiences: mergedExperiences,
    documents: mergedDocuments,
    links: mergedLinks,
  };
}

/**
 * Purges versions and tracks that have been soft-deleted for more than 30 days.
 */
export function purgeExpiredTrash(manifest: Manifest): {
  manifest: Manifest;
  purgedOps: OutboxOp[];
} {
  const now = Date.now();
  const retainedVersions: Version[] = [];
  const purgedOps: OutboxOp[] = [];
  const newlyPurgedVersionIds: string[] = [];

  for (const v of manifest.versions) {
    if (v.deletedAt) {
      const deletedTime = new Date(v.deletedAt).getTime();
      if (now - deletedTime > THIRTY_DAYS_MS) {
        // Purge
        newlyPurgedVersionIds.push(v.id);
        purgedOps.push({ type: 'PURGE_VERSION', versionId: v.id });
        purgedOps.push({ type: 'DELETE_BLOB', path: v.filePath });
        if (v.thumbPath) {
          purgedOps.push({ type: 'DELETE_BLOB', path: v.thumbPath });
        }
        continue;
      }
    }
    retainedVersions.push(v);
  }

  const retainedTracks: Track[] = [];
  const newlyPurgedTrackIds: string[] = [];
  for (const t of manifest.tracks) {
    if (t.deletedAt) {
      const deletedTime = new Date(t.deletedAt).getTime();
      if (now - deletedTime > THIRTY_DAYS_MS) {
        newlyPurgedTrackIds.push(t.id);
        continue;
      }
    }
    retainedTracks.push(t);
  }

  const retainedExperiences: Experience[] = [];
  const newlyPurgedExpIds: string[] = [];
  for (const exp of manifest.experiences || []) {
    if (exp.deletedAt) {
      const deletedTime = new Date(exp.deletedAt).getTime();
      if (now - deletedTime > THIRTY_DAYS_MS) {
        newlyPurgedExpIds.push(exp.id);
        purgedOps.push({ type: 'PURGE_EXPERIENCE', experienceId: exp.id });
        continue;
      }
    }
    retainedExperiences.push(exp);
  }

  const retainedDocuments: VaultDocument[] = [];
  const newlyPurgedDocIds: string[] = [];
  for (const doc of manifest.documents || []) {
    if (doc.deletedAt) {
      const deletedTime = new Date(doc.deletedAt).getTime();
      if (now - deletedTime > THIRTY_DAYS_MS) {
        newlyPurgedDocIds.push(doc.id);
        purgedOps.push({ type: 'PURGE_DOCUMENT', documentId: doc.id });
        purgedOps.push({ type: 'DELETE_BLOB', path: doc.filePath });
        continue;
      }
    }
    retainedDocuments.push(doc);
  }

  if (
    purgedOps.length === 0 &&
    newlyPurgedTrackIds.length === 0 &&
    newlyPurgedExpIds.length === 0 &&
    newlyPurgedDocIds.length === 0
  ) {
    return { manifest, purgedOps: [] };
  }

  const nextPurgedVersions = Array.from(
    new Set([...(manifest.purgedVersionIds || []), ...newlyPurgedVersionIds])
  );
  const nextPurgedTracks = Array.from(
    new Set([...(manifest.purgedTrackIds || []), ...newlyPurgedTrackIds])
  );
  const nextPurgedExperiences = Array.from(
    new Set([...(manifest.purgedExperienceIds || []), ...newlyPurgedExpIds])
  );
  const nextPurgedDocuments = Array.from(
    new Set([...(manifest.purgedDocumentIds || []), ...newlyPurgedDocIds])
  );

  return {
    manifest: {
      ...manifest,
      updatedAt: new Date().toISOString(),
      tracks: retainedTracks,
      versions: retainedVersions,
      purgedVersionIds: nextPurgedVersions,
      purgedTrackIds: nextPurgedTracks,
      experiences: retainedExperiences,
      purgedExperienceIds: nextPurgedExperiences,
      documents: retainedDocuments,
      purgedDocumentIds: nextPurgedDocuments,
    },
    purgedOps,
  };
}

// Mutex lock
let isSyncInProgress = false;
let hasQueuedSync = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastCompletedSyncMs = 0;

export async function sync(options: { silent?: boolean } = {}): Promise<void> {
  const config = getConfig();
  if (!config) {
    useVault.getState().setSyncStatus('offline');
    return;
  }

  if (isSyncInProgress) {
    hasQueuedSync = true;
    return;
  }

  isSyncInProgress = true;
  const initialOutbox = useVault.getState().outbox;
  // Show 'syncing' immediately for user actions or dirty outbox; keep idle passive checks calm unless changes exist
  if (!options.silent || initialOutbox.length > 0) {
    useVault.getState().setSyncStatus('syncing');
  }

  try {
    let localManifest = useVault.getState().manifest;
    let localSha = useVault.getState().manifestSha;
    const currentOutbox = [...useVault.getState().outbox];

    // Check if initial run with no local manifest
    if (!localManifest) {
      localManifest = createDefaultManifest();
    }

    // 1. App-open 30-day trash purge
    const purgeResult = purgeExpiredTrash(localManifest);
    if (purgeResult.purgedOps.length > 0) {
      localManifest = purgeResult.manifest;
      currentOutbox.push(...purgeResult.purgedOps);
    }

    // Extract pending purge IDs from current outbox to protect against resurrection
    const pendingPurgeVersionIds = new Set<string>();
    const pendingPurgeTrackIds = new Set<string>();
    const pendingPurgeExperienceIds = new Set<string>();
    const pendingPurgeDocumentIds = new Set<string>();
    for (const op of currentOutbox) {
      if (op.type === 'PURGE_VERSION') {
        pendingPurgeVersionIds.add(op.versionId);
      } else if (op.type === 'PURGE_EXPERIENCE') {
        pendingPurgeExperienceIds.add(op.experienceId);
      } else if (op.type === 'PURGE_DOCUMENT') {
        pendingPurgeDocumentIds.add(op.documentId);
      }
    }

    // 2. Step 1: Pull remote manifest & merge
    let remoteRes = await getManifest();
    let mergedManifest: Manifest;
    let currentRemoteSha: string | null = null;

    if (!remoteRes) {
      // Empty remote repository, push local as initial manifest
      mergedManifest = localManifest;
    } else if (!localSha && currentOutbox.length === 0) {
      // Fresh client hydration: adopt remote repository manifest directly
      currentRemoteSha = remoteRes.sha;
      mergedManifest = remoteRes.manifest;
    } else {
      currentRemoteSha = remoteRes.sha;
      if (remoteRes.sha !== localSha || currentOutbox.length > 0) {
        if (options.silent && initialOutbox.length === 0) {
          useVault.getState().setSyncStatus('syncing');
        }
        mergedManifest = mergeManifests(
          localManifest,
          remoteRes.manifest,
          pendingPurgeVersionIds,
          pendingPurgeTrackIds,
          pendingPurgeExperienceIds,
          pendingPurgeDocumentIds
        );
      } else {
        mergedManifest = localManifest;
      }
    }

    // Fast no-op check: when SHA matches remote and nothing changed locally, skip merge, uploads, and IDB manifest rewrites
    if (
      remoteRes &&
      localSha &&
      remoteRes.sha === localSha &&
      currentOutbox.length === 0 &&
      purgeResult.purgedOps.length === 0
    ) {
      const nowIso = new Date().toISOString();
      lastCompletedSyncMs = Date.now();
      await setLastSyncAt(nowIso);
      useVault.setState({
        lastSyncAt: nowIso,
        syncStatus: 'synced',
      });
      return;
    }

    // 3. Step 2: Push unique blob uploads sequentially (preserving single-branch Git commit ordering)
    const completedUploadOps = new Set<OutboxOp>();
    const uploadedPathsThisRun = new Set<string>();
    const uploadOps = currentOutbox.filter(
      (op): op is Extract<OutboxOp, { type: 'UPLOAD_BLOB' }> => op.type === 'UPLOAD_BLOB'
    );
    for (const op of uploadOps) {
      if (uploadedPathsThisRun.has(op.path)) {
        completedUploadOps.add(op);
        continue;
      }
      const bytes = await getCachedBlob(op.key);
      if (bytes) {
        try {
          await putFile(op.path, bytes, { message: `Upload ${op.path}` });
          uploadedPathsThisRun.add(op.path);
          completedUploadOps.add(op);
        } catch (err) {
          // If already exists remotely, consider done
          if (err instanceof ConflictError) {
            uploadedPathsThisRun.add(op.path);
            completedUploadOps.add(op);
          } else {
            throw err;
          }
        }
      } else {
        // No local blob found, skip
        completedUploadOps.add(op);
      }
    }

    // Check if manifest actually needs pushing to GitHub (prevent redundant background commits)
    const hasLocalMutations = currentOutbox.length > 0 || purgeResult.purgedOps.length > 0;
    const isSemanticDiff = !remoteRes || hasSemanticManifestDiff(mergedManifest, remoteRes.manifest);
    const shouldPushManifest = !remoteRes || isSemanticDiff || hasLocalMutations;

    let newSha = currentRemoteSha || '';

    if (shouldPushManifest) {
      // 4. Step 3: Push manifest (with 409/422 retry loop up to 5 attempts)
      let attempts = 0;
      const maxAttempts = 5;

      while (attempts < maxAttempts) {
        attempts++;
        try {
          const manifestBytes = new TextEncoder().encode(JSON.stringify(mergedManifest, null, 2));
          newSha = await putFile(
            'manifest.json',
            manifestBytes,
            {
              sha: currentRemoteSha || undefined,
              message: `Update manifest [${mergedManifest.versions.length} versions]`,
            }
          );
          break;
        } catch (err: unknown) {
          if (err instanceof ConflictError && attempts < maxAttempts) {
            // Jittered backoff: 250ms * 2^attempt + random(0-250ms)
            const delay = 250 * Math.pow(2, attempts) + Math.random() * 250;
            await new Promise((resolve) => setTimeout(resolve, delay));

            // Re-pull live remote manifest from GitHub directly with cache-busting
            const rePull = await getManifest();
            if (rePull) {
              currentRemoteSha = rePull.sha;
              mergedManifest = mergeManifests(
                mergedManifest,
                rePull.manifest,
                pendingPurgeVersionIds,
                pendingPurgeTrackIds,
                pendingPurgeExperienceIds,
                pendingPurgeDocumentIds
              );
            }
            continue;
          }
          throw err;
        }
      }
    }

    // 5. Step 4: Pre-fetch DELETE_BLOB metadata in parallel (read-only), then commit deletions sequentially
    const completedDeleteOps = new Set<OutboxOp>();
    const deleteOps = currentOutbox.filter(
      (op): op is Extract<OutboxOp, { type: 'DELETE_BLOB' }> => op.type === 'DELETE_BLOB'
    );
    if (deleteOps.length > 0) {
      const uniqueDeletePaths = Array.from(new Set(deleteOps.map((op) => op.path)));
      const metadataEntries = await Promise.all(
        uniqueDeletePaths.map(async (path) => {
          try {
            const meta = await getFileMetadata(path);
            return [path, meta] as const;
          } catch {
            return [path, null] as const;
          }
        })
      );
      const metadataByPath = new Map(metadataEntries);
      const deletedPathsThisRun = new Set<string>();

      for (const op of deleteOps) {
        if (deletedPathsThisRun.has(op.path)) {
          completedDeleteOps.add(op);
          continue;
        }
        try {
          const meta = metadataByPath.get(op.path);
          if (meta) {
            await deleteFile(op.path, meta.sha, `Delete ${op.path}`);
          }
          await deleteCachedBlob(op.path);
          deletedPathsThisRun.add(op.path);
          completedDeleteOps.add(op);
        } catch {
          // Continue with best effort on delete
          completedDeleteOps.add(op);
        }
      }
    }

    // Clean up local blob cache for any versions recorded as purged
    if (mergedManifest.purgedVersionIds && mergedManifest.purgedVersionIds.length > 0) {
      for (const purgedId of mergedManifest.purgedVersionIds) {
        deleteCachedBlob(`files/${purgedId}.pdf`).catch(() => {});
        deleteCachedBlob(`thumbs/${purgedId}.webp`).catch(() => {});
      }
    }

    // 6. Step 5: Finalize state
    const nowIso = new Date().toISOString();
    await Promise.all([
      setCachedManifest(mergedManifest),
      setCachedManifestSha(newSha),
      setLastSyncAt(nowIso),
    ]);

    // Build the set of ops that were completed during this sync run
    const completedOpsSet = new Set<OutboxOp>([
      ...completedUploadOps,
      ...completedDeleteOps,
      ...currentOutbox.filter(
        (op) =>
          op.type === 'UPSERT_TRACK' ||
          op.type === 'UPSERT_VERSION' ||
          op.type === 'SOFT_DELETE_VERSION' ||
          op.type === 'RESTORE_VERSION' ||
          op.type === 'PURGE_VERSION' ||
          op.type === 'UPSERT_EXPERIENCE' ||
          op.type === 'PURGE_EXPERIENCE' ||
          op.type === 'UPSERT_DOCUMENT' ||
          op.type === 'PURGE_DOCUMENT'
      ),
    ]);

    // Preserve any mutations added to the store while this sync network request was executing
    const latestOutbox = useVault.getState().outbox;
    const remainingOps = latestOutbox.filter((op) => !completedOpsSet.has(op));

    await setCachedOutbox(remainingOps);

    lastCompletedSyncMs = Date.now();
    useVault.setState({
      manifest: mergedManifest,
      manifestSha: newSha,
      outbox: remainingOps,
      lastSyncAt: nowIso,
      syncStatus: 'synced',
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      useVault.getState().setSyncStatus('authError');
      showToast({
        type: 'error',
        message: 'GitHub token expired or invalid.',
        actionLabel: 'Settings',
        onAction: () => {
          window.location.href = '/setup?reauth=1';
        },
      });
    } else if (err instanceof OfflineError) {
      useVault.getState().setSyncStatus('offline');
    } else {
      useVault.getState().setSyncStatus('error');
      // Only display disruptive red toast for user-initiated actions, not for silent background intervals
      if (!options.silent) {
        showToast({
          type: 'error',
          message: 'Sync conflict or connection issue. Retrying shortly.',
          actionLabel: 'Retry Now',
          onAction: () => {
            sync({ silent: false });
          },
        });
      }
    }
  } finally {
    isSyncInProgress = false;
    if (hasQueuedSync) {
      hasQueuedSync = false;
      // Short settle delay to let GitHub Git backend replicas reach consistency
      setTimeout(() => {
        sync(options);
      }, 150);
    }
  }
}

export function debouncedSync(delayMs = 300) {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    sync({ silent: false });
  }, delayMs);
}

const PASSIVE_SYNC_COOLDOWN_MS = 12_000;

/**
 * Initializes listeners for automatic synchronization:
 * - App boot (silent)
 * - Fast 300ms debounced mutation trigger from useVault (interactive)
 * - Window online event (silent)
 * - Tab visibility change with 12s idle cooldown (silent)
 * - 60s background interval while tab is visible (silent)
 */
export function setupSyncTriggers(): () => void {
  // Register with store
  registerSyncTrigger(() => debouncedSync(300));

  const handleOnline = () => {
    sync({ silent: true });
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      const hasPending = useVault.getState().outbox.length > 0;
      if (!hasPending && Date.now() - lastCompletedSyncMs < PASSIVE_SYNC_COOLDOWN_MS) {
        return;
      }
      sync({ silent: true });
    }
  };

  window.addEventListener('online', handleOnline);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  const intervalId = setInterval(() => {
    if (document.visibilityState === 'visible') {
      sync({ silent: true });
    }
  }, 60000);

  // Yield first frame & critical UI paint before passive GitHub sync TLS handshakes
  const bootSyncTimer = setTimeout(() => {
    sync({ silent: true });
  }, 250);

  return () => {
    clearTimeout(bootSyncTimer);
    window.removeEventListener('online', handleOnline);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    clearInterval(intervalId);
  };
}

