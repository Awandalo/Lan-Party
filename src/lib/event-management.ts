import {useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {useAuth} from './auth';
import {validLocation,venueFields} from './locations';
import type {LocationRow} from './locations';
import {arrayOf,hasFields,isBoolean,isInteger,isNumber,isString,nullable,optional,responseError} from './response-fields';
import {hasEventRevisionAcknowledgment} from './event-revision-acknowledgment';
export type EventVenue=Pick<LocationRow,'name'|'addressLine'|'postalCode'|'city'|'countryCode'|'instructions'|'directionsUrl'>;
export interface ManagedEvent {achievementsEnabled?:boolean;finalized?:boolean|0|1;id:string;title:string;description:string;locationId:string;status:string;listed:0|1|null;templateActive:0|1|null;registrationStatus:string;startsAt:number|null;endsAt:number|null;venue:EventVenue|null;days:Array<{date:string}>;revision:number|null;minimumParticipants:number|null;registrationHistory:0|1;rentalCents:number|null;capacity:number|null;maxGuests:number|null}
export interface EventCatalogue {achievementsAvailable?:boolean;events:Array<ManagedEvent>;templates:Array<LocationRow>;canCreate:boolean;canUpdate:boolean;canDelete:boolean;canPublish:boolean;canCancel:boolean;canManageRegistrations?:boolean}
export interface EventLog {sequence:string;occurredAt:number;operation:string;title:string;actorName:string|null;fields:string}
interface EventActivityPage {entries:Array<EventLog>;nextBefore:string|null}
export const validVenue=(value:unknown):value is EventVenue=>hasFields<EventVenue>(value,venueFields);
const flag=(value:unknown):value is 0|1=>value===0||value===1;
const validEvent=(value:unknown):value is ManagedEvent=>hasFields<ManagedEvent>(value,{
 id:isString,title:isString,description:isString,locationId:isString,status:isString,registrationStatus:isString,
 listed:nullable(flag),templateActive:nullable(flag),registrationHistory:flag,revision:nullable(isInteger),startsAt:nullable(isNumber),endsAt:nullable(isNumber),
 minimumParticipants:nullable(isInteger),rentalCents:nullable(isInteger),capacity:nullable(isInteger),maxGuests:nullable(isInteger),
 finalized:optional((v):v is boolean|0|1=>isBoolean(v)||flag(v)),achievementsEnabled:optional(isBoolean),
 venue:nullable(validVenue),days:arrayOf((day):day is {date:string}=>hasFields(day,{date:isString})),
});
const validCatalogue=(value:unknown):value is EventCatalogue=>hasFields<EventCatalogue>(value,{
 achievementsAvailable:optional(isBoolean),events:arrayOf(validEvent,200),templates:arrayOf(validLocation),
 canCreate:isBoolean,canUpdate:isBoolean,canDelete:isBoolean,canPublish:isBoolean,canCancel:isBoolean,canManageRegistrations:optional(isBoolean),
});
const validActivity=(value:unknown):value is EventActivityPage=>hasFields<EventActivityPage>(value,{
 nextBefore:nullable(isString),entries:arrayOf((entry):entry is EventLog=>hasFields<EventLog>(entry,{
  sequence:(v):v is string=>isString(v)&&/^\d+$/.test(v),occurredAt:isInteger,title:isString,actorName:nullable(isString),
  operation:(v):v is string=>isString(v)&&['event.create','event.update','event.duplicate','event.delete','event.publish','event.unpublish','event.cancel'].includes(v),
  fields:(v):v is string=>{try{return isString(v)&&Array.isArray(JSON.parse(v));}catch{return false;}},
 }),20),
});
const eventChecks={catalogue:validCatalogue,activity:validActivity};
interface EventReaders {catalogue:EventCatalogue;activity:EventActivityPage}
type EventRead<T>={data:T|null;loading:boolean;message:string;accessDenied:boolean;reload:()=>void};
export async function loadEventRead(href:string,proof:string,signal:AbortSignal){
 try{
  const response=await fetch(href,{credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof},signal:AbortSignal.any([signal,AbortSignal.timeout(15_000)])});
  if(!response.ok){
   const accessDenied=[401,403,409].includes(response.status);
   const message=accessDenied?'Event access is restricted.':response.status===503
    ?'Events is unavailable. Its database migration may still be awaiting activation.'
    :'Events could not be loaded. Reload to check again.';
   return {data:null,message,accessDenied};
  }
  const data:unknown=await response.json();
  if(!(href.startsWith('/api/manage/event-activity')?validActivity:validCatalogue)(data)){throw Error('Invalid events response');}
  return {data,message:''};
 }catch{return {data:null,message:'Events could not be loaded. Reload to check again.'};}
}
export function useEventRead<K extends keyof EventReaders>(href:string,kind:K):EventRead<EventReaders[K]>;
export function useEventRead(href:string,kind:keyof EventReaders){
 const auth=useAuth(),cache=auth.roleReads,proof=auth.session?.csrfToken,principal=auth.session?.account.userId,revision=auth.administration?.revision;
 const allowed=auth.status==='ready'&&auth.administration?.status==='ready'&&auth.administration.sections.includes('events');
 const [retry,setRetry]=useState(0),result=useSyncExternalStore(cache.subscribe,()=>cache.get(href));
 useEffect(()=>{if(allowed&&proof){cache.read(href,'events',signal=>loadEventRead(href,proof,signal),5000);}},[allowed,cache,proof,principal,revision,href,retry]);
 const value=result?.data;
 const data=useMemo(()=>allowed&&eventChecks[kind](value)?value:null,[allowed,kind,value]);
 return {data,loading:!allowed||!result||result.loading,message:allowed?result?.message??'':'',accessDenied:!allowed||result?.accessDenied===true,reload:()=>{cache.expire(href);setRetry(n=>n+1);}};
}
export function useEventMutation(){
 const auth=useAuth(),[pending,setPending]=useState(false),[message,setMessage]=useState('');
 const context=auth.session?.account.userId+':'+auth.session?.csrfToken,[owner,setOwner]=useState(context);
 async function save(body:object,registrationEventId?:string){
  if(pending||!auth.session){return false;}setPending(true);setOwner(context);setMessage('');
  try{
   const response=await fetch(registrationEventId?'/api/event-participants/'+encodeURIComponent(registrationEventId):'/api/manage/events',{method:'POST',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json','X-LAN-Request':'1','X-LAN-Session-Proof':auth.session.csrfToken,'X-CSRF-Token':auth.session.csrfToken},body:JSON.stringify({...body,operationId:crypto.randomUUID()}),signal:AbortSignal.timeout(15_000)});
   if(response.ok){
    if(registrationEventId&&!await hasEventRevisionAcknowledgment(response)){
     setMessage('Registration change could not be confirmed. Reload before trying again.');
     return false;
    }
    return true;
   }
   const fallback='The change could not be confirmed. Reload and check Events Logs before trying again.';
   const value:unknown=[400,409].includes(response.status)?await response.json():null;
   setMessage(responseError(value,fallback));return false;
  }catch{setMessage('Outcome unknown. Reload and check Events Logs before trying again.');return false;}finally{setPending(false);}
 }
 return {save,pending,message:owner===context?message:''};
}

export const eventStatus=(row:ManagedEvent)=>row.status==='published'&&!row.listed?'unpublished':row.status;
