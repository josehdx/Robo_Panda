import Link from 'next/link';
import { db as prisma } from '@/lib/server/db';
export const dynamic = 'force-dynamic';

export default async function AnalyticsDashboard() {
  const [guideEvents, trackEvents, visitorCount] = await Promise.all([
    prisma.pendoGuideEvent.findMany(),
    prisma.pendoTrackEvent.findMany({ orderBy: { timestamp: 'desc' } }),
    prisma.pendoVisitor.count(),
  ]);

  const summarizeGuide = (guideId: string) => {
    const rows = guideEvents.filter((e) => e.guideId === guideId);
    const total = rows.length || 1;
    const engaged = rows.filter(
      (e) => e.status === 'Action_Taken' || e.status === 'Completed'
    ).length;
    const dismissed = rows.filter((e) => e.status === 'Close_Button_Clicked').length;
    const avgTimeSec = (
      rows.reduce((acc, r) => acc + (r.timeOnGuideMs ?? 0), 0) /
      total /
      1000
    ).toFixed(1);
    return {
      views: rows.length,
      engagedPct: Math.round((engaged / total) * 100),
      dismissedPct: Math.round((dismissed / total) * 100),
      avgTimeSec,
    };
  };

  const v1 = summarizeGuide('guide_rubric_v1_modal');
  const v2 = summarizeGuide('guide_rubric_v2_chips');
  const adminCopies = trackEvents.filter((t) => t.eventName === 'admin_rollout_copied').length;
  const dirtyEvents = trackEvents.filter((t) => t.isDirtyData);

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6 text-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-2xl font-bold">Robo_Panda · In-App Content &amp; Pendo Telemetry</h1>
          <p className="text-sm text-slate-600">
            Active Cohort: {visitorCount} Canvas Visitors across 3 Institutions (Core, Plus, Next)
          </p>
        </div>
        <Link
          href="/"
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
        >
          ← Back to Robo_Panda Chat
        </Link>
      </div>

      {/* 1. Content Iteration Comparison */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">
            1. Instructor Guide Iteration: V1 Modal vs. V2 Prompt Chips
          </h2>
          <a
            href="/api/pendo/export?type=guide_events"
            download
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50"
          >
            ↓ Export Guide Events CSV
          </a>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-4">
            <span className="text-xs font-bold uppercase text-rose-700">Week 1 Baseline (V1)</span>
            <h3 className="mt-1 font-semibold">3-Step Technical Onboarding Modal</h3>
            <p className="mt-1 text-xs text-slate-600">
              Verbose explanation of RAG architecture blocked busy instructors mid-grading.
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded bg-white p-2 shadow-sm">
                <div className="text-xl font-bold text-rose-600">{v1.dismissedPct}%</div>
                <div className="text-[11px] text-slate-500">Step-1 Dismissed</div>
              </div>
              <div className="rounded bg-white p-2 shadow-sm">
                <div className="text-xl font-bold">{v1.engagedPct}%</div>
                <div className="text-[11px] text-slate-500">Completed</div>
              </div>
              <div className="rounded bg-white p-2 shadow-sm">
                <div className="text-xl font-bold">{v1.avgTimeSec}s</div>
                <div className="text-[11px] text-slate-500">Avg Time on Guide</div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4">
            <span className="text-xs font-bold uppercase text-emerald-700">Week 2 Iteration (V2)</span>
            <h3 className="mt-1 font-semibold">35-Word Value Banner + Starter Prompt Chips</h3>
            <p className="mt-1 text-xs text-slate-600">
              Focused on rubric time-savings, AI Nutrition Facts privacy note, and 1-click prompts.
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded bg-white p-2 shadow-sm">
                <div className="text-xl font-bold text-emerald-600">{v2.engagedPct}%</div>
                <div className="text-[11px] text-slate-500">Action Taken</div>
              </div>
              <div className="rounded bg-white p-2 shadow-sm">
                <div className="text-xl font-bold">{v2.dismissedPct}%</div>
                <div className="text-[11px] text-slate-500">Dismissed</div>
              </div>
              <div className="rounded bg-white p-2 shadow-sm">
                <div className="text-xl font-bold">{v2.avgTimeSec}s</div>
                <div className="text-[11px] text-slate-500">Avg Time on Guide</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Customer Rollout Enablement */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">2. Admin Enablement (&quot;Helping Customers Share&quot;)</h2>
          <a
            href="/api/pendo/export?type=track_events"
            download
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50"
          >
            ↓ Export All Track Events CSV
          </a>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Canvas Admins who copied the pre-written Global Faculty Announcement template:{' '}
          <strong className="text-indigo-700">{adminCopies} Admins</strong> (`admin_rollout_copied`
          track event).
        </p>
      </section>

      {/* 3. Data Hygiene & Governance Audit */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">
            3. Pendo Track Event Governance Audit (Dirty Data Caught)
          </h2>
          <a
            href="/api/pendo/export?type=dirty_audit"
            download
            className="rounded-md border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 shadow-xs hover:bg-rose-100"
          >
            ↓ Export Dirty Audit CSV
          </a>
        </div>
        <p className="text-sm text-slate-600">
          Automated validation checks incoming Track Events against Pendo schema rules (`snake_case`
          naming, no leading digits, no hyphens, no reserved `error` keys).
        </p>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-700">
              <tr>
                <th className="p-2.5">Event Name</th>
                <th className="p-2.5">Visitor</th>
                <th className="p-2.5">Raw Properties</th>
                <th className="p-2.5">Audit Flag</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {dirtyEvents.map((ev) => (
                <tr key={ev.id} className="bg-amber-50/40">
                  <td className="p-2.5 font-mono font-semibold text-rose-700">{ev.eventName}</td>
                  <td className="p-2.5 font-mono">{ev.visitorId}</td>
                  <td className="p-2.5 font-mono text-slate-600">
                    {JSON.stringify(ev.properties)}
                  </td>
                  <td className="p-2.5 text-rose-700">{ev.validationNote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}