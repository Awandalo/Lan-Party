import {arrayOf,hasFields,isInteger,isString,nullable as allowNull} from './response-fields';

export const userActivityLabels={
 'account.created':'Account created', 'account.deleted':'Account deleted',
 'account.deactivated':'Account deactivated', 'account.activated':'Account reactivated',
 'invitation.prepared':'Invitation prepared', 'invitation.accepted':'Provider accepted submission',
 'invitation.unconfirmed':'Invitation delivery unconfirmed', 'invitation.cancelled':'Invitation cancelled',
} as const;
export interface UserActivityEntry {
 sequence:string;occurredAt:number;event:keyof typeof userActivityLabels;
 actorKind:'account'|'administrator'|'system'|'anonymous';dateOnly:0|1;
 actorId:string|null;targetId:string|null;operationId:string|null;actorName:string|null;targetName:string|null;
}
export interface UserActivityPage {entries:Array<UserActivityEntry>;nextBefore:string|null}
const cursor=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9_223_372_036_854_775_807n;
const identifier=allowNull((value):value is string=>isString(value)&&value.length<=64);
const name=allowNull((value):value is string=>isString(value)&&value.length<=100);
function validEntry(value:unknown):value is UserActivityEntry{
 if(!hasFields<UserActivityEntry>(value,{
  sequence:cursor,occurredAt:(v):v is number=>isInteger(v)&&v>=0,
  event:(v):v is UserActivityEntry['event']=>isString(v)&&Object.hasOwn(userActivityLabels,v),
  actorKind:(v):v is UserActivityEntry['actorKind']=>v==='account'||v==='administrator'||v==='system'||v==='anonymous',
  dateOnly:(v):v is 0|1=>v===0||v===1,
  actorId:identifier,targetId:identifier,operationId:identifier,actorName:name,targetName:name,
 })){return false;}
 return value.actorKind==='anonymous'?value.dateOnly===1&&[value.actorId,value.targetId,value.operationId,value.actorName,value.targetName].every(v=>v===null):value.dateOnly===0;
}
export function validUserActivity(value:unknown):value is UserActivityPage{
 return hasFields<UserActivityPage>(value,{nextBefore:allowNull(cursor),entries:arrayOf(validEntry,20)});
}
export function userActivityTime(entry:UserActivityEntry){
 return entry.dateOnly?new Date(entry.occurredAt*1000).toISOString().slice(0,10)+' (UTC day; time removed)':new Date(entry.occurredAt*1000).toLocaleString(undefined,{timeZone:'UTC'})+' UTC';
}
