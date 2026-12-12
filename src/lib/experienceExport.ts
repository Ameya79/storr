import { Branch, Experience, ProfileLinks, VaultDocument } from '@/types';
import { formatExperienceRange, formatExperienceDate } from '@/lib/dates';
import {
  EXPERIENCE_KIND_META,
  VAULT_DOCUMENT_KIND_META,
  isLegalDocumentKind,
} from '@/lib/experienceMeta';

export type ExperienceExportFormat = 'markdown' | 'ai-prompt' | 'json';

export interface ExperienceExportOptions {
  format: ExperienceExportFormat;
  branchName?: string | null;
  includeProfileLinks?: boolean;
  profileLinks?: ProfileLinks | null;
  documents?: VaultDocument[];
}

/**
 * Normalizes multi-line user notes or bullet text into clean Markdown bullet lines.
 */
export function normalizeSummaryLines(summary: string): string[] {
  if (!summary || !summary.trim()) return [];
  return summary
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^([-*•]\s+|\d+\.\s+)/, '').trim())
    .filter(Boolean);
}

/**
 * Formats non-empty profile links into a clean Markdown bullet block.
 */
export function formatProfileLinksMarkdown(links?: ProfileLinks | null): string {
  if (!links) return '';
  const items: { label: string; url: string }[] = [];
  if (links.linkedin?.trim()) items.push({ label: 'LinkedIn', url: links.linkedin.trim() });
  if (links.github?.trim()) items.push({ label: 'GitHub', url: links.github.trim() });
  if (links.portfolio?.trim()) items.push({ label: 'Portfolio', url: links.portfolio.trim() });
  if (links.twitter?.trim()) items.push({ label: 'X / Twitter', url: links.twitter.trim() });
  for (const c of links.custom || []) {
    if (c.url?.trim()) {
      items.push({ label: c.label?.trim() || 'Link', url: c.url.trim() });
    }
  }
  if (items.length === 0) return '';

  return [
    '## Career Profile Links',
    ...items.map((item) => `- ${item.label}: ${item.url}`),
  ].join('\n');
}

/**
 * Formats a single Experience item into structured Markdown suitable for AI resume generation.
 */
export function formatSingleExperienceMarkdown(
  exp: Experience,
  branchMap: Map<string, Branch>
): string {
  const kindLabel = EXPERIENCE_KIND_META[exp.kind]?.label || exp.kind;
  const orgSuffix = exp.organization?.trim() ? ` | ${exp.organization.trim()}` : '';
  const dateRange = formatExperienceRange(exp.startDate, exp.endDate, exp.isCurrent);
  const locationPart = exp.location?.trim() ? ` | ${exp.location.trim()}` : '';
  const branchNames =
    !exp.trackIds || exp.trackIds.length === 0
      ? ['Shared (All Branches)']
      : exp.trackIds.map((id) => branchMap.get(id)?.name).filter((n): n is string => Boolean(n));

  const lines: string[] = [
    `### ${exp.title.trim()}${orgSuffix} (${kindLabel})`,
    `Timeline: ${dateRange}${locationPart}`,
  ];

  if (branchNames.length > 0) {
    lines.push(`Branches: ${branchNames.join(', ')}`);
  }

  const bullets = normalizeSummaryLines(exp.summary);
  if (bullets.length > 0) {
    lines.push('', 'Highlights & Responsibilities:');
    for (const b of bullets) {
      lines.push(`- ${b}`);
    }
  }

  if (exp.subProjects && exp.subProjects.length > 0) {
    lines.push('', 'Key Projects:');
    for (const proj of exp.subProjects) {
      const linkSuffix = proj.url?.trim() ? ` (${proj.url.trim()})` : '';
      const desc = proj.description?.trim() ? `: ${proj.description.trim()}` : '';
      lines.push(`- **${proj.name.trim()}**${linkSuffix}${desc}`);
    }
  }

  if (exp.skills && exp.skills.length > 0) {
    lines.push('', `Skills & Stack: ${exp.skills.join(', ')}`);
  }

  if (exp.links && exp.links.length > 0) {
    const validLinks = exp.links.filter((l) => l.url?.trim());
    if (validLinks.length > 0) {
      lines.push('', 'Reference Links:');
      for (const l of validLinks) {
        lines.push(`- ${l.label?.trim() || 'Link'}: ${l.url.trim()}`);
      }
    }
  }

  return lines.join('\n');
}

/**
 * Serializes a collection of Experience entries (alongside optional ProfileLinks) for Claude / ChatGPT.
 */
export function formatExperiencesForAI(
  experiences: Experience[],
  branches: Branch[],
  options: ExperienceExportOptions
): string {
  const branchMap = new Map<string, Branch>(branches.map((b) => [b.id, b]));
  const scopeLabel = options.branchName?.trim()
    ? `Branch: ${options.branchName.trim()}`
    : 'All Branches';

  if (options.format === 'json') {
    const payload: Record<string, unknown> = {
      scope: scopeLabel,
      exportedAt: new Date().toISOString().split('T')[0],
      totalEntries: experiences.length,
    };

    if (options.includeProfileLinks && options.profileLinks) {
      payload.profileLinks = options.profileLinks;
    }

    const careerDocs = (options.documents || []).filter((d) => !isLegalDocumentKind(d.kind));
    if (careerDocs.length > 0) {
      payload.supportingDocuments = careerDocs.map((d) => ({
        kind: VAULT_DOCUMENT_KIND_META[d.kind]?.label || d.kind,
        title: d.title,
        issuer: d.issuer || null,
        issueDate: d.issueDate || null,
      }));
    }

    payload.experiences = experiences.map((exp) => ({
      title: exp.title,
      organization: exp.organization,
      type: EXPERIENCE_KIND_META[exp.kind]?.label || exp.kind,
      location: exp.location || null,
      startDate: exp.startDate,
      endDate: exp.isCurrent ? 'Present' : exp.endDate || null,
      branches:
        !exp.trackIds || exp.trackIds.length === 0
          ? ['all']
          : exp.trackIds.map((id) => branchMap.get(id)?.name || id),
      highlights: normalizeSummaryLines(exp.summary),
      skills: exp.skills || [],
      links: (exp.links || []).map((l) => ({ label: l.label, url: l.url })),
      subProjects: (exp.subProjects || []).map((p) => ({
        name: p.name,
        description: p.description,
        url: p.url || null,
      })),
    }));

    return JSON.stringify(payload, null, 2);
  }

  const sections: string[] = [`# Career Experience Context (${scopeLabel})`];

  if (options.includeProfileLinks) {
    const linksBlock = formatProfileLinksMarkdown(options.profileLinks);
    if (linksBlock) {
      sections.push(linksBlock);
    }
  }

  if (experiences.length === 0) {
    sections.push('No experience entries recorded for this scope yet.');
  } else {
    const workSection = experiences
      .filter((e) => EXPERIENCE_KIND_META[e.kind]?.category !== 'project')
      .map((e) => formatSingleExperienceMarkdown(e, branchMap));
    const projectSection = experiences
      .filter((e) => EXPERIENCE_KIND_META[e.kind]?.category === 'project')
      .map((e) => formatSingleExperienceMarkdown(e, branchMap));

    if (workSection.length > 0) {
      sections.push(['## Roles & Experience', ...workSection].join('\n\n'));
    }
    if (projectSection.length > 0) {
      sections.push(['## Projects & Open Source', ...projectSection].join('\n\n'));
    }
  }

  const careerDocs = (options.documents || []).filter((d) => !isLegalDocumentKind(d.kind));
  if (careerDocs.length > 0) {
    const docLines = careerDocs.map((doc) => {
      const kindLabel = VAULT_DOCUMENT_KIND_META[doc.kind]?.label || doc.kind;
      const issuerPart = doc.issuer?.trim() ? ` - ${doc.issuer.trim()}` : '';
      const datePart = doc.issueDate ? ` (${formatExperienceDate(doc.issueDate)})` : '';
      return `- [${kindLabel}] ${doc.title.trim()}${issuerPart}${datePart}`;
    });
    sections.push(['## Supporting Letters & Documents', ...docLines].join('\n'));
  }

  const markdownBody = sections.join('\n\n---\n\n');

  if (options.format === 'ai-prompt') {
    const focusNote = options.branchName?.trim()
      ? `focusing on "${options.branchName.trim()}"`
      : 'across all experience and projects';

    return [
      `Here is my experience and projects context (${focusNote}), including roles, timelines, key projects, skills, and reference links.`,
      'Context guidelines:',
      '- Use only the verified roles, projects, dates, metrics, and skills documented below.',
      '- Keep project details, responsibilities, timelines, and reference URLs accurate when answering prompts.',
      '- Do not fabricate unstated employers, titles, projects, metrics, or dates.',
      '',
      '<career_experience>',
      markdownBody,
      '</career_experience>',
    ].join('\n');
  }

  return markdownBody;
}

/**
 * Estimates character, word, and rough LLM token counts for copy feedback.
 */
export function estimateExportMetrics(text: string): {
  chars: number;
  words: number;
  approxTokens: number;
} {
  if (!text || !text.trim()) {
    return { chars: 0, words: 0, approxTokens: 0 };
  }
  const chars = text.length;
  const words = text.trim().split(/\s+/).length;
  const approxTokens = Math.max(1, Math.ceil(chars / 4));
  return { chars, words, approxTokens };
}
