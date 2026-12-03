'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { pendoShim, PendoSession } from '@/lib/pendo-shim';

const PERSONAS: Record<'Instructor' | 'Admin' | 'Student', PendoSession> = {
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

const ADMIN_ANNOUNCEMENT = `New in Canvas: Course Rubric Assistant in Robo_Panda!
Instructors can now draft 4-point assignment rubrics in seconds directly inside Canvas. All course prompts remain private to our institution, and nothing is published to students until you review and save it.`;

export default function PendoReleaseBar({
  onSelectPrompt,
}: {
  onSelectPrompt?: (prompt: string) => void;
}) {
  const [role, setRole] = useState<'Instructor' | 'Admin' | 'Student'>('Instructor');
  const [guideOpen, setGuideOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const [pollSubmitted, setPollSubmitted] = useState<string | null>(null);
  const guideOpenedAt = useRef<number>(Date.now());

  const activeGuideId =
    role === 'Instructor'
      ? 'guide_rubric_v2_chips'
      : role === 'Admin'
      ? 'guide_admin_rollout_kit'
      : 'guide_student_guardrail_v1';

  useEffect(() => {
    const session = PERSONAS[role];
    guideOpenedAt.current = Date.now();
    setGuideOpen(true);
    setCopied(false);
    setPollSubmitted(null);

    pendoShim.initialize(session).then(() => {
      pendoShim.recordGuide(activeGuideId, 'Displayed', { stepNumber: 1 });
    });
  }, [role, activeGuideId]);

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
    });
    if (onSelectPrompt) onSelectPrompt(promptText);
  };

  const handleCopyRollout = async () => {
    await navigator.clipboard.writeText(ADMIN_ANNOUNCEMENT);
    const elapsed = Date.now() - guideOpenedAt.current;
    pendoShim.recordGuide(activeGuideId, 'Action_Taken', { timeOnGuideMs: elapsed });
    pendoShim.track('admin_rollout_copied', {
      template_type: 'global_announcement',
      target_audience: 'faculty',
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

  return (
    <div className="w-full border-b border-slate-200 bg-slate-50 px-4 py-3 text-slate-800">
      {/* Top Demo Control Strip */}
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="rounded bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-800">
            Pendo-Spec Segment
          </span>
          {(['Instructor', 'Admin', 'Student'] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRole(r)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                role === r
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-300 hover:bg-slate-100'
              }`}
            >
              {r} ({PERSONAS[r].account.planLevel})
            </button>
          ))}
        </div>

        <Link
          href="/analytics"
          className="rounded-md bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
        >
          View Pendo Analytics & Data Audit →
        </Link>
      </div>

      {/* Role-Targeted In-App Guide */}
      {guideOpen && (
        <div className="mx-auto mt-3 max-w-5xl rounded-lg border border-indigo-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              {role === 'Instructor' && (
                <>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                      What&apos;s New · V2 Guide
                    </span>
                    <h3 className="text-sm font-bold text-slate-900">
                      Draft Course Rubrics in Seconds
                    </h3>
                  </div>
                  <p className="text-sm text-slate-600">
                    Describe an assignment goal and Robo_Panda builds a 4-point Canvas rubric you
                    can edit before students see it.{' '}
                    <span className="font-medium text-slate-700">
                      🔒 AI Nutrition Facts: Prompts stay private and never train external models.
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() =>
                        handlePromptChip(
                          'Draft a 4-point Canvas rubric for a 1,000-word undergraduate lab report.',
                          'rubric_draft'
                        )
                      }
                      className="rounded-full border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      ✨ Draft a lab report rubric
                    </button>
                    <button
                      onClick={() =>
                        handlePromptChip(
                          'Turn my syllabus learning outcomes into 3 weekly discussion prompts.',
                          'discussion_prompts'
                        )
                      }
                      className="rounded-full border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      ✨ Generate discussion prompts
                    </button>
                  </div>
                </>
              )}

              {role === 'Admin' && (
                <>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-800">
                      Admin Rollout Kit
                    </span>
                    <h3 className="text-sm font-bold text-slate-900">
                      Enabling Rubric Assistant for Your Faculty?
                    </h3>
                  </div>
                  <p className="text-sm text-slate-600">
                    Save time drafting release comms—copy this ready-to-share Canvas Global
                    Announcement explaining privacy guardrails and instructor controls.
                  </p>
                  <div className="pt-1">
                    <button
                      onClick={handleCopyRollout}
                      className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      {copied ? '✓ Copied Global Announcement!' : 'Copy Faculty Announcement Template'}
                    </button>
                  </div>
                </>
              )}

              {role === 'Student' && (
                <>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800">
                      Study Helper Tips
                    </span>
                    <h3 className="text-sm font-bold text-slate-900">
                      Need Syllabus Dates or Study Guides? Ask Away!
                    </h3>
                  </div>
                  <p className="text-sm text-slate-600">
                    Robo_Panda can explain course concepts and due dates.{' '}
                    <span className="italic text-slate-500">
                      For grade appeals, extensions, or locked quizzes, message your instructor in
                      Canvas Inbox.
                    </span>
                  </p>
                  <div className="flex items-center gap-2 pt-1 text-xs">
                    <span className="font-medium text-slate-700">Quick Poll — Is this clear?</span>
                    {pollSubmitted ? (
                      <span className="font-semibold text-emerald-700">
                        Thanks! Recorded: {pollSubmitted}
                      </span>
                    ) : (
                      <>
                        <button
                          onClick={() => handleStudentPoll('Resolved: Yes (Accurate & fast)')}
                          className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-100"
                        >
                          👍 Yes
                        </button>
                        <button
                          onClick={() => handleStudentPoll('Resolved: No (Needed instructor)')}
                          className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-100"
                        >
                          👎 Still confused
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            <button
              onClick={handleDismiss}
              aria-label="Dismiss guide"
              className="text-sm font-bold text-slate-400 hover:text-slate-600"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}