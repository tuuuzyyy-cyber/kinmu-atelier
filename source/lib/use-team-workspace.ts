'use client';
import {AnnualDataError,retention,retainThreeYears,checkValues,prepareTeam,emptyArchive,type Archive,type Entry} from './annual';
import type {Roster} from './roster-types';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import defaults from './defaults';
import {migrateLegacy,validDocument,readWorkspace,addTeam,renameTeam} from './team-workspace.mjs';
import {readLocal,writeLocal,lastRestoreTime} from './local-db';
type Cfg=typeof defaults;
type Team={annual:Archive;id:string;name:string;cfg:Cfg;rosters:Roster[];snapshot:string;summary:string};
export type Workspace={format:string;activeId:string;teams:Team[]};
export function inspectBackup(raw:unknown,keepExisting=false){
 const cleanup:string[]=[];
 const parsed=readWorkspace(raw);
 const legacy=parsed.teams.filter((team:Team)=>team.annual===undefined).map((team:Team)=>team.name);
 for(const team of parsed.teams as Team[]){
  prepareTeam(team,validDocument);
  const message=retention(team.annual)?.message;
  if(message)cleanup.push(team.name+'：'+message);
  if(!keepExisting)team.annual=retainThreeYears(team.annual);
  // A previously generated roster may use a different set of duty names.
  let source=team.cfg;
  if(team.snapshot){
   try{
    const cfg=JSON.parse(team.snapshot);
    if(Array.isArray(cfg?.duty)&&Array.isArray(cfg?.staff))source=cfg;
   }catch{
    // An unreadable snapshot marks the roster stale.
   }
  }
  for(const roster of team.rosters??[])if(roster.verified)checkValues(source,roster);
 }
 return {workspace:parsed as Workspace,legacy:legacy as string[],cleanup};
}
export function readBackup(raw:unknown):Workspace{
 return inspectBackup(raw).workspace;
}
function initialWorkspace():Workspace{
 const w=migrateLegacy({cfg:defaults,rosters:[],snapshot:'',summary:''});
 return {...w,teams:w.teams.map(team=>({...team,annual:emptyArchive()}))};
}
export default function useTeamWorkspace(){
 const [draft,setDraft]=useState<Team|null>(null);
 const [workspace,setWorkspace]=useState<Workspace>(initialWorkspace);
 const [hydrated,setHydrated]=useState(false),[saved,setSaved]=useState(false),[loadError,setLoadError]=useState('');
 const [saveError,setSaveError]=useState(''),[saveAttempt,setSaveAttempt]=useState(0);
 const [recoveryData,setRecoveryData]=useState<unknown>(undefined);
 const [initialCleanup,setInitialCleanup]=useState<string[]>([]);
 function finishCleanup(accept:boolean){
  setInitialCleanup([]);
  if(accept)setWorkspace(w=>({...w,teams:w.teams.map(t=>({...t,annual:retainThreeYears(t.annual)}))}));
 }
 const [restoreTime,setRestoreTime]=useState<number>();
 const restoring=useRef(false);
 const committed=useRef<Workspace|null>(null);
 const revision=useRef(0),queue=useRef(Promise.resolve());
 useEffect(()=>{
  let active=true,stage:'storage'|'format'='storage';
  lastRestoreTime().then(time=>{if(active)setRestoreTime(time)}).catch(()=>{});
  readLocal().then(raw=>{
   if(!active)return;
   if(raw!==undefined){
    stage='format';setRecoveryData(raw);
    const {workspace:loaded,legacy,cleanup}=inspectBackup(raw,true);
    setInitialCleanup(cleanup);
    if(!legacy.length){committed.current=loaded;setSaved(true)}
    setWorkspace(loaded);
   }
   else setWorkspace(readBackup(migrateLegacy({cfg:defaults,rosters:[],snapshot:'',summary:''})));
   setRecoveryData(undefined);setHydrated(true);
  }).catch((error:unknown)=>{
   if(!active)return;
   const name=error instanceof Error?error.name:'UnknownError';
   setLoadError(stage==='format'
    ?'保存データの確認で止まったため、編集と自動保存を停止しています。'+
     (error instanceof AnnualDataError?error.message:error instanceof Error&&error.message==='Invalid teams'?'班の設定または勤務表の形式を確認できません。':'保存形式を確認できません。')+
     '元データは上書きしていません。まず「保存データを退避」でコピーを保存してください。'
    :'端末内の保存領域を開けませんでした（'+name+'）。同じサイトの別タブを閉じて再読み込みしてください。既存データは上書きしません。');
  });
  return()=>{active=false};
 },[]);
 useLayoutEffect(()=>{
  if(!hydrated||loadError||committed.current===workspace)return;
  setSaved(false);setSaveError('');
  const id=++revision.current;
  queue.current=queue.current.then(async()=>{
   if(id!==revision.current)return;
   try{
    await writeLocal(workspace);
    committed.current=workspace;
    if(id===revision.current)setSaved(true);
   }catch(error){
    if(id===revision.current)setSaveError(error instanceof Error&&error.message.includes('別のタブ')?error.message:'端末内に保存できませんでした。再試行するか、現在の入力をJSONで保存できます。');
   }
  });
 },[workspace,hydrated,loadError,saveAttempt]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(hydrated&&!saved){e.preventDefault();e.returnValue=''}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[hydrated,saved]);
 const live=workspace.teams.find(t=>t.id===workspace.activeId)!;
 const active=draft??live;
 function update<K extends 'cfg'|'rosters'|'snapshot'|'summary'|'annual'>(key:K,value:Team[K]|((old:Team[K])=>Team[K])){
  if(!hydrated||loadError)return;
  const apply=(t:Team)=>({...t,[key]:typeof value==='function'?(value as (old:Team[K])=>Team[K])(t[key]):value});
  if(draft&&key!=='annual'){
   setDraft(t=>t?apply(t):null);
   return;
  }
  setWorkspace(w=>({...w,teams:w.teams.map(t=>t.id===live.id?apply(t):t)}));
 }
 async function restoreWorkspace(next:Workspace){
  if(restoring.current||(!hydrated&&!loadError))throw Error('読み込み中です。');
  restoring.current=true;
  try{
   await queue.current;
   const time=Date.now();
   // Keep damaged storage separate from the last usable rollback point.
   if(loadError)await writeLocal(next,{recovery:true});
   else await writeLocal(next,{previous:workspace,time});
   if(!loadError)setRestoreTime(time);
   committed.current=next;
   setDraft(null);setWorkspace(next);setLoadError('');setSaveError('');
   setRecoveryData(undefined);setHydrated(true);setSaved(true);
  }finally{restoring.current=false}
 }
 function openHistory(entry:Entry){
  setDraft({...live,cfg:entry.cfg,rosters:[entry.roster],snapshot:JSON.stringify(entry.cfg),summary:'記録済みの勤務表'});
 }
 return {initialCleanup,finishCleanup,workspace,active,editing:!!draft,openHistory,closeHistory:()=>setDraft(null),setAnnual:(v:Archive)=>update('annual',v),hydrated,saved,loadError,saveError,retrySave:()=>setSaveAttempt(n=>n+1),recoveryData,setCfg:(v:Cfg|((old:Cfg)=>Cfg))=>update('cfg',v),setRosters:(v:Roster[])=>update('rosters',v),setSnapshot:(v:string)=>update('snapshot',v),setSummary:(v:string)=>update('summary',v),switchTeam:(id:string)=>setWorkspace(w=>({...w,activeId:id})),createTeam:(name:string,withStaff:boolean)=>setWorkspace(inspectBackup(addTeam(workspace,name,withStaff),true).workspace),rename:(name:string)=>setWorkspace(renameTeam(workspace,name)),restoreWorkspace,restoreTime};
}
