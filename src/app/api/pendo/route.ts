import { NextResponse } from 'next/server';
import { db as prisma } from '@/lib/server/db';
const PENDO_PROP_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/;

function auditEventProperties(props: Record<string, unknown>): { isDirty: boolean; notes: string[] } {
  const notes: string[] = [];
  for (const key of Object.keys(props)) {
    if (key === 'error') notes.push(`Reserved property name "error" used`);
    if (key.startsWith('__') || key.endsWith('__')) notes.push(`Double underscore in "${key}"`);
    if (!PENDO_PROP_REGEX.test(key)) notes.push(`Invalid schema format for property "${key}"`);
  }
  return { isDirty: notes.length > 0, notes };
}

export async function POST(req: Request) {
  const body = await req.json();

  if (body.type === 'initialize') {
    const { visitor, account } = body;
    await prisma.pendoAccount.upsert({
      where: { id: account.id },
      update: { name: account.name, planLevel: account.planLevel },
      create: { id: account.id, name: account.name, planLevel: account.planLevel },
    });
    await prisma.pendoVisitor.upsert({
      where: { id: visitor.id },
      update: { role: visitor.role, language: visitor.language || 'en', lastVisit: new Date() },
      create: { id: visitor.id, role: visitor.role, language: visitor.language || 'en', accountId: account.id },
    });
    return NextResponse.json({ ok: true });
  }

  if (body.type === 'guide_event') {
    const event = await prisma.pendoGuideEvent.create({ data: body.payload });
    return NextResponse.json({ ok: true, id: event.id });
  }

  if (body.type === 'track') {
    const { eventName, visitorId, accountId, properties = {} } = body.payload;
    const audit = auditEventProperties(properties);
    const event = await prisma.pendoTrackEvent.create({
      data: {
        eventName,
        visitorId,
        accountId,
        properties,
        isDirtyData: audit.isDirty,
        validationNote: audit.notes.length ? audit.notes.join('; ') : null,
      },
    });
    return NextResponse.json({ ok: true, id: event.id, audit });
  }

  return NextResponse.json({ error: 'Invalid payload type' }, { status: 400 });
}