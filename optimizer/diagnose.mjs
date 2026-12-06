import {optimize,searchLimitSeconds} from './solve.mjs';
import {targetIssue} from './rest-targets.mjs';

export function* scenarios(cfg,preferred=[]){
 const caps=[];
 for(const kind of ['廃休','買上']){
  const current=cfg.restTargets?.[kind];
  const max=Math.ceil((cfg.endNum-cfg.startNum+1)/7);
  if(current==null||current>=max)continue;
  caps.push([kind,current,max]);
  for(const limit of new Set([current+1,max])){
   yield {label:kind+'の1人上限を'+current+'回から'+limit+'回に変更',cfg:{...cfg,restTargets:{...cfg.restTargets,[kind]:limit}}};
  }
 }
 if(caps.length===2){
  const limits=Object.fromEntries(caps.map(([kind,,max])=>[kind,max]));
  yield {label:'廃休・買上の1人上限を両方とも'+caps[0][2]+'回に変更',cfg:{...cfg,restTargets:limits}};
 }
 const seen=new Set();
 function* requests(){
  yield* preferred;
  for(const [person,row] of cfg.hope.entries())
   for(let i=0;i<row.length;i++)if(row[i])yield {person,day:cfg.startNum+i};
 }
 for(const {day,person} of requests()){
  const key=person+':'+day,i=day-cfg.startNum;
  if(seen.has(key)||day>cfg.endNum||!cfg.hope[person]?.[i]||cfg.rosterLocks?.[day]?.length)continue;
  seen.add(key);
  const hope=cfg.hope.slice();hope[person]=hope[person].slice();hope[person][i]='';
  const date=new Date(day*86400000);
  yield {label:(date.getUTCMonth()+1)+'/'+date.getUTCDate()+' '+cfg.staff[person].name+'さんの「'+cfg.hope[person][i]+'」を自動配置に変更',cfg:{...cfg,hope}};
 }
}

export function diagnose(cfg,preferred,highs,post){
 const end=performance.now()+searchLimitSeconds(cfg)*1000;
 let tested=0,unknown=0;
 for(const scenario of scenarios(cfg,preferred)){
  if(end-performance.now()<1000)return {message:'診断時間に達しました。未試算の候補があります。',tested,unknown};
  tested++;
  post({type:'progress',label:scenario.label,tested});
  if(targetIssue(scenario.cfg))continue;
  const result=optimize(scenario.cfg,highs,{count:1,deadline:Math.min(end,performance.now()+15000)});
  const roster=result.rosters?.find(r=>r.verified);
  if(roster)return {repair:{cfg:scenario.cfg,roster,label:scenario.label},message:'成立を確認：'+scenario.label,tested,unknown};
  if(!['inputError','conflict'].includes(result.failureKind))unknown++;
 }
 return {message:tested?'試した変更では成立を確認できませんでした。':'試算できる上限・希望休・固定勤の候補がありません。',tested,unknown};
}
