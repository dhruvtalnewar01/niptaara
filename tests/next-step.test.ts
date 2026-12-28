import {generalSchema} from "../src/lib/tasks/general-schema";
import assert from "node:assert/strict";
import test from "node:test";
import { everydayPlan } from "../src/lib/tasks/everyday";
import { chooseSteps } from "../src/lib/tasks/next-step";
import type {TaskRecord} from "../src/types/task";

const day = "2026-12-29";
const task = (id:string, extra:object={}) => ({id, spaceKind:"personal", updatedAtIso:day, skill:"checklist", generalData:everydayPlan("Collect my parcel"), ...extra} as TaskRecord);
test("dates, pins and available time are deterministic",()=>{
 const list=[task("a"),task("b",{skill:"study_start"})];
 assert.equal(chooseSteps(list,day,2)[0].task.id,"a");
 assert.equal(chooseSteps(list,day,15)[0].task.id,"b");
 assert.equal(chooseSteps([...list,task("p",{pinned:true}),task("d",{dueDate:day})],day,15)[0].task.id,"d");
 assert.equal(chooseSteps([...list,task("p",{pinned:true})],day,15)[0].task.id,"p");
});
test("closed and hidden tasks do not interrupt a session",()=>{
 for(const flags of [{spaceKind:"work"},{assignmentId:"assigned"},{archived:true},{isLegacyImported:true},{snoozedUntilDate:"2027-01-01"},...["completed","performed","waiting","cancelled"].map(state=>({state}))])
 assert.equal(chooseSteps([task("a",flags)],day,5).length,0);
});
test("resume exactly where the person stopped",()=>{
 const t=task("a");
 t.generalData!.steps[0].done=true;
 assert.match(chooseSteps([t],day,5)[0].action,/pickup reference/);
 t.generalData!.steps.forEach(s=>s.done=true);
 assert.match(chooseSteps([t],day,5)[0].action,/Check the result/);
});
for(const [text,match] of Object.entries({workshop:"afterwards",inventory:"shelf",software:"someone",farm:"plot",portfolio:"piece",parcel:"closing"})){
 test("action for "+text,()=>assert.ok(everydayPlan(text).steps[0].text.includes(match)));
}

test("checklists cannot mark multiple steps through a duplicate id",()=>{
 const data=everydayPlan("collect a parcel");
 assert.ok(generalSchema.safeParse(data).success);
 assert.equal(generalSchema.safeParse({...data,steps:null}).success,false);
 assert.equal(generalSchema.safeParse({...data,steps:[data.steps[0],data.steps[0]]}).success,false);
});
