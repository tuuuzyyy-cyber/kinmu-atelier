export function guideRange(target?:HTMLElement){
 if(!target)return '';
 const input=target instanceof HTMLInputElement?target:target.querySelector<HTMLInputElement>('input[type="number"]');
 if(input?.type==='number'){
  const bound=(value:string)=>value===''?'指定なし':Number(value).toLocaleString('ja-JP');
  return '最小値：'+bound(input.min)+' ／ 最大値：'+bound(input.max);
 }
 if(target instanceof HTMLSelectElement&&target.hasAttribute('data-numeric-guide')){
  const values=Array.from(target.options).filter(option=>!option.disabled&&/^-?\d+$/.test(option.text.trim())).map(option=>Number(option.value));
  if(values.length)return '最小値：'+Math.min(...values)+' ／ 最大値：'+Math.max(...values);
 }
 return '';
}
