import { NextRequest, NextResponse } from 'next/server';
import { db as prisma } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

type ExportType = 'guide_events' | 'track_events' | 'dirty_audit';

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);

  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function toCsv(rows: Record<string, unknown>[], fallbackHeaders: string[]): string {
  const headers = rows.length > 0 ? Object.keys(rows[0]) : fallbackHeaders;
  const lines = [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export async function GET(request: NextRequest) {
  const typeParam = request.nextUrl.searchParams.get('type') ?? 'track_events';
  const type: ExportType =
    typeParam === 'guide_events' || typeParam === 'dirty_audit'
      ? typeParam
      : 'track_events';

  const dateStamp = new Date().toISOString().slice(0, 10);

  let csv = '';
  let filename = '';

  if (type === 'guide_events') {
    const rows = await prisma.pendoGuideEvent.findMany({
      orderBy: { timestamp: 'desc' },
    });
    csv = toCsv(rows as unknown as Record<string, unknown>[], [
      'id',
      'guideId',
      'visitorId',
      'accountId',
      'status',
      'stepNumber',
      'timeOnGuideMs',
      'pollResponse',
      'timestamp',
    ]);
    filename = `robo_panda_guide_events_${dateStamp}.csv`;
  } else if (type === 'dirty_audit') {
    const rows = await prisma.pendoTrackEvent.findMany({
      where: { isDirtyData: true },
      orderBy: { timestamp: 'desc' },
    });
    csv = toCsv(rows as unknown as Record<string, unknown>[], [
      'id',
      'eventName',
      'visitorId',
      'accountId',
      'properties',
      'isDirtyData',
      'validationNote',
      'timestamp',
    ]);
    filename = `robo_panda_dirty_audit_${dateStamp}.csv`;
  } else {
    const rows = await prisma.pendoTrackEvent.findMany({
      orderBy: { timestamp: 'desc' },
    });
    csv = toCsv(rows as unknown as Record<string, unknown>[], [
      'id',
      'eventName',
      'visitorId',
      'accountId',
      'properties',
      'isDirtyData',
      'validationNote',
      'timestamp',
    ]);
    filename = `robo_panda_track_events_${dateStamp}.csv`;
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}