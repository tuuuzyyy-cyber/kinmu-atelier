import {allowsPeriodRest,restKinds,restTargetsFor,targetIssue} from './rest-targets.mjs';
import {specialPlan} from './special.mjs';
import {SEASONAL_LEAVE,canRequestSeasonalLeave,dutyFlagsForDay, FLEX_REST, FLEX_REST_LABEL, nextDayRulesFor} from '../roster-rules.mjs';
import {entryFits,isAutomaticCoverage,isSupportEntry,explicitConversion, annualPlan, isAnnualLeave, canRequestSubstituteRest, OTHER_WORK, readDays, REST, SUPPORT} from './input.mjs';

function autoDistrictShortage(cfg,day){
 const automatic=day.extra.filter(row=>row.autoDuty && row.dutyIndex==null);
 const count=automatic.reduce((total,row)=>total+row.count,0);
 if(!count)return '';
 const reserved=new Set(day.extra.map(row=>row.dutyIndex).filter(Number.isInteger));
 const duties=day.required.filter(duty=>!reserved.has(duty));
 const date=new Date(day.date*86400000);
 const prefix=(date.getUTCMonth()+1)+'/'+date.getUTCDate()+'の自動増員は'+count+'人指定ですが、';
 if(count>duties.length){
  const names=duties.map(duty=>cfg.duty[duty]).join('・');
  return prefix+'割り当てられる担当区は'+duties.length+'区'+(names?'（'+names+'）':'')+'です。';
 }
 const held=cfg.rosterLocks?.[day.date]??[];
 const reservedPeople=new Set(day.extra.filter(row=>!automatic.includes(row)&&row.name).map(row=>row.name));
 const assigned=new Map();
 function match(duty,seen){
  for(const [p,person] of cfg.staff.entries()){
   const lock=held.find(cell=>cell.name===person.name);
   const wanted=cfg.hope[p]?.[day.index];
   if(person.kind==='応援要員'&&!wanted)continue;
   if(seen.has(p)||reservedPeople.has(person.name)||(person.kind!=='応援要員'&&!person.ok[duty])||
    (lock&&lock.value!==cfg.duty[duty])||(wanted&&wanted!==cfg.duty[duty]))continue;
   seen.add(p);
   if(!assigned.has(p)||match(assigned.get(p),seen)){assigned.set(p,duty);return true;}
  }
  return false;
 }
 for(const duty of duties)match(duty,new Set());
 if(assigned.size<count)return prefix+'担当区は'+duties.length+'区あり、担当可能な職員の組み合わせでは最大'+assigned.size+'人分です。';
 return '';
}

function checkInputs(cfg, days) {
 if (cfg.staff.length === 0 || cfg.duty.length === 0 || cfg.duty.length > 25 || days.length < 14 || days.length > 28) return '職員、担務、作成期間を確認してください。';
 if (new Set(cfg.duty).size !== cfg.duty.length || cfg.duty.some(duty => !duty || [...REST,...OTHER_WORK,SUPPORT,FLEX_REST,FLEX_REST_LABEL,'計年'].includes(duty))) return '担務名の空欄・重複・予約語を修正してください。';
 for (let weekday=0;weekday<7;weekday++) {
  if (!dutyFlagsForDay(cfg,weekday,false).some(Boolean)) return '曜日別の配置担務を確認してください。';
 }
 if (!cfg.holDuty.some(Boolean)) return '祝日の配置担務を確認してください。';
 if (new Set(cfg.staff.map(p => p.name.trim())).size !== cfg.staff.length) return '職員名の重複を修正してください。';
 for (const day of days) {
  if (day.weekday===0 || day.holiday) {
   const date=new Date(day.date*86400000);
   const prefix=(date.getUTCMonth()+1)+'/'+date.getUTCDate()+'：日曜・祝日は買上にできません。';
   if(cfg.rosterLocks?.[day.date]?.some(c=>c.restUse?.kind==='買上'||c.restLabel==='非番'))return prefix+'勤務表の固定を解除してください。';
   if(cfg.extraRaw.some(r=>r.num===day.date&&r.kind==='買上'))return prefix+'この日の買上指定を変更または解除してください。';
  }
  if (day.holiday || day.weekday === 6) {
   const date = new Date(day.date * 86400000);
   const prefix = (date.getUTCMonth()+1)+'/'+date.getUTCDate()+(day.weekday===6?'（土）':'（祝）')+'は廃休にできません。';
   if (cfg.rosterLocks?.[day.date]?.some(cell => cell.restUse?.kind === '廃休' || cell.restLabel === '週休'))
    return prefix+'勤務表の固定を解除してください。';
   if (cfg.extraRaw.some(row => row.num === day.date && row.kind === '廃休'))
    return prefix+'この日の廃休指定を変更または解除してください。';
  }
  if (!Number.isInteger(day.support) || day.support < 0) return '補助人数を確認してください。';
  for (const row of cfg.extraRaw) if (row.num === day.date && row.mode === 'vacancy' &&
      (!day.required.includes(row.dutyIndex) || row.count !== 1)) return '欠員の担当区と人数、欠区との重複を確認してください。';
  const shortage=autoDistrictShortage(cfg,day);
  if(shortage)return shortage;
  const distinct = cfg.extraRaw.filter(row => row.num === day.date && row.mode === 'vacancy').map(row => row.dutyIndex);
  if (new Set(distinct).size !== distinct.length) return '同じ日に欠員の担当区が重複しています。';
 }
 for (let p = 0; p < cfg.staff.length; p++) for (const day of days) {
  const raw = cfg.hope[p]?.[day.index];
  const value=raw==='計年'?'年休':raw;
  if (!canRequestSeasonalLeave(day.weekday) && (SEASONAL_LEAVE.includes(value) ||
      cfg.rosterLocks?.[day.date]?.some(cell=>cell.name===cfg.staff[p].name && SEASONAL_LEAVE.includes(cell.value)))) {
   return cfg.staff[p].name+'さんの冬休・夏休は月曜〜金曜に指定してください。';
  }
  if (!value) continue;
  if (value === '年休' && day.off) return '年休・計年は土日祝に指定できません。';
  if (value === '祝日休' && !day.holiday) return '祝日休は祝日のみ指定できます。';
  const duty = cfg.duty.indexOf(value);
  if (duty < 0 && ![...REST,...OTHER_WORK,SUPPORT,FLEX_REST].includes(value)) return '希望休・固定勤務の指定内容を確認してください。';
  if (duty >= 0 && (!day.required.includes(duty) || (cfg.staff[p].kind!=='応援要員'&&!cfg.staff[p].ok[duty]))) {
   return cfg.staff[p].name + 'さんの固定担務が担当可否または日別配置と矛盾しています。';
  }
  if (!day.off && ['非番','週休'].includes(value) && !canRequestSubstituteRest(cfg,cfg.staff[p])) {
   const date = new Date(day.date * 86400000);
   return cfg.staff[p].name + 'さんの ' + (date.getUTCMonth()+1) + '/' + date.getUTCDate() +
    ' の「' + value + '」は、土日祝に担当できる担務がないため振替休に指定できません。';
  }
  if (value === '非番' && !day.holiday && (days[day.index - day.weekday + 6]?.holiday??true)) return '非番の振替出勤先となる土曜日が期間外または祝日です。';
  if (value === '週休' && days[day.index - day.weekday].holiday) return '週休の振替出勤先となる日曜日が祝日です。';
 }
 return '';
}

export function requestedValues(cfg,p,day) {
 const raw=cfg.hope[p]?.[day.index];
 if(cfg.staff[p].kind==='応援要員')return [raw||''];
 const wanted=raw==='計年'?'年休':raw||'';
 if (wanted === FLEX_REST) return day.off ? [day.holiday?'祝日休':day.weekday===0?'週休':'非番'] : ['非番','週休','年休'];
 if (wanted) return [wanted];
 const locked=cfg.rosterLocks?.[day.date]?.find(cell=>cell.name===cfg.staff[p].name);
 if (SEASONAL_LEAVE.includes(locked?.value)) return [locked.value];
 const available = day.required.filter(i => cfg.staff[p].ok[i]).map(i => cfg.duty[i]);
 if (!day.off) return available.concat(SUPPORT,'年休','非番','週休');
 if (day.support > 0) available.push(SUPPORT);
 return available.concat(day.holiday ? '祝日休' : day.weekday === 0 ? '週休' : '非番');
}

const terms = (vars, coefficient=1) => vars.map(name => [name,coefficient]);
function expression(terms) {
 return terms.map(([name, k],i) => (k < 0 ? '- ' : i ? '+ ' : '') + Math.abs(k) + ' ' + name).join(' ');
}

export function createModel(input) {
 const days = readDays(input);
 for(const [p,person] of input.staff.entries()){
  if(person.kind==='応援要員'){
   for(const day of days){
    const v=input.hope[p]?.[day.index]||'';
    const lock=input.rosterLocks?.[day.date]?.find(c=>c.name===person.name);
    if(lock&&(lock.value!==v||lock.restUse||lock.restLabel))return {error:person.name+'さんの勤務表の固定を解除し、固定勤を確認してください。'};
    if((v&&!input.duty.includes(v))||day.extra.some(e=>e.name===person.name))
     return {error:person.name+'さんは応援要員です。希望休・増員指定を解除し、担務のみ指定してください。'};
   }
   continue;
  }
  if(person.leaveFixed!==true)continue;
  if(!Number.isInteger(person.leave)||person.leave<0||person.leave>20)return {error:person.name+'さんの固定する年休回数は0～20回で指定してください。'};
  const {limit}=annualPlan(input,p);
  const specified=days.filter(day=>input.hope[p]?.[day.index]!==FLEX_REST&&[input.hope[p]?.[day.index],input.rosterLocks?.[day.date]?.find(c=>c.name===person.name)?.value].some(v=>v==='年休'||v==='計年')).length;
  if(specified>limit)return {error:person.name+'さんは年休・計年が表固定を含めて'+specified+'日あり、今回の上限'+limit+'回を超えています。日・週の固定を確認してください。'};
 }
 const {base:cfg,requests}=specialPlan(input,days);
 const error = checkInputs(cfg,days) || targetIssue(cfg);
 if (error) return {error};
 const objective = [], constraints = [], binary = [];
 const cells = cfg.staff.map((_,p) => days.map(day => requestedValues(cfg,p,day).map((value,k) => ({
  name:'x_' + p + '_' + day.index + '_' + k, value,
 }))));
 function add(terms, comparison, rhs) {
  constraints.push(' c' + constraints.length + ': ' + expression(terms.length ? terms : [['zero',1]]) + ' ' + comparison + ' ' + rhs);
 }
 function select(p,d,predicate) {
  return cells[p][d].filter(cell => predicate(cell.value)).map(cell => cell.name);
 }
 function bin(name) { binary.push(name); }
 function reward(vars,weight) { if (weight) objective.push(...terms(vars,weight)); }
 const workdayGaps=[];
 const conversions=[];
 const byPerson=cfg.staff.map(()=>[]);
 const byCell=cfg.staff.map(()=>days.map(()=>[]));
 const byDate=days.map(()=>[]);
 const overflows=[];
 const staffTargets=cfg.staff.map(person=>restTargetsFor(cfg,person.kind));
 const periodEntry={kind:'自動（廃休・買上あり）',count:1,autoDuty:true};
 const targetActive=staffTargets.some((targets,p)=>cfg.staff[p].kind!=='応援要員'&&restKinds.some(kind=>allowsPeriodRest(targets,kind)));
 const staffCount = cfg.staff.length, slots = staffCount * days.length;
 const strongWeight = 2 * slots + 1;
 // 全員が1日幅に収まらない場合は最大差を抑え、幅を外れる延べ日数も減らす。
 const extremes=['rest_below','rest_above'];
 reward(extremes,-2*strongWeight*staffCount);
 const leaveWeight = strongWeight * (slots + 1);
 const firstLeaveWeight = leaveWeight * (slots + 1);
 const flexWeight = firstLeaveWeight * (staffCount + 1);
 const isScheduled = value => value === SUPPORT || cfg.duty.includes(value);
  const dutyCount = days.reduce((sum,day) => sum + day.required.length -
    cfg.staff.filter((s,i)=>s.kind==='応援要員'&&cfg.duty.includes(cfg.hope[i]?.[day.index])).length,0) / cfg.staff.filter(s=>s.kind!=='応援要員').length;
 for (let p=0; p<staffCount; p++) {
  const person = cfg.staff[p], row = cells[p], targets=staffTargets[p];
  if(person.kind==='応援要員'){
   // Only the explicitly assigned duty (or a blank) participates in coverage.
   for(const [cell] of row){bin(cell.name);add([[cell.name,1]],'=',1)}
   continue;
  }
  const annual = [];
  for (const {index:d} of days) {
   add(terms(row[d].map(cell => cell.name)), '=', 1);
   const lock=cfg.rosterLocks?.[cfg.startNum+d]?.find(cell=>cell.name===person.name);
   if(lock)add(terms(select(p,d,value=>value===(lock.value==='計年'?'年休':lock.value))),'=',1);
   for (const {name,value} of row[d]) {
    bin(name);
    const duty = cfg.duty.indexOf(value);
    const level = duty >= 0 ? person.pri[duty] || 0 : value === SUPPORT ? person.hojo || 0 : 0;
    const weight = duty >= 0 ? cfg.prioW[level >= 0 ? 'd' : 'a'][Math.abs(level)-1] :
      value === SUPPORT ? cfg.prioW.h[Math.abs(level)-1] / 50 : 0;
    reward([name],level ? Math.sign(level) * (weight === 100 ? strongWeight : weight / 100) : 0);
    if (value === SUPPORT && cfg.prefDow > 0 && days[d].weekday === cfg.prefDow && !days[d].off) reward([name],strongWeight);
    if (value === '年休') {
     annual.push(name);
     if (cfg.hope[p]?.[d] === FLEX_REST) reward([name],-flexWeight);
    }
   }
  }
  const plan=annualPlan(input,p);
  // Special transfers consume temporary leave slots, never a requested date.
  const transfersNeeded=requests.filter(r=>r.p===p).length;
  const flexible=days.filter(day=>!day.off&&input.hope[p]?.[day.index]===FLEX_REST);
  const capacity=plan.manual+flexible.length-plan.limit;
  const total=terms(annual);
  if(capacity>0){
   const name='extra_leave_'+p;
   const enabled='use_extra_leave_'+p;
   bin(enabled);
   add([[name,1],[enabled,-capacity]],'<=',0);
   total.push([name,-1]);
   overflows.push({p,name,enabled,flexible,plan});
  }
  if(person.leaveFixed===true){
   add(total,'=',plan.limit+transfersNeeded);
  }else{
   const limit=capacity>0 ? plan.limit+transfersNeeded : Math.max(plan.target,plan.manual+transfersNeeded);
   const thresholds = [];
   for (let i=0; i<limit; i++) {
    const name='a_' + p + '_' + i;
    thresholds.push(name);
    bin(name);
    reward([name],leaveWeight + (i===0 ? firstLeaveWeight : 0) + (limit-i) / (slots+1));
   }
   add(total.concat(terms(thresholds,-1)), '=', 0);
  }
  const rest = days.map(day => select(p,day.index,value=>REST.includes(value)));
  const penalty = (name,items,rhs,weight) => {
   add([...items,[name,-1]],'<=',rhs);
   reward([name],-weight);
  };
  for (const day of days) {
   const d=day.index;
   const held=cfg.rosterLocks?.[day.date]?.find(c=>c.name===person.name)?.restUse;
   const entries=(targetActive||held?.period)?[...day.extra,periodEntry]:day.extra;
   if (!cfg.hope[p]?.[d] && entries.length) {
    for (const [offset,label] of [[0,'週休'],[6,'非番']]) {

     if ((day.weekday===0 || day.holiday) && label==='非番') continue;
     if ((day.holiday || day.weekday === 6) && label === '週休') continue;
     const exchanged=day.off && (day.holiday||day.weekday!==offset);
     const flexibleSources=exchanged ? days.filter(other=>!other.off && Math.floor(other.index/7)===Math.floor(d/7) &&
      !cfg.hope[p]?.[other.index]) : [day];
     for (const [i, entry] of entries.entries()) {
      const kind=label==='週休'?'廃休':'買上';
      if(entry===periodEntry && !(allowsPeriodRest(targets,kind) || (held?.period&&held.kind===kind)))continue;
      if(entry.name && entry.name!==person.name)continue;
      if(explicitConversion(entry) && (entry.kind==='廃休')!==(label==='週休'))continue;
      if(!explicitConversion(entry)&&!isAutomaticCoverage(entry))continue;
      const generic=e=>isAutomaticCoverage(e)&&!e.name&&e.dutyIndex==null&&e.restSourceNum==null;
      if(!targetActive&&!held?.period&&entry!==periodEntry&&day.extra.every(generic)&&day.extra.slice(0,i).some(e=>isSupportEntry(e)===isSupportEntry(entry)))continue;
      const type=isSupportEntry(entry)?'support':'duty';
      const sources=entry.restSourceNum!=null?days.filter(other=>other.date===entry.restSourceNum&&Math.floor(other.index/7)===Math.floor(d/7)&&!cfg.hope[p]?.[other.index]):flexibleSources;
      const eligible=select(p,d,value=>type==='duty'?(entry.dutyIndex==null?cfg.duty.includes(value):value===cfg.duty[entry.dutyIndex]):value===SUPPORT);
      if (!eligible.length) continue;
      for(const source of sources){
       if(entry.restSourceNum!=null && source.date!==entry.restSourceNum)continue;
       const name='entry_'+i+'_use_'+p+'_'+d+'_'+offset+'_'+type+'_'+source.index;
       bin(name);
       add([[name,1],...terms(eligible,-1)],'<=',0);
       if(source.index!==d){
        if(source.off)add([[name,1]],'=',0);
        const movedRest=day.weekday===0?'週休':'非番';
        add([[name,1],...terms(select(p,source.index,v=>day.off&&!day.holiday?v===movedRest:['年休','週休','非番'].includes(v)),-1)],'<=',0);
       }
       const use={name,p,d,source:source.index,label,type,entry};
       conversions.push(use);
       byPerson[p].push(use);
       byCell[p][d].push(use);
       byDate[d].push(use);
       reward([name],-1);
      }
     }
    }
    add(terms(byCell[p][d].map(u=>u.name)),'<=',1);
   }
   if (person.nightAfter && d+1<days.length) {
    for (const rule of nextDayRulesFor(cfg.duty,cfg.nextDayRules)) {
     const prev=select(p,d,v=>v===cfg.duty[rule.after]);
     if (!prev.length) continue;
     const allowed=select(p,d+1,v=>REST.includes(v)||rule.next.includes(cfg.duty.indexOf(v)));
     penalty('next_'+p+'_'+d+'_'+rule.after,[...terms(prev),...terms(allowed,-1)],0,2);
    }
   }
   if (person.pat===2) {
    for(let gap=1;gap<=cfg.patMin && d+gap<days.length;gap++)
     penalty('short_'+p+'_'+d+'_'+gap,[...terms(rest[d]),...terms(rest[d+gap])],1,2);
    if(d+cfg.patMax+1<days.length){
     const window=rest.slice(d,d+cfg.patMax+1).flat();
     penalty('gap_'+p+'_'+d,terms(window,-1),-1,1);
    }
   } else if(person.pat===1) {
    const pair='pair_'+p+'_'+d;
    add([[pair,1],...terms(rest[d],-1)],'<=',0);
    add([[pair,1],...terms(rest[d+1]??[],-1)],'<=',0);
    add([[pair,1],...terms(rest[d-1]??[])],'<=',1);
    add([[pair,1],...terms(rest[d+2]??[])],'<=',1);
    reward([pair],4);
    reward(rest[d],-2);
   }
  }
  for(const day of days){
   const lock=cfg.rosterLocks?.[day.date]?.find(c=>c.name===person.name);
   if(!lock)continue;
   const candidates=byCell[p][day.index];
   if(lock.restUse||lock.restLabel){
    add(terms(candidates.filter(u=>u.label===(lock.restUse?.label??lock.restLabel) && (!lock.restUse||(cfg.startNum+u.source===lock.restUse.source &&
     (u.label==='週休'?'廃休':'買上')===lock.restUse.kind))).map(u=>u.name)),'=',1);
   }else if(candidates.length)add(terms(candidates.map(u=>u.name)),'=',0);
  }
  for (const day of days){
   const usingSource=byPerson[p].filter(u=>u.source===day.index);
   if(usingSource.length>1)add(terms(usingSource.map(u=>u.name)),'<=',1);
  }
  for (let start=0; start<days.length; start+=7) {
   const weekdays = days.slice(start,start+7).filter(day => !day.off);
   for (const [offset,label] of [[0,'週休'],[6,'非番']]) {
    const weekend = days[start+offset];
    const substitutions = weekdays.flatMap(day => select(p,day.index,value => value===label));
    const fixedHoliday=days.slice(start,start+7).filter(day=>day.holiday && cfg.hope[p]?.[day.index]===label);
    if(fixedHoliday.length){
     const all=days.slice(start,start+7).flatMap(day=>select(p,day.index,v=>v===label));
     add(terms(all),'=',1);
     if(weekend&&!weekend.holiday)substitutions.push(...select(p,fixedHoliday[0].index,v=>v===label));
    }
    const earned = !weekend || weekend.holiday ? [] : select(p,weekend.index,isScheduled);
    const used=byPerson[p].filter(u=>u.d>=start && u.d<start+7 && u.label===label);
    add([...terms(substitutions),...terms(used.map(u=>u.name)),...terms(earned,-1)], '=', 0);
   }
  }
  for (let d=0; d+5<days.length; d++) {
   const work = days.slice(d,d+6).flatMap(day => select(p,day.index,value => isScheduled(value) || OTHER_WORK.includes(value)));
   const sameWeek=Math.floor(d/7)===Math.floor((d+5)/7);
   const used=sameWeek?byPerson[p].filter(u=>u.d>=d && u.d<d+6):[];
   add([...terms(work),...terms(used.map(u=>u.name),-1)], '<=', 5);
   if(sameWeek && d%7===0) {
    const week=days.slice(d,d+7).flatMap(day=>select(p,day.index,value=>isScheduled(value)||OTHER_WORK.includes(value)));
    add(terms(week),'<=',6);
   }
  }
  // 全員の期間は同じ。勤務＋年休・計年・夏休・冬休・特休の差は、
  // 週休・非番・祝日休の合計の差と等しい。特休の振替もこの合計を保つ。
  const daysOff = days.flatMap(day => select(p,day.index,
   value => value==='週休' || value==='非番' || value==='祝日休'));
  const below='below_'+p, above='above_'+p;
  add([...terms(daysOff),['rest_floor',-1],[below,1],[above,-1]],'<=',1);
  add([...terms(daysOff),['rest_floor',-1],[below,1],[above,-1]],'>=',0);
  add([[below,1],['rest_below',-1]],'<=',0);
  add([[above,1],['rest_above',-1]],'<=',0);
  workdayGaps.push(below,above);
  reward([below,above],-2*strongWeight);

  // 均等化は優先度100より下の目的とし、勤務回数の偏りを抑える。
  const load = days.flatMap(day => select(p,day.index,value => cfg.duty.includes(value)));
  const deviation = 'deviation_' + p;
  add(terms(load).concat([[deviation,-1]]), '<=', dutyCount);
  add(terms(load,-1).concat([[deviation,-1]]), '<=', -dutyCount);
  reward([deviation],-0.5);
 }
 for (const day of days) {
  const pooled=!targetActive && !byDate[day.index].some(u=>u.entry===periodEntry) && day.extra.every(entry=>isAutomaticCoverage(entry)&&!entry.name&&entry.dutyIndex==null&&entry.restSourceNum==null);
  if(pooled && day.autoSlots){
   const occupied=cfg.staff.flatMap((_,p)=>select(p,day.index,value=>cfg.duty.includes(value)));
   add(terms(occupied),'>=',day.autoSlots);
  }
  if(pooled)for(const [type,count] of [['duty',day.autoSlots],['support',day.supportSlots]]){
   if(count)add(terms(byDate[day.index].filter(u=>u.entry!==periodEntry&&u.type===type).map(u=>u.name)),'<=',count);
  }
  const assigned=cfg.staff.map((_,p)=>byCell[p][day.index].filter(u=>u.entry===periodEntry).map(u=>u.name));
  for(const [i,entry] of day.extra.entries()){
   if(pooled)continue;
   const reserves=[];
   for(let p=0;p<staffCount;p++){
    const eligible=select(p,day.index,v=>entryFits(cfg,entry,p,v));
    if(!eligible.length)continue;
    const name='reserve_'+day.index+'_'+i+'_'+p;
    bin(name);reserves.push(name);assigned[p].push(name);
    add([[name,1],...terms(eligible,-1)],'<=',0);
    const paid=byPerson[p].filter(u=>u.entry===entry);
    add([...terms(paid.map(u=>u.name)),[name,-1]],explicitConversion(entry)?'=':'<=',0);
   }
   add(terms(reserves),'=',entry.count);
  }
  for(const list of assigned)if(list.length>1)add(terms(list),'<=',1);
  for (const duty of day.required) add(terms(cfg.staff.flatMap((_,p) => select(p,day.index,value => value===cfg.duty[duty]))), '=', 1);
  if (day.support || day.off) {
   const fixed = cfg.hope.filter(row => row[day.index] === SUPPORT).length;
   const support = cfg.staff.flatMap((_,p) => select(p,day.index,value => value===SUPPORT));
   add(terms(support), day.off ? '=' : '>=', Math.max(day.support,fixed));
  }
 }
 const transfers=[];
 const occupied=new Map();
 for(const [i,r] of [...requests.entries()].sort((a,b)=>Number(a[1].kind==='週休')-Number(b[1].kind==='週休'))){
  const candidates=[],intermediates=[];
  for(const day of days){
   if(requests.some(other=>other.p===r.p&&other.day===day.date))continue;
   const lock=input.rosterLocks?.[day.date]?.some(c=>c.name===cfg.staff[r.p].name);
   for(const middle of (r.kind==='週休'?[false,true]:[false])){
    if(!middle&&isAnnualLeave(input.hope[r.p]?.[day.index]))continue;
    const held=middle?r.held?.nonbanSource:r.held?.source;
    if((lock||held!=null)&&held!==day.date)continue;
    if(middle?(day.holiday||Math.floor((r.day-cfg.startNum)/7)!==Math.floor(day.index/7)):day.off)continue;
    const allowed=select(r.p,day.index,v=>v===(middle?'非番':'年休'));
    if(middle && r.held?.nonbanOriginal!==true){
     const restored=transfers.filter(t=>!t.middle&&t.date===day.date&&requests[t.i].p===r.p&&requests[t.i].kind==='非番');
     if(r.held?.nonbanOriginal===false)allowed.length=0;
     allowed.push(...restored.map(t=>t.name));
    }
    if(!allowed.length)continue;
    const name='special_'+i+'_'+day.index+'_'+Number(middle);
    bin(name);add([[name,1],...terms(allowed,-1)],'<=',0);
    (middle?intermediates:candidates).push(name);
    const key=r.p+':'+day.index+':'+middle;
    if(!occupied.has(key))occupied.set(key,[]);
    occupied.get(key).push(name);
    transfers.push({i,name,date:day.date,middle});
    if(!middle&&Math.floor(day.index/7)===Math.floor((r.day-cfg.startNum)/7))reward([name],strongWeight);
   }
  }
  add(terms(candidates),'=',1);
  if(r.kind==='週休')add(terms(intermediates),'=',1);
 }
 for(const vars of occupied.values())if(vars.length>1)add(terms(vars),'<=',1);
 // Above the target, every final annual day must be a direct or flexible request.
 // Exclude temporary annual days consumed by special leave transfers.
 for(const {p,name,enabled,flexible,plan} of overflows){
  const requested=flexible.flatMap(day=>select(p,day.index,isAnnualLeave));
  const consumed=transfers.filter(t=>!t.middle&&requests[t.i].p===p&&
   input.hope[p]?.[t.date-input.startNum]===FLEX_REST).map(t=>t.name);
  add([...terms(requested),...terms(consumed,-1),[name,-1],[enabled,plan.manual-plan.limit]],'>=',0);
 }
 // Each worker can convert each weekly rest once per week. Penalize
 // repeated uses with increasing marginal costs, first by kind, then overall.
 const coverage=[];
 const weeks=Math.ceil(days.length/7);
 const totalBound=staffCount*(2*weeks)**2+1;
 const fairnessBound=(staffCount*2*weeks**2+1)*totalBound;
 const maxUses=staffCount*weeks*2;
 // Minimize total conversions, then buyouts, then repeated assignments per worker.
 const ordinaryWeight=(maxUses+1)*fairnessBound;
 for(const kind of restKinds){
  const label=kind==='廃休'?'週休':'非番';
  const vars=conversions.filter(u=>u.label===label).map(u=>u.name);
  coverage.push(...terms(vars,-ordinaryWeight-(kind==='買上'?fairnessBound:0)));
 }
 for(let p=0;p<staffCount;p++){
  for(const [group,label] of ['週休','非番',''].entries()){
   const vars=byPerson[p].filter(u=>(!label||u.label===label)).map(u=>u.name);
   if(!vars.length)continue;
   const limit=staffTargets[p][restKinds[group]];
   if(label&&limit!=null)add(terms(vars),'<=',limit);
   const penalty='repeat_'+p+'_'+group;
   for(let k=1;k<(label?weeks:2*weeks);k++)
    add([...terms(vars,k),[penalty,-1]],'<=',k*(k+1)/2);
   coverage.push([penalty,label?-totalBound:-1]);
  }
 }
 // The same constraints and binary variables are shared by all candidate searches.
 let body,variables;
 return {cells,days,conversions,periodEntry,coverage,requests,transfers,overflows,
  format(excluded,phase,conversionCost,tieBreak,approved=[],fixedRest=[]) {
  const cuts = excluded.map((names,i) => ' distinct_' + i + ': ' + expression(terms(names)) + ' <= ' + (names.length-1));
  for(const name of fixedRest)cuts.push(' hold_'+name+': '+name+' = 1');
  if (conversionCost!==undefined && coverage.length) cuts.push(' keep_coverage: '+expression(coverage)+' >= '+conversionCost);
  // 廃休・買上の評価は整数。日数差のペナルティを合計1未満に抑えて同点時だけ使う。
  let score=phase==='coverage' && coverage.length
   ? [...coverage,...terms(extremes,-staffCount/(2*slots+1)),...terms(workdayGaps,-1/(2*slots+1))] : objective;
  if(phase==='annual')score=overflows.map(({name})=>[name,-1]);
  else for(const {name,p} of overflows){
   const extra=approved[p]??0;
   if(!Number.isInteger(extra)||extra<0)throw new Error('年休の追加回数が不正です。');
   cuts.push(' approved_'+p+': '+name+' = '+extra);
  }
  if(!score.length)score=[['zero',1]];
  if(tieBreak){
   cuts.push(' keep_score: '+expression(score)+' >= '+tieBreak.minimum);
   score=tieBreak.weights;
  }
  return ['Maximize',' score: ' + expression(score),'Subject To',(body??=constraints.join('\n')),...cuts,
   'Bounds',' zero = 0','Binary',(variables??=' ' + binary.join('\n ')),'End',''].join('\n');
 }};
}
