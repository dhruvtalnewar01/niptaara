![Niptaara — Less later. More done.](docs/niptaara-banner.png)

<div align="center">

**Explain a bill in your own words. Check the numbers. Leave with a complaint you can use.**

[**Try Niptaara →**](https://niptaara.vercel.app/workspace)　 · 　[Watch the demo](https://youtu.be/P7JGxLkVYq8)　 · 　[Explore benchmarks](https://niptaara.vercel.app/evals)

[Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon) · Resolution 05 · Stop Procrastinating

</div>

## One number, two very different complaints

A ₹4,299 bill includes a ₹999 plan. Say **“My total is ₹999”** and Niptaara flags a conflict. Say **“I dispute the ₹999 plan charge”** and it recognises the line item. That distinction matters when you're asking a provider to correct a bill.

**Try it in a minute.** Open the [workspace](https://niptaara.vercel.app/workspace), select **Bank Fee Mismatch** and choose **Verify & Run Risk Gate**. The sample complaint says ₹29,500. The statement says ₹18,450. Look for the **₹11,050 difference** and the pause for review. Selecting a sample starts live processing and may consume API credits.

## From a voice note to a draft

```mermaid
flowchart TD
    A["Add a bill or statement"] --> C["Compare the evidence"]
    B["Speak or type the issue"] --> C
    C --> D{"Do the facts agree?"}
    D -->|Conflict| E["Pause and check the source"]
    D -->|Missing detail| F["Answer a clarification"]
    E --> G["Review corrections"]
    F --> G
    G --> H["Prepare a complaint draft"]
    D -->|Ready| H
    H --> I["Inspect audit findings and listen to a summary"]
    I --> J{"Ready to use?"}
    J -->|Revise| G
    J -->|Yes| K["Export an email, portal checklist or reminder"]
    K --> L["Submit through the provider yourself"]
    classDef review fill:#fff1df,stroke:#d47d31,color:#522807
    classDef outcome fill:#dcfce7,stroke:#219260,color:#10422b
    class D,E,F,J review
    class K,L outcome
```

A download is not proof of filing. Check the recipient, numbers and current provider guidance before sending. [Saved cases](https://niptaara.vercel.app/cases) stay in this browser.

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

## Architecture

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
        IN["Document AI · Saaras · Dictate"]
        CHECK["Prism · Token Factory"]
        OUT["105B · Translate · Bulbul"]
    end
    W <-->|"Files and text"| API
    V -->|"Flags via workspace"| API
    API <--> IN
    API <--> CHECK
    API <--> OUT
    API <--> R
    API <--> P
```

[Workspace](src/app/%28app%29/workspace/page.tsx) · [Verifier](src/lib/domain/diff-verifier.ts) · [Routing policy](src/lib/domain/routing-policy.ts) · [Exporters](src/lib/domain/exporters.ts) · [Storage](src/lib/storage/case-store.ts)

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

## Next in v2

“Kal presentation deni hai, Mira ko quotation bhejna hai aur dentist ka appointment lena hai.”

One voice note, three private tasks. The plan is to help you **start** a presentation, **prepare** a quotation and **rehearse** an appointment call. Share only the task you choose. Keep the rest of the conversation private.

Built by [Dhruv Talnewar](https://github.com/dhruvtalnewar01)
