import {specialPlan} from './special.mjs';
import {SUPPORT, OTHER_WORK, isAnnualLeave, readDays} from './input.mjs';
import {allowsPeriodRest, restKinds, restTargetsFor} from './rest-targets.mjs';
import {SEASONAL_LEAVE} from '../roster-rules.mjs';

// Each weekend duty consumes a weekday rest unless converted. Count holidays
// separately and deliberately overestimate supply when a transfer is uncertain.
export function weeklyCapacity(cfg){
 const days=readDays(cfg);
 cfg=specialPlan(cfg,days).base;
 const weeks=[];
 for(let start=0;start<days.length;start+=7){
  const week=days.slice(start,start+7);
  const required=week.reduce((sum,day)=>{
   const support=cfg.staff.filter((person,p)=>fixed(person,p,day)===SUPPORT).length;
   return sum+day.required.length+Math.max(day.support,support);
  },0);
  function fixed(person,p,day){
   return cfg.rosterLocks?.[day.date]?.find(cell=>cell.name===person.name)?.value||cfg.hope[p]?.[day.index];
  }
  let capacity=0;
  for(const [p,person] of cfg.staff.entries()){
   if(person.kind==='応援要員'){capacity+=week.filter(day=>cfg.duty.includes(fixed(person,p,day))).length;continue}
   const limits=restTargetsFor(cfg,person.kind);
   let available=0,maximum=0,otherWork=0;
   for(const day of week){
    const value=fixed(person,p,day);
    if(OTHER_WORK.includes(value))otherWork++;
    const usable=value?value===SUPPORT||cfg.duty.includes(value):
     !day.off||day.support>0||day.required.some(i=>person.ok[i]);
    if(usable)available++;
    if(day.holiday){
     // A fixed rest on a holiday can also absorb a weekend transfer.
     if(usable||['週休','非番'].includes(value))maximum++;
    }else if(!day.off){
     if(!isAnnualLeave(value)&&!OTHER_WORK.includes(value)&&!SEASONAL_LEAVE.includes(value)&&value!=='特別休')maximum++;
    }else if(usable&&allowsPeriodRest(limits,day.weekday===0?'廃休':'買上'))maximum++;
   }
   capacity+=Math.max(0,Math.min(available,maximum,6-otherWork));
  }
  weeks.push({week:start/7+1,required,capacity,shortage:Math.max(0,required-capacity)});
 }
 return weeks;
}

// Broad relaxations are evidence only. They must never become applicable repairs.
export function* conditionTrials(cfg){
 const limited=restKinds.filter(kind=>cfg.staff.some(person=>restTargetsFor(cfg,person.kind)[kind]!=null));
 const combinations=limited.map(kind=>[kind]);
 if(limited.length===2)combinations.push(limited);
 for(const kinds of combinations){
  const next=structuredClone(cfg);
  for(const limits of [next.restTargets,...Object.values(next.restTargetsByStaffKind??{})]){
   if(limits)for(const kind of kinds)delete limits[kind];
  }
  const label=kinds.length===2?'廃休・買上の上限を両方おまかせにする':kinds[0]+'の上限をおまかせにする';
  yield {label,next};
 }
 if(Object.values(cfg.rosterLocks??{}).some(row=>row.length)){
  yield {label:'日・週の固定を外す',next:{...cfg,rosterLocks:undefined}};
 }
 if(cfg.staff.some(person=>person.kind!=='応援要員'&&person.leaveFixed)){
  yield {label:'年休の回数固定を外す',next:{...cfg,staff:cfg.staff.map(person=>({...person,leaveFixed:false}))}};
 }
 if(cfg.hope.some(row=>row.some(Boolean))){
  yield {label:'希望休・指定勤を外す',next:{...cfg,hope:cfg.hope.map(row=>row.map(()=>''))}};
 }
}
