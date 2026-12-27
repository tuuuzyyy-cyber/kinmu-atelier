'use client';
import {useState} from 'react';
import {RotateCcw} from 'lucide-react';
export default function ClearInputsControl({count,team,from,to,detail,reason,onClear}:{count:number;team:string;from:string;to:string;detail:string;reason:string;onClear:()=>void}){
 const [confirming,setConfirming]=useState(false);
 return <div className="hope-clear-control">
  <div className="hope-actions"><span className="status-badge">{count}件入力済み</span>
   <button type="button" className="button secondary" disabled={!!reason} aria-expanded={confirming&&!reason} onClick={()=>setConfirming(v=>!v)}><RotateCcw size={16}/>入力をクリア</button>
  </div>
  {reason&&<small>{reason}</small>}
  {confirming&&!reason&&<div role="group" aria-label="入力のクリア確認" className="hope-clear-confirm">
   <p><strong>{team}の{count}件をクリアしますか？</strong><br/>{from} ～ {to} の{detail}</p>
   <div><button type="button" className="button secondary" onClick={()=>setConfirming(false)}>キャンセル</button>
   <button type="button" className="button primary" onClick={()=>{setConfirming(false);onClear()}}>{count}件をクリアする</button></div>
  </div>}
 </div>
}
