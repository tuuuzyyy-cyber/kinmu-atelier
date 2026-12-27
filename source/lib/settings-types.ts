import type defaults from './defaults';
export type Cfg=typeof defaults;
export type SettingsProps={
 cfg:Cfg;
 edit:(fn:(next:Cfg)=>void)=>void;
 inputsDisabled:boolean;
 active:{id:string;name:string};
};
export type DeleteSetting=(kind:'staff'|'duty'|'nextDayRules',index:number,trigger:HTMLButtonElement)=>void;
export const dutyLabel=(name:string,index:number)=>name||`担務${index+1}`;
