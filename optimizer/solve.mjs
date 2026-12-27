import {ordinaryCoverage} from './ordinary.mjs';
import {targetSummary} from './rest-targets.mjs';
import {applyTransfers} from './special.mjs';
import {createModel} from './model.mjs';
import {annualPlan,annualTarget, REST, supportsOptimization, weeklyRestShortage} from './input.mjs';
import {evaluatePreferences,validateRoster} from './validate.mjs';
import {FLEX_REST,nextDayRulesFor} from '../roster-rules.mjs';

export function searchLimitSeconds(cfg){
 const seconds=cfg.searchLimitSeconds;
 return Number.isInteger(seconds)?Math.max(1,Math.min(300,seconds)):60;
}
const fail=(failureKind,message,issues)=>({type:'error',failureKind,message,issues});

function buildRoster(cfg,days,values,uses){
 const kinds=values.map((row,p)=>row.map((value,d)=>{
  const lock=cfg.rosterLocks?.[cfg.startNum+d]?.find(cell=>cell.name===cfg.staff[p].name);
  if(Number.isInteger(lock?.kind))return lock.kind;
  const wanted=cfg.hope[p]?.[d];
  if(cfg.duty.includes(value)||value==='補助') return wanted===value?6:days[d].holiday?4:0;
  if(wanted&&wanted!==FLEX_REST) return 5;
  if(value==='年休')return 3;
  return ['非番','週休','祝日休'].includes(value)?1:0;
 }));
 let matched=0,avoidedMisses=0,hasStrong=false;
 for(const [p,person] of cfg.staff.entries()){
  if(person.kind==='応援要員')continue;
  const level=Math.abs(person.hojo||0);
  const strongSupport=cfg.prioW.h[level-1]===5000;
  hasStrong ||= strongSupport;
  for(const level of person.pri){
   if(cfg.prioW[level>=0?'d':'a'][Math.abs(level)-1]===100) hasStrong=true;
  }
  for(const value of values[p]){
   const duty=cfg.duty.indexOf(value), level=person.pri[duty]||0;
   const strong=duty>=0?cfg.prioW[level>=0?'d':'a'][Math.abs(level)-1]===100:
    value==='補助'&&strongSupport;
   if(!strong)continue;
   if((duty>=0?level:person.hojo)>0)matched++;
   else avoidedMisses++;
  }
 }
 const annual=values.map(row=>row.filter(value=>value==='年休').length);
 const missing=annual.reduce((n,count,p)=>n+Math.max(0,annualTarget(cfg,cfg.staff[p])-count),0);
 const leaveSummary='\n年休・計年：合計'+annual.reduce((a,b)=>a+b,0)+'日｜設定に対する未配置 '+missing+'日';
 const pref=evaluatePreferences(cfg,values,nextDayRulesFor(cfg.duty,cfg.nextDayRules));
 const labels={}, dutyCells={};
 let cancelled=0,bought=0;
 for(const [key,use] of Object.entries(uses)){
  labels[key]=use.label;
  if(use.kind==='廃休')cancelled++;else bought++;
  const [p,d]=key.split(':');
  if(cfg.duty.includes(values[p][d]))dutyCells[key]=true;
 }
 return {values,kinds,extraRestUses:uses,extraRestLabels:labels,extraDutyCells:dutyCells,verified:true,
  pattern:pref.restDays?'休日パターン一致 '+pref.matching+'／'+pref.restDays+'日':'',
  night:pref.nextTotal?'翌日の配慮 '+(pref.nextTotal-pref.nextMisses)+'／'+pref.nextTotal+'件':'',
  extra:Object.keys(cfg.restTargetsByStaffKind??{}).length||Object.values(cfg.restTargets??{}).some(v=>v!=null)?targetSummary(cfg,uses):cancelled+bought?'廃休 '+cancelled+'人日、買上 '+bought+'人日':'',leaveSummary,seed:0,
  ...(hasStrong?{strongPriority:{matched,avoidedMisses}}:{})};

}

function decode(cfg,model,result){
 const choices=[];
 const values=model.cells.map(row=>row.map(cell=>{
  const chosen=cell.filter(item=>Math.abs((result.Columns?.[item.name]?.Primal??0)-1)<1e-6);
  if(chosen.length!==1)return '';
  choices.push(chosen[0].name);
  return chosen[0].value;
 }));
 const uses={};
 const cost=Math.round(model.coverage.reduce((sum,[name,weight])=>sum+weight*(result.Columns?.[name]?.Primal??0),0));
 for(const u of model.conversions)if((result.Columns?.[u.name]?.Primal??0)>0.5){
  uses[u.p+':'+u.d]={kind:u.label==='週休'?'廃休':'買上',source:cfg.startNum+u.source,label:u.label,...(u.entry===model.periodEntry?{period:true}:{})};

 }
 const records=model.requests.map(({p,day,kind},i)=>{
  const chosen=model.transfers.filter(t=>t.i===i&&(result.Columns?.[t.name]?.Primal??0)>0.5);
  const source=chosen.find(t=>!t.middle)?.date,middle=chosen.find(t=>t.middle)?.date;
  return {p,day,kind,source,sourceValue:'非番',...(kind==='週休'?{nonbanSource:middle,nonbanOriginal:true}:{})};
 });
 for(const r of records)if(r.kind==='週休')r.nonbanOriginal=values[r.p][r.nonbanSource-cfg.startNum]==='非番';
 applyTransfers(values,records,cfg.startNum);
 const issues=validateRoster(cfg,values,uses,records);
 return {values,choices,cost,uses,records,issues};
}

export function optimize(cfg,highs,{deadline=performance.now()+1000*searchLimitSeconds(cfg),progress=()=>{},checkpoint=()=>{},count=3,reference,random=Math.random,confirmAnnual=false,diagnostic=false,approved}={}){
 if(!supportsOptimization(cfg))return fail('inputError','開始日（日曜日）・14～28日の期間・増員人数・休みの曜日・固定セルの値を確認してください。');
 const began=performance.now();
 const model=createModel(cfg);
 if(model.error)return fail('inputError',model.error);
 // Each required duty is an equality, even on days with extra staffing.
 for(const day of model.days){
  const fixed=new Set();
  for(const row of model.cells){
   const items=row[day.index];
   if(items.length!==1||!cfg.duty.includes(items[0].value))continue;
   const duty=items[0].value;
   if(fixed.has(duty))return fail('conflict','第'+(day.index+1)+'日目の「'+duty+'」が複数の職員に指定されています。');
   fixed.add(duty);
  }
 }
 const shortage=weeklyRestShortage(cfg,model.days);
 if(shortage)return fail('conflict',shortage);
 // Minimize excess before comparing preferences. Pin the same counts for every option.
 if(model.overflows.length&&!approved){
  const seconds=(deadline-performance.now()-300)/1000;
  if(seconds<=0)return fail('searchLimit','年休の必要回数を確認する時間が足りません。');
  progress({type:'progress',phase:'annual'});
  const probe=highs.solve(model.format([],'annual'),{time_limit:seconds,output_flag:false,mip_rel_gap:0});
  if(probe.Status==='Infeasible')return fail('conflict','おまかせの年休を追加しても、希望休・指定勤と必要な勤務条件を同時に満たせません。');
  if(probe.Status!=='Optimal')return fail('searchLimit','おまかせに必要な年休の最小回数を確認できませんでした。');
  approved=cfg.staff.map(()=>0);
  for(const {p,name} of model.overflows)approved[p]=Math.round(probe.Columns[name].Primal);
 }
 if(confirmAnnual&&cfg.staff.some((_,p)=>{
  const {manual,target}=annualPlan(cfg,p);
  return manual>target||approved?.[p]>0;
 }))return {type:'confirmAnnual',approved:approved??cfg.staff.map(()=>0)};
 const rosters=[], excluded=[];
 // 追加案が時間切れになった場合に、検証済みの休みを保ったまま担務を再探索する。
 let fixedRest;
 let retryWithRest=false;
 let conversionCost;
 const extended=model.conversions.length>0;

 const compare=Array.isArray(reference)&&reference.length===model.cells.length&&
  reference.every(row=>Array.isArray(row)&&row.length===model.days.length);
 const weights=[];
 if(compare)for(const [p,row] of model.cells.entries())for(const [d,cell] of row.entries()){
  if(cell.length<2)continue;
  for(const item of cell)if(item.value!==reference[p][d])weights.push([item.name,1+random()]);
 }
 const seed=compare?{random_seed:Math.floor(random()*2147483647)}:{};
 for(let option=0;option<count;option++){
  const remaining=deadline-performance.now();
  if(remaining<300)break;
  progress({type:'progress',phase:'candidate',a:option+1,b:count});
  const phase=extended && option===0?'coverage':'preferences';
  const seconds=Math.min(remaining-800,extended?searchLimitSeconds(cfg)*1000*14/60:remaining-800)/1000;
  if(seconds<=0)break;
  function search(held,limit){
   const lp=model.format(excluded,phase,conversionCost,undefined,approved,held);
   return highs.solve(lp,{time_limit:limit,output_flag:false,mip_rel_gap:0,...seed});
  }
  const quick=!diagnostic&&phase==='coverage'&&!compare
   ? ordinaryCoverage(cfg,model,performance.now()+Math.min(120,seconds*100)):undefined;
  const availableSeconds=Math.min(seconds,(deadline-performance.now()-800)/1000);
  if(!quick&&availableSeconds<=0)break;
  let result=quick?{Status:'Optimal'}:search(retryWithRest?fixedRest:[],retryWithRest?Math.min(5,availableSeconds):availableSeconds);
  if(!retryWithRest && fixedRest && /Time limit/i.test(result.Status) && !Number.isFinite(result.ObjectiveValue)){
   const retrySeconds=Math.min(5,(deadline-performance.now()-800)/1000);
   if(retrySeconds<=0)break;
   retryWithRest=true;
   result=search(fixedRest,retrySeconds);
  }
  if(result.Status==='Infeasible'){
   if(!rosters.length)return fail('conflict','担当可否、必要担務、希望休・固定勤務、振替休、連続出勤を同時に満たす案がありません。');
   break;
  }
  const timedOut=/Time limit/i.test(result.Status);
  if(result.Status!=='Optimal'&&!timedOut)return fail('runtimeError','求解結果を受け取れませんでした（'+result.Status+'）。');
  let solution=quick??decode(cfg,model,result);
  // If the preference pass found nothing, use the remaining safety margin
  // for a validated ordinary roster. Never replace a feasible solver result.
  if(!diagnostic&&!extended&&option===0&&timedOut&&solution.issues.length&&deadline-performance.now()>150){
   solution=ordinaryCoverage(cfg,model,Math.min(deadline-100,performance.now()+100))??solution;
  }
  const secondsLeft=Math.min(2500,deadline-performance.now()-900)/1000;
  if(!solution.issues.length && weights.length && result.Status==='Optimal' && Number.isFinite(result.ObjectiveValue) && secondsLeft>0.05){
   const tieBreak={minimum:result.ObjectiveValue,weights};
   const refined=highs.solve(model.format(excluded,phase,conversionCost,tieBreak,approved,retryWithRest?fixedRest:[]),{time_limit:secondsLeft,output_flag:false,mip_rel_gap:0,...seed});
   if(refined.Status==='Optimal'||/Time limit/i.test(refined.Status)){
    const candidate=decode(cfg,model,refined);
    if(!candidate.issues.length)solution=candidate;
   }
  }
  const {values,choices,cost,uses,records,issues}=solution;
  if(issues.length){
   if(timedOut)break;
   const details=issues.slice(0,10).map(issue=>{
    if(typeof issue==='string')return issue;
    const date=new Date(issue.day*86400000);
    return (date.getUTCMonth()+1)+'/'+date.getUTCDate()+'：'+(cfg.staff[issue.person]?.name??'')+' '+issue.note;
   });
   return fail('validationError',['新方式の結果が独立検証に合格しませんでした。',...details].join('\n'),issues);
  }
  if(extended && !retryWithRest && option+1<count){
   const selected=new Set(choices);
   fixedRest=model.cells.flat(2).filter(cell=>REST.includes(cell.value)&&selected.has(cell.name)).map(cell=>cell.name);
  }
  const roster=buildRoster(cfg,model.days,values,uses);
  roster.specialTransfers=records;
  if(compare)roster.changedCells=values.reduce((total,row,p)=>total+row.filter((v,d)=>v!==reference[p][d]).length,0);
  // Show the preference-optimized solution before the initial feasible one.
  if(phase==='preferences' && extended)rosters.unshift(roster);else rosters.push(roster);
  conversionCost=cost;
  checkpoint([...rosters]);
  excluded.push(choices);
  if(timedOut && !extended)break;
 }
 if(!rosters.length)return fail('searchLimit','探索終了（約'+((performance.now()-began)/1000).toFixed(1)+'秒）。時間配分内に独立検証を通る案を確保できませんでした。');
 return {type:'done',rosters,summary:'全体最適化（新方式）：独立検証に合格した'+rosters.length+'案を作成しました。'};
}
