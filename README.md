![Niptaara — Less later. More done.](docs/niptaara-banner.png)

# Niptaara · Tell me what you’ve been putting off

**A multilingual task assistant for work, study and everyday life.** Niptaara is designed to turn a messy voice note into something you can use, from a first slide or a client quotation to a conversation you’re ready to have.

[Try the live workspace](https://niptaara.vercel.app/workspace) · [Watch the first demo](https://youtu.be/P7JGxLkVYq8) · [Explore benchmarks](https://niptaara.vercel.app/evals) · [Run locally](#run-locally)

[Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon) · **Resolution 05 — Stop Procrastinating**

## What happens after “I’ll do it later”?

You have a presentation tomorrow, a client waiting for a quote and a call you’ve put off twice. A reminder tells you all three are overdue. The useful question is different for each one. **Where do I start? What’s missing? What do I say?**

> “Kal presentation deni hai, Mira ko quotation bhejna hai aur dentist ka appointment lena hai.”

*I have to give a presentation tomorrow, send Mira a quotation and book a dentist appointment.*

![V2 product design. Start the presentation, confirm the price for the quote and practise the appointment call.](docs/one-note.svg)

Only the presentation is due tomorrow. Mira needs a price, and the dentist needs a time that works for you. The design keeps those details separate, even when you say them in one breath.

**Release guide** · The three modes and shared spaces below describe Niptaara’s v2 product design. The [public build](#try-the-public-build) demonstrates multilingual document review, guided corrections and complaint drafting. Eight Sarvam products are integrated in this repository. Three more are part of the v2 design.

## Three ways to move a task forward

| Choose a mode | What Niptaara prepares | What stays with you |
| --- | --- | --- |
| **Help me start** | One manageable first step, a five-minute session and a place to resume | Choose the pace and decide when the work is finished |
| **Do it for me** | A draft, calculation, checklist or document from the facts you supply | Check the result and approve any external action |
| **Do it with me** | A guided conversation, one question at a time, with feedback and a second attempt | Decide what to say, change or share |

Switch modes as the obstacle changes. Start with an outline, ask for a draft, then practise presenting it. The task keeps its context.

## Who it’s for

| Everyday context | What’s been sitting on the list | Useful next result in v2 |
| --- | --- | --- |
| Students and study groups | “We haven’t started our project.” | An outline, the first research question and sections teammates can accept |
| Job seekers | “I’m avoiding the interview.” | A rehearsal based on the role and a stronger answer in your own words |
| Employees and managers | “Nobody followed up after the meeting.” | Decisions, proposed owners and a draft recap for review |
| Freelancers and small businesses | “I still owe the client a price.” | An itemised quote, checked arithmetic and a cover message |
| Creators and educators | “My audience speaks another language.” | A short script, captions and a localised clip for review |
| Developers and project teams | “I don’t know where to begin.” | A first implementation step, dependencies and a test checklist |
| Families and caregivers | “Who’s arranging the appointment?” | A call script, agreed owner and reminder to confirm the booking |
| Older adults and first-time digital users | “I can’t make sense of this notice.” | A spoken explanation and a guided list of questions |
| Household and travel planning | “We keep forgetting renewals and errands.” | Recurring check-ins, packing lists and selected shared tasks |
| Consumers and personal administration | “I’ve been meaning to challenge this charge.” | A comparison with the source, a reviewable request and a follow-up date |

### From a thought to a result · v2 workflow

```mermaid
flowchart TD
    A["Speak, type, paste or attach a file"] --> B["Review the private task list"]
    B --> C["Select a task and define the finish line"]
    C --> D{"What would help?"}
    D -->|A first step| E["Start a five-minute session"]
    D -->|A deliverable| F["Prepare and check a draft"]
    D -->|Practice| G["Rehearse and revise"]
    E --> H["Save progress and review"]
    F --> H
    G --> H
    H --> I{"Has the requested outcome happened?"}
    I -->|Confirmed| J["Record the result"]
    I -->|Needs more work| D
    I -->|Waiting on someone| K["Approve a handoff or set a check-in"]
    K --> L["Resume with the reply or reminder"]
    L --> H
    classDef choice fill:#fff1df,stroke:#c98245,color:#4c270a
    classDef finish fill:#dcfce7,stroke:#219260,color:#10422b
    class D,I choice
    class J finish
```

**What counts as done?** Three posters at ₹1,250 each, less ₹250 off the order, comes to **₹3,500 before tax**. Accepting that quotation can complete “prepare a quote.” For “send Mira the quote,” a download leaves the task open. A booking needs confirmation. A five-minute session saves progress.

### One assistant, four spaces

- **Personal** keeps the original voice note, private tasks and drafts together.
- **Family** coordinates errands, appointments and renewals.
- **Study** lets classmates accept their own sections and return work for review.
- **Work** connects a team’s decisions to owners, deliverables and follow-ups.

The sharing rule is simple. If you ask Riya for a meeting agenda and remind yourself to call the bank in the same recording, Riya should see only the agenda request. Preview the exact fields before sharing. Recipients can accept, decline or suggest a date.

### Where the work lives

**Today** surfaces the next decision. **Assistant** turns a conversation into editable tasks. **Tasks** holds the owner, deadline and current output. **Library** keeps versions. **Follow-ups** tracks promised replies and lets you pause reminders. **Activity** shows what was prepared, approved or confirmed. **Settings** controls language, privacy and quiet hours.

## Try the public build

The first working journey handles a common reason people delay paperwork. The evidence is in a document, the explanation comes naturally in a different language and a wrong number could change the entire request.

1. Open [Workspace](https://niptaara.vercel.app/workspace) and choose **Bank Fee Mismatch**. This synthetic example starts live processing and may use API credits.
2. Choose **Verify & Run Risk Gate**. The statement shows ₹18,450 and the complaint says ₹29,500. Inspect the **₹11,050 difference** and the pause for review.
3. For a draft, try **Telecom Overcharge** separately. Review the source, answer questions and inspect audit findings before using an email draft, portal checklist or calendar reminder. Never submit a sample.
4. Reopen [Cases](https://niptaara.vercel.app/cases) in the same browser. Filing and resolution happen outside the app.

## All 11 Sarvam products

**8 integrated in the public build · 3 targeted for v2.** Each implemented product links to the code that calls it. Short speech and long dictation are alternative inputs.

| Product | What it does for the user | Public implementation |
| --- | --- | --- |
| **Document AI** | Reads bill lines and references | [Upload](src/app/api/sarvam/doc/start/route.ts) · [Results](src/app/api/sarvam/doc/status/route.ts) |
| **Saaras** | Transcribes short, code-mixed complaints | [Speech input](src/app/api/sarvam/stt/route.ts) |
| **Dictate** | Captures a longer account of what happened | [Long notes](src/app/api/sarvam/dictate/route.ts) |
| **Token Factory** | Retrieves guidance and checks claims in the draft | [Retrieval](src/app/api/sarvam/retrieve/route.ts) · [Audit](src/app/api/sarvam/audit/route.ts) |
| **Sarvam Prism** | Helps decide when to ask for clarification | [Risk assessment](src/app/api/sarvam/prism-gate/route.ts) |
| **Sarvam 105B** | Writes the complaint and next steps | [Drafting](src/app/api/sarvam/execute/route.ts) |
| **Mayura / Sarvam Translate** | Translates the summary | [Localisation](src/app/api/sarvam/localize/route.ts) |
| **Bulbul** | Reads the summary aloud | [Audio](src/app/api/sarvam/tts/route.ts) |
| **Voice Agents** | Rehearse a difficult call in real time | Planned · live session needed |
| **Content Studio** | Dub a short walkthrough into another language | In development · playback pending |
| **Cowork** | Prepare a follow-up draft on a chosen date | In development · scheduled run pending |

Summary options include Hindi, Marathi, Tamil, Telugu, Kannada, Malayalam, Bengali, Gujarati, Punjabi and Odia, plus English. The interface includes English controls.

## Inside the live build

```mermaid
flowchart TB
    subgraph browser["Browser · React and TypeScript"]
        W["Next.js workspace"] --> V["Amount and reference checks"]
        W --> S[("IndexedDB / local fallback")]
        W --> X["Email and calendar exports"]
    end
    subgraph server["Next.js route handlers"]
        API["Zod validation · server credentials · retry limits"]
        P["Routing policy"]
        R[("Guidance and vectors")]
    end
    subgraph services["Sarvam services"]
        INPUTS["Document AI · Saaras · Dictate"]
        CHECK["Prism · Token Factory"]
        OUT["105B · Translate · Bulbul"]
    end
    W <-->|"Files and text"| API
    V -->|"Flags via workspace"| API
    API <--> INPUTS
    API <--> CHECK
    API <--> OUT
    API <--> R
    API <--> P
```

[Workspace](src/app/%28app%29/workspace/page.tsx) · [Verifier](src/lib/domain/diff-verifier.ts) · [Routing policy](src/lib/domain/routing-policy.ts) · [Exporters](src/lib/domain/exporters.ts) · [Storage](src/lib/storage/case-store.ts)

### How we measure useful progress

The v2 success measure is the share of chosen tasks that reach the requested outcome within seven days. Count abandoned tasks, exclude demos and report self-confirmed outcomes separately from provider receipts. Track time to the first useful result, corrections and reopened tasks alongside it. These are evaluation goals. The offline tests below cover the current verification logic.

## Run locally

Use Node.js 22 LTS and npm. Offline tests need no key.

```sh
git clone https://github.com/dhruvtalnewar01/niptaara.git
cd niptaara
npm ci
```

For live workflows, copy [.env.example](.env.example) to a new `.env.local`, set `SARVAM_API_KEY` with a [Sarvam key](https://indus.sarvam.ai/key-management), then run `npm run dev`. Open [localhost:3000/workspace](http://localhost:3000/workspace). Keep credentials server-side.

## Reproduce the results

| Day 2 offline run | Command | Scope |
| --- | --- | --- |
| **9/9 passed** | `node --import tsx evals/bill-amounts.test.ts` | [Current totals, charges and prior bills](evals/bill-amounts.test.ts) |
| **30/30 passed** | `npm run eval:all` | [Routing verdicts with stored fields and simulated scores](evals/run-evals.ts) |

These tests measure specific examples. They do not establish live OCR accuracy or successful delivery. The [language snapshot](data/eval-snapshot.json) checks script and audio format. Human comprehension needs separate review.

<details>
<summary><strong>Development checks and deployment</strong></summary>

```sh
npm run typecheck
npm run lint
npx playwright install chromium
npm run test:e2e
npm run build
```

Run the production build separately from the dev server to avoid competing writes to `.next`. For Vercel use the Next.js preset and set the server key for each intended environment. The optional `npm run eval:langs` makes paid API calls.

</details>

## Before using real records

- Use redacted files up to 4 MB. Selected files, audio and text go through server routes to Sarvam. Browser storage can be cleared or accessed by others using the same profile.
- Review audit warnings before exporting. Verify [guidance](data/rules_source.json), contact details and deadlines against current official sources. For suspected fraud contact your provider immediately through its verified channel.
- Wider release requires consistent audit enforcement across exports, separate original and corrected evidence, and shared usage limits across server instances.

Built by [Dhruv Talnewar](https://github.com/dhruvtalnewar01)
