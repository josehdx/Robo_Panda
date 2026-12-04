import { NextResponse } from 'next/server';
import { google } from '@ai-sdk/google';
import { generateText } from 'ai';

const CATEGORY_URL =
  'https://community.instructure.com/en/instructure/categories/canvas-release-notes';
const ORIGIN = 'https://community.instructure.com';

export type Role = 'Instructor' | 'Admin' | 'Student';

export interface RoleReleaseHighlight {
  id: string;
  badge: string;
  headline: string;
  body: string;
  priorityTag?: string;
  sourceTitle: string;
  sourceUrl: string;
  prompts?: { label: string; prompt: string; category: string }[];
}

export interface StudentFilterDecision {
  headline: string;
  audienceTags: string;
  decision: 'kept' | 'suppressed';
  reason: string;
}

export interface ReleasesPayload {
  source: 'live' | 'fallback';
  summaryEngine: 'ai' | 'sentence_fallback';
  fetchedAt: string;
  latestReleases: { title: string; url: string; date: string | null }[];
  byRole: Record<Role, RoleReleaseHighlight[]>;
  studentFilterAudit: StudentFilterDecision[];
}

interface FeatureTableMeta {
  defaultStatus: string;
  affectsUI: string;
  affectedAreas: string;
}

interface ParsedFeature {
  area: string;
  rawHeading: string;
  cleanTitle: string;
  displayTitle: string;
  audienceTags: string;
  summary: string;
  meta: FeatureTableMeta;
}

// Cache AI-rewritten summaries per release URL so Gemini runs once per release
const aiSummaryCache = new Map<string, Record<string, string>>();

const FALLBACK_RELEASES: ReleasesPayload['latestReleases'] = [
  {
    title: 'Canvas Release Notes (2026-12-19)',
    url: 'https://community.instructure.com/en/instructure/discussion/667859/canvas-release-notes-2026-12-19',
    date: '2026-12-19',
  },
  {
    title: 'Canvas Deploy Notes (2026-12-02)',
    url: CATEGORY_URL,
    date: '2026-12-02',
  },
  {
    title: 'Canvas Release Notes (2026-11-21)',
    url: 'https://community.instructure.com/en/instructure/discussion/667557/canvas-release-notes-2026-11-21',
    date: '2026-11-21',
  },
];

function decodeHtml(text: string): string {
  return text
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;|&lsquo;|&rsquo;/gi, "'")
    .replace(/&ndash;|&mdash;|&#8211;|&#8212;/gi, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstCompleteSentence(text: string, maxLen = 200): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;

  const sentences = clean.match(/[^.!?]+[.!?]+/g);
  if (sentences && sentences.length > 0) {
    let combined = sentences[0].trim();
    if (sentences.length > 1 && `${combined} ${sentences[1].trim()}`.length <= maxLen) {
      combined = `${combined} ${sentences[1].trim()}`;
    }
    if (combined.length <= maxLen) return combined;
  }

  const trimmed = clean.slice(0, maxLen);
  const lastSpace = trimmed.lastIndexOf(' ');
  return `${trimmed.slice(0, lastSpace > 80 ? lastSpace : maxLen)}.`;
}

function toSnakeCase(input: string, fallback: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  if (!cleaned || /^[0-9]/.test(cleaned)) return fallback;
  return cleaned;
}

function extractReleaseLinks(html: string) {
  const seen = new Set<string>();
  const matches: { title: string; url: string; date: string | null }[] = [];
  const regex =
    /<a[^>]+href="([^"]*\/discussion\/\d+\/[^"]*canvas-(?:release|deploy)-notes[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const rawHref = match[1];
    const title = decodeHtml(match[2]);
    if (!title || title.length < 10) continue;

    const url = rawHref.startsWith('http') ? rawHref : `${ORIGIN}${rawHref}`;
    if (seen.has(url)) continue;
    seen.add(url);

    const dateMatch = title.match(/\d{4}-\d{2}-\d{2}/);
    matches.push({ title, url, date: dateMatch ? dateMatch[0] : null });
  }

  return matches.slice(0, 6);
}

function extractTableMetadata(rawChunk: string): FeatureTableMeta {
  const meta: FeatureTableMeta = {
    defaultStatus: '',
    affectsUI: '',
    affectedAreas: '',
  };

  const tableMatch = rawChunk.match(/<table[\s\S]*?<\/table>/i);
  if (!tableMatch) return meta;

  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  for (const rowMatch of tableMatch[0].matchAll(rowRegex)) {
    const cells = Array.from(rowMatch[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)).map((c) =>
      decodeHtml(c[1])
    );
    if (cells.length < 2) continue;

    const label = cells[0].toLowerCase();
    const value = cells[1];

    if (/default status|feature option location/i.test(label)) {
      meta.defaultStatus = value;
    } else if (/affects user interface/i.test(label)) {
      meta.affectsUI = value;
    } else if (/affected areas/i.test(label)) {
      meta.affectedAreas = value;
    }
  }

  return meta;
}

function extractFullSummaryFromChunk(rawChunk: string): string {
  const withoutTables = rawChunk.replace(/<table[\s\S]*?<\/table>/gi, ' ');

  const summaryMarker =
    /(?:<h[456][^>]*>|<p[^>]*>\s*<(?:strong|b)[^>]*>|<(?:strong|b)[^>]*>)\s*Summary\s*:?\s*(?:<\/(?:strong|b)>\s*<\/p>|<\/h[456]>|<\/(?:strong|b)>)/i;
  const markerMatch = summaryMarker.exec(withoutTables);
  const searchRegion = markerMatch
    ? withoutTables.slice(markerMatch.index + markerMatch[0].length)
    : withoutTables;

  const paragraphs = Array.from(searchRegion.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi))
    .map((m) => decodeHtml(m[1]))
    .filter(
      (p) =>
        p.length >= 35 &&
        !/^(summary|change log|additional details|feature option|affected user roles|enable feature option|subaccount configuration|permissions|affects user interface|affected areas)\b/i.test(
          p
        )
    );

  // Return the complete Summary paragraph so Gemini has full context (no mid-sentence truncation)
  return paragraphs[0] ?? '';
}

function extractFeatureSections(html: string): ParsedFeature[] {
  const cleanedHtml = html
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ');

  const headingRegex = /<h([234])[^>]*>([\s\S]*?)<\/h\1>/gi;
  const headings = Array.from(cleanedHtml.matchAll(headingRegex));

  const features: ParsedFeature[] = [];
  const seen = new Set<string>();
  let currentArea = '';

  const roleSuffixRegex =
    /^(.+?)\s*[-–—]\s*((?:All Users|Admins?|Instructors?|Students?|TAs?|Observers?|Designers?|Teachers?)(?:\s*,\s*(?:All Users|Admins?|Instructors?|Students?|TAs?|Observers?|Designers?|Teachers?))*)\s*$/i;

  for (let i = 0; i < headings.length; i++) {
    const level = Number(headings[i][1]);
    const text = decodeHtml(headings[i][2]);

    if (!text || text.length > 160) continue;
    if (
      /^(table of contents|new features|other updates|updated features|fixed bugs|change log|other languages|related resources|participate in the community|upcoming canvas changes)$/i.test(
        text
      )
    ) {
      if (level === 2) currentArea = '';
      continue;
    }

    if (level === 3) {
      currentArea = text;
      continue;
    }

    if (level === 4) {
      const startIdx = (headings[i].index ?? 0) + headings[i][0].length;
      const endIdx = headings[i + 1]?.index ?? Math.min(cleanedHtml.length, startIdx + 6000);
      const chunk = cleanedHtml.slice(startIdx, endIdx);

      const meta = extractTableMetadata(chunk);
      const summary = extractFullSummaryFromChunk(chunk);
      if (!summary) continue;

      const roleMatch = text.match(roleSuffixRegex);
      const cleanTitle = (roleMatch ? roleMatch[1] : text).trim();
      const audienceTags = roleMatch ? roleMatch[2].trim() : '';

      const areaAlreadyInTitle =
        currentArea.length > 0 &&
        cleanTitle.toLowerCase().includes(currentArea.toLowerCase());
      const displayTitle =
        currentArea && !areaAlreadyInTitle ? `${currentArea}: ${cleanTitle}` : cleanTitle;

      const dedupeKey = displayTitle.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      features.push({
        area: currentArea,
        rawHeading: text,
        cleanTitle,
        displayTitle,
        audienceTags,
        summary,
        meta,
      });
    }
  }

  return features;
}

async function summarizeFeaturesWithAI(
  releaseUrl: string,
  features: ParsedFeature[]
): Promise<{ summaries: Record<string, string>; usedAI: boolean }> {
  const cached = aiSummaryCache.get(releaseUrl);
  if (cached) {
    return { summaries: cached, usedAI: true };
  }

  try {
    const input = features.map((f) => ({
      title: f.displayTitle,
      audience: f.audienceTags || 'All Users',
      rawSummary: f.summary,
    }));

    const { text } = await generateText({
      model: google('gemini-3.1-flash-lite'),
      temperature: 0.2,
      prompt: `You are a Canvas LMS Content Analyst writing short, scannable Pendo in-app release banners.
Rewrite each item's rawSummary into ONE complete, plain-English summary (maximum 25 words, 1 to 2 short sentences).
Include the practical takeaway (for example, whether migration or action is needed, or what users can now do).
Never cut off mid-sentence and never end with "...".

Return ONLY a valid JSON object mapping each exact "title" string to its rewritten summary string.

Items:
${JSON.stringify(input, null, 2)}`,
    });

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('No JSON object returned by summarizer');

    const parsed = JSON.parse(jsonMatch[0]) as Record<string, string>;
    const sanitized: Record<string, string> = {};

    for (const feat of features) {
      const candidate = parsed[feat.displayTitle];
      if (typeof candidate === 'string' && candidate.trim().length > 10) {
        sanitized[feat.displayTitle] = candidate.trim().replace(/\.\.\.+$/, '.');
      }
    }

    if (Object.keys(sanitized).length === 0) {
      throw new Error('Summarizer returned empty mapping');
    }

    aiSummaryCache.set(releaseUrl, sanitized);
    return { summaries: sanitized, usedAI: true };
  } catch (err) {
    console.warn('[api/releases] AI summary fallback triggered:', err);
    return { summaries: {}, usedAI: false };
  }
}

function evaluateStudentRelevance(feature: ParsedFeature): {
  relevant: boolean;
  reason: string;
} {
  const combinedText = `${feature.displayTitle} ${feature.summary}`;
  const isDataLossOrEol = /end of life|retir(e|ing)|sunset|export.*portfolio|deprecated/i.test(
    combinedText
  );

  const tagsStudent = feature.audienceTags
    ? /student|learner|all users/i.test(feature.audienceTags)
    : /student|learner/i.test(combinedText);

  if (!tagsStudent) {
    return {
      relevant: false,
      reason: `Audience "${feature.audienceTags || 'unspecified'}" does not include Students`,
    };
  }

  if (isDataLossOrEol) {
    return {
      relevant: true,
      reason: 'High-priority End of Life / data-export impact for students',
    };
  }

  if (
    /enforcement of|feature option|subaccount|root account|\bapi\b|graphql|canvas data|\blti\b/i.test(
      feature.displayTitle
    )
  ) {
    return {
      relevant: false,
      reason: 'Suppressed admin/faculty feature-option enforcement jargon',
    };
  }

  if (/disabled/i.test(feature.meta.defaultStatus)) {
    return {
      relevant: false,
      reason: `Feature option is disabled by default (${feature.meta.defaultStatus})`,
    };
  }

  if (/^no\b/i.test(feature.meta.affectsUI)) {
    return {
      relevant: false,
      reason: 'Metadata table indicates Affects User Interface: No',
    };
  }

  if (
    feature.meta.affectedAreas &&
    /moderate page|speedgrader|account settings|admin|course settings|gradebook/i.test(
      feature.meta.affectedAreas
    ) &&
    !/student|submission|quiz taking|inbox|portfolio|dashboard/i.test(feature.meta.affectedAreas)
  ) {
    return {
      relevant: false,
      reason: `Affected area is faculty/admin-only (${feature.meta.affectedAreas})`,
    };
  }

  return {
    relevant: true,
    reason: 'Enabled student-facing UI update passed all relevance checks',
  };
}

function matchesNonStudentRole(feature: ParsedFeature, role: 'Instructor' | 'Admin'): boolean {
  if (feature.audienceTags) {
    if (/all users/i.test(feature.audienceTags)) return true;
    if (role === 'Instructor') return /instructor|teacher|ta\b/i.test(feature.audienceTags);
    return /admin/i.test(feature.audienceTags);
  }

  const text = `${feature.displayTitle} ${feature.summary}`;
  if (role === 'Instructor') return /instructor|rubric|quiz|speedgrader|grading|assignment/i.test(text);
  return /admin|enforcement|end of life|deprecated|account|subaccount/i.test(text);
}

function scoreFeature(feature: ParsedFeature, role: Role): { score: number; tag?: string } {
  const text = `${feature.displayTitle} ${feature.summary}`;
  let score = 0;
  let tag: string | undefined;

  if (/end of life|enforcement|breaking|deprecated|retired|sunset/i.test(text)) {
    score += role === 'Admin' || role === 'Student' ? 70 : 40;
    tag = 'Action Required';
  }
  if (/igniteai|\bai\b|artificial intelligence|agent/i.test(text)) {
    score += 55;
    tag = tag ?? 'AI Feature';
  }
  if (/rubric|speedgrader|gradebook/i.test(text)) {
    score += role === 'Instructor' ? 50 : 35;
    tag = tag ?? 'Grading Impact';
  }
  if (/new quizzes|practice quiz|bulk download|quiz/i.test(text)) {
    score += role === 'Instructor' || role === 'Student' ? 45 : 25;
    tag = tag ?? 'Assessment Update';
  }
  if (/accessibility|inbox|portfolio|mobile/i.test(text)) {
    score += 20;
    tag = tag ?? 'Workflow Update';
  }

  return { score, tag };
}

function buildInstructorPrompts(feature: ParsedFeature, index: number) {
  const shortTopic =
    feature.cleanTitle.length > 38
      ? `${feature.cleanTitle.slice(0, 35)}...`
      : feature.cleanTitle;
  const baseCat = toSnakeCase(feature.displayTitle, `release_topic_${index + 1}`);

  return [
    {
      label: `Explain: ${shortTopic}`,
      prompt: `As an instructor, explain the Canvas update "${feature.displayTitle}" and what changed for my courses.`,
      category: `${baseCat}_overview`,
    },
    {
      label: 'Step-by-step setup guide',
      prompt: `As an instructor, give me step-by-step instructions to use "${feature.displayTitle}" in Canvas.`,
      category: `${baseCat}_howto`,
    },
  ];
}

function buildEvergreenStudentGuardrail(latestRelease: {
  title: string;
  url: string;
}): RoleReleaseHighlight {
  return {
    id: 'student_evergreen_guardrail',
    badge: 'Study Helper Tips',
    priorityTag: 'Self-Service Guide',
    headline: 'Need Syllabus Dates or Study Help? Ask Robo_Panda',
    body: 'Robo_Panda explains course concepts and due dates. For grade appeals, extensions, or locked quizzes, message your instructor in Canvas Inbox.',
    sourceTitle: latestRelease.title,
    sourceUrl: latestRelease.url,
  };
}

function buildFallbackPayload(
  latestRelease: { title: string; url: string; date: string | null }
): { byRole: ReleasesPayload['byRole']; studentFilterAudit: StudentFilterDecision[] } {
  const dateLabel = latestRelease.date ?? '2026-12-19';

  const byRole: ReleasesPayload['byRole'] = {
    Instructor: [
      {
        id: 'inst_enhanced_rubrics',
        badge: `Canvas Release · ${dateLabel}`,
        priorityTag: 'Action Required',
        headline: 'Enforcement of Enhanced Rubrics Feature Option',
        body: 'Enhanced Rubrics is now the only rubrics experience in Canvas—classic rubrics are retired, and existing rubrics work automatically with no migration needed.',
        sourceTitle: latestRelease.title,
        sourceUrl: latestRelease.url,
        prompts: [
          {
            label: 'Explain: Enhanced Rubrics Enforcement',
            prompt:
              'As an instructor, explain the Enforcement of Enhanced Rubrics update and what changed from Classic Rubrics.',
            category: 'enhanced_rubrics_diff',
          },
          {
            label: 'Step-by-step setup guide',
            prompt:
              'As an instructor, walk me through creating and attaching an Enhanced Rubric to a Canvas assignment.',
            category: 'rubric_draft',
          },
        ],
      },
      {
        id: 'inst_bulk_download',
        badge: `Canvas Release · ${dateLabel}`,
        priorityTag: 'Assessment Update',
        headline: 'New Quizzes: Bulk Download of File Submissions',
        body: 'Export all student file-upload submissions from the New Quizzes Moderate page in one zip file instead of downloading one student at a time.',
        sourceTitle: latestRelease.title,
        sourceUrl: latestRelease.url,
        prompts: [
          {
            label: 'Explain: Bulk Download of File Submissions',
            prompt:
              'As an instructor, how do I bulk download student file submissions from the New Quizzes Moderate page?',
            category: 'new_quizzes_bulk_download',
          },
          {
            label: 'Step-by-step setup guide',
            prompt:
              'As an instructor, give me step-by-step instructions to bulk download New Quizzes file submissions.',
            category: 'new_quizzes_bulk_download_howto',
          },
        ],
      },
      {
        id: 'inst_practice_quiz',
        badge: `Canvas Release · ${dateLabel}`,
        priorityTag: 'Assessment Update',
        headline: 'Practice Quiz Type in New Quizzes',
        body: 'Create ungraded Practice Quizzes in New Quizzes so students can review material without affecting the course Gradebook.',
        sourceTitle: latestRelease.title,
        sourceUrl: latestRelease.url,
        prompts: [
          {
            label: 'Explain: Practice Quiz Type',
            prompt:
              'As an instructor, walk me through setting up a Practice Quiz in Canvas New Quizzes and which settings differ.',
            category: 'practice_quiz_setup',
          },
          {
            label: 'Step-by-step setup guide',
            prompt:
              'As an instructor, show me step-by-step how to create an ungraded Practice Quiz in New Quizzes.',
            category: 'practice_quiz_howto',
          },
        ],
      },
    ],
    Admin: [
      {
        id: 'admin_portfolio_eol',
        badge: `Admin Brief · ${dateLabel}`,
        priorityTag: 'Action Required',
        headline: 'Canvas Native Portfolio: End of Life',
        body: 'Legacy Native ePortfolios retire on December 30, 2026. Notify users to export older ePortfolio files and transition to Canvas Portfolio.',
        sourceTitle: latestRelease.title,
        sourceUrl: latestRelease.url,
      },
      {
        id: 'admin_rubrics_enforcement',
        badge: `Admin Brief · ${dateLabel}`,
        priorityTag: 'Action Required',
        headline: 'Enforcement of Enhanced Rubrics Feature Option',
        body: 'Enhanced Rubrics is enforced across all Canvas accounts with no migration required; classic rubrics and the feature toggle are now removed.',
        sourceTitle: latestRelease.title,
        sourceUrl: latestRelease.url,
      },
    ],
    Student: [
      {
        id: 'student_portfolio_eol',
        badge: `Student Update · ${dateLabel}`,
        priorityTag: 'Action Required',
        headline: 'Canvas Native Portfolio: End of Life',
        body: 'Legacy ePortfolios retire Dec 30, 2026—export older files now. For grade appeals or extensions, message your instructor in Canvas Inbox.',
        sourceTitle: latestRelease.title,
        sourceUrl: latestRelease.url,
      },
      buildEvergreenStudentGuardrail(latestRelease),
    ],
  };

  const studentFilterAudit: StudentFilterDecision[] = [
    {
      headline: 'Canvas Native Portfolio: End of Life',
      audienceTags: 'All Users',
      decision: 'kept',
      reason: 'High-priority End of Life / data-export impact for students',
    },
    {
      headline: 'Enforcement of Enhanced Rubrics Feature Option',
      audienceTags: 'Admin, Instructor, TA, Student',
      decision: 'suppressed',
      reason: 'Suppressed admin/faculty feature-option enforcement jargon',
    },
    {
      headline: 'New Quizzes: Bulk Download of File Submissions',
      audienceTags: 'Instructors',
      decision: 'suppressed',
      reason: 'Audience "Instructors" does not include Students',
    },
  ];

  return { byRole, studentFilterAudit };
}

function buildLivePayload(
  latestRelease: { title: string; url: string; date: string | null },
  features: ParsedFeature[]
): { byRole: ReleasesPayload['byRole']; studentFilterAudit: StudentFilterDecision[] } {
  const fallback = buildFallbackPayload(latestRelease);
  const dateLabel = latestRelease.date ?? 'Latest';

  if (features.length === 0) {
    return fallback;
  }

  const byRole = {} as Record<Role, RoleReleaseHighlight[]>;

  for (const role of ['Instructor', 'Admin'] as const) {
    const ranked = features
      .filter((feat) => matchesNonStudentRole(feat, role))
      .map((feat) => ({ feat, ...scoreFeature(feat, role) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    if (ranked.length === 0) {
      byRole[role] = fallback.byRole[role];
      continue;
    }

    byRole[role] = ranked.map(({ feat, tag }, idx) => ({
      id: `${role.toLowerCase()}_${toSnakeCase(feat.displayTitle, `item_${idx + 1}`)}`,
      badge:
        role === 'Instructor' ? `Live Release · ${dateLabel}` : `Admin Brief · ${dateLabel}`,
      priorityTag: tag ?? (idx === 0 ? 'Top Highlight' : undefined),
      headline: feat.displayTitle,
      body: feat.summary,
      sourceTitle: latestRelease.title,
      sourceUrl: latestRelease.url,
      ...(role === 'Instructor' ? { prompts: buildInstructorPrompts(feat, idx) } : {}),
    }));
  }

  const studentFilterAudit: StudentFilterDecision[] = [];
  const keptStudentFeatures: ParsedFeature[] = [];

  for (const feat of features) {
    const evaluation = evaluateStudentRelevance(feat);
    studentFilterAudit.push({
      headline: feat.displayTitle,
      audienceTags: feat.audienceTags || 'Unspecified',
      decision: evaluation.relevant ? 'kept' : 'suppressed',
      reason: evaluation.reason,
    });
    if (evaluation.relevant) {
      keptStudentFeatures.push(feat);
    }
  }

  const rankedStudents = keptStudentFeatures
    .map((feat) => ({ feat, ...scoreFeature(feat, 'Student') }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const studentItems: RoleReleaseHighlight[] = rankedStudents.map(({ feat, tag }, idx) => ({
    id: `student_${toSnakeCase(feat.displayTitle, `item_${idx + 1}`)}`,
    badge: `Student Update · ${dateLabel}`,
    priorityTag: tag ?? (idx === 0 ? 'Student Impact' : undefined),
    headline: feat.displayTitle,
    body: `${feat.summary} For grade appeals or extensions, message your instructor in Canvas Inbox.`,
    sourceTitle: latestRelease.title,
    sourceUrl: latestRelease.url,
  }));

  if (studentItems.length <= 1) {
    studentItems.push(buildEvergreenStudentGuardrail(latestRelease));
  }

  byRole.Student = studentItems;

  return { byRole, studentFilterAudit };
}

export async function GET() {
  const fetchedAt = new Date().toISOString();

  try {
    const res = await fetch(CATEGORY_URL, {
      headers: {
        'User-Agent': 'RoboPanda-ReleaseNotifier/1.0 (+https://localhost:3000)',
        Accept: 'text/html,application/xhtml+xml',
      },
      next: { revalidate: 3600 },
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const categoryHtml = await res.text();
    const links = extractReleaseLinks(categoryHtml);

    if (links.length === 0) {
      throw new Error('No release discussion links found in HTML');
    }

    const latestMainRelease =
      links.find((l) => /canvas release notes/i.test(l.title)) ?? links[0];

    let features: ParsedFeature[] = [];
    let summaryEngine: 'ai' | 'sentence_fallback' = 'sentence_fallback';

    try {
      const detailRes = await fetch(latestMainRelease.url, {
        headers: { 'User-Agent': 'RoboPanda-ReleaseNotifier/1.0' },
        next: { revalidate: 3600 },
      });
      if (detailRes.ok) {
        features = extractFeatureSections(await detailRes.text());
      }
    } catch {
      // Keep empty features; buildLivePayload falls back cleanly while preserving the live URL
    }

    if (features.length > 0) {
      const { summaries, usedAI } = await summarizeFeaturesWithAI(
        latestMainRelease.url,
        features
      );
      summaryEngine = usedAI ? 'ai' : 'sentence_fallback';
      features = features.map((feat) => ({
        ...feat,
        summary: summaries[feat.displayTitle] ?? firstCompleteSentence(feat.summary),
      }));
    }

    const { byRole, studentFilterAudit } = buildLivePayload(latestMainRelease, features);

    const payload: ReleasesPayload = {
      source: 'live',
      summaryEngine,
      fetchedAt,
      latestReleases: links,
      byRole,
      studentFilterAudit,
    };

    return NextResponse.json(payload);
  } catch {
    const fallbackMain = FALLBACK_RELEASES[0];
    const { byRole, studentFilterAudit } = buildFallbackPayload(fallbackMain);

    const payload: ReleasesPayload = {
      source: 'fallback',
      summaryEngine: 'sentence_fallback',
      fetchedAt,
      latestReleases: FALLBACK_RELEASES,
      byRole,
      studentFilterAudit,
    };

    return NextResponse.json(payload);
  }
}