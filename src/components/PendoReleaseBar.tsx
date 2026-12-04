'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { pendoShim, PendoSession } from '@/lib/pendo-shim';

type Role = 'Instructor' | 'Admin' | 'Student';

interface RoleReleaseHighlight {
  id: string;
  badge: string;
  headline: string;
  body: string;
  priorityTag?: string;
  sourceTitle: string;
  sourceUrl: string;
  prompts?: { label: string; prompt: string; category?: string }[];
}

interface ReleasesPayload {
  source: 'live' | 'fallback';
  fetchedAt: string;
  latestReleases: { title: string; url: string; date: string | null }[];
  byRole: Record<Role, RoleReleaseHighlight[]>;
}

const PERSONAS: Record<Role, PendoSession> = {
  Instructor: {
    visitor: { id: 'vis_demo_instructor', role: 'Instructor', language: 'en' },
    account: { id: 'acct_uni_leeds', name: 'University of Leeds', planLevel: 'Canvas_Next' },
  },
  Admin: {
    visitor: { id: 'vis_demo_admin', role: 'Admin', language: 'en' },
    account: { id: 'acct_uni_leeds', name: 'University of Leeds', planLevel: 'Canvas_Next' },
  },
  Student: {
    visitor: { id: 'vis_demo_student', role: 'Student', language: 'en' },
    account: { id: 'acct_metro_cc', name: 'Metro Community College', planLevel: 'Canvas_Core' },
  },
};

const DEFAULT_RELEASES: ReleasesPayload = {
  source: 'fallback',
  fetchedAt: '',
  latestReleases: [
    {
      title: 'Canvas Release Notes (2026-12-19)',
      url: 'https://community.instructure.com/en/instructure/categories/canvas-release-notes',
      date: '2026-12-19',
    },
  ],
  byRole: {
    Instructor: [
      {
        id: 'inst_enhanced_rubrics',
        badge: 'Canvas Release · 2026-12-19',
        priorityTag: 'Grading Impact',
        headline: 'Enhanced Rubrics Enforced Across All Courses',
        body: 'Classic rubrics are now retired in favor of Enhanced Rubrics, bringing faster criterion editing, reusable rubric templates, and cleaner SpeedGrader scoring.',
        sourceTitle: 'Canvas Release Notes (2026-12-19)',
        sourceUrl:
          'https://community.instructure.com/en/instructure/categories/canvas-release-notes',
        prompts: [
          {
            label: 'Draft a 4-point Enhanced Rubric',
            prompt:
              'Draft a 4-point Canvas Enhanced Rubric for a 1,000-word undergraduate lab report.',
            category: 'rubric_draft',
          },
          {
            label: 'What changed from Classic Rubrics?',
            prompt:
              'What are the key differences between Classic Rubrics and Enhanced Rubrics in Canvas?',
            category: 'enhanced_rubrics_diff',
          },
        ],
      },
    ],
    Admin: [
      {
        id: 'admin_portfolio_eol',
        badge: 'Admin Brief · 2026-12-19',
        priorityTag: 'Action Required',
        headline: 'Canvas Native Portfolio End of Life (Dec 30, 2026)',
        body: 'Legacy Native ePortfolios reach End of Life on December 30, 2026. Notify faculty and students to export legacy portfolio zip files and transition to Canvas Portfolio.',
        sourceTitle: 'Canvas Release Notes (2026-12-19)',
        sourceUrl:
          'https://community.instructure.com/en/instructure/categories/canvas-release-notes',
      },
    ],
    Student: [
      {
        id: 'student_practice_quizzes',
        badge: 'Student Update · 2026-12-19',
        priorityTag: 'Assessment Update',
        headline: 'Practice Quizzes & Save-and-Exit Quiz Confirmation',
        body: 'New Quizzes now supports ungraded Practice Quizzes and prompts before you exit an active attempt. For grade appeals or extensions, message your instructor in Canvas Inbox.',
        sourceTitle: 'Canvas Release Notes (2026-12-19)',
        sourceUrl:
          'https://community.instructure.com/en/instructure/categories/canvas-release-notes',
      },
    ],
  },
};

function toSnakeCaseCategory(label: string, fallbackIndex: number): string {
  const cleaned = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

  if (!cleaned || /^[0-9]/.test(cleaned)) {
    return `release_prompt_${fallbackIndex + 1}`;
  }
  return cleaned;
}

export default function PendoReleaseBar({
  onSelectPrompt,
}: {
  onSelectPrompt?: (prompt: string) => void;
}) {
  const [role, setRole] = useState<Role>('Instructor');
  const [itemIndex, setItemIndex] = useState(0);
  const [guideOpen, setGuideOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const [pollSubmitted, setPollSubmitted] = useState<string | null>(null);
  const [releaseData, setReleaseData] = useState<ReleasesPayload>(DEFAULT_RELEASES);
  const [loadingRelease, setLoadingRelease] = useState(true);
  const guideOpenedAt = useRef<number>(Date.now());

  const activeGuideId =
    role === 'Instructor'
      ? 'guide_rubric_v2_chips'
      : role === 'Admin'
      ? 'guide_admin_rollout_kit'
      : 'guide_student_guardrail_v1';

  const roleItems = releaseData.byRole[role] ?? DEFAULT_RELEASES.byRole[role];
  const safeIndex = itemIndex < roleItems.length ? itemIndex : 0;
  const activeRelease = roleItems[safeIndex] ?? roleItems[0];

  useEffect(() => {
    let cancelled = false;

    fetch('/api/releases')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<ReleasesPayload>;
      })
      .then((data) => {
        if (!cancelled && data?.byRole) {
          setReleaseData(data);
        }
      })
      .catch((err) => {
        console.warn('[PendoReleaseBar] Using fallback release highlights:', err);
      })
      .finally(() => {
        if (!cancelled) setLoadingRelease(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const session = PERSONAS[role];
    guideOpenedAt.current = Date.now();
    setItemIndex(0);
    setGuideOpen(true);
    setCopied(false);
    setPollSubmitted(null);

    pendoShim.initialize(session).then(() => {
      pendoShim.recordGuide(activeGuideId, 'Displayed', { stepNumber: 1 });
    });
  }, [role, activeGuideId]);

  const handleCycleItem = (direction: -1 | 1) => {
    if (roleItems.length <= 1) return;
    const nextIndex = (safeIndex + direction + roleItems.length) % roleItems.length;
    const nextItem = roleItems[nextIndex];
    setItemIndex(nextIndex);
    setCopied(false);

    pendoShim.track('release_item_switched', {
      visitor_role: role.toLowerCase(),
      item_position: nextIndex + 1,
      total_items: roleItems.length,
      release_item_id: nextItem.id,
      release_source: releaseData.source,
    });
  };

  const handleDismiss = () => {
    const elapsed = Date.now() - guideOpenedAt.current;
    pendoShim.recordGuide(activeGuideId, 'Close_Button_Clicked', { timeOnGuideMs: elapsed });
    setGuideOpen(false);
  };

  const handlePromptChip = (promptText: string, category: string) => {
    const elapsed = Date.now() - guideOpenedAt.current;
    pendoShim.recordGuide(activeGuideId, 'Action_Taken', { timeOnGuideMs: elapsed });
    pendoShim.track('starter_prompt_clicked', {
      prompt_category: category,
      canvas_surface: 'robo_panda_chat',
      release_item_id: activeRelease.id,
      release_source: releaseData.source,
    });
    if (onSelectPrompt) onSelectPrompt(promptText);
  };

  const handleCopyRollout = async () => {
    const announcementText = `${activeRelease.sourceTitle} — ${activeRelease.headline}
${activeRelease.body}

Full Instructure Release Notes: ${activeRelease.sourceUrl}`;

    await navigator.clipboard.writeText(announcementText);
    const elapsed = Date.now() - guideOpenedAt.current;
    pendoShim.recordGuide(activeGuideId, 'Action_Taken', { timeOnGuideMs: elapsed });
    pendoShim.track('admin_rollout_copied', {
      template_type: 'global_announcement',
      target_audience: 'faculty',
      release_item_id: activeRelease.id,
      release_source: releaseData.source,
    });
    setCopied(true);
  };

  const handleStudentPoll = (answer: string) => {
    const elapsed = Date.now() - guideOpenedAt.current;
    pendoShim.recordGuide(activeGuideId, 'Completed', {
      timeOnGuideMs: elapsed,
      pollResponse: answer,
    });
    setPollSubmitted(answer);
  };

  const handleReleaseLinkClick = () => {
    pendoShim.track('release_notes_link_clicked', {
      visitor_role: role.toLowerCase(),
      release_title: activeRelease.sourceTitle,
      release_item_id: activeRelease.id,
      release_source: releaseData.source,
    });
  };

  const badgeColors: Record<Role, string> = {
    Instructor: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
    Admin: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200',
    Student: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  };

  return (
    <div className="w-full border-b border-slate-200 bg-slate-50 px-4 py-3 text-slate-800 dark:border-gray-800 dark:bg-gray-900/80 dark:text-gray-100">
      {/* Top Demo Control Strip */}
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200">
            Pendo-Spec Segment
          </span>
          {(['Instructor', 'Admin', 'Student'] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRole(r)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                role === r
                  ? 'bg-slate-900 text-white dark:bg-indigo-500'
                  : 'border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
              }`}
            >
              {r} ({PERSONAS[r].account.planLevel})
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              loadingRelease
                ? 'bg-slate-200 text-slate-600 dark:bg-gray-800 dark:text-gray-400'
                : releaseData.source === 'live'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
            }`}
          >
            {loadingRelease
              ? 'Syncing Instructure...'
              : releaseData.source === 'live'
              ? '● Live Instructure Feed'
              : '● Verified Release Snapshot'}
          </span>

          <Link
            href="/analytics"
            className="rounded-md bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
          >
            View Pendo Analytics &amp; Data Audit →
          </Link>
        </div>
      </div>

      {/* Role-Targeted In-App Guide */}
      {guideOpen && activeRelease && (
        <div className="mx-auto mt-3 max-w-5xl rounded-lg border border-indigo-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-900">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badgeColors[role]}`}
                >
                  {activeRelease.badge}
                </span>

                {activeRelease.priorityTag && (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 dark:bg-rose-900/40 dark:text-rose-200">
                    ★ {activeRelease.priorityTag}
                  </span>
                )}

                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {activeRelease.headline}
                </h3>

                <a
                  href={activeRelease.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleReleaseLinkClick}
                  className="text-xs font-medium text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400"
                >
                  {activeRelease.sourceTitle} ↗
                </a>
              </div>

              <p className="text-sm text-slate-600 dark:text-gray-300">{activeRelease.body}</p>

              {/* Instructor Starter Prompt Chips */}
              {role === 'Instructor' &&
                activeRelease.prompts &&
                activeRelease.prompts.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {activeRelease.prompts.map((item, idx) => {
                      const category = item.category ?? toSnakeCaseCategory(item.label, idx);
                      return (
                        <button
                          key={item.label}
                          onClick={() => handlePromptChip(item.prompt, category)}
                          className="rounded-full border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
                        >
                          ✨ {item.label}
                        </button>
                      );
                    })}
                  </div>
                )}

              {/* Admin Rollout Copy Button */}
              {role === 'Admin' && (
                <div className="pt-1">
                  <button
                    onClick={handleCopyRollout}
                    className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    {copied
                      ? '✓ Copied Release Announcement!'
                      : 'Copy Faculty Release Announcement'}
                  </button>
                </div>
              )}

              {/* Student Deflection Quick Poll */}
              {role === 'Student' && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                  <span className="font-medium text-slate-700 dark:text-gray-300">
                    Quick Poll — Is this release note clear?
                  </span>
                  {pollSubmitted ? (
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Thanks! Recorded: {pollSubmitted}
                    </span>
                  ) : (
                    <>
                      <button
                        onClick={() => handleStudentPoll('Resolved: Yes (Accurate & fast)')}
                        className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-100 dark:border-gray-600 dark:hover:bg-gray-800"
                      >
                        👍 Yes
                      </button>
                      <button
                        onClick={() => handleStudentPoll('Resolved: No (Needed instructor)')}
                        className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-100 dark:border-gray-600 dark:hover:bg-gray-800"
                      >
                        👎 Still confused
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Right-Side Controls: Multi-Item Switcher + Dismiss */}
            <div className="flex shrink-0 items-center gap-2">
              {roleItems.length > 1 && (
                <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs dark:border-gray-700 dark:bg-gray-800">
                  <button
                    onClick={() => handleCycleItem(-1)}
                    aria-label="Previous release update"
                    className="rounded px-1 text-slate-600 hover:bg-slate-200 dark:text-gray-300 dark:hover:bg-gray-700"
                  >
                    ←
                  </button>
                  <span className="min-w-[3.2rem] text-center font-medium text-slate-700 dark:text-gray-200">
                    {safeIndex + 1} of {roleItems.length}
                  </span>
                  <button
                    onClick={() => handleCycleItem(1)}
                    aria-label="Next release update"
                    className="rounded px-1 text-slate-600 hover:bg-slate-200 dark:text-gray-300 dark:hover:bg-gray-700"
                  >
                    →
                  </button>
                </div>
              )}

              <button
                onClick={handleDismiss}
                aria-label="Dismiss guide"
                className="text-sm font-bold text-slate-400 hover:text-slate-600 dark:text-gray-500 dark:hover:text-gray-300"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}