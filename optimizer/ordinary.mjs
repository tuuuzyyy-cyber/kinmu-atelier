import {annualPlan,explicitConversion,SUPPORT} from './input.mjs';
import {validateRoster} from './validate.mjs';

// Only replace the coverage pass at its absolute optimum: no conversions
// and no penalty outside the one-day band. A miss is never infeasibility.
export function ordinaryCoverage(cfg,model,deadline){
 const {days,cells}=model;
 if(model.requests.length||model.overflows.length||cfg.extraRaw.some(explicitConversion)||
    Object.values(cfg.rosterLocks??{}).some(list=>list.length))return;
 const staff=cfg.staff.flatMap((s,p)=>s.kind==='応援要員'?[]:[p]);
 const lastOff=days.filter(t=>t.off).at(-1);
 const order=[...days].sort((a,b)=>Number(b.off)-Number(a.off));
 for(let attempt=0;attempt<4;attempt++){
  if(performance.now()>=deadline)return;
  const grid=cells.map(row=>row.map(items=>items.length===1?items[0].value:null));
  const load=grid.map(row=>row.filter(v=>cfg.duty.includes(v)).length);
  const holidays=grid.map(()=>0);
  const free=d=>staff.filter(p=>grid[p][d]===null);
  const slack=d=>free(d).length-days[d].required.length-days[d].support;
  let failed=false;
  for(const day of order){
   if(performance.now()>=deadline)return;
   const d=day.index;
   for(const entry of day.extra){
    if(!entry.name)continue;
    const p=cfg.staff.findIndex(s=>s.name===entry.name);
    if(p>=0&&grid[p][d]===null&&entry.dutyIndex!=null)grid[p][d]=cfg.duty[entry.dutyIndex];
   }
   const available=free(d);
   const required=day.required.filter(i=>!grid.some(row=>row[d]===cfg.duty[i]));
   const candidates=required.map(i=>({i,people:available.filter(p=>cfg.staff[p].ok[i])}));
   candidates.sort((a,b)=>a.people.length-b.people.length);
   const assigned=new Map();
   const rank=p=>(day.holiday?holidays[p]*100:0)+load[p]+((p+d+attempt*7)%grid.length)/grid.length;
   function match(task,seen){
    for(const p of task.people){
     if(seen.has(p))continue;
     seen.add(p);
     if(!assigned.has(p)||match(assigned.get(p),seen)){assigned.set(p,task);return true;}
    }
    return false;
   }
   for(const task of candidates){
    task.people.sort((a,b)=>rank(a)-rank(b));
    if(!match(task,new Set())){failed=true;break;}
   }
   if(failed)break;
   for(const [p,{i}] of assigned){grid[p][d]=cfg.duty[i];load[p]++;}
   if(!day.off){
    for(const p of free(d))grid[p][d]=SUPPORT;
    continue;
   }
   const label=day.holiday?'祝日休':day.weekday===0?'週休':'非番';
   let needed=day.support-grid.filter(row=>row[d]===SUPPORT).length;
   for(const p of free(d).sort((a,b)=>rank(a)-rank(b)))grid[p][d]=(needed-- > 0)?SUPPORT:label;
   for(const p of staff){
    if(!cfg.duty.includes(grid[p][d])&&grid[p][d]!==SUPPORT)continue;
    if(day.holiday){holidays[p]++;continue;}
    const week=days.slice(d-day.weekday,d-day.weekday+7).filter(t=>!t.off);
    if(week.some(t=>grid[p][t.index]===label))continue;
    const choices=week.map(t=>t.index).filter(j=>grid[p][j]===null);
    choices.sort((a,b)=>slack(b)-slack(a)||Math.abs(a-d)-Math.abs(b-d));
    if(!choices.length){failed=true;break;}
    grid[p][choices[0]]=label;
   }
   if(failed)break;
   if(day===lastOff){
    for(const p of staff){
     const {manual,limit}=annualPlan(cfg,p);
     const slots=days.filter(t=>!t.off&&grid[p][t.index]===null).map(t=>t.index);
     slots.sort((a,b)=>slack(b)-slack(a)||a-b);
     for(const j of slots.slice(0,limit-manual))grid[p][j]='年休';
    }
   }
  }
  if(failed)continue;
  const rests=staff.map(p=>grid[p].filter(v=>['週休','非番','祝日休'].includes(v)).length);
  if(Math.max(...rests)-Math.min(...rests)>1||validateRoster(cfg,grid).length)continue;
  const choices=cells.flatMap((row,p)=>row.map((items,d)=>items.find(x=>x.value===grid[p][d])?.name));
  if(choices.every(Boolean))return {choices,values:grid,cost:0,uses:{},records:[],issues:[]};
 }
}
