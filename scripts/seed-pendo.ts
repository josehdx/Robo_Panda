import 'dotenv/config';
import { db as prisma } from '../src/lib/server/db';

async function main() {
  // Clean previous Pendo demo data so you can re-run safely anytime
  await prisma.pendoGuideEvent.deleteMany();
  await prisma.pendoTrackEvent.deleteMany();
  await prisma.pendoVisitor.deleteMany();
  await prisma.pendoAccount.deleteMany();

  const accounts = [
    { id: 'acct_uni_leeds', name: 'University of Leeds', planLevel: 'Canvas_Next' },
    { id: 'acct_budapest_tech', name: 'Budapest University of Technology', planLevel: 'Canvas_Plus' },
    { id: 'acct_metro_cc', name: 'Metro Community College', planLevel: 'Canvas_Core' },
  ];

  for (const acc of accounts) {
    await prisma.pendoAccount.create({ data: acc });
  }

  // Seed 90 visitors: 15 Admins, 40 Instructors, 35 Students
  for (let i = 1; i <= 90; i++) {
    const role = i <= 15 ? 'Admin' : i <= 55 ? 'Instructor' : 'Student';
    const accountId = accounts[i % 3].id;
    const visitorId = `vis_${role.toLowerCase()}_${i}`;

    await prisma.pendoVisitor.create({
      data: { id: visitorId, role, accountId },
    });

    // INSTRUCTOR COHORT: V1 (3-Step Modal Failure) vs V2 (Concise Card + Prompt Chips)
    if (role === 'Instructor') {
      const dismissedV1 = i % 3 !== 0; // ~67% dismissed Step 1 in Week 1
      await prisma.pendoGuideEvent.create({
        data: {
          guideId: 'guide_rubric_v1_modal',
          visitorId,
          accountId,
          status: dismissedV1 ? 'Close_Button_Clicked' : 'Completed',
          stepNumber: 1,
          timeOnGuideMs: dismissedV1 ? 1650 + (i * 20) : 13800,
          pollResponse: dismissedV1 ? 'Resolved: No (Too vague)' : 'Resolved: Yes',
          timestamp: new Date(Date.now() - 10 * 86400000),
        },
      });

      const engagedV2 = i % 4 !== 0; // 75% clicked a starter prompt chip in Week 2
      await prisma.pendoGuideEvent.create({
        data: {
          guideId: 'guide_rubric_v2_chips',
          visitorId,
          accountId,
          status: engagedV2 ? 'Action_Taken' : 'Close_Button_Clicked',
          stepNumber: 1,
          timeOnGuideMs: engagedV2 ? 5900 + (i * 30) : 2800,
          pollResponse: engagedV2 ? 'Resolved: Yes (Accurate & fast)' : 'Resolved: No (Needed instructor)',
          timestamp: new Date(Date.now() - 2 * 86400000),
        },
      });

      if (engagedV2) {
        await prisma.pendoTrackEvent.create({
          data: {
            eventName: 'starter_prompt_clicked',
            visitorId,
            accountId,
            properties: { prompt_category: 'rubric_draft', canvas_surface: 'assignments' },
            timestamp: new Date(Date.now() - 2 * 86400000),
          },
        });
      }
    }

    // ADMIN COHORT: Copying the Faculty Rollout Template
    if (role === 'Admin' && i % 2 === 0) {
      await prisma.pendoTrackEvent.create({
        data: {
          eventName: 'admin_rollout_copied',
          visitorId,
          accountId,
          properties: { template_type: 'global_announcement', target_audience: 'faculty' },
          timestamp: new Date(Date.now() - 3 * 86400000),
        },
      });
    }

    // STUDENT COHORT: Guardrail Banner & End-Chat Micro-Poll
    if (role === 'Student') {
      const helpful = i % 5 !== 0; // 80% helpful once expectations are set
      await prisma.pendoGuideEvent.create({
        data: {
          guideId: 'guide_student_guardrail_v1',
          visitorId,
          accountId,
          status: 'Displayed',
          stepNumber: 1,
          timeOnGuideMs: 4100,
          pollResponse: helpful ? 'Resolved: Yes (Accurate & fast)' : 'Resolved: No (Needed instructor)',
          timestamp: new Date(Date.now() - 1 * 86400000),
        },
      });
    }
  }

  // Seed 3 Intentional "Dirty Data" Events from Week 1 to showcase Data Governance
  const dirtySamples = [
    {
      eventName: 'PandaBotClick', // Violates snake_case object_action convention
      visitorId: 'vis_instructor_20',
      accountId: 'acct_uni_leeds',
      properties: { '1st_query': 'rubric', error: 'none' },
      isDirtyData: true,
      validationNote: 'Invalid schema format for property "1st_query"; Reserved property name "error" used',
    },
    {
      eventName: 'bot_opened',
      visitorId: 'vis_instructor_22',
      accountId: 'acct_budapest_tech',
      properties: { __internal_role: 'teacher' },
      isDirtyData: true,
      validationNote: 'Double underscore in "__internal_role"',
    },
    {
      eventName: 'prompt_submitted',
      visitorId: 'vis_student_60',
      accountId: 'acct_metro_cc',
      properties: { 'course-id': 'BIO-101' },
      isDirtyData: true,
      validationNote: 'Invalid schema format for property "course-id" (hyphens disallowed in Pendo)',
    },
  ];

  for (const sample of dirtySamples) {
    await prisma.pendoTrackEvent.create({
      data: { ...sample, timestamp: new Date(Date.now() - 11 * 86400000) },
    });
  }

  console.log('✅ Seeded 90 Canvas visitors, Guide V1/V2 experiments, and Data Audit samples!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());