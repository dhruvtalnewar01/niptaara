import type { TaskRecord } from "@/types/task";

export function unfinished(task: TaskRecord) {
  return task.generalData?.steps.find(step => !step.done && step.text.trim());
}

export function nextStep(task: TaskRecord, minutes: number) {
  const short = minutes === 2;
  if (task.skill === "study_start") return short ? "Write the first sentence in your own words" :
    task.studyData?.firstTinyAction || "Draft one section of your outline";
  if (task.skill === "rehearsal") return short ? "Say your opening line out loud" : "Practise a reply and review the feedback";
  if (task.skill === "bill_dispute") return short ? "Find the original statement and the amount you want to check" : "Compare the statement with your notes";
  if (task.skill === "quote") return short ? "Check the quantity and unit price" : "Review the line items, discounts and tax";
  const step = unfinished(task);
  if (!step) return "Check the result and decide whether this is finished";
  return step.text;
}

export function chooseSteps(tasks: TaskRecord[], today: string, minutes: number) {
  const candidates = tasks.filter(t => t.spaceKind === "personal" && !t.assignmentId && !t.archived && !t.isLegacyImported &&
    !["waiting","performed","completed","cancelled"].includes(t.state) &&
    (!t.snoozedUntilDate || t.snoozedUntilDate <= today));
  const scored = candidates.map(task => {
    const urgent = !!task.dueDate && task.dueDate <= today;
    const progress = task.generalData?.steps.some(s => s.done) && unfinished(task);
    const quick = minutes === 2 && task.skill === "checklist";
    const deep = minutes === 15 && ["study_start","quote","rehearsal","bill_dispute"].includes(task.skill);
    const reason = urgent ? (task.dueDate === today ? "Due today" : "Past due") : task.pinned ? "Pinned" :
      progress ? "Pick up where you left off" : quick ? "A short checklist" : deep ? "Time for a longer task" :
      task.dueDate ? "Coming up" : "No deadline";
    return {task, reason, action:nextStep(task,minutes),
      rank: Number(urgent)*32 + Number(!!task.pinned)*16 + Number(!!progress)*8 + Number(quick || deep)*4 + Number(!!task.dueDate)};
  });
  return scored.sort((a,b) => b.rank-a.rank ||
    (a.task.dueDate || "9999").localeCompare(b.task.dueDate || "9999") ||
    b.task.updatedAtIso.localeCompare(a.task.updatedAtIso) || a.task.id.localeCompare(b.task.id));
}
