import type {OwnEventRegistration,RegistrationGuest,RegistrationPlace} from './event-registration';
import {arrayOf,hasFields,isBoolean,isInteger,isString,nullable,optional,responseError} from './response-fields';
import {hasEventRevisionAcknowledgment} from './event-revision-acknowledgment';
export interface CrewCounts {members:number;guests:number;total:number;days:Array<{date:string;members:number;guests:number;total:number}>}
export interface RegistrationData {
 crewCounts?:CrewCounts;
 revision:number;open:boolean;ended:boolean;cancelled:boolean;maxGuests:number;startsAt:number;endsAt:number;
 days:Array<{date:string;confirmed:number;waiting:number;capacity:number}>;
 own:(Omit<OwnEventRegistration,'revision'>)|null;
 crew:Array<{id:string;name:string;prefix?:string;badgeCode?:string|null;rankCode?:string|null;days:Array<string>}>;
 participants?:Array<{id:string;name:string;kind:string;owner:string;badgeCode?:string|null;rankCode?:string|null;places:Array<RegistrationPlace>}>;total?:number;attendanceReviewed?:boolean;
}
type OwnRegistration=NonNullable<RegistrationData['own']>;
type Participants=NonNullable<RegistrationData['participants']>;
const strings=arrayOf(isString);
const guests=arrayOf((value:unknown):value is RegistrationGuest=>hasFields<RegistrationGuest>(value,{id:isString,name:isString,email:isString,days:strings}));
const places=arrayOf((value:unknown):value is RegistrationPlace=>hasFields<RegistrationPlace>(value,{
 personId:isString,day:isString,status:(v):v is RegistrationPlace['status']=>v==='confirmed'||v==='waitlisted',position:optional(isInteger)
}));
const ownRegistration=(value:unknown):value is OwnRegistration=>hasFields<OwnRegistration>(value,{days:strings,guests,active:isBoolean,places});
const countDays=arrayOf((value:unknown):value is CrewCounts['days'][number]=>hasFields<CrewCounts['days'][number]>(value,{date:isString,members:isInteger,guests:isInteger,total:isInteger}));
const crewCounts=(value:unknown):value is CrewCounts=>hasFields<CrewCounts>(value,{members:isInteger,guests:isInteger,total:isInteger,days:countDays});
const days=arrayOf((value:unknown):value is RegistrationData['days'][number]=>hasFields<RegistrationData['days'][number]>(value,{
 date:isString,confirmed:isInteger,waiting:isInteger,capacity:isInteger
}));
const crew=arrayOf((value:unknown):value is RegistrationData['crew'][number]=>hasFields<RegistrationData['crew'][number]>(value,{
 id:isString,name:isString,prefix:optional(isString),badgeCode:optional(nullable(isString)),rankCode:optional(nullable(isString)),days:strings
}));
const participants=arrayOf((value:unknown):value is Participants[number]=>hasFields<Participants[number]>(value,{
 id:isString,name:isString,kind:isString,owner:isString,badgeCode:optional(nullable(isString)),rankCode:optional(nullable(isString)),places
}));
const registrationData=(value:unknown):value is RegistrationData=>hasFields<RegistrationData>(value,{
 crewCounts:optional(crewCounts),revision:isInteger,open:isBoolean,ended:isBoolean,cancelled:isBoolean,maxGuests:isInteger,startsAt:isInteger,endsAt:isInteger,
 days,own:nullable(ownRegistration),crew,participants:optional(participants),total:optional(isInteger),attendanceReviewed:optional(isBoolean)
});
export function registrationRequest(id:string,proof:string,manager?:boolean,body?:undefined,signal?:AbortSignal):Promise<RegistrationData>;
export function registrationRequest(id:string,proof:string,manager:boolean,body:object,signal?:AbortSignal):Promise<void>;
export async function registrationRequest(id:string,proof:string,manager=false,body?:object,signal?:AbortSignal):Promise<RegistrationData|void>{
 const response=await fetch('/api/'+(manager?'event-participants/':'event-registration/')+encodeURIComponent(id),{method:body?'POST':'GET',credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof,...(body && {'Content-Type':'application/json','X-CSRF-Token':proof})},...(body && {body:JSON.stringify({...body,operationId:crypto.randomUUID()})}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15_000)]):AbortSignal.timeout(15_000)});
 if(response.ok&&body){
  if(!await hasEventRevisionAcknowledgment(response)){throw Error('Registration change could not be confirmed. Reload before trying again.');}
  return;
 }
 const value:unknown=await response.json();
 if(!response.ok){throw Error(responseError(value,'Registration could not be loaded'));}
 if(!registrationData(value)){throw Error('Invalid registration response');}
 return value;
}
