import type { GeneralSkillData } from "@/types/task";

type Guide = [RegExp, string, string, string, string];
const guides: Guide[] = [
  [/\b(parcel|package|courier)\b/i,
   "Getting there on time", "Check the collection point and closing time",
   "Find the pickup reference and check what to bring", "Collect the item and keep the receipt"],
  [/\b(lesson plan|teach|tutor|workshop)\b/i,
   "Making the lesson useful", "Write one thing people should be able to do afterwards",
   "Choose a short demonstration", "Prepare one question to check understanding"],
  [/\b(inventory|stock count|supplier|warehouse)\b/i,
   "Keeping records current", "Choose one shelf or product line to check",
   "Compare the count with your records", "Note differences for review before placing an order"],
  [/\b(prototype|debug|release notes|software|website|code review)\b/i,
   "Finding a small change to make", "Write down what someone should be able to do",
   "Try the shortest path and note where it breaks", "Test one change and record the result"],
  [/\b(harvest|seedlings|irrigation|farm|crops?)\b/i,
   "Organising field work", "Pick the first plot to inspect",
   "List what needs attention and the supplies available", "Agree on a time and who will do each job"],
  [/\b(portfolio|audition|photography|shoot a video)\b/i,
   "Choosing what to show", "Choose one piece of work that fits the brief",
   "Write a short note explaining your contribution", "Check the submission format and permissions"],

  [/\b(passport|licen[cs]e|renewal|renew|visa|aadhaar|pan card|certificate|permit|scholarship)\b|पासपोर्ट|பாஸ்போர்ட்/i,
   "Finding the right requirements", "Open the issuing organisation’s official checklist and note the deadline",
   "Compare the list with what you have. Write down just the missing items",
   "Complete the first available step and keep the reference number privately"],
  [/\b(pack|packing|suitcase|trip|travel|flight|train|hotel|bus tickets?)\b|यात्रा|பயணம்/i,
   "Remembering the essentials", "Check the departure date, destination and booking details",
   "Set aside your ID, tickets, charger and personal essentials", "Check the route and choose a leave-by time"],
  [/\b(grocer(?:y|ies)|shopping list|supermarket|vegetables|sabzi|kirana)\b|किराना|सब्जी|மளிகை/i,
   "Avoiding a second shopping trip", "Check what is already in the kitchen",
   "List what is missing and how much you need", "Pick up the essentials and check the list before leaving"],
  [/\b(clean|declutter|tidy|laundry|organise|organize|sort out|clear out)\b|सफाई|சுத்தம்/i,
   "The whole job feels too big", "Choose one surface or one small pile",
   "Put away five things that already have a home", "Set aside anything undecided and finish this one area"],
  [/\b(plumber|electrician|repair|fix|leak|maintenance|service my)\b|मरम्मत|பழுது/i,
   "Arranging a repair", "Note what stopped working and when",
   "Ask a service provider for availability and a written estimate", "Confirm the visit window and save the contact"],
  [/\b(walk|run|jog|gym|exercise|workout|yoga|fitness|cycling)\b|व्यायाम|टहलना|நடைப்பயிற்சி/i,
   "Making room for a routine", "Pick a time and place that fit today",
   "Set out what you need and start at a comfortable pace", "Record what you did and choose your next session"],
  [/\b(cook|meal|dinner|lunch|breakfast|recipe|meal prep)\b|खाना बनाना|சமையல்/i,
   "Deciding what to make", "Choose one dish based on what you already have",
   "Check ingredients, quantities and any dietary needs", "Set out the ingredients and start the first preparation step"],
  [/\b(call|phone|ring|text|message|wish|catch up|baat karni)\b|फोन|बात करनी|அழைக்க/i,
   "Finding a good opening", "Write the one thing you want to share or ask",
   "Check whether it is a good time and start the conversation", "Note any promise you made and when to check back"],
  [/\b(write|email|reply|draft|report|blog|newsletter|article|post|record a video|script|design)\b|लिखना|எழுத/i,
   "Getting past the blank page", "Name the reader and the one thing they should take away",
   "Write a rough opening and one concrete example", "Read it aloud, check names and dates, then decide where to share it"],
  [/\b(event|volunteer|fundraiser|party|birthday|wedding|community|donation|school fair)\b|समारोह|விழா/i,
   "Coordinating people", "Write down the date, location and who needs to be there",
   "Ask one person to confirm a specific responsibility", "Review outstanding replies and set a check-in"],
  [/\b(sav(?:e money|ings)|expenses|budget|spending)\b|बजट|செலவு/i,
   "Seeing where the money went", "Pick one week to review",
   "Group your actual expenses by purpose using private notes", "Choose one change and set a date to review it"],
  [/\b(learn|practi[cs]e|guitar|piano|coding|drawing|language)\b|सीखना|கற்ற/i,
   "Choosing a manageable practice session", "Choose one small skill you can try today",
   "Attempt it once and note exactly where you get stuck", "Repeat that part and keep an example to compare next time"],
  [/\b(plant|water|garden|pet|feed|dog|cat)\b/i,
   "Keeping track of routine care", "Check when this was last done",
   "Gather the supplies and follow the usual care instructions", "Record completion so nobody repeats the task by mistake"],
  [/\b(buy|pick up|collect|drop off|return|deliver|bring|send|courier|parcel|gifts?)\b|खरीद|ले आना|வாங்க/i,
   "Remembering what to bring", "Check the item, quantity and destination",
   "Confirm opening hours and gather anything you need to bring", "Complete the errand and keep any receipt or confirmation"],
  [/\b(pay|payment|rent|fees|recharge)\b|भुगतान|கட்டணம்/i,
   "Checking the details before paying", "Check the amount and due date against the original request",
   "Verify the recipient in your usual payment app", "After paying yourself, save the confirmation privately"]
];

export function everydayPlan(prompt: string, suggestions?: unknown): GeneralSkillData {
  const text = prompt.trim();
  const entry = guides.find(([pattern]) => pattern.test(text));
  const items = text.match(/^(?:buy|pick up|bring|get|shopping list:?)\s+(.+)$/i)?.[1]
    ?.split(/\s*(?:,|\band\b|&)\s*/i).map(item => item.trim()).filter(Boolean);
  let steps = entry ? entry.slice(2).map(String) : [
    "Write one sentence describing the result you need",
    "Choose the smallest part you can do now and spend five minutes on it",
    "Write down what changed and what still needs attention"
  ];
  if (items && items.length > 1 && items.length <= 10 && !items.some(i => /^(?:send|call|meet|book|pay|visit|pick up|buy|prepare)\b/i.test(i))) {
    steps = items.map(item => "Get " + item);
  }
  // Refinement can suggest reversible first steps, never transactions or completion.
  if (!entry && !(items && items.length > 1) && Array.isArray(suggestions) &&
      suggestions.length >= 2 && suggestions.length <= 4 &&
      suggestions.every(step => typeof step === "string" && step.trim().length >= 6 &&
        step.length <= 140 && !/[\r\n<>@₹$]|\d|https?:|www\.|\b(password|otp|pay|transfer|prescribe|sent|submitted|booked|paid)\b/iu.test(step)) &&
      new Set(suggestions.map(s => s.trim().toLowerCase())).size === suggestions.length) {
    steps = suggestions.map(s => s.trim());
  }
  return {
    subKind: "general", desiredOutcome: text || "Finish one small step",
    mainObstacle: entry?.[1] || "Choosing where to start", backgroundNotes: "",
    steps: steps.map((step,i) => ({id:"step-" + (i+1), text:step, done:false}))
  };
}
