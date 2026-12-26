<div align="center">

<img src="public/assets/logo.png" alt="" width="84">

# Niptaara

**Less “Later.” More “Done.”**

A multilingual assistant for the work you keep putting off.

[Try the workspace](https://niptaara.vercel.app/workspace) · [Day 1 video](https://youtu.be/P7JGxLkVYq8) · [Benchmarks](https://niptaara.vercel.app/evals)

[Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon) · Resolution 05 · Stop Procrastinating

</div>

## Start with a bill you’ve been avoiding

A ₹4,299 phone bill lands in your inbox. You recognise the ₹999 plan, but the roaming charge looks wrong. You know what you want to ask in Hinglish. You keep putting off the formal complaint.

Niptaara lets you explain the problem in your own words, compare the amounts against the bill and prepare a request you can review. The first working version focuses on Indian consumer paperwork. **Version 2 is in development** and extends that experience to everyday tasks.

## Try a conflict in one minute

1. Open the [workspace](https://niptaara.vercel.app/workspace) and select **Bank Fee Mismatch**. This synthetic sample starts live document processing and can use API credits.
2. Compare the prefilled complaint of ₹29,500 with the statement amount of ₹18,450.
3. Choose **Verify & Run Risk Gate**. Look for the ₹11,050 difference and a hold for review.
4. Inspect the source before choosing a correction. Stop here for this demo. Sample addresses are illustrative.

For a drafting walkthrough, start a new case with **Telecom Overcharge**. Inspect the extracted fields, review any questions and check the resulting draft against the source. The workspace supports an email draft, portal checklist, calendar export and spoken summary. [Cases](https://niptaara.vercel.app/cases) shows records saved in this browser.

**A draft is not a filing receipt.** Opening an email client, exporting a reminder and resolving a complaint are different outcomes. Check the recipient, amounts and current provider guidance yourself before acting.

## Day 2 · Why ₹999 can be right and wrong

The telecom fixture includes a ₹999 line item on a ₹4,299 bill. A simple search finds ₹999 in both of these statements.

| What someone says | What the verifier should do |
| --- | --- |
| “My bill total is Rs. 999.” | Flag a conflicting current total, even though the plan costs ₹999 |
| “I dispute the Rs. 999 plan charge.” | Recognise a line item and keep it separate from the total |
| “My total is Rs. 4,299. Last month it was Rs. 1,178.82.” | Keep the previous period separate |
| “My total is Rs. 4,300.” | Surface the ₹1 difference on an explicit total |

The [amount verifier](src/lib/domain/diff-verifier.ts) uses context and integer paise for explicit total comparisons. It is heuristic. A matching amount alone cannot establish whether the customer authorised a charge. [Run the nine regression cases](evals/bill-amounts.test.ts) to see the exact scope.

## Where v2 is going

> “Kal presentation deni hai, Mira ko quotation bhejna hai aur dentist ka appointment lena hai.”

The goal is to turn one voice note into three private tasks. Only the presentation has a stated deadline. The quote needs a price. The appointment needs availability and a confirmed booking before it can be marked booked.

| Planned mode | First useful result | What counts as progress |
| --- | --- | --- |
| Do it for me | A quotation with checked arithmetic | The user accepts the document. Sending remains separate |
| Do it with me | A rehearsal for a difficult call | Save an opening line and the next question |
| Help me start | A five-minute writing exercise | Save the first attempt and resume later |

Planned shared spaces will let people delegate one task without sharing the underlying conversation. Planned follow-ups will use a confirmed response date and distinguish preparation, handoff and resolution. These are design goals, not features to expect in the Day 1 demo.

## How the current build works

Next.js App Router · React · TypeScript · Zod · Tailwind CSS · IndexedDB

1. The browser captures text, a voice note or a document. The [workspace](src/app/(app)/workspace/page.tsx) coordinates each stage.
2. Server routes call Sarvam. The browser polls document jobs and presents the extracted evidence.
3. [Deterministic checks](src/lib/domain/diff-verifier.ts) compare the complaint and document. The [routing policy](src/lib/domain/routing-policy.ts) combines flags, missing fields and Prism scores to decide whether to ask for clarification.
4. The draft and audit are separate operations. Review the audit before using any export. The [exporters](src/lib/domain/exporters.ts) build local files and email links.

### Sarvam integration map

| Product | Role | Implementation |
| --- | --- | --- |
| Document AI | Parse document evidence | [Start](src/app/api/sarvam/doc/start/route.ts) · [Status](src/app/api/sarvam/doc/status/route.ts) |
| Saaras | Transcribe short voice input | [Speech](src/app/api/sarvam/stt/route.ts) |
| Dictate | Process longer notes | [Dictation](src/app/api/sarvam/dictate/route.ts) |
| Token Factory | Retrieve guidance and check draft claims | [Retrieval](src/app/api/sarvam/retrieve/route.ts) · [Audit](src/app/api/sarvam/audit/route.ts) |
| Prism | Assess uncertainty and readiness | [Decision](src/app/api/sarvam/prism-gate/route.ts) |
| Sarvam 105B | Draft the request | [Generation](src/app/api/sarvam/execute/route.ts) |
| Mayura / Translate | Localise summaries | [Translation](src/app/api/sarvam/localize/route.ts) |
| Bulbul | Read summaries aloud | [Speech output](src/app/api/sarvam/tts/route.ts) |

**Planned integrations** — Voice Agents for live rehearsal, Content Studio for multilingual walkthroughs and Cowork for opt-in follow-up drafts. Each needs a working, authorised run before it is counted as implemented.

Summary language options include Hindi, Marathi, Tamil, Telugu, Kannada, Malayalam, Bengali, Gujarati, Punjabi and Odia, plus English. Coverage varies by feature. The current interface includes English controls.

## Run locally

Use Node.js 22 LTS, npm and a [Sarvam API key](https://indus.sarvam.ai/key-management) for live workflows. Offline tests can run without a key.

~~~sh
git clone https://github.com/dhruvtalnewar01/niptaara.git
cd niptaara
npm ci
~~~

Copy [.env.example](.env.example) to a new .env.local file. Keep an existing local configuration if you already have one. Set SARVAM_API_KEY there, then run:

~~~sh
npm run dev
~~~

Open [localhost:3000](http://localhost:3000/workspace). Keep the key server-side. For Vercel, import the repo using the Next.js preset and configure the key separately for the environments that need live access. Build in a clean checkout or stop the development process first to avoid overlapping writes to .next.

## Verify the claims

| Command | What it checks |
| --- | --- |
| npm run typecheck | TypeScript contracts |
| npm run lint | Project lint rules |
| node --import tsx evals/bill-amounts.test.ts | Nine targeted amount-role regressions |
| npm run eval:all | Thirty offline routing and discrepancy fixtures |
| npx playwright install chromium | One-time browser setup for smoke tests |
| npm run test:e2e | Desktop and mobile rendering checks |
| npm run build | Production compilation |
| npm run eval:langs | **Paid live calls** for translation and speech checks |

Day 2 offline run — **9/9** amount checks and **30/30** routing verdicts passed. These are separate suites. The [routing harness](evals/run-evals.ts) uses stored fields and simulated scores. Its 99.28% field F1 measures fixture agreement, not live OCR accuracy. Zero ready decisions on ten adversarial fixtures does not measure delivery safety. The [language snapshot](data/eval-snapshot.json) checks script and audio output, not human comprehension.

## Privacy and release boundaries

- Use synthetic or redacted examples. Uploads, speech and relevant text leave the device for processing through server routes. The current upload guard is 4 MB.
- [Case storage](src/lib/storage/case-store.ts) uses browser storage with a local fallback. Avoid shared profiles for sensitive records. Clearing browser storage can remove history.
- The [guidance corpus](data/rules_source.json) requires review against current official sources. Do not rely on generated deadlines, addresses or legal interpretations. For urgent suspected fraud contact the provider directly through its verified channel.
- Before wider deployment, enforce audit approval on every export path, retain original evidence separately from corrections, validate contacts and introduce shared spend limits across server instances.

Built by [Dhruv Talnewar](https://github.com/dhruvtalnewar01).
