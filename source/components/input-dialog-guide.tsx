'use client';

import GuideExplanation from './guide-explanation';
import {guideRange} from '../lib/guide-range';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';

export default function InputDialogGuide(){
 const panel=useRef<HTMLElement>(null);
 useLayoutEffect(()=>{
  const dialog=panel.current?.closest<HTMLElement>('[role="dialog"]');
  if(!dialog)return;
  const viewport=window.visualViewport;
  const menu=document.querySelector('.bottom-bar');
  function resize(){
   if(!dialog)return;
   const top=viewport?.offsetTop??0;
   const bottom=Math.min(top+(viewport?.height??window.innerHeight),menu?.getBoundingClientRect().top??window.innerHeight)-8;
   dialog.style.setProperty('--dialog-bottom',(window.innerHeight-bottom)+'px');
   dialog.style.setProperty('--dialog-height',Math.max(0,bottom-top-8)+'px');
  }
  resize();
  window.addEventListener('resize',resize);
  viewport?.addEventListener('resize',resize);
  viewport?.addEventListener('scroll',resize);
  return ()=>{
   window.removeEventListener('resize',resize);
   viewport?.removeEventListener('resize',resize);
   viewport?.removeEventListener('scroll',resize);
  };
 },[]);
 const [fields,setFields]=useState<HTMLElement[]>([]);
 const [selected,setSelected]=useState<HTMLElement|null>(null);
 const [paused,setPaused]=useState(false);
 const index=Math.max(0,fields.indexOf(selected!));
 const field=fields[index];
 const [range,setRange]=useState('');
 useEffect(()=>{
  const refresh=()=>setRange(guideRange(field));
  refresh();
  if(!field)return;
  const observer=new MutationObserver(refresh);
  observer.observe(field,{attributeFilter:['min','max']});
  return ()=>observer.disconnect();
 },[field]);
 useEffect(()=>{
  const dialog=panel.current?.closest('[role="dialog"]');
  if(!dialog)return;
  function refresh(){
   const items=Array.from(dialog!.querySelectorAll<HTMLElement>('[data-dialog-hint]'));
   setFields(prev=>prev.length===items.length&&prev.every((el,i)=>el===items[i])?prev:items);
  }
  refresh();
  const observer=new MutationObserver(refresh);
  observer.observe(dialog,{childList:true,subtree:true});
  return ()=>observer.disconnect();
 },[]);
 useEffect(()=>{
  if(!field||paused)return;
  field.classList.add('guide-field-active');
  field.setAttribute('aria-describedby','input-dialog-hint');
  const scroller=field.closest<HTMLElement>('[role="dialog"] > .unified-input-form');
  function reveal(){
   if(!scroller||!field)return;
   const area=scroller.getBoundingClientRect(),box=field.getBoundingClientRect();
   if(box.top<area.top+4||box.bottom>area.bottom-4)
    scroller.scrollBy({top:box.top-area.top-Math.max(4,(area.height-box.height)/2),behavior:'instant'});
  }
  reveal();
  const observer=new ResizeObserver(reveal);
  if(scroller)observer.observe(scroller);
  return ()=>{observer.disconnect();field.classList.remove('guide-field-active');field.removeAttribute('aria-describedby')};
 },[field,paused]);
 return <aside ref={panel} className="dialog-guide" aria-label="入力画面の使い方">
  {paused?<button type="button" className="button secondary" onClick={()=>{setSelected(null);setPaused(false)}}>説明をもう一度見る</button>:<>
   <GuideExplanation key={index+String(field?.dataset.dialogHint)} detail={field?.dataset.dialogDetail||''}><p id="input-dialog-hint" aria-live="polite"><strong>{index+1} / {fields.length||1}　</strong>{field?.dataset.dialogHint}{range&&<><br/>{range}</>}</p></GuideExplanation>
   <div className="guide-actions">
    <button type="button" className="button secondary" disabled={!index} onClick={()=>setSelected(fields[index-1])}>戻る</button>
    {index+1<fields.length&&<button type="button" className="button primary" onClick={()=>setSelected(fields[index+1])}>次へ</button>}
    <button type="button" className="button secondary" onClick={()=>setPaused(true)}>説明を閉じる</button>
   </div>
  </>}
 </aside>;
}
