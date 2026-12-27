'use client';
import {useState} from 'react';
import type defaults from '../lib/defaults';
import {nameWarning} from '../lib/staff-names';
type Cfg=typeof defaults;
export default function StaffNameInput({staff,index,onSave}:{staff:Cfg['staff'];index:number;onSave:(name:string)=>void}){
 const [draft,setDraft]=useState<string|null>(null);
 const value=draft??staff[index].name;
 const warning=nameWarning(staff,index,value);
 const warningId='staff-name-warning-'+index;
 return <>
  <input aria-label={`職員${index+1}氏名`} value={value}
   aria-invalid={!!warning} aria-describedby={warning?warningId:undefined}
   onChange={e=>setDraft(e.target.value)}
   onKeyDown={e=>{
    if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur();
    if(e.key==='Escape'&&!e.nativeEvent.isComposing)setDraft(null);
   }}
   onBlur={()=>{
    if(draft!==null&&!warning&&value.trim()!==staff[index].name)onSave(value.trim());
    setDraft(null);
   }}/>
  {warning&&<span role="alert" id={warningId} className="staff-name-warning">{warning}</span>}
 </>;
}

