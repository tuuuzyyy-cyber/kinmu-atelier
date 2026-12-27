'use client';
import {AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogTitle,AlertDialogTrigger} from './ui/alert-dialog';
import TableViewport from './table-viewport';
import {Plus,RotateCcw} from 'lucide-react';
const weekdayOptions=[1,2,3,4,5];
const weekdayLabel=(day:number)=>'日月火水木金土'[day]+'曜日';
import type {SettingsProps,DeleteSetting} from '../lib/settings-types';
type Props=SettingsProps & {MAX_DUTIES:number;canAddDuty:boolean;addDuty:()=>void;requestDeletion:DeleteSetting;deletedDuty:{teamId:string;name:string;after:string}|null;undoDuty:()=>void};
export default function DutySettings({cfg,edit,active,inputsDisabled,MAX_DUTIES,canAddDuty,addDuty,requestDeletion,deletedDuty,undoDuty}:Props){
 return (
 <section data-guide-settings className="settings-card">
    <div className="section-title">
    <details className="section-help"><summary>
    <h2>曜日別の配置担務</h2><span className="section-help-arrow" aria-hidden="true">▶︎</span></summary><p>チェックした担務に1人ずつ配置します。曜日を追加すると、平日共通の設定をその曜日だけ上書きできます。祝日は曜日より優先します。担務は最大{MAX_DUTIES}種類まで登録できます（現在{cfg.duty.length}種類）。</p></details><AlertDialog>
  <AlertDialogTrigger asChild>
    <button type="button" className="button secondary" disabled={!canAddDuty}><Plus size={16}/>担務追加</button></AlertDialogTrigger>
  <AlertDialogContent className="delete-confirmation">
   <AlertDialogTitle>担務を追加しますか？</AlertDialogTitle>
   <AlertDialogDescription>「{active.name}」に担務を1種類追加します。</AlertDialogDescription>
   <AlertDialogFooter>
    <AlertDialogCancel>キャンセル</AlertDialogCancel>
    <AlertDialogAction disabled={!canAddDuty} onClick={addDuty}>追加する</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog></div>
 <label className="weekday-add">曜日を追加
  <select aria-label="曜日を追加" value="" disabled={weekdayOptions.every(day=>cfg.weekdayDuties?.[day])} onChange={e=>{
   const day=Number(e.target.value);
   if(weekdayOptions.includes(day))edit(n=>{n.weekdayDuties={...n.weekdayDuties,[day]:n.wd.slice()}});
  }}>
   <option value="" disabled>曜日を選択</option>
   {weekdayOptions.filter(day=>!cfg.weekdayDuties?.[day]).map(day=>
    <option key={day} value={day}>{weekdayLabel(day)}</option>)}
  </select>
 </label>
 <TableViewport title="曜日別の配置担務（担務名列固定）" className="duty-config-scroll">
    <table className="duty-settings">
    <thead>
    <tr>
    <th>担務名</th>
    <th>平日</th>{weekdayOptions.filter(day=>cfg.weekdayDuties?.[day]).map(day=>(
  <th key={day}>{weekdayLabel(day)}
   <button type="button" className="weekday-remove" aria-label={weekdayLabel(day)+'を平日共通に戻す'} onClick={()=>edit(n=>{delete n.weekdayDuties?.[day]})}>共通に戻す</button>
  </th>
 ))}<th>土曜日</th>
    <th>日曜日</th>
    <th>祝日</th>
    <th>操作</th></tr></thead>
    <tbody>{cfg.duty.map((d,i)=>
    <tr key={i}>
    <td>
    <input aria-label={`担務${i+1}名称`} value={d} onChange={e=>edit(n=>{n.duty[i]=e.target.value})}/></td>{(['wd',...weekdayOptions.filter(day=>cfg.weekdayDuties?.[day]),'sat','sun','holDuty'] as const).map(k=>
    <td key={k}>
    <input type="checkbox" aria-label={`${d} ${typeof k==='number'?weekdayLabel(k):k}に配置`} checked={typeof k==='number'?!!cfg.weekdayDuties?.[k]?.[i]:cfg[k][i]} onChange={e=>edit(n=>{const flags=typeof k==='number'?n.weekdayDuties?.[k]:n[k];if(flags)flags[i]=e.target.checked})}/></td>)}<td>
    <button type="button" className="duty-delete" disabled={inputsDisabled||cfg.duty.length<=1} aria-label={`担務「${d}」を削除`} title={cfg.duty.length<=1?'担務は1種類以上残してください。':`担務「${d}」を削除`} onClick={e=>requestDeletion('duty',i,e.currentTarget)}>削除</button></td></tr>)}</tbody></table></TableViewport>{cfg.duty.length<=1&&<p className="fine muted">担務は1種類以上残してください。</p>}{deletedDuty&&deletedDuty.teamId===active.id&&deletedDuty.after===JSON.stringify(cfg)&&<div className="duty-undo"><span>「{deletedDuty.name}」を削除しました。</span>
    <button type="button" className="button secondary" disabled={inputsDisabled} onClick={undoDuty}><RotateCcw size={15}/>削除を元に戻す</button></div>}</section>
 );
}
