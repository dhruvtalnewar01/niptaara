# Day 4 | One note, four different things to do

Niptaara helps you decide what comes next. A list can stay a list. A call can start with one sentence. A presentation can start with a five-minute writing session.

## Try this without signing in

1. Open **Today**, then **Try an example** and **Make time for everyday things**. Choose **Sort my tasks**.
2. Check the four proposals. Calling Mum belongs to tomorrow and the walk belongs to tonight. Shopping and packing have no deadline.
3. Start with shopping. Tick **Get milk**, leave rice and eggs unchecked, add a note and save the plan. To keep it across reloads, opt in to device storage under **Settings** first. A private guest session otherwise ends on reload.
4. Open the packing task. Choose **Help me start**. The outline begins with the trip details. Start the timer when you're ready.
5. Try a second note, “Remind me to call Mum every Sunday at 5 pm.” In **Follow-ups**, select that task, confirm the date and time, then save and download the calendar file. You control whether you import it.

## What else fits?

| Situation | Try saying | What to check |
| --- | --- | --- |
| Home | Book a plumber. Renew my passport. | Separate repair and paperwork steps. No appointment or application is submitted. |
| Learning | Practice guitar for ten minutes. | Try one small skill and record where you got stuck. |
| Community | Plan a school fair. | Identify the date and people, then ask someone to own one part. |
| Career | I keep putting off applying for jobs. I have ten minutes. | One application task. Add your own experience. |
| Study | मुझे कल प्रेज़ेंटेशन देनी है। | A guided presentation with tomorrow's date. |
| Study | நாளை விளக்கக்காட்சி கொடுக்க வேண்டும். | The same route and date in Tamil. |
| Client work | Quote Mira for three posters. Four, actually. By Friday. | One quote for four, with the rate still needed. |

The [local guides](../src/lib/tasks/everyday.ts) cover 15 common situations. Other tasks start with a general plan. Optional refinement can suggest steps for unfamiliar requests. You still review the result. Language support varies by phrase. The two study examples check routing and dates, not fluency across all languages.

## Regression checks

- [Task interpretation](../tests/everyday.test.ts) checks corrections, dates, shopping items, suggested steps, weekly time hints and invalid local times.
- [Everyday browser journeys](../tests/everyday.spec.ts) exercise mixed tasks on mobile, shopping list recovery, guest privacy, a weekly call and a guided trip.
- [Client and calendar handoffs](../tests/day4-handoff.spec.ts) inspect the actual downloaded HTML and calendar data. Editing a quote invalidates the prior approval. The calendar event carries the task title and repeat rule, with the alarm at the chosen time.
- [Cold starts](../tests/cold-start.spec.ts) cover delayed sessions and missing JavaScript. [Sharing](../tests/v2-journeys.spec.ts) uses independent sessions.

Run the [local checks](../README.md#verify-a-change) in a clean test environment. Provider calls, external calendar imports, physical microphones and production infrastructure need separate verification. See the [Day 3 record](day3-verification.md) for earlier integration evidence.

## Local release check

The production build and 42 Chromium tests passed. The local checks also covered 75 automated cases, four landing page checksums and 30 prepared routing examples. The PostgreSQL tests used an isolated database.

In a separate local run, 20 fresh browser sessions sorted a four-task note and opened the shopping checklist. Median time from Sort to review was about 0.15 seconds on both viewport sizes. Opening the workspace and entering the note took longer, exceeding five seconds three times. These timings describe this machine, not the hosted service.
