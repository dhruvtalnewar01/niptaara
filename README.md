<div align="center">
  <img src="public/assets/logo.webp" alt="Niptaara" width="84" height="84" />
  <h1>Niptaara 2.0</h1>
  <p><strong>Less “later.” More “done.”</strong></p>
  <p>Turn a messy voice note into one thing you can finish before your next stop.</p>
  <p><a href="https://niptaara.vercel.app/workspace"><strong>Open the workspace</strong></a> · <a href="#try-it-in-two-minutes">Walkthrough</a> · <a href="#architecture">Architecture</a> · <a href="#sarvam-integrations">Sarvam integrations</a> · <a href="#run-locally">Run locally</a></p>
</div>

[![Niptaara on mobile showing twelve tasks from a note, a two-minute parcel checklist and the voice assistant](docs/mobile-overview.jpg)](https://niptaara.vercel.app/workspace)

## What can I do in the next two minutes?

The parcel shop closes before you leave work. You have two minutes between meetings. Check whether it opens on Saturday. Find the pickup code. Now you can decide when to go and what to bring.

That gap between remembering a task and starting it is the problem Niptaara tackles. Talk or type in the language you use at home. Review the tasks, pick a time budget and take one concrete step. Come back to the next unfinished step with your work still in context.

**Stop Procrastinating** · Sarvam Year-End Hackathon · Ten Indian languages and English · Guest access for the core walkthrough

## Try it in two minutes

1. Open [Today](https://niptaara.vercel.app/workspace) in a fresh browser window. Enter **Collect a parcel.** Select **Sort my tasks**, save the task and return to **Today**.
2. Under **One thing now**, choose **2 min**. Check the collection point and closing time. Select **I did this step**. The next prompt asks for the pickup reference. The task stays open.
3. Try **Undo step**. You can correct a misplaced tap without rebuilding the list. Choose **Try another** to switch tasks when you have more than one available.

**Before reloading**, enable device storage in Settings on a trusted device or use an account. Guest tasks in memory disappear on a full reload.

### Give it a harder note

> Kal presentation deni hai. Dad ko call karna hai. Aur parcel bhi lena hai.

Check that only the presentation gets tomorrow’s date. Edit the wording or drop a task before saving. For a longer test, paste this whole paragraph.

> Collect a parcel. Call Dad. Check inventory. Prepare a presentation on rainwater harvesting tomorrow. Plan a workshop. Renew my passport. Inspect irrigation on the farm. Update my portfolio. Buy milk, rice and eggs. Go for a walk. Plan a school fair. Practise a job interview. Book a plumber.

Review the first twelve. After saving, return to Today. **Book a plumber** should still be in the input, ready for a separate review. Clear the input and the old suggestions disappear too.

## What you can leave with

| What’s on your mind | What to try | What’s different when you stop |
| :--- | :--- | :--- |
| “My slides are blank.” | Start a five-minute study session | A five-slide outline with your own example and notes to export |
| “I need to tell a client we’re late.” | Practise three replies | An opening line, feedback and a specific next step |
| “We need someone to organise the school fair.” | Preview a handoff in Spaces | The recipient can respond to the selected task while your other work stays private |
| “Check inventory before the next order.” | Start with one shelf | A checklist you can resume, just as you can for a farm inspection or shopping trip |
| “Call Mum every Sunday at 5 pm.” | Check the time in Follow-ups | A recurring calendar file to import and a draft you can review |
| “This charge looks wrong.” | Compare a [sample bill](public/samples/sample-telecom-bill.pdf) with your note | Source figures, conflicts to resolve and a draft held for review |

For an unfamiliar task, write the outcome and edit the steps yourself. [Everyday guides](src/lib/tasks/everyday.ts) cover common starting points. [Library](https://niptaara.vercel.app/library) holds saved work and [Activity](https://niptaara.vercel.app/activity) shows what changed.

<details>
<summary><strong>Check a correction that matters · ₹3,500 to ₹4,750</strong></summary>

> Quote Mira for 3 posters at ₹1,250 each, with ₹250 off the whole order.

| 01 · Enter the request in Today | 02 · Check the quote before sharing |
| :--- | :--- |
| [![Today with the sample request typed into the task composer](docs/today.png)](docs/today.png) | [![Mira’s editable quotation, order discount and email draft](docs/quote.png)](docs/quote.png) |

Choose **Sort my tasks**, check Mira’s name and open the quotation. Three posters cost ₹3,750. The discount applies once, so the total before tax is **₹3,500**. Change the quantity to four and the total becomes **₹4,750**. Update the draft, confirm the tax treatment and approve that version before opening your email app. You decide when to send.

**Try a correction.** Accept the draft, then change the quantity. The price updates and the previous approval clears. If the discount is 10% instead of a flat ₹250, the new total for four posters is ₹4,500.

</details>

## Architecture

```mermaid
flowchart TD
  A["Phone or browser · text, speech, file"] --> B["Next.js workspace"]
  B --> C["Local split and editable review"]
  C --> D["Selected tasks and next steps"]
  D --> E["Focus, study, practice or draft"]
  E --> F["User reviews, saves or exports"]
  B --> G["Server routes · sessions and input checks"]
  G --> H["Sarvam · speech, language, documents and agents"]
  H --> B
  D --> I["Guest memory or optional device storage"]
  D --> J["Account routes · access and revision checks"]
  J --> K["PostgreSQL in durable mode"]
```

- **Capture.** The [splitter](src/lib/tasks/splitter.ts) can parse text locally. Optional refinement and speech features send relevant input for processing. Review names, dates and amounts before saving.
- **Work.** The [workspace](src/components/v2/V2WorkspaceProvider.tsx) connects [task tools](src/components/v2/skills) to the selected task. [Quote calculations](src/lib/tasks/quote-engine.ts) use integer paise. Changing an approved amount requires fresh approval.
- **Access.** The [server store](src/lib/server/store.ts) handles account data and shared work. Follow-up drafts remain under your control. You send the message or import the calendar entry yourself.

<details>
<summary><strong>What happens if a task closes while a draft is being written?</strong></summary>

```mermaid
sequenceDiagram
  participant U as User
  participant S as Follow-up route
  participant M as Managed agent
  U->>S: Request a saved reminder draft
  S->>S: Check access, state and revision
  alt Eligible and enabled
    S->>M: Request wording
    M-->>S: Draft or review signal
    S->>S: Recheck access and task state
    S-->>U: Return eligible draft or withhold stale work
  else Closed or cancelled
    S-->>U: Skip
  end
```

</details>

## Sarvam integrations

[Voice Studio](src/components/v2/VoiceAiStudio.tsx) supports hosted calls in Assistant mode and [turn-based practice](src/app/api/v2/voice-agent/turn/route.ts). In a recorded test, a generated caller explained a late delivery and the hosted agent asked which client it was for. That exchange tests the service with a virtual microphone. Room noise and echo still depend on the device.

| Sarvam product | Where it helps | What to check |
| :--- | :--- | :--- |
| [Sarvam 105B](src/app/api/v2/captures/interpret/route.ts) | Optional task refinement and grounded bill drafting | Inspect `usedProvider` and `providerDiagnostics.reasonCode`. A local split remains available if refinement fails. |
| [Token Factory](src/app/api/v2/bills/verify/route.ts) | Retrieve relevant statutory rules and audit bill drafts | Use **Verify facts & update draft**. Check the retrieved rule and the audit verdict. |
| [Prism](src/app/api/v2/bills/verify/route.ts) | Assess whether a grievance has enough evidence | Conflicting figures still block approval, even if the model would proceed. |
| [Saaras](src/app/api/sarvam/stt/route.ts) | Transcribe short voice notes | Review the transcript before splitting. |
| [Bulbul](src/app/api/sarvam/tts/route.ts) | Read a briefing aloud | Check the spoken amount and language. |
| [Dictate](src/app/api/sarvam/dictate/route.ts) | Clean up longer recordings | Check job completion and the editable text. |
| [Mayura / Translate](src/app/api/sarvam/localize/route.ts) | Translate summaries | Compare names, amounts and ticket numbers with the original. |
| [Document AI](src/app/api/sarvam/doc/start/route.ts) | Extract facts from a statement | Upload a [sample PDF](public/samples/sample-telecom-bill.pdf) and inspect the [result](src/app/api/sarvam/doc/status/route.ts). |
| [Voice Agents](src/app/api/v2/voice-agent/broker/%5B%5B...path%5D%5D/route.ts) | Talk through missing details in Assistant mode | The recorded test used a virtual microphone. Physical echo and room noise need device testing. |
| [Content Studio](src/app/api/v2/dubbing/route.ts) | Prepare captions and optionally dub a rehearsal clip | Paid dubbing needs consent and plan access. A caption draft alone does not confirm a dub. |
| [Cowork / Managed Agents](src/app/api/v2/cowork/draft/route.ts) | Prepare a reminder draft on demand | The application calls a deployed Managed Agent. Verify `providerUsed` and handle `SKIP` and `NEEDS_REVIEW` before showing text. |

A configured key alone cannot confirm a successful call. Compare the [capability ledger](src/lib/sarvam/ledger.ts) with the returned result. Use sample documents and recordings you have permission to process.

## Run locally

Install Node.js 22 and npm. From a terminal run

```sh
git clone https://github.com/dhruvtalnewar01/niptaara.git
cd niptaara
npm ci
```

Copy [`.env.example`](.env.example) to `.env.local`. Use a private `NIPTAARA_SESSION_SECRET` per environment. Start with `npm run dev` and open [localhost:3000](http://localhost:3000).

| Feature | Server configuration |
| :--- | :--- |
| Speech, translation, document processing and models | `SARVAM_API_KEY` |
| Hosted Assistant calls | `SARVAM_VOICE_API_KEY`, `SARVAM_VOICE_ORG_ID`, `SARVAM_VOICE_WORKSPACE_ID`, `SARVAM_VOICE_APP_ID` and a committed `SARVAM_VOICE_VERSION`. Set `NIPTAARA_VOICE_AGENTS_ENABLED=true`. |
| On-demand agent drafts | `SARVAM_API_KEY` and a deployed `SARVAM_MANAGED_AGENT_ID`. Set `NIPTAARA_MANAGED_DRAFTS_ENABLED=true`. |

Keep keys out of Git and client bundles. Configure hosted environments separately. See the [Voice Agents SDK](https://docs.sarvam.ai/voice-agents/deploy/sdks/web) and [Managed Agents setup](https://docs.sarvam.ai/managed-agents/quickstart).

### Production storage

Set `DATABASE_URL`, `NIPTAARA_DURABLE_STORE_ENABLED=true` and a unique server-only `NIPTAARA_SESSION_SECRET` of at least 32 characters. If using `DATABASE_URL_UNPOOLED`, point it at the same database. Review the [migration](scripts/migrate-postgres.mjs) and [backup and restore utility](scripts/backup-restore-postgres.mjs) before deploying. Verify persistence by signing out and back in. A local file store is unsuitable for a multi-instance deployment.

### Verify a change

Stop the development server before building in the same directory. Use a clean test shell without a production database connection. The storage suite runs migrations and a restore against an isolated test database.

```sh
npm run test:ci
npx playwright install chromium
npm run build
npm run test:e2e
```

Run the provider checks separately with credentials in `.env.local`. These calls can use credits. Inspect each result, since a blocked check can still return a successful process exit.

```sh
npm run verify:live
```

## How to check the results

| Check | Scope |
| :--- | :--- |
| [Focus and recovery](tests/focus.spec.ts) | Narrow screens, undo, saved progress, long notes and stale suggestions |
| [Browser journeys](tests/v2-journeys.spec.ts) | Workflows, invitations, permissions and three independent sessions |
| [Cold starts](tests/cold-start.spec.ts) | Early typing during page startup on mobile and desktop layouts |
| [Storage](tests/postgres-durability.test.ts) | Persistence, concurrent writes, outages and recovery in isolation |
| [Language and totals](tests/multilingual-accuracy.test.ts) | Script-specific examples and discount recalculation |

The release candidate passed 47 browser tests and 30 prepared routing cases. The routing cases test decisions on known fields. They do not measure how well a camera or microphone captures new input. Run live checks separately to distinguish provider availability from local fallback behavior.
