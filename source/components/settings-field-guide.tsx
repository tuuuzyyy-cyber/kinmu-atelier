'use client';
import {guideRange} from '../lib/guide-range';
import {useGuidePopup} from './use-guide-popup';
import {useEffect,useState,useRef} from 'react';

const selectors:Record<string,string>={
 basic:'#workspace-team, [data-guide-settings] > .form-grid > label:not(:has(.weight-row)), .weight-row input, .rest-interval-row label, .rest-count-fields > label, .date-picker-pair > section, .reduction-settings > :first-child',
 staff:'.config-table > tbody > tr > td > :is(input:not([readonly]),select):not(:disabled), .config-table .annual-count-lock input',
 duty:'.weekday-add, .duty-settings tbody td:has(input), .duty-settings tbody td:has(select)',
};

function fieldName(el:HTMLElement){
 if(el.closest('.annual-count-lock'))return el.getAttribute('aria-label')||'年休回数を固定';
 if(el.matches('.weight-row input'))return el.getAttribute('aria-label')||'優先度の強さ';
 if(el.id==='workspace-team')return '設定・勤務表の班';
 const cell=el.closest('td');
 if(cell){
  const row=cell.parentElement;
  const person=row?.querySelector<HTMLInputElement>('input[type="text"],input:not([type])')?.value;
  const column=cell.closest('table')?.tHead?.rows[0]?.cells[cell.cellIndex]?.textContent?.trim();
  return [person,column||el.querySelector('input,select')?.getAttribute('aria-label')].filter(Boolean).join(' · ')||'表の入力欄';
 }
 return el.querySelector('h3,h4,legend')?.textContent||el.firstChild?.textContent?.trim()||'入力欄';
}

function fieldHint(name:string,setting:string){
 if(name.includes('年休回数を固定'))return 'チェックすると、その職員の作成期間中の年休・計年が、選んだ回数と一致する案だけを採用します。';
 const hints:[RegExp,string][]=[
  [/設定・勤務表の班/,'勤務表を作成する班を選びます。'],[/開始日/,'勤務表の最初の日曜日を選びます。'],
  [/終了日/,'勤務表の最終日を選びます。'],[/作成日/,'勤務表に記載する作成日を選びます。'],
  [/年休/,'作成期間中の年休回数を設定します。'],[/探索/,'勤務表の作成に使える秒数を入力します。'],
  [/廃休|買上/,'職員1人あたりの上限回数を入力します。空欄はおまかせです。'],
  [/級の強さ/,'この級の配置希望をどのくらい優先するか、1～100の整数で入力します。'],
  [/寄せたい/,'補助を優先して配置する曜日を選びます。'],[/最小|最大/,'単休と単休の間に空ける日数を入力します。'],
  [/祝日/,'祝日として扱う日を選びます。'],[/増区|補助を残す/,'日付を選び、カレンダー下の最低人数を変更します。'],
  [/欠区|減区/,'日付と休止する担務を選び、保存します。'],[/曜日を追加/,'平日と異なる配置にする曜日を選びます。']
 ];
 if(setting==='basic'||name==='曜日を追加')for(const [pattern,hint] of hints)if(pattern.test(name))return hint;
 return setting==='staff'?'この職員の該当項目を設定します。':setting==='duty'?'担務名を入力するか、この曜日に必要な担務を選びます。':'この項目の値を設定します。';
}

export default function SettingsFieldGuide({setting,index,setIndex,onBack,onNext,onPass,onList}:{setting:string;index:number;setIndex:(i:number)=>void;onBack?:()=>void;onNext:()=>void;onPass:()=>void;onList:()=>void}){
 const {popupRef,popupClass,positionPopup,inDock}=useGuidePopup();
 const nextRef=useRef(onNext);
 nextRef.current=onNext;
 const [info,setInfo]=useState({name:'',count:0,range:''});
 useEffect(()=>{
  let active:HTMLElement|undefined;
  function refresh(){
  const elements=Array.from(document.querySelectorAll<HTMLElement>(selectors[setting]));
  const target=elements[Math.min(index,elements.length-1)];
  if(index>=elements.length&&elements.length){setIndex(elements.length-1);return}
  if(!target){active?.classList.remove('guide-field-active');active=undefined;setInfo({name:'入力欄なし',count:0,range:''});return}
  const name=fieldName(target),range=guideRange(target);
  setInfo(old=>old.name===name&&old.count===elements.length&&old.range===range?old:{name,count:elements.length,range});
  if(target===active)return;
  active?.classList.remove('guide-field-active');active=target;
  target.classList.add('guide-field-active');
  target.scrollIntoView({block:'center',inline:setting==='staff'?'center':'nearest',behavior:'instant'});
  positionPopup(target);
  if(setting==='staff'){
   // The name column can be sticky even while the table is scrolled to the right.
   if(target.closest('td')?.cellIndex===0){
    const viewport=target.closest('.table-scroll');
    if(viewport)viewport.scrollLeft=0;
   }
   target.focus({preventScroll:true});
  }
  }
  function advance(){
   const count=document.querySelectorAll(selectors[setting]).length;
   if(index+1<count)setIndex(index+1);else nextRef.current();
  }
  function commit(e:Event){
   const el=e.target;
   if(!(el instanceof HTMLElement)||!active)return;
   if(e.type==='click'){
    const button=el.closest<HTMLElement>('[data-guide-commit]');
    if(!button)return;
    const group=button.dataset.guideCommit;
    if(!active.contains(button)&&!(group==='reduction'&&active.parentElement?.contains(button)&&active.closest('.reduction-settings')))return;
   }else{
    if(!active.contains(el)||el.closest('dialog')||!(el instanceof HTMLInputElement||el instanceof HTMLSelectElement)||!el.validity.valid)return;
   }
   advance();
  }
  function followNumericField(e:FocusEvent){
   const input=e.target;
   if(!(input instanceof HTMLInputElement)||input.type!=='number'||active?.contains(input))return;
   const indexOfField=Array.from(document.querySelectorAll(selectors[setting])).findIndex(el=>el.contains(input));
   if(indexOfField>=0)setIndex(indexOfField);
  }
  function enter(e:KeyboardEvent){
   if(e.key==='Enter'&&!e.isComposing&&e.target instanceof HTMLInputElement&&active?.contains(e.target)&&!e.target.closest('dialog'))e.target.blur();
  }
  refresh();
  document.addEventListener('focusin',followNumericField);
  document.addEventListener('change',commit,true);
  document.addEventListener('click',commit,true);
  document.addEventListener('keydown',enter,true);
  const observer=new MutationObserver(refresh);
  const section=document.querySelector('[data-guide-settings]');
  if(section)observer.observe(section,{childList:true,subtree:true,attributeFilter:['min','max','disabled']});
  return ()=>{document.removeEventListener('focusin',followNumericField);document.removeEventListener('change',commit,true);document.removeEventListener('click',commit,true);document.removeEventListener('keydown',enter,true);observer.disconnect();active?.classList.remove('guide-field-active')};
 },[setting,index,positionPopup]);
 return inDock(<aside ref={popupRef} className={popupClass} aria-label="配置設定の入力案内">
  <strong aria-live="polite">入力欄 {index+1}/{info.count||'…'}　{info.name}</strong>
  <p>{fieldHint(info.name,setting)}{info.range&&<><br/>{info.range}</>}</p>
  <div className="guide-actions" onMouseDown={e=>{if((e.target as HTMLElement).closest('button'))e.preventDefault()}}>
   <button className="button secondary" disabled={!index&&!onBack} onClick={()=>index?setIndex(index-1):onBack?.()}>戻る</button>
   <button className="button primary" onClick={()=>index+1<info.count?setIndex(index+1):onNext()}>{index+1<info.count?'次の入力欄':'次の手順'}</button>
   <button className="button secondary" onClick={()=>index+1<info.count?setIndex(index+1):onNext()}>この欄をパス</button>
   <button className="button secondary" onClick={onPass}>画面全体をパス</button>
   <button className="button secondary" onClick={onList}>手順一覧</button>
  </div>
 </aside>);
}
