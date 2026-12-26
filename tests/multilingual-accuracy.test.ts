import assert from "node:assert/strict";
import { codePointSlice, interpretCaptureDeterministic } from "../src/lib/tasks/splitter";
import { computeQuoteTotals, parseQuotePrompt } from "../src/lib/tasks/quote-engine";
import { extractClassifiedAmounts } from "../src/lib/domain/diff-verifier";
import { INDIC_LANGUAGES, type IndicLangCode } from "../src/types/case";
import { t } from "../src/lib/i18n/messages";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error("       ", err instanceof Error ? err.message : err);
  }
}

const REFERENCE_DATE_ISO = "2026-12-26";

console.log("Running Phase 7 Multilingual (10 Indian Languages + English) & Quote Recalculation Suite...\n");

test("1. All 11 supported locales (10 Indic + English) resolve core UI messages cleanly", () => {
  assert.equal(INDIC_LANGUAGES.length, 11);
  for (const lang of INDIC_LANGUAGES) {
    const code = lang.code as IndicLangCode;
    const navToday = t(code, "navToday");
    const heroQ = t(code, "composerHeading");
    assert.ok(navToday.trim().length > 0, `Missing navToday for ${code}`);
    assert.ok(heroQ.trim().length > 0, `Missing composerHeadline for ${code}`);
  }
});

const MULTILINGUAL_CASES: Array<{
  lang: IndicLangCode;
  label: string;
  input: string;
  minTasks: number;
  expectedDue?: string;
}> = [
  {
    lang: "hi-IN",
    label: "Hindi (Devanagari + danda punctuation)",
    input: "कल मीरा को कोटेशन भेजना है। आज बिजली का बिल चेक करना है।",
    minTasks: 2,
    expectedDue: "2026-12-27",
  },
  {
    lang: "mr-IN",
    label: "Marathi (Devanagari + उद्या)",
    input: "उद्या बँक स्टेटमेंट तपासायचे आहे. क्लायंटला कोटेशन पाठवायचे आहे.",
    minTasks: 2,
    expectedDue: "2026-12-27",
  },
  {
    lang: "ta-IN",
    label: "Tamil (நாளை)",
    input: "நாளை வாடிக்கையாளருக்கு கொட்டேஷன் அனுப்ப வேண்டும். பிராட்பேண்ட் பில் சரிபார்க்க வேண்டும்.",
    minTasks: 2,
    expectedDue: "2026-12-27",
  },
  {
    lang: "te-IN",
    label: "Telugu",
    input: "రేపు క్లయింట్‌కు కొటేషన్ పంపాలి. బ్రాడ్‌బ్యాండ్ బిల్లు చెక్ చేయాలి.",
    minTasks: 2,
  },
  {
    lang: "kn-IN",
    label: "Kannada",
    input: "ನಾಳೆ ಕ್ಲೈಂಟ್‌ಗೆ ಕೊಟೇಶನ್ ಕಳುಹಿಸಬೇಕು. ಬ್ರಾಡ್‌ಬ್ಯಾಂಡ್ ಬಿಲ್ ಪರಿಶೀಲಿಸಬೇಕು.",
    minTasks: 2,
  },
  {
    lang: "ml-IN",
    label: "Malayalam",
    input: "നാളെ ക്ലയന്റിന് ക്വട്ടേഷൻ അയക്കണം. ബ്രോഡ്‌ബാൻഡ് ബിൽ പരിശോധിക്കണം.",
    minTasks: 2,
  },
  {
    lang: "bn-IN",
    label: "Bengali (with dari punctuation)",
    input: "আগামীকাল ক্লায়েন্টকে কোটেশন পাঠাতে হবে। ব্রডব্যান্ড বিল চেক করতে হবে।",
    minTasks: 2,
  },
  {
    lang: "gu-IN",
    label: "Gujarati",
    input: "કાલે ક્લાયન્ટને ક્વોટેશન મોકલવાનું છે. બ્રોડબેન્ડ બિલ ચેક કરવાનું છે.",
    minTasks: 2,
  },
  {
    lang: "pa-IN",
    label: "Punjabi (Gurmukhi)",
    input: "ਕੱਲ੍ਹ ਕਲਾਇੰਟ ਨੂੰ ਕੋਟੇਸ਼ਨ ਭੇਜਣੀ ਹੈ। ਬ੍ਰਾਡਬੈਂਡ ਬਿੱਲ ਚੈੱਕ ਕਰਨਾ ਹੈ।",
    minTasks: 2,
  },
  {
    lang: "od-IN",
    label: "Odia",
    input: "ଆସନ୍ତାକାଲି କ୍ଲାଏଣ୍ଟଙ୍କୁ କୋଟେସନ୍ ପଠାଇବାକୁ ହେବ। ବ୍ରଡବ୍ୟାଣ୍ଡ ବିଲ୍ ଯାଞ୍ଚ କରିବାକୁ ହେବ।",
    minTasks: 2,
  },
  {
    lang: "en-IN",
    label: "English + Hinglish code-mix",
    input: "Kal client interview practice karna hai. Also review my Airtel broadband bill for ₹4,299.",
    minTasks: 2,
    expectedDue: "2026-12-27",
  },
];

for (const tc of MULTILINGUAL_CASES) {
  test(`2. ${tc.label} (${tc.lang}) splits cleanly with verbatim Unicode spans`, () => {
    const res = interpretCaptureDeterministic(tc.input, {
      timeZone: "Asia/Kolkata",
      referenceDateIso: REFERENCE_DATE_ISO,
    });
    assert.ok(
      res.proposals.length >= tc.minTasks,
      `Expected >= ${tc.minTasks} tasks for ${tc.lang}, got ${res.proposals.length}`
    );
    for (const p of res.proposals) {
      assert.ok(p.sourceSpan, `Missing sourceSpan in ${tc.lang}`);
      const slice = codePointSlice(tc.input, p.sourceSpan[0], p.sourceSpan[1]);
      assert.equal(slice, p.sourceExcerpt, `Verbatim code-point span mismatch in ${tc.lang}`);
    }
    if (tc.expectedDue) {
      assert.ok(
        res.proposals.some((p) => p.dueDate === tc.expectedDue),
        `Expected dueDate=${tc.expectedDue} in ${tc.lang}`
      );
    }
  });
}

test("3. Local Indic numeral parsing handles Devanagari digits accurately", () => {
  const candidates = extractClassifiedAmounts("मेरा कुल बिल ₹५२९९ है।");
  const amounts = candidates.map((c) => c.value);
  assert.ok(amounts.includes(5299), `Expected 5299 from Devanagari digits, got ${JSON.stringify(amounts)}`);
});

test("4. Negations & completed clauses are excluded; uncertain intent stays safe", () => {
  const res = interpretCaptureDeterministic(
    "I already paid the electricity bill yesterday. Do not call Ravi. Maybe update my portfolio sometime.",
    { timeZone: "Asia/Kolkata", referenceDateIso: REFERENCE_DATE_ISO }
  );
  assert.ok(!res.proposals.some((p) => /electricity/i.test(p.title)), "Already paid must be excluded");
  assert.ok(!res.proposals.some((p) => /ravi/i.test(p.title)), "Negated clause must be excluded");
  assert.equal(res.proposals.length, 1);
  assert.match(res.proposals[0]!.title, /portfolio/i);
});

test("5. Percentage discount recalculates dynamically when quantity is edited (10% off)", () => {
  const parsed = parseQuotePrompt("Quote Neha for 2 flyers at ₹500 each with 10% off");
  assert.equal(parsed.discountMode, "percent");
  assert.equal(parsed.discountValue, 10);

  const initialTotals = computeQuoteTotals({
    clientName: parsed.clientName || "Neha",
    currency: "INR",
    items: parsed.items || [],
    orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
    discountMode: parsed.discountMode,
    discountValue: parsed.discountValue,
    taxMode: "confirmed_zero",
  });
  assert.equal(initialTotals.subtotalPaise, 100_000);
  assert.equal(initialTotals.discountPaise, 10_000);
  assert.equal(initialTotals.grandTotalPaise, 90_000);

  // User edits quantity from 2 -> 5: 10% of ₹2,500 must dynamically recalculate to ₹250 off -> ₹2,250!
  const editedTotals = computeQuoteTotals({
    clientName: parsed.clientName || "Neha",
    currency: "INR",
    items: [{ ...(parsed.items![0]!), quantity: 5 }],
    orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
    discountMode: parsed.discountMode,
    discountValue: parsed.discountValue,
    taxMode: "confirmed_zero",
  });
  assert.equal(editedTotals.subtotalPaise, 250_000);
  assert.equal(editedTotals.discountPaise, 25_000);
  assert.equal(editedTotals.grandTotalPaise, 225_000);
});

test("6. Per-unit discount recalculates dynamically when quantity is edited (₹100 off each)", () => {
  const parsed = parseQuotePrompt("Quote Asha for 2 logos at ₹2,500 each with ₹100 off each");
  assert.equal(parsed.discountMode, "per_unit");
  assert.equal(parsed.discountValue, 10_000);

  const editedTotals = computeQuoteTotals({
    clientName: parsed.clientName || "Asha",
    currency: "INR",
    items: [{ ...(parsed.items![0]!), quantity: 4 }],
    orderDiscountPaise: parsed.orderDiscountPaise ?? 0,
    discountMode: parsed.discountMode,
    discountValue: parsed.discountValue,
    taxMode: "confirmed_zero",
  });
  // 4 × ₹2,500 = ₹10,000; 4 × ₹100 off = ₹400 off -> ₹9,600
  assert.equal(editedTotals.subtotalPaise, 1_000_000);
  assert.equal(editedTotals.discountPaise, 40_000);
  assert.equal(editedTotals.grandTotalPaise, 960_000);
});

console.log(`\nPhase 7 multilingual & quote suite complete: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
