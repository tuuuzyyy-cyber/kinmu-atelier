import {targetIssue} from '../public/optimizer/rest-targets.mjs';
import {isAnnualLeave} from '../public/optimizer/input.mjs';
import {canRequestAnnualLeave} from '../components/staffing-input-rules';
import {dayLabel} from './roster-display';
import {nameWarning} from './staff-names';
import type {Cfg} from './settings-types';

// Preserve the order of messages and whether they appear on the current screen.
export function generationCheck(cfg:Cfg,validStart:boolean,validDays:boolean,annualWarnings:string[],ready:boolean){
  const nd=cfg.endNum-cfg.startNum+1;
  if(!validStart)return {field:true,message:'勤務開始日は日曜日を選択してください。'};
  if(![cfg.nLeave,cfg.patMin,cfg.patMax].every(Number.isInteger)||
    cfg.nLeave<0||cfg.nLeave>4||
    cfg.patMin<1||cfg.patMin>5||cfg.patMax<1||cfg.patMax>5||
    cfg.staff.some(p=>!Number.isInteger(p.leave)||p.leave< -1||p.leave>20)||
    Object.entries(cfg.prioW).some(([k,a])=>a.some(v=>{
     const strength=k==='h'?v/50:v;return !Number.isInteger(strength)||strength<1||strength>100;
    })))return {field:true,message:'回数・日数・優先度は入力欄の範囲内の整数で指定してください。'};
  if(!validDays)return {field:true,message:'作成期間は14～28日にしてください。'};
  if(annualWarnings.length){return {field:false,message:annualWarnings.join('\n')}}
  if(cfg.staff.some((person,i)=>nameWarning(cfg.staff,i,person.name))){
   return {field:true,message:'職員名の空欄・重複を修正してください。'};
  }
  for(let p=0;p<cfg.staff.length;p++)for(let j=0;j<nd;j++)if(isAnnualLeave(cfg.hope[p]?.[j])&&!canRequestAnnualLeave(cfg.startNum+j,cfg.hol)){
   return {field:false,message:`${cfg.staff[p].name}さんの${dayLabel(cfg.startNum+j)}：年休・計年は土日祝に指定できません。`};
  }
  if(!ready)return {field:true,message:'端末内データの読み込み・保存状態を確認してください。'};
  const targetError=targetIssue(cfg);
  if(targetError){return {field:false,message:targetError}}
  return null;
}
