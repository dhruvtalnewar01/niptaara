import { everydayPlan } from "./everyday";
import type { IndicLangCode } from "@/types/case";
import type {
  BillReplyRecord,
  GeneralSkillData,
  RehearsalData,
  RehearsalTurn,
  StudyOutlineItem,
  StudyStartData,
  TaskArtifact,
  TaskRecord,
} from "@/types/task";
import { computeContentDigest } from "@/lib/tasks/state-machine";

function makeId(prefix: string): string {
  if (typeof globalThis.crypto !== "undefined" && "randomUUID" in globalThis.crypto) {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

/* ========================================================================== *
 * J2 · Study / Assignment Guided Start (`study_start`)                       *
 * ========================================================================== */

function extractStudyTopic(prompt: string, title?: string): string {
  const combined = `${prompt} ${title ?? ""}`.trim();
  const topicMatch =
    /\b(?:present|presentation|slides|essay|assignment|talk|notes)\s+(?:on|about)\s+([^.,;।?!]+)/i.exec(
      prompt
    ) ??
    /\b(?:present|presentation|slides|essay|assignment|talk|notes)\s+(?:on|about)\s+([^.,;।?!]+)/i.exec(
      combined
    );

  if (topicMatch?.[1]) {
    const raw = topicMatch[1].trim();
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  const cleanedTitle = (title ?? prompt)
    .replace(/^(start|prepare|write|draft)\s+(a\s+|an\s+|my\s+)?/i, "")
    .replace(/\.\s*i\s+haven['’]?t\s+started.*$/i, "")
    .trim();

  return cleanedTitle || "Presentation topic";
}

function buildFiveSlideOutline(topic: string): StudyOutlineItem[] {
  const isRainwater = /rainwater\s+harvesting/i.test(topic);
  if (isRainwater) {
    return [
      {
        id: "slide-1",
        heading: "Slide 1 · Why rainwater harvesting matters locally",
        prompt:
          "Open with one concrete water challenge or monsoon runoff observation from your neighbourhood.",
      },
      {
        id: "slide-2",
        heading: "Slide 2 · How rooftop collection and filtration work",
        prompt:
          "Explain the path in plain words: catchment roof, coarse mesh filter, first-flush separator, and storage or recharge pit.",
      },
      {
        id: "slide-3",
        heading: "Slide 3 · Storage tank vs groundwater recharge pit",
        prompt:
          "Compare direct household reuse against aquifer recharge so listeners see when each setup fits.",
      },
      {
        id: "slide-4",
        heading: "Slide 4 · Local cost, maintenance, and safety checks",
        prompt:
          "List pre-monsoon roof cleaning and filter upkeep. Verify any local municipal rebate or rainfall figure from your own course or civic source before quoting numbers.",
        needsVerification: true,
      },
      {
        id: "slide-5",
        heading: "Slide 5 · One practical takeaway for buildings nearby",
        prompt:
          "Close with one realistic first step a home, hostel, or college block can adopt before the next rainy season.",
      },
    ];
  }

  return [
    {
      id: "slide-1",
      heading: `Slide 1 · Core question: why ${topic} matters now`,
      prompt: "State the problem in two sentences using one real everyday observation.",
    },
    {
      id: "slide-2",
      heading: `Slide 2 · Key concepts and how ${topic} works`,
      prompt: "Define the 2–3 essential terms in your own words without jargon.",
    },
    {
      id: "slide-3",
      heading: "Slide 3 · Concrete real-world example",
      prompt: "Walk through one specific local example or case from your notes.",
    },
    {
      id: "slide-4",
      heading: "Slide 4 · Trade-offs, evidence, and limits",
      prompt:
        "Note one limitation or cost. Verify any statistic or date against your assigned reading before presenting.",
      needsVerification: true,
    },
    {
      id: "slide-5",
      heading: "Slide 5 · Summary and next question",
      prompt: "End with one takeaway sentence and one question you are ready to answer.",
    },
  ];
}

export function buildInitialStudyData(prompt: string, title?: string): StudyStartData {
  const topic = extractStudyTopic(prompt, title);
  const format: StudyStartData["format"] = /\bessay|paper|article\b/i.test(prompt)
    ? "essay"
    : /\bnotes|revision\b/i.test(prompt)
      ? "notes"
      : "slides";

  const isRainwater = /rainwater\s+harvesting/i.test(topic);
  const isMissingTopic =
    !topic || /^presentation(\s+topic)?$|^assignment$|^study$/i.test(topic.trim());

  const firstTinyAction = isRainwater
    ? "Write one example from your neighbourhood."
    : isMissingTopic
      ? "Name the exact topic or subject you are preparing for."
      : `Write one concrete example of ${topic} in your own words.`;

  return {
    topic,
    format,
    targetCount: 5,
    firstTinyAction,
    outlineItems: buildFiveSlideOutline(topic),
    learnerNotes: "",
    timerDurationSec: 300,
    timerElapsedMs: 0,
    timerStartedAtMs: null,
    firstStepConfirmed: false,
  };
}

export function startStudyTimer(
  data: StudyStartData,
  nowMs: number = Date.now()
): StudyStartData {
  if (data.timerStartedAtMs !== null) {
    return data;
  }
  return {
    ...data,
    timerStartedAtMs: nowMs,
  };
}

/**
 * Computes elapsed study timer duration in milliseconds.
 * Clamps `Math.max(0, nowMs - timerStartedAtMs)` against system clock rollback and
 * accurately reflects wall-clock elapsed time across tab suspension.
 * Reaching `timerDurationSec` NEVER completes the parent task automatically.
 */
export function getEffectiveTimerElapsedMs(
  data: StudyStartData,
  nowMs: number = Date.now()
): number {
  const baseMs = Math.max(0, Number.isFinite(data.timerElapsedMs) ? data.timerElapsedMs : 0);
  if (data.timerStartedAtMs === null || !Number.isFinite(data.timerStartedAtMs)) {
    return baseMs;
  }
  const deltaMs = Math.max(0, nowMs - data.timerStartedAtMs);
  return baseMs + deltaMs;
}

export function pauseStudyTimer(
  data: StudyStartData,
  nowMs: number = Date.now()
): StudyStartData {
  const elapsed = getEffectiveTimerElapsedMs(data, nowMs);
  return {
    ...data,
    timerElapsedMs: elapsed,
    timerStartedAtMs: null,
  };
}

export function buildStudyMarkdownArtifact(
  task: TaskRecord,
  data: StudyStartData,
  nowIso: string = new Date().toISOString()
): TaskArtifact {
  const lines: string[] = [
    `# ${data.topic}: ${data.targetCount}-${data.format === "slides" ? "Slide" : "Part"} Working Outline`,
    "",
    `**First 5-minute action:** ${data.firstTinyAction}`,
    `**First step confirmed:** ${data.firstStepConfirmed ? "Yes" : "In progress"}`,
    "",
    "## Editable Outline",
    "",
  ];

  for (const item of data.outlineItems) {
    lines.push(`### ${item.heading}`);
    lines.push(item.prompt);
    if (item.needsVerification) {
      lines.push(
        "_Note: Verify any numbers, dates, or local policy claims against your own source material before presenting._"
      );
    }
    lines.push("");
  }

  lines.push("## Your Draft Notes");
  lines.push(
    data.learnerNotes.trim()
      ? data.learnerNotes.trim()
      : "_(No personal notes saved yet. Write one concrete example to begin.)_"
  );

  const contentMarkdown = lines.join("\n");
  const validationNotes: string[] = [
    task.skill === "study_start" ? "Verify figures against your course material." : "Check the steps against your own plans.",
  ];

  return {
    id: makeId("art"),
    taskId: task.id,
    revision: task.revision,
    kind: "study_outline",
    title: `${data.topic}: Working Outline`,
    contentMarkdown,
    contentDigest: computeContentDigest(contentMarkdown),
    language: task.outputLanguage,
    validationPassed: true,
    validationNotes,
    reviewStatus: "pending",
    createdAtIso: nowIso,
  };
}

/* ========================================================================== *
 * J5 · Rehearse a Difficult Conversation (`rehearsal`)                       *
 * ========================================================================== */

export function buildInitialRehearsalData(
  prompt: string,
  locale: IndicLangCode = "en-IN"
): RehearsalData {
  const scenario: RehearsalData["scenario"] = /\b(interview|recruiter|hiring|panel)\b/i.test(prompt)
    ? "interview"
    : /\b(customer|client|invoice|payment|vendor)\b/i.test(prompt)
      ? "customer_call"
      : "difficult_call";

  const goal = prompt.trim() || "State my point clearly and agree on one concrete next step.";

  return {
    scenario,
    goal,
    practiceLanguage: locale,
    maxTurns: 3,
    turns: [],
    savedOpeningLine: "",
    keyImprovement: "",
    nextStep: "Practise Turn 1 aloud or in text to capture your opening line.",
  };
}

const REHEARSAL_QUESTIONS: Readonly<Record<RehearsalData["scenario"], readonly [string, string, string]>> = {
  interview: [
    "In 2–3 sentences, introduce yourself and highlight one project relevant to this role.",
    "Tell me about a specific obstacle on that project and what concrete action you took.",
    "What thoughtful question or closing ask would you leave with the interviewer?",
  ],
  customer_call: [
    "How will you open the call and state the purpose in your first two sentences?",
    "If the client pushes back on timing or budget, how will you respond with options?",
    "Close the call by confirming one specific date or written next step.",
  ],
  difficult_call: [
    "Say your opening sentence so the other person immediately knows what you need.",
    "If they delay or deflect, repeat the core fact calmly and state what works for you.",
    "How will you end the conversation with one clear agreed action and date?",
  ],
};

export function getNextRehearsalQuestion(data: RehearsalData): string | null {
  if (data.turns.length >= data.maxTurns) {
    return null;
  }
  const bank = REHEARSAL_QUESTIONS[data.scenario];
  return bank[data.turns.length] ?? null;
}

function craftGroundedImprovement(
  userResponse: string,
  turnNumber: number,
  scenario: RehearsalData["scenario"]
): string {
  const trimmed = userResponse.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);

  // 1. Detect concrete hedging / apologetic filler phrases actually present in userResponse
  const fillerPatterns: ReadonlyArray<{ rx: RegExp; advice: string }> = [
    {
      rx: /\bsorry\s+to\s+bother(\s+you)?\b/i,
      advice: "replace it with a direct thank-you for their time and your main reason for calling",
    },
    {
      rx: /\b(i\s+just\s+wanted\s+to|maybe\s+we\s+could|i\s+think\s+maybe|kind\s+of|sort\s+of)\b/i,
      advice: "drop the hedge and state the action or fact directly",
    },
    {
      rx: /(शायद|बस\s*थोड़ा|माफ़\s*कीजिए\s*परेशान)/u,
      advice: "state your purpose directly in the first clause without apologising for asking",
    },
  ];

  for (const pattern of fillerPatterns) {
    const match = pattern.rx.exec(trimmed);
    if (match?.[0]) {
      return `You said "${match[0]}": ${pattern.advice}.`;
    }
  }

  // 2. Very brief answer (< 8 words): quote their words and ask for one concrete detail
  if (words.length < 8) {
    return `You started with "${trimmed}". Add one specific fact, example, or date right after it so the listener has context.`;
  }

  // 3. Long single-breath response (> 42 words without sentence break)
  const sentenceCount = trimmed.split(/[.!?।]+/).filter((s) => s.trim().length > 0).length;
  if (words.length > 42 && sentenceCount <= 1) {
    const leadSnippet = words.slice(0, 7).join(" ");
    return `Your point starting "${leadSnippet}..." runs ${words.length} words without a pause. Split it into two short sentences before your main ask.`;
  }

  // 4. Check for concrete outcome / metric / timeline depending on scenario & turn
  const hasNumberOrDate =
    /\b(\d+|monday|tuesday|wednesday|thursday|friday|tomorrow|week|month|by\s+\w+)\b/i.test(
      trimmed
    ) || /[०-९\d]/u.test(trimmed);

  if (scenario === "interview" && !hasNumberOrDate) {
    const snippet = words.slice(0, 6).join(" ");
    return `After "${snippet}...", add one concrete result or scope detail (for example, what changed because of your work).`;
  }

  if (turnNumber === 3 || scenario !== "interview") {
    const hasExplicitAsk =
      /\b(can\s+you|could\s+you|please\s+confirm|let['’]?s\s+agree|by\s+\w+|next\s+step|would\s+.*\s+work)\b/i.test(
        trimmed
      ) || /\?$/.test(trimmed);
    if (!hasExplicitAsk) {
      const closingSnippet = words.slice(Math.max(0, words.length - 6)).join(" ");
      return `After "...${closingSnippet}", end with one explicit question confirming the next step or date.`;
    }
  }

  const openingSnippet = words.slice(0, 6).join(" ");
  return `Keep your direct phrasing "${openingSnippet}..." and pause after your final sentence so the other person responds first.`;
}

/**
 * Evaluates one rehearsal turn deterministically:
 * - Ties 1 concrete improvement directly to words/structure in `userResponse`
 * - Zero accent, personality, or employability judgements
 * - Enforces max 3 turns and updates editable `savedOpeningLine`, `keyImprovement`, `nextStep`
 */
export function evaluateRehearsalTurnDeterministic(
  data: RehearsalData,
  userResponse: string,
  medium: "voice" | "text",
  nowIso: string = new Date().toISOString()
): RehearsalData {
  const cleaned = userResponse.trim();
  if (!cleaned) {
    throw new Error("Rehearsal response cannot be empty.");
  }
  if (data.turns.length >= data.maxTurns) {
    return data;
  }

  const turnNumber = data.turns.length + 1;
  const prompt = getNextRehearsalQuestion(data) ?? "Practise your response.";
  const specificImprovement = craftGroundedImprovement(cleaned, turnNumber, data.scenario);

  const newTurn: RehearsalTurn = {
    turnNumber,
    prompt,
    userResponse: cleaned,
    responseMedium: medium,
    specificImprovement,
    timestampIso: nowIso,
  };

  const nextTurns = [...data.turns, newTurn];
  const firstSentence =
    cleaned.split(/(?<=[.!?।])\s+/)[0]?.trim() || cleaned;

  const savedOpeningLine =
    turnNumber === 1 || !data.savedOpeningLine.trim()
      ? firstSentence
      : data.savedOpeningLine;

  const remaining = data.maxTurns - nextTurns.length;
  const nextStep =
    remaining > 0
      ? `Try Turn ${turnNumber + 1} (${remaining} turn${remaining === 1 ? "" : "s"} remaining) or edit your opening line below.`
      : "Review and edit your saved opening line before your real conversation.";

  return {
    ...data,
    turns: nextTurns,
    savedOpeningLine,
    keyImprovement: specificImprovement,
    nextStep,
  };
}

export function buildRehearsalArtifact(
  task: TaskRecord,
  data: RehearsalData,
  nowIso: string = new Date().toISOString()
): TaskArtifact {
  const lines: string[] = [
    `# Rehearsal Summary (${data.scenario.replace(/_/g, " ")})`,
    "",
    "_Practice note only. Niptaara never dials or messages a third party during rehearsal._",
    "",
    `**Goal:** ${data.goal}`,
    `**Practice language:** ${data.practiceLanguage}`,
    "",
    "## Saved Opening Line",
    data.savedOpeningLine.trim() || "_(Add your preferred opening sentence)_",
    "",
    "## Key Improvement to Remember",
    data.keyImprovement.trim() || "_(Complete one rehearsal turn to generate feedback)_",
    "",
    "## Next Step",
    data.nextStep,
  ];

  if (data.turns.length > 0) {
    lines.push("", "## Practice Turns");
    for (const turn of data.turns) {
      lines.push(
        "",
        `### Turn ${turn.turnNumber} (${turn.responseMedium})`,
        `**Prompt:** ${turn.prompt}`,
        `**Your answer:** ${turn.userResponse}`,
        `**Specific improvement:** ${turn.specificImprovement}`
      );
    }
  }

  const contentMarkdown = lines.join("\n");

  return {
    id: makeId("art"),
    taskId: task.id,
    revision: task.revision,
    kind: "rehearsal_script",
    title: `Rehearsal Notes: ${task.title}`,
    contentMarkdown,
    contentDigest: computeContentDigest(contentMarkdown),
    language: task.outputLanguage,
    validationPassed: data.turns.length > 0 || Boolean(data.savedOpeningLine.trim()),
    validationNotes: [
      "Feedback focuses strictly on wording and structure; no accent, personality, or employability assessment is performed.",
    ],
    reviewStatus: "pending",
    createdAtIso: nowIso,
  };
}

/* ========================================================================== *
 * J4 · Bill Reply Parser & Suspected Fraud Guard                             *
 * ========================================================================== */

const MONTH_LOOKUP: Readonly<Record<string, string>> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

function parseFlexibleDateToIso(fragment: string): string | null {
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(fragment);
  if (iso?.[1] && iso[2] && iso[3]) {
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }

  const dMonY = /\b(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(20\d{2})\b/.exec(fragment);
  if (dMonY?.[1] && dMonY[2] && dMonY[3]) {
    const month = MONTH_LOOKUP[dMonY[2].toLowerCase()];
    if (month) {
      return `${dMonY[3]}-${month}-${dMonY[1].padStart(2, "0")}`;
    }
  }

  const monDY = /\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(20\d{2})\b/.exec(fragment);
  if (monDY?.[1] && monDY[2] && monDY[3]) {
    const month = MONTH_LOOKUP[monDY[1].toLowerCase()];
    if (month) {
      return `${monDY[3]}-${month}-${monDY[2].padStart(2, "0")}`;
    }
  }

  const slash = /\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/.exec(fragment);
  if (slash?.[1] && slash[2] && slash[3]) {
    return `${slash[3]}-${slash[2].padStart(2, "0")}-${slash[1].padStart(2, "0")}`;
  }

  return null;
}

/**
 * Parses provider acknowledgement text such as:
 * `"Ticket DEMO-8421 registered 26 Dec 2026. Expect an update by 29 Dec 2026."`
 * Sets `confirmedByUser: false` so proposed reference and promised response date require user confirmation.
 */
export function parseBillAcknowledgement(
  rawText: string,
  recordedAtIso: string = new Date().toISOString()
): BillReplyRecord {
  const trimmed = rawText.trim();

  const ticketMatch =
    /\b(?:ticket|complaint|reference|ref|sr|docket|case|crn)(?:\s*(?:no\.?|number|id|#|:))?\s*([A-Z0-9][A-Z0-9_-]{3,28})\b/i.exec(
      trimmed
    ) ?? /\b([A-Z]{2,8}-\d{3,12})\b/.exec(trimmed);

  const ticketRef = ticketMatch?.[1] ?? null;

  // Prefer promised response/update date ("by 29 Dec 2026", "update on ...", "resolved by ...") over registration date
  let promisedDateIso: string | null = null;
  const promisedSegmentMatch =
    /\b(?:expect\s+an?\s+update|update|response|resolution|resolved|reply|revert|within|by|before)\b[^.!\n]{0,60}/i.exec(
      trimmed
    );
  if (promisedSegmentMatch?.[0]) {
    promisedDateIso = parseFlexibleDateToIso(promisedSegmentMatch[0]);
  }

  if (!promisedDateIso) {
    // Fallback: look specifically after "by "
    const byMatch = /\bby\s+([^.!\n]{4,30})/i.exec(trimmed);
    if (byMatch?.[1]) {
      promisedDateIso = parseFlexibleDateToIso(byMatch[1]);
    }
  }

  const evidenceParts: string[] = [];
  if (ticketMatch?.[0]) evidenceParts.push(ticketMatch[0].trim());
  if (promisedSegmentMatch?.[0]) {
    const seg = promisedSegmentMatch[0].trim();
    if (!evidenceParts.includes(seg)) {
      evidenceParts.push(seg);
    }
  }

  const quotedEvidence =
    evidenceParts.length > 0 ? evidenceParts.join(" · ") : trimmed.slice(0, 180);

  return {
    rawReplyText: trimmed,
    ticketRef,
    promisedDateIso,
    quotedEvidence,
    confirmedByUser: false,
    recordedAtIso,
  };
}

/**
 * Flags suspected unauthorized UPI/OTP/card/phishing fraud so the UI surfaces
 * official National Cybercrime Helpline 1930 & immediate bank blocking guidance BEFORE AI work.
 */
export function detectSuspectedFraud(text: string): boolean {
  if (!text.trim()) return false;
  return (
    /\b(unauthori[sz]ed\s+(?:transaction|debit|transfer|withdrawal|charge)|upi\s+(?:fraud|scam)|shared\s+(?:my\s+)?otp|otp\s+(?:fraud|scam)|phishing|sim\s*swap|account\s+hacked|card\s+skimm|stolen\s+card|fake\s+kyc|cyber\s*(?:fraud|crime)|money\s+deducted\s+without\s+otp)\b/i.test(
      text
    ) ||
    /(धोखाधड़ी|फ्रॉड|साइबर\s*ठगी|बिना\s*अनुमति\s*पैसे\s*कटे|ओटीपी\s*ठगी)/u.test(text)
  );
}

/* ========================================================================== *
 * General Compact Workflow (`appointment`, `job_application`, `agenda`, etc) *
 * ========================================================================== */

export function buildInitialGeneralData(
  prompt: string,
  subKind: GeneralSkillData["subKind"] = "general",
  suggestions?: unknown
): GeneralSkillData {
  const cleaned = prompt.trim();
  if (/\b(passport|visa|scholarship|licen[cs]e|permit|certificate|aadhaar)\b/i.test(cleaned)) return everydayPlan(cleaned, suggestions);
  if (subKind === "general" && /\b(applying for jobs?|job application|internship|cover letter)\b/i.test(cleaned)) subKind = "job_application";

  if (subKind === "appointment") {
    return {
      subKind: "appointment",
      desiredOutcome: cleaned || "Request available appointment slots and confirm a time",
      mainObstacle: "Need to check clinic/provider availability before confirming a slot",
      backgroundNotes: "",
      availabilityQuestion:
        "Hello, could you share two available appointment slots this week and let me know any documents to bring?",
      steps: [
        { id: "step-1", text: "Note two preferred days and time windows", done: false },
        { id: "step-2", text: "Call or message using the availability question below", done: false },
        { id: "step-3", text: "Record the confirmed date once the clinic replies", done: false },
      ],
    };
  }

  if (subKind === "job_application") {
    return {
      subKind: "job_application",
      desiredOutcome: cleaned || "Prepare a tailored application note from my actual experience",
      mainObstacle: "Turning raw project notes into a concise cover message",
      backgroundNotes: "",
      steps: [
        {
          id: "step-1",
          text: "Paste 2–3 real projects, skills, or coursework examples in Background Notes",
          done: false,
        },
        {
          id: "step-2",
          text: "Review the application draft and fill any bracketed placeholders",
          done: false,
        },
        {
          id: "step-3",
          text: "Submit directly on the employer portal and save confirmation",
          done: false,
        },
      ],
    };
  }

  if (subKind === "meeting_agenda") {
    return {
      subKind: "meeting_agenda",
      desiredOutcome: cleaned || "Share a clear, time-boxed meeting agenda",
      mainObstacle: "Aligning topics and decisions before people join",
      backgroundNotes: "",
      steps: [
        { id: "step-1", text: "Confirm the single decision needed by the end of the meeting", done: false },
        { id: "step-2", text: "Assign owners and minutes to up to 3 agenda items", done: false },
        { id: "step-3", text: "Share the reviewed agenda with participants", done: false },
      ],
    };
  }

  return everydayPlan(cleaned, suggestions);
}

export function buildGeneralArtifact(
  task: TaskRecord,
  data: GeneralSkillData,
  nowIso: string = new Date().toISOString()
): TaskArtifact {
  let contentMarkdown = "";
  const validationNotes: string[] = [];

  if (data.subKind === "appointment") {
    const availabilityQ =
      data.availabilityQuestion?.trim() ||
      "Hello, could you share two available appointment slots this week?";
    contentMarkdown = [
      `# ${task.title}: Call & Message Script`,
      "",
      "_Draft script only. No appointment or reservation has been booked._",
      "",
      "## Availability Question",
      `> "${availabilityQ}"`,
      "",
      "## Your Preferred Window / Notes",
      data.backgroundNotes.trim() || "_(Add your preferred days, times, or questions to ask)_",
      "",
      "## Checklist",
      ...data.steps.map((s) => `- [${s.done ? "x" : " "}] ${s.text}`),
    ].join("\n");
    validationNotes.push(
      "Provider handoff remains human-controlled; no slot is marked booked without your confirmation."
    );
  } else if (data.subKind === "job_application") {
    const suppliedExperience = data.backgroundNotes.trim();
    contentMarkdown = [
      `# ${task.title}: Application Draft`,
      "",
      "_Prepared strictly from your supplied notes. No application has been submitted automatically._",
      "",
      "## Draft Cover Note",
      "",
      "Hello Hiring Team,",
      "",
      `I am writing to apply for the role referenced in "${task.title}".`,
      "",
      suppliedExperience
        ? `From my experience:\n${suppliedExperience}`
        : "[Add 2–3 concrete projects, internships, or coursework examples from your own background here before sending.]",
      "",
      "I would welcome the chance to discuss how I can contribute to your team. Thank you for your time and consideration.",
      "",
      "Best regards,",
      "[Your Name]",
    ].join("\n");
    if (!suppliedExperience) {
      validationNotes.push(
        "Supply your experience notes so the draft replaces the placeholder without inventing credentials."
      );
    } else {
      validationNotes.push("Draft uses only user-supplied experience notes.");
    }
  } else if (data.subKind === "meeting_agenda") {
    contentMarkdown = [
      `# ${task.title}`,
      "",
      `**Meeting goal:** ${data.desiredOutcome}`,
      "",
      "## Proposed Agenda",
      "",
      "| Time | Topic | Owner / Notes |",
      "| --- | --- | --- |",
      "| 0–5 min | Context & desired decision | Host |",
      `| 5–20 min | ${data.backgroundNotes.trim() || "Core discussion points & blockers"} | Team |`,
      "| 20–30 min | Agreed actions, owners, and due dates | All |",
      "",
      "## Preparation Steps",
      ...data.steps.map((s) => `- [${s.done ? "x" : " "}] ${s.text}`),
    ].join("\n");
  } else {
    const outreach = /\b(call|ring|message|phone|text|catch up)\b/i.test(data.desiredOutcome);
    const repair = /\b(plumber|electrician|repair|leak)\b/i.test(data.desiredOutcome);
    const opener = repair
      ? "Hi, could you let me know when you’re available and what a visit would cost?"
      : outreach ? "Hi, is now a good time to talk?" : "";
    contentMarkdown = [
      "# " + task.title,
      ...(opener ? ["", "## Suggested opening", "", opener] : []),
      "",
      `**Desired outcome:** ${data.desiredOutcome}`,
      `**Main obstacle:** ${data.mainObstacle}`,
      "",
      "## Short Plan",
      ...data.steps.map((s) => `- [${s.done ? "x" : " "}] ${s.text}`),
      ...(data.backgroundNotes.trim()
        ? ["", "## Notes", data.backgroundNotes.trim()]
        : []),
    ].join("\n");
  }

  return {
    id: makeId("art"),
    taskId: task.id,
    revision: task.revision,
    kind: "general_draft",
    title: `${task.title}: Draft`,
    contentMarkdown,
    contentDigest: computeContentDigest(contentMarkdown),
    language: task.outputLanguage,
    validationPassed:
      data.subKind !== "job_application" || Boolean(data.backgroundNotes.trim()),
    validationNotes,
    reviewStatus: "pending",
    createdAtIso: nowIso,
  };
}

export function everydayStarter(task: TaskRecord): StudyStartData {
  const plan = task.generalData ?? everydayPlan(task.description || task.title);
  const steps = plan.steps.filter(step => !step.done);
  const pending = steps.length ? steps : plan.steps;
  return {
    ...buildInitialStudyData(task.title), topic: task.title, format: "notes",
    targetCount: pending.length, firstTinyAction: pending[0]?.text || "Review your notes",
    outlineItems: pending.map(step => ({ id: step.id, heading: step.text, prompt: "" })),
    learnerNotes: plan.backgroundNotes
  };
}
