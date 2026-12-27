import {FLEX_REST} from '../public/roster-rules.mjs';

// The displayed week does not change the scope of the full-period dialog.
export function releasableRest(cfg,p){
 if(!cfg.staff[p]||cfg.staff[p].kind==='応援要員')return [];
 return (cfg.hope[p]??[]).flatMap((value,j)=>{
  const day=cfg.startNum+j;
  return day<=cfg.endNum&&value===FLEX_REST&&!cfg.rosterLocks?.[day]?.length?[j]:[];
 });
}
