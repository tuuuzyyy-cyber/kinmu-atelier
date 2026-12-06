'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Maximize2,Minimize2} from 'lucide-react';
import {useAxisScroll} from '../hooks/use-axis-scroll';

export default function TableViewport({title,className='',children}:{title:string;className?:string;children:ReactNode}){
 const [expanded,setExpanded]=useState(false);
 const scroll=useAxisScroll(expanded);
 const root=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  if(!expanded)return;
  const previous=document.body.style.overflow;
  document.body.style.overflow='hidden';
  toggle.current?.focus({preventScroll:true});
  function keydown(e:KeyboardEvent){
   if(document.querySelector('.modal-backdrop, [data-slot="dialog-content"][data-state="open"], [data-slot="alert-dialog-content"][data-state="open"]'))return;
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setExpanded(false);return;}
   if(e.key!=='Tab')return;
   const items=Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')||[]).filter(el=>el.getClientRects().length>0);
   const first=items[0],last=items[items.length-1];
   if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
   else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
  }
  document.addEventListener('keydown',keydown);
  return()=>{document.body.style.overflow=previous;document.removeEventListener('keydown',keydown);toggle.current?.focus({preventScroll:true});};
 },[expanded]);
 return <div ref={root} className={'table-viewport'+(expanded?' table-expanded':'')} role={expanded?'dialog':undefined} aria-modal={expanded?true:undefined} aria-label={expanded?title:undefined}>
  <div className="table-view-toolbar"><span>{expanded?title+'（操作中は縦・横の一方向に固定）':'表の中を上下・左右にスクロールできます'}</span><button ref={toggle} type="button" className="button secondary" aria-label={`${title}：${expanded?'元の表示に戻す':'表を広げる'}`} aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?<Minimize2 size={16}/>:<Maximize2 size={16}/>} {expanded?'元の表示に戻す':'表を広げる'}</button></div>
  <div ref={scroll} className={'table-scroll '+className} role="region" aria-label={title+'のスクロール領域'} tabIndex={0}>{children}</div>
 </div>;
}
