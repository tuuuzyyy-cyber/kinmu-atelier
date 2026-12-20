import {splitDutyAreas} from '../public/roster-rules.mjs';
import type defaults from '../lib/defaults';
import {dateFromDay} from '../lib/roster-dates';
import type {StaffingEntry} from '../lib/roster-types';

export type Config=typeof defaults;
export const autoRest='自動（廃休・買上あり）';
export const staffingHint='通常勤務を優先し、不足時は基本設定の上限内で廃休、買上の順に試します。';
export const staffingDetail='廃休・買上は職員ごとに上限を守ります。0回は禁止、空欄はおまかせです。特定の職員に廃休や買上を指定する場合は、その職員のマスを開きます。';
// 欠員の通常配置は必要担務に含まれ、増員枠を使わない。
export function countsTowardStaffingLimit(row:Pick<StaffingEntry,'mode'|'kind'>){
 const kind=row.kind?.trim();
 return row.mode!=='vacancy'||kind==='廃休'||kind==='買上'||kind===autoRest;
}

export function canRequestAnnualLeave(day:number,holidays:readonly number[]){
 const weekday=dateFromDay(day).getUTCDay();
 return weekday>=1&&weekday<=5&&!holidays.includes(day);
}

export function nextSupportSlot(rows:StaffingEntry[],day:number){
 const used=new Set(rows.filter(row=>row.num===day&&row.dutyIndex==null&&row.mode!=='vacancy').map(row=>row.supportSlot));
 let slot=1;
 while(used.has(slot))slot++;
 return slot;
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
