# Robo_Panda Pendo-Spec Implementation: Detailed Walkthrough of the 4 Phases

This guide documents how the Pendo-Spec telemetry, role-segmented in-app guidance, cohort seeding, and analytics reporting layers are structured on top of the `robo_panda` Next.js and Neon PostgreSQL application.

---

## Phase 1: Database Schema & Pendo-Spec SDK

Phase 1 establishes the relational data model in PostgreSQL (`neondb` via Prisma) and provides a client-side `pendoShim` (`window.pendo`) plus a server ingestion endpoint (`/api/pendo`) that validates event hygiene.

### 1. Relational Data Models (`prisma/schema.prisma`)
Four models were added alongside the existing `User` model and pushed to Neon using `npx prisma db push` and `npx prisma generate`:

* **`PendoAccount`:** Represents an institution or school account.
  * `id` (`String`, `@id`): Account identifier (e.g., `acct_uni_leeds`, `acct_budapest_tech`, `acct_metro_cc`).
  * `name` (`String`): Institution name.
  * `planLevel` (`String`): Canvas tier context (e.g., `Canvas_Core`, `Canvas_Plus`, `Canvas_Next`).
  * `createdAt` (`DateTime`, `@default(now())`) and `visitors` (`PendoVisitor[]`).
* **`PendoVisitor`:** Represents an individual user within an account.
  * `id` (`String`, `@id`): Visitor identifier (e.g., `vis_demo_instructor`, `vis_demo_admin`, `vis_demo_student`).
  * `role` (`String`): Persona role (`Admin`, `Instructor`, or `Student`).
  * `language` (`String`, `@default("en")`): Locale/language code.
  * `accountId` (`String`) & `account` (`PendoAccount`): Foreign relation to the parent account.
  * `firstVisit` (`DateTime`), `lastVisit` (`DateTime`), `guideEvents` (`PendoGuideEvent[]`), and `trackEvents` (`PendoTrackEvent[]`).
* **`PendoGuideEvent`:** Tracks in-app guide exposure, interaction outcomes, dwell time, and poll feedback.
  * `id` (`String`, `@id`, `@default(cuid())`).
  * `guideId` (`String`): Identifier for the guide variant (e.g., `guide_rubric_v1_modal`, `guide_rubric_v2_chips`, `guide_admin_rollout_kit`, `guide_student_guardrail_v1`).
  * `visitorId` (`String`) & `visitor` (`PendoVisitor`) and `accountId` (`String`).
  * `status` (`String`): Pendo-style guide status such as `Displayed`, `Advanced`, `Action_Taken`, `Completed`, `Close_Button_Clicked`, or `Snoozed`.
  * `stepNumber` (`Int`, `@default(1)`).
  * `timeOnGuideMs` (`Int?`): Elapsed milliseconds on the guide when an action, completion, or dismissal occurs (`NULL` on initial `Displayed`).
  * `pollResponse` (`String?`): Optional micro-poll response string.
  * `timestamp` (`DateTime`, `@default(now())`).
* **`PendoTrackEvent`:** Captures custom product/behavioral events and stores schema audit results.
  * `id` (`String`, `@id`, `@default(cuid())`).
  * `eventName` (`String`): Event identifier (e.g., `starter_prompt_clicked`, `admin_rollout_copied`, `prompt_submitted`, `human_escalation_clicked`).
  * `visitorId` (`String`) & `visitor` (`PendoVisitor`) and `accountId` (`String`).
  * `properties` (`Json`): Event property payload.
  * `isDirtyData` (`Boolean`, `@default(false)`): Set to `true` when property keys fail schema rules.
  * `validationNote` (`String?`): Human-readable explanation of detected property issues.
  * `timestamp` (`DateTime`, `@default(now())`).

### 2. Client SDK Shim (`src/lib/pendo-shim.ts`)
`pendoShim` mirrors Pendo's client-side API contract in the browser and attaches itself to `window.pendo`:

* `initialize(session)`: Stores the active `visitor` and `account` session in memory and `POST`s `{ type: "initialize", visitor, account }` to `/api/pendo`.
* `track(eventName, properties)`: Sends `{ type: "track", payload: { eventName, visitorId, accountId, properties } }` to `/api/pendo` for the active session.
* `recordGuide(guideId, status, extra)`: Sends `{ type: "guide_event", payload: { guideId, visitorId, accountId, status, stepNumber, timeOnGuideMs, pollResponse } }` to `/api/pendo`.
* `validateEnvironment()`: Logs a DevTools `console.table` of the active `visitor_id`, `visitor_role`, `account_id`, `account_planLevel`, and `sdk_mode`.

### 3. Ingestion & Hygiene Audit Route (`src/app/api/pendo/route.ts`)
Using `db` from `@/lib/server/db` (which enforces `server-only` and connects to Neon), the `POST` handler processes three payload types:

* `initialize`: Upserts the `PendoAccount` and `PendoVisitor` records (updating `lastVisit` on repeat visits).
* `guide_event`: Inserts a new `PendoGuideEvent` row.
* `track`: Runs `auditEventProperties(properties)` against Pendo-style property constraints:
  * Rejects/flags reserved property name `"error"`.
  * Flags leading or trailing double underscores (`__`).
  * Validates keys against `/^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/` (catching leading digits, hyphens, special characters, or keys longer than 32 characters).
  * Stores `isDirtyData` and `validationNote` directly on the `PendoTrackEvent` record.

---

## Phase 2: In-App Guides, UX Copy & Role Segmentation

Phase 2 delivers role-aware in-app guidance and connects guide interactions directly to the `robo_panda` chat experience (`src/components/PendoReleaseBar.tsx` and `src/app/page.tsx`).

### 1. Persona Switcher & Session Lifecycle
* A persona bar lets you switch between **Instructor (`Canvas_Next`)**, **Admin (`Canvas_Next`)**, and **Student (`Canvas_Core`)**, plus navigate to `/analytics`.
* Switching personas resets guide state, records a fresh `guideOpenedAt` timestamp, calls `pendoShim.initialize(session)`, and logs `recordGuide(activeGuideId, "Displayed", { stepNumber: 1 })`.
* Dismissing a guide via `✕` records `Close_Button_Clicked` with `timeOnGuideMs: Date.now() - guideOpenedAt.current`.

### 2. Role-Specific UX Copy & Actions
* **Instructor (`guide_rubric_v2_chips`):**
  * Presents a concise release card (*"Draft Course Rubrics in Seconds"*) with an AI privacy note (*"Prompts stay private and never train external models"*).
  * Provides one-click starter prompt chips (`Draft a lab report rubric`, `Generate discussion prompts`) that record `Action_Taken` with `timeOnGuideMs`, fire `pendoShim.track("starter_prompt_clicked", ...)`, and pass the prompt text into `submitPromptText(...)`.
* **Admin (`guide_admin_rollout_kit`):**
  * Provides a **Copy Faculty Announcement Template** button that copies a ready-to-share announcement to the clipboard, records `Action_Taken` with `timeOnGuideMs`, and fires `pendoShim.track("admin_rollout_copied", { template_type: "global_announcement", target_audience: "faculty" })`.
* **Student (`guide_student_guardrail_v1`):**
  * Clarifies appropriate study/syllabus questions while directing grade appeals, extensions, or locked quizzes to Canvas Inbox.
  * Includes a quick helpfulness poll (`👍 Yes` / `👎 Still confused`) that calls `recordGuide(..., "Completed", { timeOnGuideMs, pollResponse })`.

### 3. Chat & Escalation Tracking (`src/app/page.tsx`)
* `<PendoReleaseBar />` sits above the `useChat()` workspace.
* Submitting a message (whether typed or triggered via a starter prompt chip) fires `pendoShim.track("prompt_submitted", { input_source, prompt_length })`.
* Clicking **Open Live Support** inside the human-escalation card fires `pendoShim.track("human_escalation_clicked", { destination: "help_instructure_com" })`.

---

## Phase 3: Seeding 14 Days of Cohort & Iteration Data

Phase 3 provides a repeatable seeding script (`scripts/seed-pendo.ts`, run via `npx tsx --conditions=react-server scripts/seed-pendo.ts`) so you can demonstrate experiment comparisons and data governance with populated database records.

### What `scripts/seed-pendo.ts` Populates
* **Idempotent Reset:** Clears prior `PendoGuideEvent`, `PendoTrackEvent`, `PendoVisitor`, and `PendoAccount` rows so re-running the script produces a clean baseline.
* **3 Canvas Accounts & 90 Visitors:** Creates `acct_uni_leeds` (`Canvas_Next`), `acct_budapest_tech` (`Canvas_Plus`), and `acct_metro_cc` (`Canvas_Core`), along with 15 Admins, 40 Instructors, and 35 Students.
* **Instructor V1 vs. V2 Experiment:**
  * **Week 1 (`guide_rubric_v1_modal`, ~10 days ago):** Simulates high dismissal (`Close_Button_Clicked`) with short dwell times (`~1.7s`) for most instructors vs. longer completion (`~13.8s`) for the remainder.
  * **Week 2 (`guide_rubric_v2_chips`, ~2 days ago):** Simulates higher engagement (`Action_Taken`, `~5.9s+`) with corresponding `starter_prompt_clicked` track events (`rubric_draft`, `assignments`).
* **Admin & Student Cohorts:** Seeds `admin_rollout_copied` events for alternating Admins and `guide_student_guardrail_v1` events with `pollResponse` values for Students.
* **Intentional Dirty Data Samples (~11 days ago):** Seeds three `isDirtyData: true` events (`PandaBotClick` with `"1st_query"` and `error`, `bot_opened` with `__internal_role`, and `prompt_submitted` with `"course-id"`) so `/analytics` highlights schema violations.

---

## Phase 4: Analytics Route

Phase 4 exposes a server-rendered dashboard at `/analytics` (`src/app/analytics/page.tsx`) configured with `export const dynamic = "force-dynamic"` so every page load reflects the latest Neon database state.

### Sections on `/analytics`
1. **Header & Cohort Overview:** Displays the dashboard title, active visitor count from `PendoVisitor.count()`, and a link back to `/` (`Robo_Panda Chat`).
2. **Instructor Guide Iteration (V1 Modal vs. V2 Prompt Chips):** Aggregates `PendoGuideEvent` rows per `guideId` to show:
   * **Dismissed %** (`Close_Button_Clicked` share).
   * **Completed / Action Taken %** (`Action_Taken` or `Completed` share).
   * **Avg Time on Guide** (`timeOnGuideMs` averaged across guide rows and converted to seconds with one decimal place).
3. **Admin Enablement:** Counts `PendoTrackEvent` records where `eventName === "admin_rollout_copied"` to show how many times Admins copied the faculty announcement template.
4. **Pendo Track Event Governance Audit:** Queries `PendoTrackEvent` records ordered by `timestamp` descending and renders rows where `isDirtyData` is `true`, displaying `eventName`, `visitorId`, serialized `properties`, and `validationNote`.