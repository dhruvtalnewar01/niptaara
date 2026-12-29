"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Pause, Play } from "lucide-react";
import { useNiptaaraV2 } from "./V2WorkspaceProvider";
import { chooseSteps, unfinished } from "@/lib/tasks/next-step";
import { getLocalDateIsoInZone } from "@/lib/tasks/splitter";

export function OneThing() {
  const {tasks, activeSpace, user, runTaskSkill, refreshAll} = useNiptaaraV2();
  const [minutes,setMinutes] = useState(5);
  const [choice,setChoice] = useState("");
  const [clock,setClock] = useState<{id:string;left:number;end:number|null}|null>(null);
  const [now,setNow] = useState(Date.now);
  const [saving,setSaving] = useState(false);
  const [notice,setNotice] = useState("");
  const [undo,setUndo] = useState<{taskId:string; revision:number; stepId:string} | null>(null);
  const lock = useRef(false);
  const day = getLocalDateIsoInZone(user?.timeZone || "Asia/Kolkata");
  const personal = tasks.filter(t => t.spaceId === activeSpace.id && t.spaceKind === "personal" &&
    (!user || t.creatorId === user.id));
  const list = chooseSteps(personal,day,minutes);
  const index = Math.max(0,list.findIndex(x=>x.task.id === choice));
  const item = list[index];
  const current = item?.task.id;
  const timer = clock?.id === current ? clock : null;
  const seconds = timer?.end ? Math.max(0,Math.ceil((timer.end-now)/1000)) : timer?.left ?? minutes*60;
  const running = !!timer?.end && seconds>0;
  useEffect(()=>{
    if(!running)return;
    const id=window.setInterval(()=>setNow(Date.now()),500);
    return ()=>clearInterval(id);
  },[running]);
  if (!item || activeSpace.kind !== "personal") return null;
  const {task,reason,action}=item;
  const plan=task.generalData;
  const step=unfinished(task);
  const count=plan?.steps.filter(x=>x.done).length ?? 0;
  const canCheck=!!step && !!plan && ["general","checklist"].includes(task.skill) && !task.assignmentId;
  const previous = undo?.taskId === task.id && undo.revision === task.revision
    ? plan?.steps.find(s => s.id === undo.stepId && s.done) : undefined;
  function reset(id:string) {
    setChoice(id);setClock(null);setNotice("");setUndo(null);
  }
  async function check(reverse=false) {
    const target = reverse ? previous : step;
    if(!target || !plan || lock.current || (!reverse && !canCheck))return;
    lock.current=true;setSaving(true);setNotice("");setChoice(task.id);
    try {
      const result=await runTaskSkill(task.id,{expectedRevision:task.revision,
        generalData:{...plan,steps:plan.steps.map(s=>s.id===target.id?{...s,done:!reverse}:s)}});
      if(!result.ok){
        if(result.status===409)await refreshAll();
        setNotice(result.status===409?"The plan changed. Review the latest step.":"Couldn’t save this step. Try again.");
      } else {
        setClock(null);
        setUndo(reverse ? null : {taskId:task.id,revision:result.task.revision,stepId:target.id});
        setNotice(reverse ? "Step reopened." : count+1===plan.steps.length?"All steps checked. Open the task to confirm the result.":"Saved. Your next step is ready.");
      }
    } catch {setNotice("Couldn’t confirm the save. Check your connection and reopen the task.")}
    finally {lock.current=false;setSaving(false);}
  }
  return <section aria-label="One thing now" className="v2-panel space-y-4 p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">One thing now</h2>
      <div role="group" aria-label="Time available" className="flex gap-1">
        {[2,5,15].map(m=><button key={m} type="button" disabled={saving || running} aria-pressed={minutes===m}
          className={"min-h-[40px] rounded-lg px-3 text-sm font-medium "+(m===minutes?"bg-[#EAF1FF] text-[#1749C6]":"text-[#475569]")}
          onClick={()=>{setMinutes(m);reset("")}}>{m} min</button>)}
      </div>
    </div>
    <div className="space-y-2 break-words border-l-2 border-[#1749C6] pl-4">
      <p className="text-sm text-[#475569]">{reason} · {task.title}</p>
      <p className="text-xl font-semibold leading-snug">{action}</p>
      {plan && plan.steps.length>0 && <div className="flex items-center gap-3">
        <progress aria-label="Steps finished" value={count} max={plan.steps.length} className="h-2 w-32 accent-[#047857]"/>
        <span className="text-sm text-[#475569]">{count} of {plan.steps.length} steps</span>
      </div>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="v2-btn-primary" disabled={saving} onClick={()=>{
        const t=Date.now();setNow(t);setChoice(task.id);
        const left=running && timer?.end ? Math.max(0,Math.ceil((timer.end-t)/1000)) : seconds || minutes*60;
        setClock({id:task.id,left,end:running?null:t+left*1000});
      }}>{running?<Pause size={16}/>:<Play size={16}/>}
        {running?"Pause":seconds===0?"Restart":timer?"Resume":"Start"} <span className="tabular-nums">{String(Math.floor(seconds/60)).padStart(2,"0")}:{String(seconds%60).padStart(2,"0")}</span>
      </button>
      {canCheck && <button type="button" disabled={saving} className="v2-btn-secondary" onClick={()=>check()}><Check size={16}/>{saving?"Saving...":"I did this step"}</button>}
      {previous && <button type="button" disabled={saving} className="v2-btn-secondary" onClick={()=>check(true)}>Undo step</button>}
      <Link className="v2-btn-secondary" href={"/tasks/"+task.id}>Open task <ArrowRight size={15}/></Link>
      {list.length>1 && <button type="button" disabled={saving || running} className="v2-btn-secondary" onClick={()=>reset(list[(index+1)%list.length].task.id)}>Try another</button>}
    </div>
    <p className="text-sm text-[#475569]" role="status">{notice || (seconds===0?"Time’s up. What did you get done?":timer?"Timer stays on Today. Opening a task ends this session.":"Choose a time to focus. Stop whenever you like.")}</p>
  </section>;
}
