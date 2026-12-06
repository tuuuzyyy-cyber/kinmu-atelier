const DAY_MS = 86400000;

export const dateFromDay = (day: number) => new Date(day * DAY_MS);
export const isoDay = (day: number) => dateFromDay(day).toISOString().slice(0, 10);

export function firstOfMonth(day: number, offset = 0) {
 const date = dateFromDay(day);
 return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1) / DAY_MS;
}
