import {allowsPeriodRest,restKinds,restTargetsFor} from './rest-targets.mjs';
import {SEASONAL_LEAVE,dutiesForDay, dutyFlagsForDay, FLEX_REST, supportTargetFor} from '../roster-rules.mjs';

export const REST = ['非番', '週休', '祝日休', '年休', '特別休', ...SEASONAL_LEAVE];
export const OTHER_WORK = ['研修', '出張'];
export const SUPPORT = '補助';
export const weekdayOf = date => new Date(date * 86400000).getUTCDay();
export const annualTarget = (cfg, person) => person.kind==='応援要員'?0:person.leave >= 0 ? person.leave : cfg.nLeave;

export const isAnnualLeave = value => value === '年休' || value === '計年';

// Explicit dates count first. The solver determines the minimum extra leave for flexible requests.
export function annualPlan(cfg,p,values=[]) {
 const person=cfg.staff[p];
 const target=annualTarget(cfg,person);
 const days=cfg.endNum-cfg.startNum+1;
 const manual=(cfg.hope[p]??[]).slice(0,days).filter(isAnnualLeave).length;
 const flexible=values.filter((v,d)=>isAnnualLeave(v)&&cfg.hope[p]?.[d]===FLEX_REST).length;
 return {target,manual,limit:Math.max(target,manual+flexible)};
}

// 平日に非番・週休を指定する場合の、従来方式と同じ担当可否の条件。
export function canRequestSubstituteRest(cfg,person) {
 const offDayFlags = [[6,false],[0,false],[0,true]].map(([weekday,holiday]) => dutyFlagsForDay(cfg,weekday,holiday));
 return person.ok.some((allowed,duty) => allowed && offDayFlags.some(flags => flags[duty]));
}

export function isAutomaticCoverage(row) {
 return row.kind==='自動（廃休・買上あり）' && Number.isInteger(row.count) && row.count>0;
}

export function explicitConversion(row) {
 return ['買上','廃休'].includes(row.kind) && Number.isInteger(row.count) && row.count>0;
}
export function supportsOptimization(cfg) {
 const days = cfg.endNum - cfg.startNum + 1;
 if (weekdayOf(cfg.startNum) !== 0 || days < 14 || days > 28) return false;
 for(const [date,cells] of Object.entries(cfg.rosterLocks??{})){
  if(+date<cfg.startNum||+date>cfg.endNum)continue;
  if(cells.some(c=>!(c.value===''&&cfg.staff.some(s=>s.name===c.name&&s.kind==='応援要員'))&&
   ![...cfg.duty,SUPPORT,...REST,'計年',...OTHER_WORK].includes(c.value)))return false;

 }
 if(cfg.extraRaw.some(row=>row.num>=cfg.startNum&&row.num<=cfg.endNum&&
  (!Number.isInteger(row.count)||row.count<1||row.count>cfg.staff.length||
   !['','指定なし','買上','廃休','自動（廃休・買上あり）'].includes((row.kind??'').trim()))))return false;
 for (const row of cfg.hope) for (let d = 0; d < days; d++) {
  const date = cfg.startNum + d, value = row[d];
  const weekday = weekdayOf(date), holiday = cfg.hol.includes(date);

  if ((value === '非番' || value === '週休') && (weekday===0 && value==='非番' || !holiday && (weekday===6 && value!=='非番' || weekday===0 && value!=='週休'))) return false;


 }
 return true;
}

export function isSupportEntry(row){
 if(Number.isInteger(row.supportSlot))return true;
 if(row.autoDuty || row.dutyIndex!=null || row.fromStaffCell || row.restSourceNum!=null)return false;
 // Older date-dialog entries omitted supportSlot when an employee was selected.
 return !row.name || (row.mode==='extra' && !explicitConversion(row));
}

export function entryFits(cfg,entry,p,value){
 if(entry.name && entry.name!==cfg.staff[p].name)return false;
 if(isSupportEntry(entry))return value===SUPPORT;
 return entry.dutyIndex==null?cfg.duty.includes(value):value===cfg.duty[entry.dutyIndex];
}

export function readDays(cfg) {
 return Array.from({length:cfg.endNum - cfg.startNum + 1}, (_, index) => {
  const date = cfg.startNum + index, weekday = weekdayOf(date), holiday = cfg.hol.includes(date);
  const extra=(cfg.extraRaw??[]).filter(row=>row.num===date && (row.mode!=='vacancy'||isAutomaticCoverage(row)||explicitConversion(row)));
  const count=rows=>rows.reduce((sum,row)=>sum+row.count,0);
  const supportRow=isSupportEntry;
  const supportSlots=count(extra.filter(supportRow));
  return {index,date,weekday,holiday,extra,supportSlots,autoSlots:count(extra.filter(row=>!supportRow(row))),off:holiday || weekday === 0 || weekday === 6,
   required:[...new Set([...dutiesForDay(cfg,date).required,...extra.filter(r=>Number.isInteger(r.dutyIndex)&&!dutiesForDay(cfg,date).cancelled.includes(r.dutyIndex)).map(r=>r.dutyIndex)])], support:Math.max(supportTargetFor(cfg,date),supportSlots)};
 });
}


// Upper bound on weekday substitute rests, computed per week before searching.
export function weeklyRestShortage(cfg,days) {
 for(let start=0;start<days.length;start+=7){
  const week=days.slice(start,start+7);
  const weekdays=week.filter(day=>!day.off);
  const weekends=[week[0],week[6]].filter(day=>day&&!day.holiday);
  if (week.some(day=>cfg.hope.some(row=>row[day.index]===SUPPORT))) continue;
  if(week.some(day=>day.holiday&&cfg.hope.some(row=>['週休','非番'].includes(row[day.index]))))continue;
  const helpers=cfg.staff.flatMap((s,i)=>s.kind==='応援要員'?[i]:[]);
  const assigned=day=>helpers.filter(i=>cfg.duty.includes(cfg.hope[i]?.[day.index])).length;
  const required=weekends.reduce((sum,day)=>sum+day.required.length+day.support-assigned(day),0);
  let capacity=weekdays.reduce((sum,day)=>sum+cfg.staff.length-helpers.length+assigned(day)-day.required.length-day.support,0);
  for(let p=0;p<cfg.staff.length;p++){
   const requested=weekdays.map(day=>cfg.hope[p]?.[day.index]);
   capacity-=requested.filter(v=>v && (REST.includes(v)||v===FLEX_REST||OTHER_WORK.includes(v))).length;
   const possible=weekends.filter(day=>{
    const value=cfg.hope[p]?.[day.index];
    return !value || value===SUPPORT || cfg.duty.includes(value);
   }).length;
   capacity+=Math.min(possible,requested.filter(v=>[FLEX_REST,'非番','週休'].includes(v)).length);
  }
  for(const person of cfg.staff) {
   if(person.kind==='応援要員')continue;
   const targets=restTargetsFor(cfg,person.kind);
   capacity+=restKinds.filter(kind=>allowsPeriodRest(targets,kind)).length;
  }
  capacity+=week.reduce((sum,day)=>sum+day.autoSlots+day.supportSlots,0);
  if(required>capacity)return '第'+(start/7+1)+'週：同じ週に必要な振替休'+required+'人日に対し、確保できるのは最大'+Math.max(0,capacity)+'人日です（'+(required-Math.max(0,capacity))+'人日不足）。';
 }
 return '';
}
