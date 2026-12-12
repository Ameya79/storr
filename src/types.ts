export type ISODate = string; // "2026-11-06"
export type ISOTime = string; // "2026-11-06T00:00:00.000Z"

export type BranchScope = 'resumes' | 'experience' | 'projects' | 'legal';

/**
 * Branch represents a versioning or categorical track
 * (scoped independently across Resumes, Experience, Projects, or Legal Docs).
 * Maintained with full backward compatibility to existing Track manifests.
 */
export interface Branch {
  id: string;
  name: string;
  emoji?: string;
  color: string;
  scope?: BranchScope;
  order: number;
  archived: boolean;
  createdAt: ISOTime;
  updatedAt: ISOTime;
  deletedAt?: ISOTime | null;
}

// Backward-compatible alias
export type Track = Branch;

export interface Version {
  id: string;
  trackId: string; // branch ID
  label: string;   // commit message / version label
  note?: string;
  tags?: string[];
  versionDate: ISODate;
  fileName: string;
  mime: string;
  sizeBytes: number;
  sha256: string;
  filePath: string;
  thumbPath: string | null;
  createdAt: ISOTime;
  updatedAt: ISOTime;
  deletedAt: ISOTime | null;
}

export type ApplicationStatus = 'applied' | 'interviewing' | 'offer' | 'rejected' | 'ghosted';

export interface Application {
  id: string;
  versionId: string; // Links this application to the specific resume version used
  company: string;
  role: string;
  status: ApplicationStatus;
  appliedDate: ISODate; // YYYY-MM-DD
  jobUrl?: string;
  notes?: string;
  createdAt: ISOTime;
  updatedAt: ISOTime;
}

export interface ProfileLink {
  id: string;
  label: string;
  url: string;
}

export interface ProfileLinks {
  linkedin?: string;
  github?: string;
  portfolio?: string;
  twitter?: string;
  custom?: ProfileLink[];
}

export type ExperienceKind =
  | 'full-time'
  | 'part-time'
  | 'internship'
  | 'contract'
  | 'freelance'
  | 'research'
  | 'open-source'
  | 'project'
  | 'leadership';

export interface ExperienceLink {
  id: string;
  label: string;
  url: string;
}

export interface SubProject {
  id: string;
  name: string;
  description: string;
  url?: string;
}

export interface Experience {
  id: string;
  /** Empty array denotes shared/core experience shown across all branches; non-empty maps to specific branch IDs */
  trackIds: string[];
  kind: ExperienceKind;
  title: string;
  organization: string;
  location?: string;
  startDate: ISODate; // "YYYY-MM" or "YYYY-MM-DD"
  endDate?: ISODate | null;
  isCurrent: boolean;
  summary: string;
  skills?: string[];
  links?: ExperienceLink[];
  subProjects?: SubProject[];
  createdAt: ISOTime;
  updatedAt: ISOTime;
  deletedAt: ISOTime | null;
}

export type VaultDocumentKind =
  | 'offer-letter'
  | 'lor'
  | 'certificate'
  | 'transcript'
  | 'other'
  | 'govt-id'
  | 'tax-doc'
  | 'visa-work-auth'
  | 'legal-agreement'
  | 'legal-other';

export interface VaultDocument {
  id: string;
  kind: VaultDocumentKind;
  title: string;
  issuer?: string;
  issueDate?: ISODate;
  /** Optional linked Experience or Project ID */
  experienceId?: string | null;
  /** Empty array denotes shared/core document; non-empty maps to specific Branch IDs */
  trackIds: string[];
  notes?: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  sha256: string;
  filePath: string; // e.g. "files/docs/{id}.{ext}"
  createdAt: ISOTime;
  updatedAt: ISOTime;
  deletedAt: ISOTime | null;
}

export interface Manifest {
  schema: 1;
  updatedAt: ISOTime;
  tracks: Branch[];
  versions: Version[];
  purgedVersionIds?: string[];
  purgedTrackIds?: string[];
  purgedExperienceIds?: string[];
  purgedDocumentIds?: string[];
  applications?: Application[];
  experiences?: Experience[];
  documents?: VaultDocument[];
  links?: ProfileLinks;
}

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error' | 'authError';

export interface GithubConfig {
  owner: string;
  repo: string;
  token: string;
}

export type OutboxOp =
  | { type: 'UPSERT_TRACK'; track: Branch; id: string }
  | { type: 'UPSERT_VERSION'; version: Version; id: string }
  | { type: 'SOFT_DELETE_VERSION'; versionId: string; deletedAt: ISOTime }
  | { type: 'RESTORE_VERSION'; versionId: string; updatedAt: ISOTime }
  | { type: 'PURGE_VERSION'; versionId: string }
  | { type: 'UPSERT_EXPERIENCE'; experience: Experience; id: string }
  | { type: 'PURGE_EXPERIENCE'; experienceId: string }
  | { type: 'UPSERT_DOCUMENT'; document: VaultDocument; id: string }
  | { type: 'PURGE_DOCUMENT'; documentId: string }
  | { type: 'UPLOAD_BLOB'; path: string; key: string }
  | { type: 'DELETE_BLOB'; path: string };

export const BRANCH_PALETTE = [
  '#18181B', // Graphite / Main
  '#2563EB', // Blue
  '#059669', // Emerald
  '#D97706', // Amber
  '#E11D48', // Rose
  '#0891B2', // Cyan
  '#475569', // Slate
  '#6D28D9', // Purple
] as const;

export const PALETTE = BRANCH_PALETTE;
