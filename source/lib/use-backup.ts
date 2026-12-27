'use client';
import {useState,useRef,useMemo} from 'react';
import {AnnualDataError} from './annual';
import {readLocal} from './local-db';
import {inspectBackup,type Workspace} from './use-team-workspace';
import {isoDay as iso} from './roster-dates';
import {download} from './download';

export function useBackup(workspace:Workspace,startNum:number,busy:boolean,
 restoreWorkspace:(next:Workspace)=>Promise<void>,onRestored:()=>void,setNotice:(msg:string)=>void){
 const [pendingBackup,setPendingBackup]=useState<({name:string}&ReturnType<typeof inspectBackup>)|null>(null);
 const [restoring,setRestoring]=useState(false);
 const [restoreError,setRestoreError]=useState('');
 const [readingBackup,setReadingBackup]=useState(false);
 const [backupError,setBackupError]=useState(''),[showBackup,setShowBackup]=useState(false);
 const backupText=useMemo(()=>showBackup?JSON.stringify(workspace):'',[workspace,showBackup]);
 const recoveryFile=useRef<HTMLInputElement>(null);
 const pastedBackup=useRef<HTMLTextAreaElement>(null),shownBackup=useRef<HTMLTextAreaElement>(null);
 function prepareBackup(text:string,name:string){
  setBackupError('');
  try{
   const parsed=JSON.parse(text.replace(/^\uFEFF/,''));
   setRestoreError('');
   setPendingBackup({name,...inspectBackup(parsed)});
  }catch(error){
   if(error instanceof AnnualDataError){setBackupError(error.message);return}
   setBackupError('このJSONは読み込めません。勤務のアトリエで保存した全班のバックアップを選ぶか、JSON全文を貼り付けてください。');
  }
 }
 async function restore(f:File){
  setReadingBackup(true);setBackupError('');
  try{prepareBackup(await f.text(),f.name)}
  catch{setBackupError('ファイルを開けませんでした。端末に保存したJSONを選ぶか、中身を貼り付けてください。')}
  finally{setReadingBackup(false)}
 }
 async function reviewPrevious(){
  setReadingBackup(true);setBackupError('');setRestoreError('');
  try{
   const previous=await readLocal('beforeRestore');
   setPendingBackup({name:'復元直前の自動バックアップ',...inspectBackup(previous)});
  }catch{setBackupError('自動バックアップを読み込めません。保存済みのJSONを確認してください。')}
  finally{setReadingBackup(false)}
 }
 async function confirmRestore(){
  if(!pendingBackup||busy||restoring)return;
  setRestoring(true);setRestoreError('');
  try{
   await restoreWorkspace(pendingBackup.workspace);
   setPendingBackup(null);setShowBackup(false);
   if(pastedBackup.current)pastedBackup.current.value='';
   onRestored();setNotice('全班のバックアップを復元しました。');
  }catch(error){
   setRestoreError(error instanceof Error&&error.message.includes('別のタブ')?error.message:
    '保存できなかったため復元を中止しました。端末の空き容量を確認してください。');
  }finally{setRestoring(false)}
 }
 async function exportBackup(){
  const name=`勤務表バックアップ_全班_${iso(startNum)}.json`;
  const json=JSON.stringify(workspace);
  const file=new File([json],name,{type:'application/json'});
  const shareData={files:[file]};
  try{
   if(navigator.share&&navigator.canShare?.(shareData)){
    await navigator.share(shareData);
    return;
   }
  }catch(error){
   if(error instanceof DOMException&&error.name==='AbortError')return;
  }
  download(name,json,'application/json');
 }
 async function copyBackup(){
  try{await navigator.clipboard.writeText(backupText);setNotice('JSONをコピーしました。')}
  catch{shownBackup.current?.focus();shownBackup.current?.select();setNotice('表示されたJSONを手動でコピーできます。')}
 }
 return {pendingBackup,setPendingBackup,restoring,restoreError,readingBackup,backupError,setShowBackup,backupText,
  recoveryFile,pastedBackup,shownBackup,prepareBackup,restore,reviewPrevious,confirmRestore,exportBackup,copyBackup};
}
