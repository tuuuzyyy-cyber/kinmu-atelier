import type {FailureDiagnostic} from '../components/failure-table';

export type NextDayRule={after:number;next:number[]};

export type SpecialTransfer={day:number;source:number;sourceValue?:'非番'|'週休';kind:'非番'|'週休';nonbanSource?:number;nonbanOriginal?:boolean};

export type StaffRestUse={period?:boolean;kind:'廃休'|'買上';source:number;label:'週休'|'非番'};

export type FailureKind = 'conflict' | 'searchLimit' | 'searchExhausted' | 'inputError' | 'validationError' | 'runtimeError';

export type Roster={changedCells?:number;failureKind?:FailureKind;strongPriority?:{matched:number;avoidedMisses:number};stopReason?:string;reviewStage?:'input'|'search';reviewRepairs?:number;verified?:boolean;issues?:string[];issueCells?:Record<string,boolean>;diagnostics?:FailureDiagnostic;extraDutyCells?:Record<string,boolean>;extraRestLabels?:Record<string,string>;extraRestUses?:Record<string,StaffRestUse>;specialTransfers?:(SpecialTransfer & {p:number})[];values:string[][];kinds:number[][];pattern:string;night:string;extra:string;leaveSummary?:string;seed:number};

export type StaffingEntry={
 row:number;
 num:number;
 kind:string;
 count:number;
 name?:string;
 mode?:'extra'|'vacancy';
 dutyIndex?:number;
 autoDuty?:true;
 supportSlot?:number;
 restSourceNum?:number;
 fromStaffCell?:true;
};
