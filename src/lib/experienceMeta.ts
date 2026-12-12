import { ExperienceKind, VaultDocumentKind } from '@/types';

export interface DocumentKindConfig {
  kind: VaultDocumentKind;
  label: string;
  shortLabel: string;
  category: 'career' | 'legal';
  badgeClass: string;
}

export const VAULT_DOCUMENT_KIND_META: Record<VaultDocumentKind, DocumentKindConfig> = {
  'offer-letter': {
    kind: 'offer-letter',
    label: 'Offer Letter',
    shortLabel: 'Offer',
    category: 'career',
    badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  },
  lor: {
    kind: 'lor',
    label: 'Letter of Rec (LOR)',
    shortLabel: 'LOR',
    category: 'career',
    badgeClass: 'bg-blue-50 text-blue-900 border-blue-200',
  },
  certificate: {
    kind: 'certificate',
    label: 'Certificate',
    shortLabel: 'Cert',
    category: 'career',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  transcript: {
    kind: 'transcript',
    label: 'Transcript',
    shortLabel: 'Transcript',
    category: 'career',
    badgeClass: 'bg-zinc-100 text-zinc-800 border-zinc-300',
  },
  other: {
    kind: 'other',
    label: 'Supporting Doc',
    shortLabel: 'Doc',
    category: 'career',
    badgeClass: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  },
  'govt-id': {
    kind: 'govt-id',
    label: 'Govt ID / Passport',
    shortLabel: 'Govt ID',
    category: 'legal',
    badgeClass: 'bg-zinc-900 text-white border-zinc-900',
  },
  'tax-doc': {
    kind: 'tax-doc',
    label: 'Tax / PAN / SSN',
    shortLabel: 'Tax Doc',
    category: 'legal',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  'visa-work-auth': {
    kind: 'visa-work-auth',
    label: 'Visa / Work Auth',
    shortLabel: 'Visa',
    category: 'legal',
    badgeClass: 'bg-blue-50 text-blue-900 border-blue-200',
  },
  'legal-agreement': {
    kind: 'legal-agreement',
    label: 'Contract / Legal Agreement',
    shortLabel: 'Contract',
    category: 'legal',
    badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  },
  'legal-other': {
    kind: 'legal-other',
    label: 'Legal Record',
    shortLabel: 'Legal',
    category: 'legal',
    badgeClass: 'bg-zinc-100 text-zinc-800 border-zinc-300',
  },
};

export const DOCUMENT_KINDS_ORDERED: VaultDocumentKind[] = [
  'offer-letter',
  'lor',
  'certificate',
  'transcript',
  'other',
];

export const LEGAL_DOCUMENT_KINDS_ORDERED: VaultDocumentKind[] = [
  'govt-id',
  'tax-doc',
  'visa-work-auth',
  'legal-agreement',
  'legal-other',
];

export function isLegalDocumentKind(kind: VaultDocumentKind): boolean {
  return VAULT_DOCUMENT_KIND_META[kind]?.category === 'legal';
}

export const EXPERIENCE_WORK_KINDS: ExperienceKind[] = [
  'full-time',
  'internship',
  'part-time',
  'contract',
  'freelance',
  'research',
  'leadership',
];

export const EXPERIENCE_PROJECT_KINDS: ExperienceKind[] = [
  'project',
  'open-source',
];

export interface ExperienceKindConfig {
  kind: ExperienceKind;
  label: string;
  shortLabel: string;
  category: 'work' | 'project';
  badgeClass: string;
  accentBarClass: string;
}

export const EXPERIENCE_KIND_META: Record<ExperienceKind, ExperienceKindConfig> = {
  'full-time': {
    kind: 'full-time',
    label: 'Full-Time',
    shortLabel: 'Full-Time',
    category: 'work',
    badgeClass: 'bg-zinc-950 text-white border-zinc-950',
    accentBarClass: 'bg-zinc-950',
  },
  internship: {
    kind: 'internship',
    label: 'Internship',
    shortLabel: 'Intern',
    category: 'work',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    accentBarClass: 'bg-blue-600',
  },
  'part-time': {
    kind: 'part-time',
    label: 'Part-Time',
    shortLabel: 'Part-Time',
    category: 'work',
    badgeClass: 'bg-zinc-100 text-zinc-800 border-zinc-300',
    accentBarClass: 'bg-zinc-600',
  },
  contract: {
    kind: 'contract',
    label: 'Contract',
    shortLabel: 'Contract',
    category: 'work',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    accentBarClass: 'bg-amber-600',
  },
  freelance: {
    kind: 'freelance',
    label: 'Freelance',
    shortLabel: 'Freelance',
    category: 'work',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    accentBarClass: 'bg-cyan-600',
  },
  research: {
    kind: 'research',
    label: 'Research',
    shortLabel: 'Research',
    category: 'work',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    accentBarClass: 'bg-emerald-600',
  },
  'open-source': {
    kind: 'open-source',
    label: 'Open Source',
    shortLabel: 'OSS',
    category: 'project',
    badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-300',
    accentBarClass: 'bg-emerald-600',
  },
  project: {
    kind: 'project',
    label: 'Project',
    shortLabel: 'Project',
    category: 'project',
    badgeClass: 'bg-zinc-100 text-zinc-900 border-zinc-300',
    accentBarClass: 'bg-zinc-800',
  },
  leadership: {
    kind: 'leadership',
    label: 'Leadership',
    shortLabel: 'Lead',
    category: 'work',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    accentBarClass: 'bg-rose-600',
  },
};

export const EXPERIENCE_KINDS_ORDERED: ExperienceKind[] = [
  'full-time',
  'internship',
  'project',
  'open-source',
  'freelance',
  'contract',
  'part-time',
  'research',
  'leadership',
];

export function isProjectKind(kind: ExperienceKind): boolean {
  return EXPERIENCE_KIND_META[kind]?.category === 'project';
}
