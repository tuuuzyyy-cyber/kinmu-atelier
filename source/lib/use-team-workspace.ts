'use client';
import type {Roster} from './roster-types';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import defaults from './defaults';
import {migrateLegacy,readWorkspace,addTeam,renameTeam} from './team-workspace.mjs';
import {readLocal,writeLocal} from './local-db';
type Cfg=typeof defaults;
type Team={id:string;name:string;cfg:Cfg;rosters:Roster[];snapshot:string;summary:string};
type Workspace={format:string;activeId:string;teams:Team[]};
export default function useTeamWorkspace(){
 const [workspace,setWorkspace]=useState<Workspace>(()=>migrateLegacy({cfg:defaults,rosters:[],snapshot:'',summary:''}));
 const [hydrated,setHydrated]=useState(false),[saved,setSaved]=useState(false),[loadError,setLoadError]=useState('');
 const [saveError,setSaveError]=useState(''),[saveAttempt,setSaveAttempt]=useState(0);
 const [recoveryData,setRecoveryData]=useState<unknown>(undefined);
 const revision=useRef(0),queue=useRef(Promise.resolve());
 useEffect(()=>{
  let active=true,stage:'storage'|'format'='storage';
  readLocal().then(raw=>{
   if(!active)return;
   if(raw!==undefined){stage='format';setRecoveryData(raw);setWorkspace(readWorkspace(raw));}
   setRecoveryData(undefined);setHydrated(true);
  }).catch((error:unknown)=>{
   if(!active)return;
   const name=error instanceof Error?error.name:'UnknownError';
   setLoadError(stage==='format'
    ?'保存データは取得できましたが、内容の整合性を確認できません。既存データは上書きしません。「保存データを退避」で元データを保存できます。'
    :'端末内の保存領域を開けませんでした（'+name+'）。同じサイトの別タブを閉じて再読み込みしてください。既存データは上書きしません。');
  });
  return()=>{active=false};
 },[]);
 useLayoutEffect(()=>{
  if(!hydrated||loadError)return;
  setSaved(false);setSaveError('');
  const id=++revision.current;
  queue.current=queue.current.then(async()=>{
   if(id!==revision.current)return;
   try{
    await writeLocal(workspace);
    if(id===revision.current)setSaved(true);
   }catch{
    if(id===revision.current)setSaveError('端末内に保存できませんでした。再試行するか、現在の入力をJSONで保存できます。');
   }
  });
 },[workspace,hydrated,loadError,saveAttempt]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(hydrated&&!saved){e.preventDefault();e.returnValue=''}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[hydrated,saved]);
 const active=workspace.teams.find(t=>t.id===workspace.activeId)!;
 function update<K extends 'cfg'|'rosters'|'snapshot'|'summary'>(key:K,value:Team[K]|((old:Team[K])=>Team[K])){if(!hydrated||loadError)return;const id=workspace.activeId;setWorkspace(w=>({...w,teams:w.teams.map(t=>t.id===id?{...t,[key]:typeof value==='function'?(value as (old:Team[K])=>Team[K])(t[key]):value}:t)}))}
 return {workspace,active,hydrated,saved,loadError,saveError,retrySave:()=>setSaveAttempt(n=>n+1),recoveryData,setCfg:(v:Cfg|((old:Cfg)=>Cfg))=>update('cfg',v),setRosters:(v:Roster[])=>update('rosters',v),setSnapshot:(v:string)=>update('snapshot',v),setSummary:(v:string)=>update('summary',v),switchTeam:(id:string)=>setWorkspace(w=>({...w,activeId:id})),createTeam:(name:string,withStaff:boolean)=>setWorkspace(addTeam(workspace,name,withStaff)),rename:(name:string)=>setWorkspace(renameTeam(workspace,name)),restoreWorkspace:(v:unknown)=>{const next=readWorkspace(v);setWorkspace(next);setLoadError('');setRecoveryData(undefined);setHydrated(true)}};
}
