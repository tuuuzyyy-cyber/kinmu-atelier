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

function* combinations(requests,singles){
 for(const request of requests)yield [request];
 for(const [i,first] of requests.entries()){
  if(singles.has(first))continue;
  for(let j=i+1;j<requests.length;j++)if(!singles.has(requests[j]))yield [first,requests[j]];
 }
}

function annualConflicts(cfg,days){
 const annual=value=>value==='年休'||value==='計年';
 const findings=[];
 for(const [p,person] of cfg.staff.entries()){
  if(!person.leaveFixed)continue;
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
  else if(limit>available)findings.push(prefix+'土日祝とほかの指定を除くと、年休を置けるのは最大'+available+'日です。「職員・担当可否」で「回数固定」を外すか、回数を減らしてください。');
 }
 return findings;
}

export function diagnose(cfg,preferred,highs,post){
 const end=performance.now()+searchLimitSeconds(cfg)*1000;
 const repairs=[],singles=new Set();
 let tested=0,unknown=0,depth=0;
 const summary=message=>({repairs,tested,unknown,message});
 const annual=annualConflicts(cfg,readDays(cfg));
 if(annual.length)return summary('年休の回数固定が成立しない理由：'+annual.join(' ／ '));
 const issue=targetIssue(cfg);
 if(issue)return summary(issue+' 希望休・固定勤の解除だけでは解消できません。');
 // Try the most restrictive individual targets first, leaving time for request repairs.
 const annualEnd=performance.now()+(end-performance.now())/3;
 const fixed=cfg.staff.map((person,p)=>({person,p})).filter(({person,p})=>person.leaveFixed&&annualPlan(cfg,p).manual<person.leave)
  .sort((a,b)=>b.person.leave-a.person.leave);
 for(const {person,p} of fixed){
  const remaining=annualEnd-performance.now();
  if(remaining<1000||repairs.length>=2)break;
  const next={...cfg,staff:cfg.staff.map((item,index)=>index===p?{...item,leaveFixed:false}:item)};
  const label=person.name+'さんの年休'+person.leave+'回の「回数固定」を外す';
  post({type:'progress',tested:++tested,label});
  const result=optimize(next,highs,{count:1,deadline:performance.now()+Math.min(remaining,5000)});
  const roster=result.rosters?.find(r=>r.verified);
  if(roster){
   const actual=roster.values[p].filter(v=>v==='年休'||v==='計年').length;
   if(actual!==person.leave)repairs.push({cfg:next,roster,label:label+'と、年休・計年を'+actual+'回配置して成立しました。',count:1});
  }else if(!['inputError','conflict'].includes(result.failureKind))unknown++;
 }
 for(const changes of combinations(editableRequests(cfg,preferred),singles)){
  depth=changes.length;
  if(end-performance.now()<1000)return summary('診断時間に達しました。'+depth+'件変更の候補が残っています。');
  const hope=cfg.hope.slice();
  for(const {person,index} of changes){
   if(hope[person]===cfg.hope[person])hope[person]=hope[person].slice();
   hope[person][index]='';
  }
  const next={...cfg,hope};
  tested++;
  post({type:'progress',tested,label:depth+'件変更（'+changes.map(c=>c.title).join('、')+'）'});
  const result=optimize(next,highs,{count:1,deadline:Math.min(end,performance.now()+15000)});
  const roster=result.rosters?.find(r=>r.verified);
  if(roster){
   const label=changes.map(c=>c.title+'：'+c.value+' → '+roster.values[c.person][c.index]).join('、');
   repairs.push({cfg:next,roster,label,count:depth});
   if(depth===1)singles.add(changes[0]);
   if(repairs.length===3)return summary('成立する修正案を3案確認しました。');
  }else if(!['inputError','conflict'].includes(result.failureKind))unknown++;
 }
 return summary(repairs.length?'成立する修正案を選んでください。':tested?'試した変更では成立を確認できませんでした。':'変更できる希望休・固定勤がありません。');
}
