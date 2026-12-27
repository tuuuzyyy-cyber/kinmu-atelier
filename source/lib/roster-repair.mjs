import {dutiesForDay, SEASONAL_LEAVE,FLEX_REST, flexibleRestDisplay, supportTargetFor} from '../public/roster-rules.mjs';
import {canRequestSubstituteRest, supportsOptimization, weeklyRestShortage, readDays} from '../public/optimizer/input.mjs';

/** @typedef {{day:number,person:number}} RepairTarget */
/** @typedef {{day:number, message:string, targets:RepairTarget[]}} RepairFinding */

const REST = [FLEX_REST,...SEASONAL_LEAVE,'特別休','年休','計年','非番','週休','祝日休'];
const UNAVAILABLE = [...REST,'研修','出張'];
const WEEKDAY='日月火水木金土';
const weekdayOf=day=>new Date(day*86400000).getUTCDay();

export function repairDateLabel(day) {
 const date=new Date(day*86400000);
 return (date.getUTCMonth()+1)+'/'+date.getUTCDate()+'（'+WEEKDAY[date.getUTCDay()]+'）';
}

// Return a maximum number of distinct staff for the required duties, plus one example of the unmatched duties.
export function matchDuties(duties,nStaff,canFill) {
 const owners=Array(nStaff).fill(-1);
 function place(duty,visited) {
  for(let p=0;p<nStaff;p++){
   if(visited.has(p)||!canFill(p,duty))continue;
   visited.add(p);
   if(owners[p]===-1||place(owners[p],visited)){owners[p]=duty;return true;}
  }
  return false;
 }
 const missing=duties.filter(duty=>!place(duty,new Set()));
 // Alternating paths connect an unfilled duty to the other duties competing for the same staff.
 const related=new Set(missing);
 for(const duty of related)for(let p=0;p<nStaff;p++){
  if(owners[p]!==-1&&canFill(p,duty))related.add(owners[p]);
 }
 return {filled:duties.length-missing.length,missing,related,owners};
}

/** @returns {RepairFinding[]} */
export function diagnoseRepairableInputs(cfg) {
 const results=[];
 const n=cfg.staff.length;
 const people=cfg.staff.map((_,p)=>p);
 const canEdit=(day,p)=>day>=cfg.startNum&&day<=cfg.endNum&&!cfg.rosterLocks?.[day]?.length&&
  !!cfg.hope[p]?.[day-cfg.startNum];
 const targets=(day,staff)=>staff.filter(p=>canEdit(day,p)).map(person=>({day,person}));
 const request=(day,p)=>cfg.rosterLocks?.[day]?.find(lock=>lock.name===cfg.staff[p].name)?.value ??
  (cfg.hope[p]?.[day-cfg.startNum]??'').trim();
 function add(day,message,links=[]){results.push({day,message,targets:links});}
 if(cfg.endNum-cfg.startNum<0||cfg.endNum-cfg.startNum>27)return results;

 for(let day=cfg.startNum;day<=cfg.endNum;day++){
  const weekday=weekdayOf(day), holiday=cfg.hol.includes(day);
  const required=dutiesForDay(cfg,day).required;
  const requested=people.map(p=>request(day,p));
  const support=supportTargetFor(cfg,day);
  const locked=cfg.rosterLocks?.[day]?.length>0;
  const unavailable=people.filter(p=>UNAVAILABLE.includes(requested[p])||(cfg.staff[p].kind==='応援要員'&&!requested[p]));
  const extra=cfg.extraRaw.some(row=>row.num===day&&
   !(row.mode==='vacancy'&&(!row.kind?.trim()||row.kind.trim()==='指定なし')));
  let invalidFixed=false;
  for(let p=0;p<n;p++){
   const text=requested[p], duty=cfg.duty.indexOf(text);
   if(duty!==-1&&cfg.staff[p].kind!=='応援要員'&&!cfg.staff[p].ok[duty]){
    add(day,cfg.staff[p].name+'さんは「'+text+'」を担当できません。',targets(day,[p]));
    invalidFixed=true;
   }
   if(duty!==-1&&!extra&&!required.includes(duty)){
    add(day,'「'+text+'」はこの日の配置対象外です。'+cfg.staff[p].name+'さんの固定勤務を確認してください。',targets(day,[p]));
    invalidFixed=true;
   }
   if(text==='非番'&&weekday===0) add(day,cfg.staff[p].name+'さんの日曜の非番を確認してください。',targets(day,[p]));
   if((text==='年休'||text==='計年')&&(weekday===0||weekday===6||holiday)) {
    add(day,cfg.staff[p].name+'さんの年休・計年は土日祝に指定できません。',targets(day,[p]));
   }
   if(weekday>=1&&weekday<=5&&!holiday&&(text==='非番'||text==='週休')&&!locked){
    const weekend=day-weekday+(text==='非番'?6:0);
    if(weekend<cfg.startNum||weekend>cfg.endNum) {
     add(day,cfg.staff[p].name+'さんの'+text+'に必要な振替出勤日が作成期間にありません。',targets(day,[p]));
    }else if(cfg.hol.includes(weekend)){
     add(day,cfg.staff[p].name+'さんの'+text+'に対応する '+repairDateLabel(weekend)+' は祝日です。',targets(day,[p]));
    }else if(!canRequestSubstituteRest(cfg,cfg.staff[p])){
     add(day,cfg.staff[p].name+'さんは土日祝に担当できる担務がなく、'+text+'を平日に指定できません。',targets(day,[p]));
    }else if(UNAVAILABLE.includes(request(weekend,p))){
     add(day,cfg.staff[p].name+'さんの'+text+'に必要な '+repairDateLabel(weekend)+' の振替出勤が「'+
      flexibleRestDisplay(request(weekend,p))+'」と重なっています。',[
      ...targets(day,[p]),...targets(weekend,[p]),
     ]);
    }
   }
  }

  const fixedByDuty=new Map();
  for(const p of people){
   const duty=cfg.duty.indexOf(requested[p]);
   if(duty===-1)continue;
   if(!fixedByDuty.has(duty))fixedByDuty.set(duty,[]);
   fixedByDuty.get(duty).push(p);
  }
  for(const [duty,staff] of fixedByDuty){
   if(staff.length>1){
    add(day,'「'+cfg.duty[duty]+'」の固定勤務が'+staff.length+'人で重複しています。',targets(day,staff));
    invalidFixed=true;
   }
  }

  const absoluteSupport=Math.max(0,n-required.length);
  if(required.length>n){
   add(day,'必要担務 '+required.length+'枠に対して職員は'+n+'人です。'+(required.length-n)+'人不足します。');
  }else if(support>absoluteSupport){
   add(day,'補助'+support+'人を指定しています。'+required.length+'担務を確保すると補助は最大'+absoluteSupport+'人です（'+(support-absoluteSupport)+'人不足）。');
  }else if(!extra&&required.length+support>n-unavailable.length){
   const possible=Math.max(0,n-unavailable.length-required.length);
   const detail=required.length>n-unavailable.length?'必要担務 '+required.length+'枠に対し、この日の勤務候補は'+(n-unavailable.length)+'人です。':
    '補助'+support+'人に対し、希望休・指定勤を反映すると補助は最大'+possible+'人です（'+(support-possible)+'人不足）。';
   add(day,detail,targets(day,unavailable));
  }
  if(extra||invalidFixed)continue;
  const rawAllows=(p,duty)=>cfg.staff[p].kind==='応援要員'?requested[p]===cfg.duty[duty]:!!cfg.staff[p].ok[duty];
  const currentAllows=(p,duty)=>rawAllows(p,duty)&&(!requested[p]||requested[p]===cfg.duty[duty])&&
   (!fixedByDuty.has(duty)||fixedByDuty.get(duty).includes(p));
  const current=matchDuties(required,n,currentAllows);
  if(!current.missing.length)continue;
  const raw=matchDuties(required,n,rawAllows);
  const missingNames=current.missing.map(duty=>cfg.duty[duty]).join('・');
  const shortage=required.length-current.filled;
  const blockers=raw.missing.length ? [] : people.filter(p=>requested[p]&&
   Array.from(current.related).some(duty=>rawAllows(p,duty)&&!currentAllows(p,duty)));
  add(day,'必要担務 '+required.length+'枠のうち最大'+current.filled+'枠を埋められます（'+shortage+
   '人不足、未配置の例「'+missingNames+'」）。'+(raw.missing.length?'担当可否の条件だけでも全担務を埋められません。':''),targets(day,blockers));
 }
 if(supportsOptimization(cfg)){
  const days=readDays(cfg), shortage=weeklyRestShortage(cfg,days);
  if(shortage){
   const links=[];
   for(const day of days)for(const p of people){
    if(!canEdit(day.date,p))continue;
    const hope=cfg.hope.slice();hope[p]=hope[p].slice();hope[p][day.index]='';
    if(!weeklyRestShortage({...cfg,hope},days))links.push({day:day.date,person:p});
   }
   add(links[0]?.day??cfg.startNum,shortage,links);
  }
 }
 return results;
}
