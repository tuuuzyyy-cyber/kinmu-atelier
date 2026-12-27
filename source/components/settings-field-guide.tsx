'use client';
import GuideExplanation from './guide-explanation';
import {guideRange} from '../lib/guide-range';
import {useGuidePopup} from './use-guide-popup';
import {useEffect,useState,useRef} from 'react';

const selectors:Record<string,string>={
 backup:'.backup-grid',
 basic:'#workspace-team, [data-guide-settings] > .form-grid > label:not(:has(.weight-row)), .weight-row input, .rest-interval-row label, .rest-count-fields > label, .date-picker-pair > section, .reduction-settings > :first-child',
 staff:'.config-table > tbody > tr > td > :is(input:not([readonly]),select):not(:disabled), .config-table .annual-count-lock input:not(:disabled)',
 'next-day':'[data-next-guide]:not(button:disabled)',
 duty:'.weekday-add, .duty-settings tbody td:has(input), .duty-settings tbody td:has(select)',
};

function fieldName(el:HTMLElement){
 if(el.matches('.backup-grid'))return '保存・バックアップ';
 if(el.matches('select[aria-label$=の区分]'))return el.getAttribute('aria-label')!;
 if(el.dataset.nextGuide)return el.dataset.nextGuide;
 if(el.closest('.annual-count-lock'))return el.getAttribute('aria-label')||'年休回数を固定';
 if(el.matches('.rest-count-fields > label'))return el.querySelector('input')?.getAttribute('aria-label')||'廃休・買上の上限';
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
 if(setting==='backup')return '「JSONを保存」で全班の入力と勤務表を保存できます。復元時はファイルを選択し、変更内容を確認してください。';
 if(name.endsWith('の区分'))return '本務者・非常勤・応援要員を選びます。応援要員は「希望休・指定勤」で指定した担務だけに入り、未指定日は空欄です。';
 if(name.includes('翌日の配慮')&&setting==='staff')return '「適用」を選ぶと、この職員に班の「翌日の配慮」が適用されます。';
 if(setting==='next-day'){
  if(name==='配慮を追加')return '元の担務ごとに設定を追加します。追加しない場合はパスできます。';
  if(name==='元の担務')return 'どの担務に就いた翌日を配慮するか選びます。';
  return '翌日に優先したい担務を複数選べます。休みも候補に含まれます。どれも選ばないと休みを優先します。選び終えたら「次」へ進みます。';
 }
 if(name.includes('年休回数を固定'))return '手入力を含めて設定回数にそろえます。手入力と「おまかせ」に必要な年休が設定を超えるときは、確認後に希望休を優先します。';
 const hints:[RegExp,string][]=[
  [/設定・勤務表の班/,'勤務表を作成する班を選びます。'],[/開始日/,'勤務表の最初の日曜日を選びます。'],
  [/終了日/,'勤務表の最終日を選びます。'],[/作成日/,'勤務表に記載する作成日を選びます。'],
  [/年休/,'作成期間中の年休回数を設定します。'],[/探索/,'勤務表の作成に使える秒数を入力します。'],
  [/廃休|買上/,'区分別に職員1人あたりの上限回数を設定します。空欄はおまかせです。'],
  [/級の強さ/,'この級の配置希望をどのくらい優先するか、1～100の整数で入力します。'],
  [/寄せたい/,'補助を優先して配置する曜日を選びます。'],[/最小|最大/,'単休と単休の間に空ける日数を入力します。'],
  [/祝日/,'祝日として扱う日を選びます。'],[/増区|補助を残す/,'日付を選び、カレンダー下の最低人数を変更します。'],
  [/欠区|減区/,'日付と休止する担務を選び、保存します。'],[/曜日を追加/,'平日と異なる配置にする曜日を選びます。']
 ];
 if(setting==='basic'||name==='曜日を追加')for(const [pattern,hint] of hints)if(pattern.test(name))return hint;
 return setting==='staff'?'この職員の該当項目を設定します。':setting==='duty'?'担務名を入力するか、この曜日に必要な担務を選びます。':'この項目の値を設定します。';
}

function fieldDetail(name:string,setting:string,numberKind:string){
 if(name.endsWith('の区分'))return '応援要員はその日のすべての配置対象担務から選択できます。年休・補助・担当可否など、使わない設定欄は自動で飛ばします。';
 if(numberKind==='duty'||numberKind==='support'){
  const item=numberKind==='duty'?'この担務':'補助';
  return '0は「担当可能・希望なし」です。＋1〜＋3は'+item+'に入りたい級、−1〜−3は避けたい級です。例：−2なら、基本設定の2級の強さで回避します。'+(numberKind==='duty'?'「—」は担当不可です。':'');
 }
 if(numberKind==='annual')return '「標準」は班の設定を使います。例：3回の設定で手入力が1回なら、残り2回を自動で追加します。固定なしなら配置できる分だけ追加し、固定ありなら合計3回に届かないと未成立です。手入力が4回なら、作成前の確認後に4回だけを使います。0回固定でも手入力を優先し、手入力を減らすと元の設定が再び適用されます。「おまかせ」は週休・非番で足りない分を年休にします。例：設定2回で年休が10回必要なら、今回だけ8回追加するか確認します。年休・計年は土日祝には指定できません。';
 if(name.includes('計画年休の標準'))return '「標準」を選んだ職員1人あたりの、作成期間全体の目標回数です。例：2なら各職員に年休・計年を合計2回ずつ配置することを目指します。0なら標準で自動追加する目標は0回です。個人別の回数を選んだ職員には、その値を使います。';
 if(name.includes('級の強さ')){
  const effect=name.includes('避けたい')?'その担務を避ける希望':name.includes('補助')?'補助に入りたい・避けたいという希望':'その担務に入りたい希望';
  return 'この級を選んだ職員の「'+effect+'」をどれだけ優先するかを1〜100で決めます。例：20より80の方が希望を強く考慮します。100は条件が許す限り優先します。回数や確率を表す値ではありません。';
 }
 if(name.includes('増区')||name.includes('補助を残す'))return '選んだ日に確保する補助の最低人数です。例：2人なら、その日の補助が合計2人以上になるようにします。「指定なし」は、その日の最低人数の指定を解除します。';

 if(setting==='next-day'||name.includes('翌日の配慮'))return '例：元の担務が「104」で、翌日に「102」「103」を選ぶと、104の翌日は102・103・休みを優先します。どれも選ばない場合は休みを優先します。「職員別設定」で「適用」を選んだ職員が対象です。必要人数などの条件により、別の担務になる場合があります。';
 if(name.includes('寄せたい'))return '選んだ曜日に、必要な担務を埋めたあとの補助をできるだけ集めます。ほかの日の固定指定や補助の最低人数は守ります。指定なしなら曜日を優先しません。';
 if(name.includes('廃休')||name.includes('買上'))return '班の作成期間を通じた職員1人あたりの上限です。空欄はおまかせです。増員指定がなくても、通常勤務で足りない分を廃休、次に買上で補います。0回にした種類は使いません。指定済みの分も含みます。たとえば上限2回で1回を指定済みなら、追加できるのは最大1回です。';
 if(name.includes('年休'))return '固定なしでは必要人数を守れる範囲で追加します。固定すると設定回数に届かなければ未成立です。手入力と「おまかせ」で設定を超えるときは、作成前に確認します。';
 if(name.includes('休日パターン'))return '連休を希望する職員には「二連休」、休日を分けたい職員には「単休」を選びます。配置条件の範囲で考慮します。';
 if(name.includes('探索'))return '1回の自動作成で候補を探す時間の上限です。60なら最長1分、300なら最長5分です。長くすると候補を探す時間が増えますが、互いに両立しない固定指定は解消できません。';
 if(setting==='duty')return 'たとえば土曜だけ不要な担務なら、その担務の土曜日のチェックを外します。平日と違う曜日があれば「曜日を追加」で個別に設定できます。';
 if(setting==='staff')return '同じ行が1人分の設定です。氏名を確認して右へ進み、担務の列では、その職員が担当できるものにチェックを入れます。';
 if(name.includes('欠区'))return '例：ある日だけ104を休止する場合は、その日付と104を選んで保存します。曜日別の通常配置は別の日にも使われます。';
 if(name.includes('祝日'))return '登録した日は、曜日別の配置で設定した「祝日」の担務が使われます。作成期間に含まれる祝日を確認してください。';
 if(name.includes('強さ')||name.includes('優先'))return 'この値は、複数の候補があるときの優先度に使います。勤務条件が重なる日は希望どおりに配置できない場合があります。';
 if(name.includes('最小')||name.includes('最大'))return '単休の間隔をどの範囲に収めたいか設定します。例：最小2・最大4なら、休日と次の休日の間に2〜4日空く配置を優先します。';
 if(name.includes('班'))return 'これから設定する職員と担務が所属する班を選んでください。希望休や勤務表も班ごとに管理します。';
 return 'この設定は選択中の班に使われます。今の値でよければ「この欄をパス」で入力内容を保ったまま次の欄へ進めます。';
}

export default function SettingsFieldGuide({setting,index,setIndex,onBack,onNext,onPass,onList}:{setting:string;index:number;setIndex:(i:number)=>void;onBack?:()=>void;onNext:()=>void;onPass:()=>void;onList:()=>void}){
 const {popupRef,popupClass,positionPopup,inDock}=useGuidePopup();
 const [warning,warn]=useState('');
 const nextRef=useRef(onNext);
 nextRef.current=onNext;
 const [info,setInfo]=useState({name:'',count:0,range:'',numberKind:''});
 useEffect(()=>{
  warn('');
  let active:HTMLElement|undefined;
  function refresh(){
  const elements=Array.from(document.querySelectorAll<HTMLElement>(selectors[setting]));
  const target=elements[Math.min(index,elements.length-1)];
  if(index>=elements.length&&elements.length){setIndex(elements.length-1);return}
  if(!target){active?.classList.remove('guide-field-active');active=undefined;setInfo({name:'入力欄なし',count:0,range:'',numberKind:''});return}
  const name=fieldName(target),range=guideRange(target),numberKind=target.dataset.guideNumber||'';
  setInfo(old=>old.name===name&&old.count===elements.length&&old.range===range&&old.numberKind===numberKind?old:{name,count:elements.length,range,numberKind});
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
  }
  }
  function advance(){
   const count=document.querySelectorAll(selectors[setting]).length;
   if(index+1<count)setIndex(index+1);else nextRef.current();
  }
  function check(e:Event){
   const el=e.target;
   if(!(el instanceof HTMLInputElement)||!active?.contains(el))return;
   const message=el.getAttribute('aria-invalid')==='true'?document.getElementById(el.getAttribute('aria-describedby')||'')?.textContent:'';
   warn(message||(!el.validity.valid?'入力範囲を確認してください。'+guideRange(el):''));
  }
  function commit(e:Event){
   const el=e.target;
   if(!(el instanceof HTMLElement)||!active)return;
   if(el.id==='workspace-team'||el.getAttribute('aria-invalid')==='true'){check(e);return}
   if(e.type==='click'){
    if(active.dataset.nextGuide==='配慮を追加'&&active.contains(el)){
     requestAnimationFrame(()=>{
      const fields=Array.from(document.querySelectorAll(selectors[setting]));
      const added=fields.map(field=>field.getAttribute('data-next-guide')).lastIndexOf('元の担務');
      if(added>=0)setIndex(added);
     });
     return;
    }
    const button=el.closest<HTMLElement>('[data-guide-commit]');
    if(!button)return;
    const group=button.dataset.guideCommit;
    if(!active.contains(button)&&!(group==='reduction'&&active.parentElement?.contains(button)&&active.closest('.reduction-settings')))return;
   }else{
    if(active.dataset.nextGuide==='翌日の担務')return;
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
  document.addEventListener('input',check);
  document.addEventListener('focusin',followNumericField);
  document.addEventListener('change',commit,true);
  document.addEventListener('click',commit,true);
  document.addEventListener('keydown',enter,true);
  const observer=new MutationObserver(refresh);
  const section=document.querySelector('[data-guide-settings]');
  if(section)observer.observe(section,{childList:true,subtree:true,attributeFilter:['min','max','disabled']});
  return ()=>{document.removeEventListener('input',check);document.removeEventListener('focusin',followNumericField);document.removeEventListener('change',commit,true);document.removeEventListener('click',commit,true);document.removeEventListener('keydown',enter,true);observer.disconnect();active?.classList.remove('guide-field-active')};
 },[setting,index,positionPopup]);
 return inDock(<aside ref={popupRef} className={popupClass} aria-label="配置設定の入力案内">
  <GuideExplanation key={setting+index} detail={fieldDetail(info.name,setting,info.numberKind)}>
  <strong aria-live="polite">入力欄 {index+1}/{info.count||'…'}　{info.name}</strong>
  <p>{fieldHint(info.name,setting)}{info.range&&<><br/>{info.range}</>}</p>
  {warning&&<p role="alert" style={{color:'#99231b'}}>{warning}</p>}
  </GuideExplanation>
  <div className="guide-actions" onMouseDown={e=>{if((e.target as HTMLElement).closest('button'))e.preventDefault()}}>
   {setting==='backup'?<button className="button primary" onClick={onNext}>ナビを終了</button>:<>
   <button className="button secondary" disabled={!index&&!onBack} onClick={()=>index?setIndex(index-1):onBack?.()}>戻る</button>
   <button className="button primary" onClick={()=>index+1<info.count?setIndex(index+1):onNext()}>{index+1<info.count?'次の入力欄':'次の手順'}</button>
   <button className="button secondary" onClick={()=>index+1<info.count?setIndex(index+1):onNext()}>この欄をパス</button>
   <button className="button secondary" onClick={onPass}>画面全体をパス</button></>}
   <button className="button secondary" onClick={onList}>手順一覧</button>
  </div>
 </aside>);
}
