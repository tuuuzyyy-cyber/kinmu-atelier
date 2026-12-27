import {conditionTrials} from './diagnostic-checks.mjs?v=3';
import {optimize,searchLimitSeconds} from './solve.mjs';
import {annualPlan,readDays} from './input.mjs';
import {FLEX_REST} from '../roster-rules.mjs';
import {targetIssue} from './rest-targets.mjs';

function editableRequests(cfg,preferred){
 const ordered=new Map();
 function add(person,day){
  const index=day-cfg.startNum;
  const value=cfg.hope[person]?.[index];
  if(!value||day<cfg.startNum||day>cfg.endNum||cfg.rosterLocks?.[day]?.length)return;
  const date=new Date(day*86400000);
  ordered.set(person+':'+day,{person,index,value,title:(date.getUTCMonth()+1)+'/'+date.getUTCDate()+' '+cfg.staff[person].name});
 }
 for(const {person,day} of preferred)add(person,day);
 cfg.hope.forEach((row,p)=>row.forEach((value,i)=>{if(value)add(p,cfg.startNum+i)}));
 return [...ordered.values()];
}

// A required duty has exactly one assignee. Each duplicate group of size k
// needs at least k-1 edits, even if annual targets are relaxed.
function duplicateDuties(cfg,requests){
 const groups=new Map();
 for(const request of requests){
  if(!cfg.duty.includes(request.value))continue;
  const key=request.index+':'+request.value;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(request);
 }
 const repeated=[...groups.values()].filter(group=>group.length>1);
 return {
  minimum:repeated.reduce((total,group)=>total+group.length-1,0),
  members:new Set(repeated.flat())
 };
}

function* candidates(requests,fixed,duplicates,singles){
 const {minimum,members}=duplicates;
 if(!minimum){
  for(const target of fixed)if(target.manual<target.person.leave)yield {changes:[],target};
 }
 const first=minimum?[...members]:requests;
 if(minimum<2){
  for(const request of first)yield {changes:[request]};
 }
 // Only look for two-edit solutions that do not include a verified single.
 const remaining=minimum===2?first:requests;
 const seen=new Set();
 for(const request of first){
  seen.add(request);
  if(singles.has(request))continue;
  if(minimum<2){
   for(const target of fixed){
    if(singles.has(target))continue;
    const removesLeave=request.person===target.p&&['年休','計年'].includes(request.value);
    if(target.manual-Number(removesLeave)<target.person.leave)yield {changes:[request],target};
   }
  }
  for(const other of remaining){
   if(seen.has(other)||singles.has(other))continue;
   yield {changes:[request,other]};
  }
 }
}

function modifiedInput(cfg,changes,target){
 const next={...cfg};
 if(changes.length){
  next.hope=cfg.hope.slice();
  for(const {person,index} of changes){
   if(next.hope[person]===cfg.hope[person])next.hope[person]=cfg.hope[person].slice();
   next.hope[person][index]='';
  }
 }
 if(target)next.staff=cfg.staff.map((person,p)=>p===target.p?{...person,leaveFixed:false}:person);
 return next;
}

function annualConflicts(cfg,days){
 const annual=value=>value==='年休'||value==='計年';
 const findings=[];
 for(const [p,person] of cfg.staff.entries()){
  if(person.kind==='応援要員'||!person.leaveFixed)continue;
  let specified=0,available=0;
  for(const day of days){
   const hope=cfg.hope[p]?.[day.index];
   const lock=cfg.rosterLocks?.[day.date]?.find(cell=>cell.name===person.name)?.value;
   if(annual(hope)||(hope!==FLEX_REST&&annual(lock)))specified++;
   if(!day.off&&(!hope||annual(hope)||hope===FLEX_REST)&&(!lock||annual(lock)))available++;
  }
  const prefix=person.name+'さんは年休・計年を'+person.leave+'回に固定しています。';
  const {limit}=annualPlan(cfg,p);
  if(specified>limit)findings.push(prefix+'希望休・勤務表の固定で既に'+specified+'日が指定されています。日・週の固定を確認してください。');
  else if(limit>available)findings.push(prefix+'土日祝とほかの指定を除くと、年休を置けるのは最大'+available+'日です。「職員別設定」で「回数固定」を外すか、回数を減らしてください。');
 }
 return findings;
}

export function diagnose(cfg,preferred,highs,post){
 const seconds=Math.max(60,searchLimitSeconds(cfg));
 const end=performance.now()+seconds*1000;
 // The solver also uses the limit internally. Keep the saved setting on repair.cfg.
 const solve=(next,deadline)=>optimize({...next,searchLimitSeconds:seconds},highs,{count:1,deadline,diagnostic:true});
 const repairs=[],singles=new Set();
 let tested=0,unknown=0;
 const checks=[];
 const summary=message=>({repairs,tested,unknown,message,checks});
 const annual=annualConflicts(cfg,readDays(cfg));
 if(annual.length)checks.push(...annual);
 const issue=targetIssue(cfg);
 if(issue)checks.push(issue);
 if(checks.length)post({type:'checks',checks});
 const trials=[...conditionTrials(cfg)];
 const trialEnd=performance.now()+(end-performance.now())*0.35;
 for(const [i,{label,next}] of trials.entries()){
  const remaining=trialEnd-performance.now();
  if(remaining<1000){
   checks.push('診断時間のため未試算の条件が'+(trials.length-i)+'件あります。');
   break;
  }
  post({type:'progress',tested:++tested,label});
  const duration=Math.min(5000,Math.max(1000,remaining/(trials.length-i)));
  const result=solve(next,performance.now()+duration);
  if(result.rosters?.some(r=>r.verified))checks.push(label+'と成立を確認しました。');
  else if(result.failureKind==='conflict')checks.push(label+'だけでは条件が両立しません。');
  else if(result.failureKind==='inputError')checks.push(label+'場合も入力の確認が必要です。');
  else{
   unknown++;
   checks.push(label+'場合は判定保留（'+(result.failureKind==='searchLimit'?'時間切れ':'検証未完了')+'）。');
  }
  post({type:'checks',checks});
 }
 if(issue)return summary('増員指定と上限、日・週の固定を確認してください。');
 const requests=editableRequests(cfg,preferred);
 const duplicates=duplicateDuties(cfg,requests);
 if(duplicates.minimum>2){
  return summary('固定担務の重複を解消するには少なくとも'+duplicates.minimum+'件の変更が必要です。修正案の上限は2件です。');
 }
 const fixed=cfg.staff.map((person,p)=>({person,p,manual:annualPlan(cfg,p).manual}))
  .filter(({person,manual})=>person.kind!=='応援要員'&&person.leaveFixed&&manual<=person.leave)
  .sort((a,b)=>b.person.leave-a.person.leave);
 for(const {changes,target} of candidates(requests,fixed,duplicates,singles)){
  const count=changes.length+Number(!!target);
  if(end-performance.now()<1000)return summary('診断時間に達しました。'+count+'件変更の候補が残っています。');
  const next=modifiedInput(cfg,changes,target);
  const titles=changes.map(c=>c.title);
  const annualLabel=target?target.person.name+'さんの年休'+target.person.leave+'回の「回数固定」を外す':'';
  if(target)titles.unshift(annualLabel);
  post({type:'progress',tested:++tested,label:count+'件変更（'+titles.join('、')+'）'});
  const result=solve(next,Math.min(end,performance.now()+(target?5000:15000)));
  const roster=result.rosters?.find(r=>r.verified);
  if(!roster){
   if(!['inputError','conflict'].includes(result.failureKind))unknown++;
   continue;
  }
  const labels=changes.map(c=>c.title+'：'+c.value+' → '+roster.values[c.person][c.index]);
  if(target){
   const actual=roster.values[target.p].filter(v=>v==='年休'||v==='計年').length;
   if(actual===target.person.leave)continue;
   labels.unshift(annualLabel+'（修正後の年休・計年は'+actual+'回）');
  }
  repairs.push({cfg:next,roster,label:labels.join('、'),count});
  if(count===1)singles.add(target??changes[0]);
  if(repairs.length===3)return summary('成立する修正案を3案確認しました。');
 }
 if(repairs.length)return summary('成立する修正案を選んでください。');
 if(unknown)return summary('判定保留の候補があります。探索時間上限を延ばして再度お試しください。');
 if(!requests.length&&!fixed.length)return summary('変更できる希望休・指定勤や年休の回数固定がありません。条件別の試算を確認してください。');
 return summary('2件以内の変更で成立する修正案は確認できませんでした。条件別の試算を確認してください。');
}
