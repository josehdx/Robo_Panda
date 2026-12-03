export interface PendoSession {
  visitor: { id: string; role: 'Admin' | 'Instructor' | 'Student'; language?: string };
  account: { id: string; name: string; planLevel: 'Canvas_Core' | 'Canvas_Plus' | 'Canvas_Next' };
}

let activeSession: PendoSession | null = null;

export const pendoShim = {
  async initialize(session: PendoSession) {
    activeSession = session;
    await fetch('/api/pendo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'initialize', ...session }),
    });
  },

  async track(eventName: string, properties: Record<string, string | boolean | number> = {}) {
    if (!activeSession) return;
    return fetch('/api/pendo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'track',
        payload: {
          eventName,
          visitorId: activeSession.visitor.id,
          accountId: activeSession.account.id,
          properties,
        },
      }),
    });
  },

  async recordGuide(
    guideId: string,
    status: 'Displayed' | 'Advanced' | 'Action_Taken' | 'Completed' | 'Close_Button_Clicked' | 'Snoozed',
    extra: { stepNumber?: number; timeOnGuideMs?: number; pollResponse?: string } = {}
  ) {
    if (!activeSession) return;
    return fetch('/api/pendo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'guide_event',
        payload: {
          guideId,
          visitorId: activeSession.visitor.id,
          accountId: activeSession.account.id,
          status,
          stepNumber: extra.stepNumber ?? 1,
          timeOnGuideMs: extra.timeOnGuideMs,
          pollResponse: extra.pollResponse,
        },
      }),
    });
  },

  validateEnvironment() {
    console.table({
      visitor_id: activeSession?.visitor.id,
      visitor_role: activeSession?.visitor.role,
      account_id: activeSession?.account.id,
      account_planLevel: activeSession?.account.planLevel,
      sdk_mode: 'Robo_Panda Local Pendo-Spec SDK v1.0',
    });
    return activeSession;
  },
};

if (typeof window !== 'undefined') {
  (window as unknown as { pendo: typeof pendoShim }).pendo = pendoShim;
}