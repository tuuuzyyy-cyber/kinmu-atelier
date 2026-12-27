import {allowsPeriodRest,restKinds,restTargetsFor} from './rest-targets.mjs';
import {checkTransfers,specialPlan} from './special.mjs';
import {isSupportEntry,entryFits,isAutomaticCoverage,explicitConversion, annualPlan, isAnnualLeave, canRequestSubstituteRest, readDays, REST} from './input.mjs';
import {SEASONAL_LEAVE,canRequestSeasonalLeave,FLEX_REST} from '../roster-rules.mjs';

// This checks the returned timetable against the inputs, without using LP rows or solver feasibility flags.
export function validateRoster(cfg,values,uses={},records=[],baseline=false) {
 const days = readDays(cfg);
 if (!Array.isArray(values) || values.length !== cfg.staff.length ||
     values.some(row => !Array.isArray(row) || row.length !== days.length)) return ['勤務表の行・列が入力と一致しません。'];
 if(!baseline){
  for(const [p,person] of cfg.staff.entries()){
   if(person.kind==='応援要員')continue;
   const plan=annualPlan(cfg,p,values[p]);
   for(const day of days){
    if(['年休','計年'].includes(cfg.hope[p]?.[day.index])&&!['年休','計年'].includes(values[p][day.index]))
     return [{person:p,day:day.date,note:'指定済みの年休・計年が保持されていません。'}];
   }
   const actual=values[p].filter(isAnnualLeave).length;
   if(person.leaveFixed===true&&actual!==plan.limit)return [{person:p,day:cfg.startNum,note:person.name+'さんの年休固定は'+plan.limit+'回、配置は'+actual+'回です。'}];
   if(!person.leaveFixed&&actual>plan.limit)return [{person:p,day:cfg.startNum,note:'年休が設定回数を超過'}];
  }
 }
 if(!baseline && (records.length||specialPlan(cfg,days).requests.length)){
  const checked=checkTransfers(cfg,days,values,records);
  if(checked.error)return [checked.error];
  return validateRoster(checked.base,checked.original,uses,[],true);
 }
 const errors = [];
 const reject = (p,d,note) => errors.push({person:p,day:cfg.startNum+d,note});
 const scheduled = value => value==='補助'||cfg.duty.includes(value);
 for (let p=0; p<cfg.staff.length; p++) {
  const row = values[p], person = cfg.staff[p];
  if(person.kind==='応援要員'){
   for(const {index:d,date,required} of days){
    const value=row[d],lock=cfg.rosterLocks?.[date]?.find(c=>c.name===person.name);
    if(value!==(cfg.hope[p]?.[d]||'')||(value&&!required.includes(cfg.duty.indexOf(value)))||
       uses[p+':'+d]||(lock&&(lock.value!==value||lock.restUse||lock.restLabel)))
     reject(p,d,'応援要員は固定勤の担務のみ配置できます。');
   }
   continue;
  }
  let consecutive=0;
  for (const day of days) {
   const d=day.index, value=row[d], raw=cfg.hope[p]?.[d], wanted=raw==='計年'?'年休':raw||'';
   const lock=cfg.rosterLocks?.[day.date]?.find(cell=>cell.name===person.name);
   if(lock&&value!==(lock.value==='計年'?'年休':lock.value))reject(p,d,'固定した勤務表と不一致');
   if(lock){
    const actual=uses[p+':'+d],held=lock.restUse;
    if(held?(actual?.kind!==held.kind || actual?.source!==held.source || actual?.label!==held.label):actual?.label!==(lock.restLabel||undefined))
     reject(p,d,'固定した買上・廃休の振替元と不一致');
   }
   const duty=cfg.duty.indexOf(value);
   if (wanted===FLEX_REST) {
    if (!(day.off ? [day.holiday?'祝日休':day.weekday===0?'週休':'非番'] : ['非番','週休','年休']).includes(value)) reject(p,d,'おまかせ休暇が未配置');
   } else if (wanted && wanted!==value) reject(p,d,'希望休・固定勤務と不一致');
   if (!day.off && ['非番','週休'].includes(wanted) && !canRequestSubstituteRest(cfg,person)) {
    reject(p,d,'土日祝に担当できる担務がないため振替休に指定できません。');
   }
   if (duty>=0) {
    if (!day.required.includes(duty)||!person.ok[duty]) reject(p,d,'対象外または担当不可の担務');
   } else if (value==='年休' && day.off) reject(p,d,'土日祝に年休');
   else if (value==='祝日休' && !day.holiday) reject(p,d,'祝日以外に祝日休');
   else if (day.off && value==='非番' && (day.weekday===0 || (day.holiday?wanted!=='非番':day.weekday!==6))) reject(p,d,'非番の曜日が不一致');
   else if (day.off && value==='週休' && (day.holiday?wanted!=='週休':day.weekday!==0)) reject(p,d,'週休の曜日が不一致');
   else if (!REST.includes(value) && !['補助','研修','出張'].includes(value)) reject(p,d,'未定義の勤務区分');
   if (SEASONAL_LEAVE.includes(value)) {
    if (!canRequestSeasonalLeave(day.weekday)) reject(p,d,'土日に冬休・夏休');
    if (wanted!==value && lock?.value!==value) reject(p,d,'未指定の冬休・夏休');
   }
   if (['特別休','研修','出張'].includes(value)&&wanted!==value) reject(p,d,'未指定の特別休・研修・出張');
   consecutive=REST.includes(value)?0:consecutive+1;
   if (consecutive>5) {
    const start=d-consecutive+1;
    const extra=consecutive===6 && Math.floor(start/7)===Math.floor(d/7) && days.slice(start,d+1).some(day=>uses[p+':'+day.index]);
    if (!extra) reject(p,d,'連続出勤の上限を超過');
   }
  }
  for (let start=0;start<days.length;start+=7) {
   const weekdays=days.slice(start,start+7).filter(day=>!day.off);
   for(const [offset,label] of [[0,'週休'],[6,'非番']]){
    const weekend=days[start+offset];
    const fixedHoliday=days.slice(start,start+7).some(day=>day.holiday && cfg.hope[p]?.[day.index]===label);
    if(fixedHoliday && row.slice(start,start+7).filter(v=>v===label).length!==1)reject(p,start,'祝日の指定休が重複');
    const count=Number(fixedHoliday&&!!weekend&&!weekend.holiday)+weekdays.filter(day=>row[day.index]===label).length;
    const converted=days.slice(start,start+7).filter(day=>uses[p+':'+day.index]?.label===label).length;
    if (count+converted!==Number(!!weekend&&!weekend.holiday&&scheduled(row[weekend.index]))) reject(p,weekend?.index??start,label+'の同週振替が不一致');
   }
  }
 }
 for(const [p,person] of cfg.staff.entries()){
  const targets=restTargetsFor(cfg,person.kind);
  for(const kind of restKinds){
   const target=targets[kind];
   if(target==null)continue;
   const count=days.filter(day=>uses[p+':'+day.index]?.kind===kind).length;
   if(count>target)reject(p,0,kind+'が1人あたりの上限を超過');
  }
 }
 const usedSources=new Set();
 for (const day of days) {
  let dutyUses=0,supportUses=0;
  for(let p=0;p<cfg.staff.length;p++){
   const use=uses[p+':'+day.index];
   if(!use) continue;
   if((day.weekday===0||day.holiday)&&use.kind==='買上')reject(p,day.index,'日曜・祝日は買上にできません');
   if((day.holiday||day.weekday===6) && use.kind==='廃休') reject(p,day.index,'土曜・祝日は廃休にできません');
   const value=values[p][day.index];
   const source=days[use.source-cfg.startNum],sourceKey=p+':'+use.source;
   const exchanged=use.source!==day.date;
   const validSource=source && Number.isInteger(use.source) && Math.floor(source.index/7)===Math.floor(day.index/7) &&
    !cfg.hope[p]?.[source.index] && !usedSources.has(sourceKey);
   usedSources.add(sourceKey);
   if(!validSource || cfg.hope[p]?.[day.index] || !scheduled(value) ||
    !((use.kind==='廃休'&&use.label==='週休')||(use.kind==='買上'&&use.label==='非番')) ||
    (!exchanged && day.off && day.weekday!==(use.label==='週休'?0:6)) ||
    (exchanged && (source?.off || !['年休','非番','週休'].includes(values[p][source?.index]) ||
     (day.off && !day.holiday && (values[p][source?.index]!==(day.weekday===0?'週休':'非番') ||
      day.weekday===(use.label==='週休'?0:6)))))) reject(p,day.index,'買上・廃休の振替元が不正');
   if(use.period){
    const locked=cfg.rosterLocks?.[day.date]?.find(c=>c.name===cfg.staff[p].name)?.restUse;
    if(!(allowsPeriodRest(restTargetsFor(cfg,cfg.staff[p].kind),use.kind)||locked?.kind===use.kind)||!cfg.duty.includes(value))reject(p,day.index,'回数指定の対象外');
   }else if(value==='補助')supportUses++;else dutyUses++;
  }
  if(dutyUses>day.autoSlots||supportUses>day.supportSlots)reject(null,day.index,'設定を超える買上・廃休');
  // Match each mandatory entry to a distinct employee, including overlapping name/district filters.
  for(const entry of day.extra){
   if(!entry.name || !isSupportEntry(entry))continue;
   const person=cfg.staff.findIndex(staff=>staff.name===entry.name);
   if(values[person]?.[day.index]!=='補助')reject(person,day.index,entry.name+'さんの補助指定が未配置');
  }
  const slots=day.extra.flatMap(entry=>Array(entry.count).fill(entry));
  const assigned=new Map();
  function match(i,seen){
   const entry=slots[i];
   for(let p=0;p<cfg.staff.length;p++){
    const use=uses[p+':'+day.index],value=values[p][day.index];
    if(use?.period||seen.has(p)||!entryFits(cfg,entry,p,value)||
     (explicitConversion(entry)&&use?.kind!==entry.kind)||
     (use&&!explicitConversion(entry)&&!isAutomaticCoverage(entry))||
     (entry.restSourceNum!=null&&entry.restSourceNum!==use?.source))continue;
    seen.add(p);
    if(!assigned.has(p)||match(assigned.get(p),seen)){assigned.set(p,i);return true;}
   }
   return false;
  }
  if(slots.some((_,i)=>!match(i,new Set())))reject(null,day.index,'増員の職員・担当区・振替元の指定と不一致');
  const present=values.map(row=>row[day.index]);
  for(const duty of day.required) {
   if(present.filter(value=>value===cfg.duty[duty]).length!==1) reject(null,day.index,'必要担務「'+cfg.duty[duty]+'」が不足または重複');
  }
  const support=present.filter(value=>value==='補助').length;
  const fixed=cfg.hope.filter(row=>row[day.index]==='補助').length;
  if(support<day.support||(day.off&&support!==Math.max(day.support,fixed))) reject(null,day.index,'補助人数が不足または超過');
 }
 if(Object.keys(uses).some(key=>!values.some((row,p)=>row.some((_,d)=>key===p+':'+d))))errors.push('振替元のセルが範囲外です。');
 return errors;
}

// Preferences are measured from the final grid. A miss does not invalidate it.
export function evaluatePreferences(cfg,values,rules) {
 let restDays=0,matching=0,nextTotal=0,nextMisses=0,gapDistance=0;
 for(const [p,row] of values.entries()){
  const person=cfg.staff[p], rests=row.map(v=>REST.includes(v));
  if(person.kind==='応援要員')continue;
  let previous=-1;
  for(let d=0;d<row.length;d++){
   if(person.pat && rests[d]){
    restDays++;
    if(person.pat===1){
     if((rests[d-1]&&!rests[d-2]&&!rests[d+1])||(!rests[d-1]&&rests[d+1]&&!rests[d+2]))matching++;
    }else{
     if(!rests[d-1]&&!rests[d+1])matching++;
     if(previous>=0){
      const gap=d-previous-1;
      gapDistance+=Math.max(0,cfg.patMin-gap,gap-cfg.patMax);
     }
    }
    previous=d;
   }
   if(d && person.nightAfter){
    const rule=rules.find(r=>cfg.duty[r.after]===row[d-1]);
    if(rule){nextTotal++;if(!rests[d]&&!rule.next.includes(cfg.duty.indexOf(row[d])))nextMisses++;}
   }
  }
 }
 return {restDays,matching,gapDistance,nextTotal,nextMisses};
}
