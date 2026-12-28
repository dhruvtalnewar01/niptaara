# One thing now

The question behind this release is simple. If I have two minutes, can I finish one useful part of a task and come back without starting over?

## Try it

1. On a trusted browser, enable device storage in Settings, or use a test account. Leave storage off to try a temporary session.
2. In Today, enter “Collect a parcel.” Choose Sort my tasks, check the result and save it.
3. Go back to Today. Choose 2 min in One thing now, start the clock, then pause and resume.
4. Check the closing time. Select I did this step. Look for 1 of 3 and the pickup reference. Reload with persistence enabled. The checked step should still be there.
5. In Tasks, select the parcel and snooze it until tomorrow. Return to Today. It should disappear from both the suggestion and the review list.
6. For a different day, select Try an example and I only have five minutes. Review all four proposals before saving. Switch between short and long sessions or choose Try another.

## How a suggestion works

Only eligible personal tasks enter the ranking. Archived, shared-assignment, imported, closed, waiting and future-snoozed work stays out. Due or overdue tasks take priority over pins, followed by partially checked plans, a time preference and upcoming dates. Equal scores use date, recent activity and ID. Time is a preference, never a promise of completion.

A check updates the existing task with its expected revision. It does not send a message, book a service, approve a document or mark the whole task complete. A conflict requires reviewing the latest plan. The timer measures elapsed time while Today remains open. Leaving Today ends the timer.

## Checks

Run npm run test:ci, then npm run build and npm run test:e2e in an isolated test workspace without production credentials. The browser suite has 45 cases. The new [focus tests](../tests/focus.spec.ts) exercise small screens, keyboard dismissal, pause and resume, saved progress and snoozing. The [ranking and data tests](../tests/next-step.test.ts) cover priorities, six new guides and malformed or duplicate checklist steps.

The local suite uses controlled fixtures. It does not certify remote service uptime, hardware microphone quality, every language pair or a paid dubbing export. Provider evidence from earlier runs stays in the [Day 3 record](day3-verification.md). Keep the deployment and local test results separate.
