<div align="center">
  <img src="public/assets/logo.webp" alt="Niptaara" width="84" height="84" />
  <h1>Niptaara 2.0</h1>
  <p><strong>Less “later.” More “done.”</strong></p>
  <p>Say what you’ve been putting off. Pick one thing. Leave with a first draft, a plan or a conversation you’ve already practised.</p>
  <p><a href="https://niptaara.vercel.app/workspace"><strong>Open Today</strong></a> · <a href="https://niptaara.vercel.app/assistant">Try the assistant</a> · <a href="https://niptaara.vercel.app/evals">Explore benchmarks</a> · <a href="#run-locally">Run locally</a></p>
</div>

## The hard part is often the first sentence

You owe a client a quote. You have a presentation tomorrow. Someone at home needs to book a dentist appointment. All three are still in your head.

Niptaara lets you say them together in the language you use every day. Review the names and dates, choose one task and start the actual work. The rest can wait in **Tasks**. The workspace offers ten Indian language options plus English, with typing, voice and optional attachments.

### Try it with a real number

> Quote Mira for 3 posters at ₹1,250 each, with ₹250 off the whole order.

| 01 · Enter the request in Today | 02 · Check the quote before sharing |
| :--- | :--- |
| [![Today with the sample request typed into the task composer](docs/today.png)](docs/today.png) | [![Mira’s editable quotation, order discount and email draft](docs/quote.png)](docs/quote.png) |

Choose **Sort my tasks**, check Mira’s name and open the quotation. Three posters cost ₹3,750. The discount applies once, so the total before tax is **₹3,500**. Change the quantity to four and the total becomes **₹4,750**. Review the new amount before opening your email app. You decide when to send.

## Six ways to get moving

| What you say | Where to start | What you leave with |
| :--- | :--- | :--- |
| “Kal presentation deni hai. I also need to apply for an internship.” | Today | Separate tasks with dates you can correct before saving |
| “My slides on rainwater harvesting are still blank.” | Guided work | An outline, a five-minute focus session and notes you can export |
| “Mira needs a price for three posters.” | Quotation | Editable line items, a printable quote and an email draft |
| “The charge on this statement looks wrong.” | Bill review | A comparison of the amounts, questions to resolve and a reply you can review |
| “I freeze when they ask about my experience.” | Rehearsal | Practice turns and feedback for your next attempt |
| “Can my brother take care of the appointment?” | Spaces | An invitation for a specific task that the other person can accept |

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
flowchart LR
  subgraph Browser
    UI["React workspace"] --> Local["Local task split and review"]
    UI --> Voice["Microphone and playback"]
  end
  subgraph Server
    Tasks["Task, session and sharing routes"] --> Store["File store"]
    Media["Speech and document routes"]
    Draft["Interpretation and drafting routes"]
  end
  Local --> Tasks
  Voice --> Media
  UI --> Draft
  UI --> Media
  Media --> S["Sarvam APIs"]
  Draft --> S
```

Start with the [workspace provider](src/components/v2/V2WorkspaceProvider.tsx), [task workbenches](src/components/v2/skills) and [Next.js routes](src/app/api/v2). The first text split can run locally. Optional refinement, transcription and other provider-backed features send relevant input to the server for processing.

### Eleven Sarvam capabilities in the code

Each link opens the implementation. Some features combine several services. The list describes the code paths, and does not certify eleven independent live transactions.

| Capability | What it contributes |
| :--- | :--- |
| [Sarvam 105B](src/app/api/v2/captures/interpret/route.ts) | Refines a mixed request into individual tasks |
| [Token Factory](src/app/api/sarvam/retrieve/route.ts) | Retrieves related passages and supports a [draft audit](src/app/api/sarvam/audit/route.ts) |
| [Prism](src/app/api/sarvam/prism-gate/route.ts) | Checks for ambiguity before preparing a grievance |
| [Saaras](src/app/api/sarvam/stt/route.ts) | Transcribes short spoken requests |
| [Bulbul](src/app/api/sarvam/tts/route.ts) | Reads a summary or reply aloud |
| [Dictate](src/app/api/sarvam/dictate/route.ts) | Turns a longer recording into editable text |
| [Mayura](src/app/api/sarvam/localize/route.ts) | Translates a briefing into the selected language |
| [Document AI](src/app/api/sarvam/doc/start/route.ts) | Extracts information from a PDF or photo |
| [Voice Agents](src/app/api/v2/voice-agent/broker/[[...path]]/route.ts) | Connects browser calls to the committed Sarvam Voice Agent via a restricted same-origin session broker, with a [conversational turn fallback](src/app/api/v2/voice-agent/turn/route.ts) |
| [Dubbing](src/app/api/v2/dubbing/route.ts) | Prepares a translated version of a short practice clip with consent |
| [Managed follow-ups](src/app/api/v2/cowork/draft/route.ts) | Runs the deployed Sarvam Managed Follow-up Agent with closed-task `SKIP` / `NEEDS_REVIEW` gating, idempotent scope checks, and optional translation alongside [app reminders](src/app/api/v2/reminders/route.ts) |

### Before you use real data

- Try the sample quote first. Check names, deadlines, amounts and recipients before sharing anything. Use recordings you have permission to process.
- The [server store](src/lib/server/store.ts) uses temporary files on Vercel. Data can disappear or differ across instances. Export important work and use durable shared storage before relying on the hosted app for ongoing collaboration.
- Keep provider keys on the server. Check the [capability ledger](src/lib/sarvam/ledger.ts) alongside actual request results when diagnosing integrations.

## Run locally

Install Node.js 22 and npm. From a terminal run

```sh
git clone https://github.com/dhruvtalnewar01/niptaara.git
cd niptaara
npm ci
```

Copy `.env.example` to `.env.local`. Set `SARVAM_API_KEY` (and `SARVAM_VOICE_API_KEY` plus the hosted agent IDs and feature flags if enabling hosted Voice Agents or Managed Follow-ups) there for live features. Keep the file out of Git. Start with `npm run dev` and open [localhost:3000](http://localhost:3000).

### Verify a change

Stop the development server before building in the same directory.

```sh
npm run lint
npm run typecheck
npm run eval:all
node --import tsx tests/domain-accuracy.test.ts
node --import tsx evals/bill-amounts.test.ts
npx playwright install chromium
npm run build
npm run test:e2e
```

The [browser journeys](tests/v2-journeys.spec.ts) cover the six examples above with controlled inputs. The 30 routing fixtures exercise decisions on prepared fields. Measuring recognition accuracy requires a separate run with original files and independently checked answers.

Built for the **Stop Procrastinating** track at the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon).
