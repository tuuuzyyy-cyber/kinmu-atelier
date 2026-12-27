import {matchDuties} from './roster-repair.mjs';
import {readDays,isSupportEntry,SUPPORT,isAnnualLeave} from '../public/optimizer/input.mjs';
import {FLEX_REST} from '../public/roster-rules.mjs';

function conflict(reason){
 return {level:'short',label:'要確認',reason};
}

// A free employee can cover a slot directly or through a chain of reassignments.
function irreplaceable(slots,people,owners,canFill){
 const spare=new Set(people.filter(p=>owners[p]===-1));
 for(const p of spare){
  for(const other of people){
   if(!spare.has(other)&&canFill(p,owners[other]))spare.add(other);
  }
 }
 return people.filter(p=>!spare.has(p)).map(p=>slots[owners[p]]);
}

function inspect(cfg,day){
 const {date,index,required,extra}=day;
 const staff=cfg.staff;
 const locks=cfg.rosterLocks?.[date]??[];
 const fixed=new Map();
 const support=new Set();
 const available=[];
 const namedDuty=new Set();
 const reserved=new Set();
 const normalise=value=>isAnnualLeave(value)?'年休':value;
 for(const [p,person] of staff.entries()){
  const hope=normalise(cfg.hope[p]?.[index]);
  const lock=normalise(locks.find(item=>item.name===person.name)?.value);
  if(hope&&lock&&hope!==lock&&!(hope===FLEX_REST&&['年休','週休','非番','祝日休'].includes(lock)))
   return conflict(person.name+'さんの希望と勤務表の固定が重なっています。');
  const value=lock||hope;
  if(!value){if(person.kind!=='応援要員')available.push(p);continue}
  if(value===SUPPORT){support.add(p);continue}
  const duty=cfg.duty.indexOf(value);
  if(duty<0)continue;
  if(!required.includes(duty)||(person.kind!=='応援要員'&&!person.ok[duty]))
   return conflict(person.name+'さんの固定勤「'+value+'」と配置担務・担当可否を確認してください。');
  if(fixed.has(duty))return conflict('「'+value+'」の固定勤が重複しています。');
  fixed.set(duty,p);
 }
 const assigned=new Set();
 for(const entry of extra){
  const duty=entry.dutyIndex;
  if(duty!=null){
   if(!required.includes(duty))return conflict('増員の担当区と欠区が重なっています。');
   if(reserved.has(duty)||entry.count>1)return conflict('「'+cfg.duty[duty]+'」の増員が重複しています。');
   reserved.add(duty);
  }
  if(!entry.name)continue;
  const p=staff.findIndex(person=>person.name===entry.name);
  if(p<0||assigned.has(p)||entry.count!==1)return conflict(entry.name+'さんの増員指定を確認してください。');
  assigned.add(p);
  const held=required.find(i=>fixed.get(i)===p);
  if(isSupportEntry(entry)){
   if(!available.includes(p)&&!support.has(p))return conflict(entry.name+'さんの補助指定と休み・固定勤が重なっています。');
   support.add(p);
  }else if(duty!=null){
   if(!staff[p].ok[duty]||(!available.includes(p)&&held!==duty)||(fixed.has(duty)&&fixed.get(duty)!==p))
    return conflict(entry.name+'さんを「'+cfg.duty[duty]+'」に配置できません。希望休・指定勤と担当可否を確認してください。');
   fixed.set(duty,p);
  }else{
   if(!available.includes(p)&&held===undefined)return conflict(entry.name+'さんの増員と休み・補助が重なっています。');
   namedDuty.add(p);
  }
 }
 if(day.autoSlots>required.length)return conflict('担当区の増員が'+day.autoSlots+'人に対し、割り当てられる担務は'+required.length+'件です。');
 const occupied=new Set(fixed.values());
 const people=available.filter(p=>!occupied.has(p)&&!support.has(p));
 const open=required.filter(i=>!fixed.has(i));
 if(!Number.isSafeInteger(day.support)||day.support<0)return conflict('補助人数を確認してください。');
 const helpers=Math.max(day.support,support.size);
 if(helpers>staff.length)return conflict('補助が'+helpers+'人必要ですが、登録職員は'+staff.length+'人です。');
 const slots=[...open.map(i=>cfg.duty[i]),...Array(helpers-support.size).fill(SUPPORT)];
 const needed=required.length+helpers;
 const total=people.length+occupied.size+support.size;
 const summary='必要'+needed+'人（担務'+required.length+'・補助'+helpers+'）／候補'+total+'人。';
 const indices=slots.map((_,i)=>i);
 const availableSet=new Set(people);
 function canFill(p,i){
  if(!availableSet.has(p))return false;
  if(i>=open.length)return !namedDuty.has(p);
  return staff[p].ok[open[i]]&&!(namedDuty.has(p)&&reserved.has(open[i]));
 }
 const match=matchDuties(indices,staff.length,canFill);
 if(match.missing.length){
  const count=match.missing.length;
  const related=[...match.related];
  const names=[...new Set(related.map(i=>slots[i]))].join('・');
  const candidates=people.filter(p=>related.some(i=>canFill(p,i))).length;
  return {level:'short',label:count+'人不足',reason:summary+'「'+names+'」の'+related.length+'枠に対して担当候補が'+candidates+'人です。'};
 }
 // Dummy positions ensure a named district employee cannot be left unassigned.
 if(namedDuty.size){
  if([...reserved].some(i=>namedDuty.has(fixed.get(i))))return conflict('増員の職員指定が別の増員の担当区と重なっています。');
  const all=people.map((_,i)=>i);
  if(matchDuties(all,staff.length,canFill).missing.length)
   return conflict('指定した増員の職員を担当区に割り当てられません。担当可否を確認してください。');
 }
 if(total===needed)return {level:'tight',label:'余裕なし',reason:summary+'交代できる人がいません。'};
 const critical=irreplaceable(slots,people,match.owners,canFill);
 if(critical.length)return {level:'tight',label:'余裕なし',reason:summary+'「'+[...new Set(critical)].join('・')+'」は交代要員がいません。'};
 return {level:'ok',label:'余裕あり',reason:summary+'必要人数を'+(total-needed)+'人上回っています。'};
}

export function dayCapacity(cfg){
 return readDays(cfg).map(day=>inspect(cfg,day));
}
