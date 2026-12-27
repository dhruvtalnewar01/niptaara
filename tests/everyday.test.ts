import assert from "node:assert/strict";
import test from "node:test";
import { interpretCaptureDeterministic } from "../src/lib/tasks/splitter";
import { parseQuotePrompt } from "../src/lib/tasks/quote-engine";
import { everydayPlan } from "../src/lib/tasks/everyday";
import { reminderDefaults, reminderInstant } from "../src/lib/tasks/reminder-time";
import { buildInitialGeneralData } from "../src/lib/tasks/guided-skills";

const split = (input:string) => interpretCaptureDeterministic(input, {referenceDateIso:"2026-12-28"}).proposals;
test("one corrected order with a separate deadline and no invented rate", () => {
  const [q, extra] = split("Quote Mira for three posters. Four, actually. By Friday.");
  assert.equal(extra, undefined);
  assert.equal(q.dueDate,"2027-01-01");
  assert.equal(parseQuotePrompt(q.sourceExcerpt).items?.[0].quantity,4);
  assert.ok(q.missingFields.includes("rates"));
});
test("answers and available time do not turn into extra tasks", () => {
  const call=split("I am late delivering 4 posters. Help me open the call with my client. Mira.");
  assert.deepEqual(call.map(p=>p.skill),["rehearsal"]);
  assert.match(call[0].sourceExcerpt,/Mira/);
  const jobs=split("I keep putting off applying for jobs. I have ten minutes.");
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].structuredHint?.subKind,"job_application");
  assert.equal(split("Buy fruit. Call Mum.").length,2);
});
test("home, family, travel and movement keep their own deadlines",()=>{
  const items=split("Call Mum tomorrow. Buy milk, rice and eggs. Pack for my trip. Go for a walk tonight.");
  assert.deepEqual(items.map(p=>p.dueDate),["2026-12-29",null,null,"2026-12-28"]);
  assert.deepEqual(everydayPlan(items[1].sourceExcerpt).steps.map(s=>s.text),["Get milk","Get rice","Get eggs"]);
  assert.equal(split("Book a plumber. Renew my passport. Write a newsletter. Practice guitar for ten minutes.").length,4);
  assert.equal(split("Practice guitar")[0].skill,"checklist");
});
test("same study workflow in Hindi and Tamil",()=>{
  for (const text of ["मुझे कल प्रेज़ेंटेशन देनी है।","நாளை விளக்கக்காட்சி கொடுக்க வேண்டும்."]) {
    const [p] = split(text);
    assert.equal(p.dueDate,"2026-12-29");
    assert.equal(p.skill,"study_start");
  }
});
test("distinct practical first steps, with no false job applications",()=>{
  const examples=["Call Mum","Clean my room","Renew my passport","Prepare lunch","Learn piano",
    "Book a plumber","Plan a trip","Go for a walk","Plan an event","Write a report",
    "Review expenses","Water plants","Collect a parcel","Pay rent","Buy groceries"];
  const steps=examples.map(text=>everydayPlan(text).steps[0].text);
  assert.equal(new Set(steps).size,examples.length);
  assert.equal(buildInitialGeneralData("Apply for a visa","job_application").subKind,"general");
});
test("custom preparation steps are bounded and optional",()=>{
  const suggestions=["Find the right fabric","Sketch a sample pattern"];
  assert.deepEqual(everydayPlan("Sew a cushion",suggestions).steps.map(s=>s.text),suggestions);
  assert.notEqual(everydayPlan("Sew a cushion",["Visit https://example.com","Submit payment"]).steps[0].text,"Visit https://example.com");
});
test("a spoken weekly reminder is prefilled for confirmation",()=>{
  assert.deepEqual(reminderDefaults("Remind me to call Mum every Sunday at 5 pm","2026-12-28"),
    {time:"17:00",date:"2027-01-03",weekly:true});
  assert.equal(reminderDefaults("Buy groceries at 12 am","2026-12-28").time,"00:00");
});
test("local clock conversion checks midnight, leap years and missing times",()=>{
  assert.equal(reminderInstant("2027-01-01","00:05","Asia/Kolkata"),"2026-12-31T18:35:00.000Z");
  assert.equal(reminderInstant("2028-02-29","17:30","Asia/Kolkata"),"2028-02-29T12:00:00.000Z");
  assert.throws(()=>reminderInstant("2027-02-29","12:00","Asia/Kolkata"));
  assert.throws(()=>reminderInstant("2027-03-14","02:30","America/New_York"));
});
