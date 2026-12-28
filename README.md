<div align="center">
  <img src="public/assets/logo.webp" alt="Niptaara" width="84" height="84" />
  <h1>Niptaara 2.0</h1>
  <p><strong>Less “later.” More “done.”</strong></p>
  <p>Say what you’ve been putting off. Pick one thing. Leave with a first draft, a plan or a conversation you’ve already practised.</p>
  <p><a href="https://niptaara.vercel.app/workspace"><strong>Open Today</strong></a> · <a href="https://niptaara.vercel.app/assistant">Try the assistant</a> · <a href="https://niptaara.vercel.app/follow-ups">View follow-ups</a> · <a href="#run-locally">Run locally</a></p>
</div>

**Day 5 · One thing now**  ·  [Try it in two minutes](docs/day5-verification.md)  ·  [Try a mixed day](docs/day4-verification.md)  ·  [Day 3 walkthrough](docs/day3-verification.md#6-60-second-reviewer-walkthrough)  ·  [Day 3 evidence](docs/day3-verification.md)  ·  [See the 11 integrations](#eleven-sarvam-capabilities-in-the-code)

[45 browser tests](docs/day5-verification.md#checks) · [20 mixed-task journeys](docs/day4-verification.md#local-release-check) · [21 everyday guides](src/lib/tasks/everyday.ts)

## The hard part is often the first sentence

> “I need to collect a parcel. I’ve got two minutes before my next call.”

Try **Collect a parcel** in [Today](https://niptaara.vercel.app/workspace). Sort, save and return to Today. In **One thing now**, choose **2 min**. Check the collection point and closing time. Tap **I did this step**. The next time you look, you’ll see what to bring. The parcel stays open until you decide it’s done.

Have a longer list? Pick **Try an example → I only have five minutes** for a mix of home, study and community work. Choose 2, 5 or 15 minutes. Deadlines and pins come first. **Try another** lets you switch before you start. The timer stays on Today. Saved steps survive a reload with device storage or an account.

> “Call Mum tomorrow. Buy milk, rice and eggs. Pack for my trip. Go for a walk tonight.”

Choose **Try an example** in Today and pick **Make time for everyday things**. You can review four tasks, each with its own date. Tick off milk while you shop, or choose **Help me start** on the trip to check your departure details. Only the walk belongs to tonight.

For a routine, try “Remind me to call Mum every Sunday at 5 pm.” Open **Follow-ups**, select the call, check the suggested time and save. Import the calendar file to use it in your own calendar. Nothing is sent to Mum.

**Coming back later?** Private guest tasks disappear on a full reload. Enable device storage under Settings on a trusted device before leaving, or use an account.

Type in **Today**, record a note or choose **Talk it out** for a conversation. Start with the details you have. Add a file when there's evidence to check. The workspace offers ten Indian languages and English. Check names, numbers and dates before accepting a draft, especially after dictation.

### Try it with a real number

> Quote Mira for 3 posters at ₹1,250 each, with ₹250 off the whole order.

| 01 · Enter the request in Today | 02 · Check the quote before sharing |
| :--- | :--- |
| [![Today with the sample request typed into the task composer](docs/today.png)](docs/today.png) | [![Mira’s editable quotation, order discount and email draft](docs/quote.png)](docs/quote.png) |

Choose **Sort my tasks**, check Mira’s name and open the quotation. Three posters cost ₹3,750. The discount applies once, so the total before tax is **₹3,500**. Change the quantity to four and the total becomes **₹4,750**. Update the draft, confirm the tax treatment and approve that version before opening your email app. You decide when to send.

**Try a correction.** Accept the draft, then change the quantity. The price updates and the previous approval clears. If the discount is 10% instead of a flat ₹250, the new total for four posters is ₹4,500.

## Six ways to get moving

| What you say | Where to start | What you leave with |
| :--- | :--- | :--- |
| “Kal presentation deni hai. I also need to apply for an internship.” | Today | Separate tasks with dates you can correct before saving |
| “My slides on rainwater harvesting are still blank.” | Guided work | An outline, a five-minute focus session and notes you can export |
| “Mira needs a price for three posters.” | Quotation | Editable line items, a printable quote and an email draft |
| “The charge on this statement looks wrong.” | Bill review | A comparison of the amounts, questions to resolve and a reply you can review |
| “I freeze when they ask about my experience.” | Rehearsal | Practice turns and feedback for your next attempt |
| “Can my brother take care of the appointment?” | Spaces | An invitation for a specific task that the other person can accept |

The same checklist can start on a shop floor, in a classroom or out in a field. Try “Check inventory”, “Plan a workshop”, “Inspect the irrigation on my farm”, “Prepare a portfolio” or “Review the website”. When no guide fits, describe the outcome and edit the steps yourself.

## From a voice note to a next step

```mermaid
flowchart TD
  A["Speak, type or attach a file"] --> B["Review the proposed tasks"]
  B --> C{"Names and dates right?"}
  C -->|Edit| B
  C -->|Save| D["Choose one task"]
  D --> E["Start a focus session"]
  D --> F["Prepare a quote or reply"]
  D --> G["Practise a conversation"]
  E --> H["Review the result"]
  F --> H
  G --> H
  H --> I["Keep or export your work"]
  H --> J["Offer a task in Spaces"]
  H --> K["Plan a follow-up"]
```

**Coming back tomorrow?** Find saved work in [Library](https://niptaara.vercel.app/library), check what changed in [Activity](https://niptaara.vercel.app/activity) or open [Follow-ups](https://niptaara.vercel.app/follow-ups) to prepare a check-in. A calendar file needs to be imported. An email draft still needs to be sent.

## How the workspace fits together

```mermaid
flowchart TD
  A["Today"] --> B["Type or record a note"]
  A --> C["Talk it out"]
  B --> D["Review tasks and dates"]
  C --> D
  D --> E["Task workbench"]
  E --> F["Line items and totals"]
  E --> G["Notes and rehearsal"]
  E --> H["Document evidence"]
  F --> I["Reviewed work"]
  G --> I
  H --> I
  I --> J["Library and activity"]
  I --> K["Follow-ups"]
  K --> L["Draft for review"]
```

| Part of the app | Responsibility |
| :--- | :--- |
| [Voice Studio](src/components/v2/VoiceAiStudio.tsx) | Assistant mode can connect to a committed voice agent through the server. Other modes use individual [conversation turns](src/app/api/v2/voice-agent/turn/route.ts). |
| [Task interpretation](src/lib/tasks/splitter.ts) | Split locally first. Choose **Refine split** to request a second pass. A local result remains available if the model cannot return usable tasks. |
| [Quote engine](src/lib/tasks/quote-engine.ts) | Calculate in paise, distinguish per-item and order discounts, and keep an unspecified tax rate visible. |
| [Server store](src/lib/server/store.ts) | Keep task history, permissions and reminders together. See the persistence limits below. |

```mermaid
sequenceDiagram
    participant U as User
    participant F as Follow-ups
    participant S as Next.js server
    participant M as Managed Agent
    U->>F: Request a draft
    F->>S: Submit selected reminder
    S->>S: Check access and revision for saved reminders
    alt Closed or cancelled
        S-->>F: Skip
    else Eligible and agent enabled
        S->>M: Request a follow-up
        M-->>S: Draft or review signal
        S-->>F: Return result for review
    else Agent disabled
        S-->>F: Use configured model fallback if available
    end
    F-->>U: Review before sending
```

Start with the [workspace provider](src/components/v2/V2WorkspaceProvider.tsx), [task workbenches](src/components/v2/skills) and [Next.js routes](src/app/api/v2). The first text split can run locally. Optional refinement, transcription and other provider-backed features send relevant input to the server for processing.

### Eleven Sarvam capabilities in the code

We exercised all eleven integrations with sample data across local and hosted runs. In the voice test, a generated caller said four posters were late. The hosted assistant asked who the client was. Content Studio exported a short Hindi dub and subtitles from a separate English clip. Listen back before sharing translated material, especially names and amounts.

[See what was tested](docs/day3-verification.md) · [Try a practice call](https://niptaara.vercel.app/workspace)

**How a bill gets checked**

```mermaid
flowchart TD
  A["Upload a statement"] --> B["Check the extracted amounts against your note"]
  B -->|Conflict| C["Correct the figures"]
  C --> B
  B -->|Match| D["Retrieve rules and check for missing facts"]
  D -->|Needs detail| E["Clarify the claim"]
  E --> B
  D -->|Ready| F["Prepare a draft and audit its claims"]
  F -->|Unsupported| E
  F -->|Passed| G["Review and copy the same text"]
  G -->|Change a fact| B
```

[Bill review](src/components/v2/skills/BillWorkbench.tsx) keeps the preview available while you work. Copy requires a current packet, an eligible verdict and a passed audit. A missing key or request for clarification can leave the draft on hold.

| Sarvam product | Where it helps | What to check |
| :--- | :--- | :--- |
| [Sarvam 105B](src/app/api/v2/captures/interpret/route.ts) | Optional task refinement and grounded bill drafting | Inspect `usedProvider` and `providerDiagnostics.reasonCode`. Calls base `sarvam-105b` with `reasoning_effort=null` and falls back cleanly if unavailable. |
| [Token Factory](src/app/api/v2/bills/verify/route.ts) | Retrieve relevant statutory rules and audit bill drafts | Connected directly to `Verify facts & update draft` via `/api/v2/bills/verify` alongside standalone `/api/sarvam/retrieve` and `/api/sarvam/audit` routes. |
| [Prism](src/app/api/v2/bills/verify/route.ts) | Assess whether a grievance has enough evidence | Runs inside `/api/v2/bills/verify` and `/api/sarvam/prism-gate`; deterministic contradiction rules retain final hard-block authority. |
| [Saaras](src/app/api/sarvam/stt/route.ts) | Transcribe short voice notes | Review the transcript before splitting. |
| [Bulbul](src/app/api/sarvam/tts/route.ts) | Read a briefing aloud | Check the spoken amount and language. |
| [Dictate](src/app/api/sarvam/dictate/route.ts) | Clean up longer recordings | Check job completion and the editable text. |
| [Mayura / Translate](src/app/api/sarvam/localize/route.ts) | Translate summaries | Compare names, amounts and ticket numbers with the original. |
| [Document AI](src/app/api/sarvam/doc/start/route.ts) | Extract facts from a statement | Upload a [sample PDF](public/samples/sample-telecom-bill.pdf) and inspect the [result](src/app/api/sarvam/doc/status/route.ts). |
| [Voice Agents](src/app/api/v2/voice-agent/broker/%5B%5B...path%5D%5D/route.ts) | Talk through missing details in Assistant mode | The recorded test used a virtual microphone. Physical echo and room noise need device testing. |
| [Content Studio](src/app/api/v2/dubbing/route.ts) | Prepare captions and optionally dub a rehearsal clip | Paid dubbing needs consent and plan access. A caption draft alone does not confirm a dub. |
| [Cowork / Managed Agents](src/app/api/v2/cowork/draft/route.ts) | Prepare a reminder draft on demand | The application calls a deployed Managed Agent. Verify `providerUsed` and handle `SKIP` and `NEEDS_REVIEW` before showing text. |

The follow-up agent prepares text for you to review. It does not send messages or run an unattended schedule.

### Before you use real data

- A study space survived a sign-out and fresh sign-in on the live site. Production builds check the session secret and migrate PostgreSQL before launch. Preview environments may use temporary storage. Use sample data when trying Spaces.
- Try the sample quote first. Check names, deadlines, amounts and recipients before sharing anything. Use recordings you have permission to process.
- The [server store](src/lib/server/store.ts) supports managed PostgreSQL via `DATABASE_URL` and `NIPTAARA_DURABLE_STORE_ENABLED=true` (with idempotent migrations in `db/migrations/` and backup/restore scripts in `scripts/`). For Vercel production builds set both variables and a private `NIPTAARA_SESSION_SECRET` of at least 32 characters. Use `DATABASE_URL_UNPOOLED` for migrations on the same database if available. Local builds skip automatic migrations.
- Keep provider keys on the server. Check the [capability ledger](src/lib/sarvam/ledger.ts) alongside actual request results when diagnosing integrations.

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

For recorded test results, PostgreSQL setup and a short walkthrough, see [`docs/day3-verification.md`](docs/day3-verification.md).

The [accuracy tests](tests/domain-accuracy.test.ts) cover corrections, fractional hours, discount scope, regional dates, timer state and damaged storage. The [browser journeys](tests/v2-journeys.spec.ts) cover the six examples above with controlled inputs. The 30 routing fixtures exercise decisions on prepared fields. Measuring recognition accuracy requires a separate run with original files and independently checked answers.

Built for the **Stop Procrastinating** track at the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon).
