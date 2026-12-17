import type {OwnEventRegistration,RegistrationPlace} from './event-registration';
export interface CrewCounts {members:number;guests:number;total:number;days:Array<{date:string;members:number;guests:number;total:number}>}
export interface RegistrationData {
 crewCounts?:CrewCounts;
 revision:number;open:boolean;ended:boolean;cancelled:boolean;maxGuests:number;startsAt:number;endsAt:number;
 days:Array<{date:string;confirmed:number;waiting:number;capacity:number}>;
 own:(Omit<OwnEventRegistration,'revision'>)|null;
 crew:Array<{id:string;name:string;prefix?:string;badgeCode?:string|null;rankCode?:string|null;days:Array<string>}>;
 participants?:Array<{id:string;name:string;kind:string;owner:string;badgeCode?:string|null;rankCode?:string|null;places:Array<RegistrationPlace>}>;total?:number;attendanceReviewed?:boolean;
}
export async function registrationRequest(id:string,proof:string,manager=false,body?:object,signal?:AbortSignal):Promise<RegistrationData>{
 const response=await fetch('/api/'+(manager?'event-participants/':'event-registration/')+encodeURIComponent(id),{method:body?'POST':'GET',credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof,...(body && {'Content-Type':'application/json','X-CSRF-Token':proof})},...(body && {body:JSON.stringify({...body,operationId:crypto.randomUUID()})}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15_000)]):AbortSignal.timeout(15_000)});
 const value:RegistrationData&{error?:string}=await response.json();if(!response.ok){throw Error(value.error??'Registration could not be loaded');}return value;
}
