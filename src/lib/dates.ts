import { format, isValid } from 'date-fns';
import { Version, Experience, ISODate } from '@/types';

/**
 * Returns today's date formatted as YYYY-MM-DD in the user's local timezone.
 */
export function getTodayISODate(): ISODate {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Formats an ISO date ("YYYY-MM-DD") to "dd MMM ''yy" (e.g. "12 Oct '26").
 */
export function formatVersionDate(dateStr: ISODate): string {
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    const date = new Date(y, m - 1, d);
    if (!isValid(date)) return dateStr;
    return format(date, "d MMM ''yy");
  } catch {
    return dateStr;
  }
}

/**
 * Compares two versions for descending order:
 * Primary: versionDate descending
 * Secondary: createdAt descending (tie-breaker)
 */
export function compareVersionsDesc(a: Version, b: Version): number {
  const dateA = a?.versionDate || '';
  const dateB = b?.versionDate || '';
  if (dateA !== dateB) {
    return dateB.localeCompare(dateA);
  }
  const createdA = a?.createdAt || '';
  const createdB = b?.createdAt || '';
  return createdB.localeCompare(createdA);
}

/**
 * Computes the latest version for a set of versions (or a track).
 * Rule: non-deleted versions sorted by versionDate desc then createdAt desc, first item.
 */
export function latest(versions: Version[], trackId?: string): Version | null {
  const active = versions.filter((v) => !v.deletedAt && (!trackId || v.trackId === trackId));
  if (active.length === 0) return null;
  active.sort(compareVersionsDesc);
  return active[0];
}

export interface MonthGroup {
  monthKey: string; // e.g. "2026-11"
  header: string;   // e.g. "November 2026"
  versions: Version[];
}

/**
 * Groups active versions into sticky month buckets, sorted newest month first,
 * with versions within each month sorted newest first.
 */
export function groupByMonth(versions: Version[]): MonthGroup[] {
  const active = versions.filter((v) => !v.deletedAt);
  active.sort(compareVersionsDesc);

  const groupsMap = new Map<string, { header: string; versions: Version[] }>();

  for (const version of active) {
    const monthKey = version.versionDate.slice(0, 7); // "YYYY-MM"
    let group = groupsMap.get(monthKey);
    if (!group) {
      try {
        const [y, m] = monthKey.split('-').map(Number);
        const date = new Date(y, m - 1, 1);
        const header = isValid(date) ? format(date, 'MMMM yyyy') : monthKey;
        group = { header, versions: [] };
      } catch {
        group = { header: monthKey, versions: [] };
      }
      groupsMap.set(monthKey, group);
    }
    group.versions.push(version);
  }

  return Array.from(groupsMap.entries())
    .sort(([keyA], [keyB]) => keyB.localeCompare(keyA))
    .map(([monthKey, { header, versions: vList }]) => ({
      monthKey,
      header,
      versions: vList,
    }));
}

/**
 * Extracts normalized YYYY-MM from YYYY-MM or YYYY-MM-DD strings.
 */
export function normalizeYearMonth(dateStr?: string | null): string {
  if (!dateStr || typeof dateStr !== 'string') return '';
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})/);
  if (!match) return dateStr.trim();
  return `${match[1]}-${match[2]}`;
}

/**
 * Formats an experience date ("YYYY-MM" or "YYYY-MM-DD") to "MMM yyyy" (e.g. "May 2025").
 */
export function formatExperienceDate(dateStr?: string | null): string {
  if (!dateStr || typeof dateStr !== 'string') return '';
  try {
    const parts = dateStr.trim().split('-').map(Number);
    const y = parts[0];
    const m = parts[1];
    if (!y || !m || m < 1 || m > 12) return dateStr;
    const date = new Date(y, m - 1, 1);
    if (!isValid(date)) return dateStr;
    return format(date, 'MMM yyyy');
  } catch {
    return dateStr;
  }
}

/**
 * Formats an experience date range cleanly (e.g. "May 2025 - Present" or "Jan 2024 - Aug 2024").
 */
export function formatExperienceRange(
  startDate?: string | null,
  endDate?: string | null,
  isCurrent?: boolean
): string {
  const startLabel = formatExperienceDate(startDate) || 'Undated';
  if (isCurrent) {
    return `${startLabel} - Present`;
  }
  const endLabel = formatExperienceDate(endDate);
  if (!endLabel || normalizeYearMonth(endDate) === normalizeYearMonth(startDate)) {
    return startLabel;
  }
  return `${startLabel} - ${endLabel}`;
}

/**
 * Sorts experiences chronologically descending:
 * 1. Ongoing/current roles first (sorted by startDate desc)
 * 2. Completed roles sorted by endDate (falling back to startDate) desc, then startDate desc
 * 3. Tie-breaker on updatedAt desc
 */
export function compareExperiencesDesc(a: Experience, b: Experience): number {
  const aCurrent = Boolean(a?.isCurrent);
  const bCurrent = Boolean(b?.isCurrent);
  if (aCurrent !== bCurrent) {
    return aCurrent ? -1 : 1;
  }

  const aStart = normalizeYearMonth(a?.startDate);
  const bStart = normalizeYearMonth(b?.startDate);

  if (!aCurrent && !bCurrent) {
    const aEnd = normalizeYearMonth(a?.endDate) || aStart;
    const bEnd = normalizeYearMonth(b?.endDate) || bStart;
    if (aEnd !== bEnd) {
      return bEnd.localeCompare(aEnd);
    }
  }

  if (aStart !== bStart) {
    return bStart.localeCompare(aStart);
  }

  const aUpdated = a?.updatedAt || '';
  const bUpdated = b?.updatedAt || '';
  return bUpdated.localeCompare(aUpdated);
}
