import {optimize,searchLimitSeconds} from './solve.mjs';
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

export function diagnose(cfg,preferred,highs,post){
 const end=performance.now()+searchLimitSeconds(cfg)*1000;
 const repairs=[],singles=new Set();
 let tested=0,unknown=0,depth=0;
 const summary=message=>({repairs,tested,unknown,message});
 const issue=targetIssue(cfg);
 if(issue)return summary(issue+' 希望休・固定勤の解除だけでは解消できません。');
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
