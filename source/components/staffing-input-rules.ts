import {splitDutyAreas} from '../public/roster-rules.mjs';
import type defaults from '../lib/defaults';
import {dateFromDay} from '../lib/roster-dates';
import type {StaffingEntry} from '../lib/roster-types';

export type Config=typeof defaults;
export const autoRest='自動（廃休・買上あり）';
export const staffingMethods=['指定なし',autoRest,'廃休','買上'];
export const staffingMethodLabel=(value:string)=>!value||value==='指定なし'?'自動':value;
// 欠員の通常配置は必要担務に含まれ、増員枠を使わない。
export function countsTowardStaffingLimit(row:Pick<StaffingEntry,'mode'|'kind'>){
 const kind=row.kind?.trim();
 return row.mode!=='vacancy'||kind==='廃休'||kind==='買上'||kind===autoRest;
}

export function canRequestAnnualLeave(day:number,holidays:readonly number[]){
 const weekday=dateFromDay(day).getUTCDay();
 return weekday>=1&&weekday<=5&&!holidays.includes(day);
}

export const nextStaffingRow=(rows:StaffingEntry[])=>Math.max(0,...rows.map(row=>Number(row.row)||0))+1;
export const isStaffRest=(row:StaffingEntry)=>row.mode!=='vacancy'&&!!row.name&&
 (row.kind==='廃休'||row.kind==='買上');

export function staffingDay(cfg:Config,day:number){
 const rows=cfg.extraRaw.flatMap((row,index)=>row.num===day?[{row,index}]:[]);
 const excluded=new Set(cfg.keqRaw.filter(row=>row.num===day).flatMap(row=>splitDutyAreas(row.areas)));
 const j=day-cfg.startNum;
 const locks=cfg.rosterLocks?.[day]??[];
 const fixedByPerson=cfg.staff.map((staff,i)=>locks.find(lock=>lock.name===staff.name)?.value??cfg.hope[i]?.[j]??'');
 return {rows,excluded,locks,fixedByPerson};
}
