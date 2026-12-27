import {dateFromDay} from './roster-dates';
import {FLEX_REST,SEASONAL_LEAVE} from '../public/roster-rules.mjs';
export const dayLabel=(n:number)=>{let d=dateFromDay(n);return `${d.getUTCMonth()+1}/${d.getUTCDate()}`};
export const rest=(s:string)=>[FLEX_REST,...SEASONAL_LEAVE,'特別休','年休','計年','週休','非番','祝日休'].includes(s);
export const redDateColumn=(n:number,holidays:number[])=>holidays.includes(n)||dateFromDay(n).getUTCDay()===0?'date-red-col':'';
