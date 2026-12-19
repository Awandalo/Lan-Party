import {useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {useAuth} from './auth';
import {arrayOf,hasFields,isInteger,isString,nullable} from './response-fields';
export interface LocationRow {id:string;name:string;addressLine:string|null;postalCode:string|null;city:string|null;countryCode:string|null;instructions:string|null;capacity:number|null;rentalCents:number;directionsUrl:string|null;active:0|1;revision:number}
export interface LocationLog {sequence:string;occurredAt:number;operation:string;fields:string;locationName:string;actorName:string|null}
export function locationDirections(row:Pick<LocationRow,'addressLine'|'postalCode'|'city'|'countryCode'|'directionsUrl'>){
 if(row.directionsUrl){
  try{const u=new URL(row.directionsUrl),google=['maps.google.com','www.google.com','google.com'].includes(u.hostname);
   if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(google&&(u.hostname==='maps.google.com'||u.pathname==='/maps'||u.pathname.startsWith('/maps/'))||u.hostname==='maps.app.goo.gl'&&u.pathname.length>1)){return u.href;}
  }catch{/* Invalid drafts never become clickable links. */}
  return null;
 }
 if(!row.addressLine||!row.postalCode||!row.city||!row.countryCode){return null;}
 return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent([row.addressLine,row.postalCode,row.city,row.countryCode].join(', '));
}
export const locationComplete=(row:LocationRow)=>!!(row.addressLine&&row.postalCode&&row.city&&row.countryCode&&row.capacity);
function validLogFields(value:unknown):value is string{
 if(typeof value!=='string'){return false;}
 const fields:unknown=JSON.parse(value);
 return Array.isArray(fields)&&fields.every((field:unknown)=>typeof field==='string');
}
const flag=(value:unknown):value is 0|1=>value===0||value===1;
const address=nullable(isString);
export const venueFields={name:isString,addressLine:address,postalCode:address,city:address,countryCode:address,instructions:address,directionsUrl:address};
export const validLocation=(value:unknown):value is LocationRow=>hasFields<LocationRow>(value,{
 ...venueFields,id:isString,revision:isInteger,active:flag,rentalCents:isInteger,capacity:nullable(isInteger),
});
interface LocationsPage {locations:Array<LocationRow>}
interface LocationActivityPage {entries:Array<LocationLog>;nextBefore:string|null}
const validLocationsPage=(value:unknown):value is LocationsPage=>hasFields<LocationsPage>(value,{locations:arrayOf(validLocation,200)});
const validLocationActivity=(value:unknown):value is LocationActivityPage=>hasFields<LocationActivityPage>(value,{
 entries:arrayOf((entry):entry is LocationLog=>hasFields<LocationLog>(entry,{
  sequence:(v):v is string=>isString(v)&&/^\d+$/.test(v),occurredAt:isInteger,locationName:isString,actorName:address,fields:validLogFields,
  operation:(v):v is string=>isString(v)&&['location.create','location.update','location.archive','location.restore'].includes(v),
 }),20),nextBefore:address,
});
export async function loadLocations(href:string,proof:string,signal:AbortSignal){
 try{
  const response=await fetch(href,{credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof},signal:AbortSignal.any([signal,AbortSignal.timeout(15_000)])});
  if(!response.ok){return {data:null,message:[401,403].includes(response.status)?'Location access is restricted.':'Locations is unavailable. Reload to check the current state.'};}
  const data:unknown=await response.json();
  if(!(href.startsWith('/api/manage/location-activity')?validLocationActivity:validLocationsPage)(data)){throw Error('Invalid locations response');}
  return {data,message:''};
 }catch{return {data:null,message:'Locations is unavailable. Reload to check the current state.'};}
}
const locationChecks={locations:validLocationsPage,activity:validLocationActivity};
type LocationRead={locations:LocationsPage;activity:LocationActivityPage};
export function useLocationRead<K extends keyof LocationRead>(href:string,kind:K):{data:LocationRead[K]|null;loading:boolean;message:string;reload:()=>void};
export function useLocationRead(href:string,kind:keyof LocationRead){
 const auth=useAuth(),cache=auth.roleReads,proof=auth.session?.csrfToken,principal=auth.session?.account.userId,revision=auth.administration?.revision;
 const allowed=auth.status==='ready'&&auth.administration?.status==='ready'&&auth.administration.sections.includes('locations');
 const [retry,setRetry]=useState(0),result=useSyncExternalStore(cache.subscribe,()=>cache.get(href));
 useEffect(()=>{if(allowed&&proof){cache.read(href,'locations',signal=>loadLocations(href,proof,signal),5000);}},[allowed,cache,proof,principal,revision,href,retry]);
 const value=result?.data;
 const data=useMemo(()=>allowed&&locationChecks[kind](value)?value:null,[allowed,kind,value]);
 return {data,loading:!allowed||!result||result.loading,message:allowed?result?.message??'':'',reload:()=>{cache.expire(href);setRetry(n=>n+1);}};
}
export function useLocationMutation(){
 const auth=useAuth(),[pending,setPending]=useState(false),[message,setMessage]=useState('');
 const context=auth.session?.account.userId+':'+auth.session?.csrfToken;
 const [owner,setOwner]=useState(context);
 async function save(body:object){
  if(pending||!auth.session){return false;}setPending(true);setMessage('');setOwner(context);
  try{
   const r=await fetch('/api/manage/locations',{method:'POST',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json','X-LAN-Request':'1','X-LAN-Session-Proof':auth.session.csrfToken,'X-CSRF-Token':auth.session.csrfToken},body:JSON.stringify({...body,operationId:crypto.randomUUID()}),signal:AbortSignal.timeout(15_000)});
   if(r.ok){setMessage('Location saved.');return true;}
   setMessage(r.status===409?'The location or your access changed. Reload and review before submitting again.':r.status===400?'Check the location fields and try again.':'The change could not be confirmed. Reload and check Locations logs before submitting again.');return false;
  }catch{setMessage('The outcome is unknown. Reload and check Locations logs before submitting again.');return false;}
  finally{setPending(false);}
 }
 return {save,pending,message:owner===context?message:''};
}
