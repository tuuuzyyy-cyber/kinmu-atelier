'use client';
import {useEffect,useRef,useState} from 'react';
import {dayCapacity} from '../lib/day-capacity.mjs';
import {repairDateLabel} from '../lib/roster-repair.mjs';
import {weeklyCapacity} from '../public/optimizer/diagnostic-checks.mjs';
import {flexibleRestDisplay} from '../public/roster-rules.mjs';
import type {Config} from './staffing-input-rules';

import type {Roster} from '../lib/roster-types';
export type VerifiedRepair={cfg:Config;roster:Roster;label:string;count:number};

export default function RepairDiagnosis({cfg,preferred,onApply}:{onApply:(repair:VerifiedRepair)=>void;cfg:Config;preferred:{day:number;person:number}[]}){
 const [repairs,setRepairs]=useState<VerifiedRepair[]>([]);
 const [checks,setChecks]=useState<string[]>([]);
 const [daily,setDaily]=useState<string[]>([]);
 const [weeks,setWeeks]=useState<ReturnType<typeof weeklyCapacity>>([]);
 const worker=useRef<Worker|null>(null);
 const [message,setMessage]=useState('');
 const [running,setRunning]=useState(false);
 useEffect(()=>()=>{worker.current?.terminate();worker.current=null},[]);
 function finish(text:string){
  worker.current?.terminate();worker.current=null;setRunning(false);setMessage(text);
 }
 function start(){
  setRepairs([]);
  setChecks([]);
  setWeeks([]);
  setDaily([]);
  try{
   const shortages=dayCapacity(cfg).flatMap((check,i)=>check.level==='short'
    ?[repairDateLabel(cfg.startNum+i)+' '+check.reason]:[]);
   setDaily(shortages);
   setWeeks(weeklyCapacity(cfg));
   const w=new Worker(new URL('optimizer/diagnosis-worker.mjs?v=3', document.baseURI),{type:'module'});
   worker.current=w;setRunning(true);setMessage('原因を試算中…');
   w.onmessage=({data})=>{
    if(worker.current!==w)return;
    if(data.checks)setChecks(data.checks);
    if(data.type==='checks')return;
    if(data.type==='progress'){setMessage(data.tested+'件目を試算中：'+data.label);return}
    setRepairs((data.repairs??[]).filter((r:VerifiedRepair)=>r.roster?.verified===true));
    finish(data.message+(data.tested?'（試算'+data.tested+'件、判定保留'+data.unknown+'件）':''));
   };
   w.onerror=()=>finish('診断を実行できませんでした。');
   w.postMessage({cfg,preferred});
  }catch{finish('診断を開始できませんでした。')}
 }
 return <div className="diagnosis">
  <button type="button" className="button secondary" onClick={running?()=>finish('診断を中止しました。'):start}>
   {running?'診断を中止':'原因を絞り込む'}
  </button>
  <p>診断時間の上限は{Math.max(60,cfg.searchLimitSeconds??60)}秒です。途中で中止できます。</p>
  <p role="status">{flexibleRestDisplay(message)||'希望休・指定勤と年休の回数固定を合わせて2件まで変更し、成立する案を探します。'}</p>
  {weeks.length>0&&<>
   <strong>担当可否・固定指定</strong>
   {daily.length?daily.map(line=><p key={line}>{flexibleRestDisplay(line)}</p>):<p>日ごとの担務・補助に必要な候補者はそろっています。</p>}
   <strong>週ごとの必要人数と配置上限</strong>
   {weeks.map(w=><p key={w.week}>第{w.week}週　必要{w.required}人日／最大{w.capacity}人日
    {w.shortage>0&&<b>（少なくとも{w.shortage}人日不足）</b>}</p>)}
   <p>1人日は1人の1日分です。上限は週休・非番と指定を考慮した概算で、連勤や期間全体の回数制限でさらに減る場合があります。</p>
  </>}
  {checks.length>0&&<>
   <strong>条件別の試算</strong>
   <p>各行は元の入力から別々に試した結果です。設定は保存されません。</p>
   {checks.map((line,i)=><p key={i}>{flexibleRestDisplay(line)}</p>)}
  </>}
  {repairs.map((repair,i)=><div key={i}>
   <strong>成立確認済み・案{i+1}（{repair.count}件変更）</strong>
   <p>{flexibleRestDisplay(repair.label)}</p>
   <button type="button" disabled={running} className="button primary" onClick={()=>onApply(repair)}>この案を反映</button>
  </div>)}
 </div>;
}
