import {arrayOf,hasFields,isBoolean,isInteger,isString,nullable,optional,responseError} from './response-fields';
import {hasEventRevisionAcknowledgment} from './event-revision-acknowledgment';

export interface ReviewPerson {registrationId:string;owner:string;id:string;name:string;kind:string;confirmed:Array<string>;days:Array<string>;complimentary?:boolean}
export interface EventReviewData {
 finalized?:boolean;skipPaymentEmails?:boolean;revision:number;ended:boolean;open:boolean;canFinance:boolean;rentalCents:number;days:Array<string>;people:Array<ReviewPerson>;
 anonymousDays:Array<{date:string;total:number}>;anonymousPeople:number;deletedAccounts:number;
 settings?:{payment_url:string;instructions:string};activity:Array<{action:string;personName:string|null;reason:string;detail:string;occurredAt:number}>;
}
export class EventReviewRequestError extends Error {
 constructor(public status:number,message:string){super(message);}
}
type ReviewSettings=NonNullable<EventReviewData['settings']>;
const strings=arrayOf(isString);
const people=arrayOf((value:unknown):value is ReviewPerson=>hasFields<ReviewPerson>(value,{
 registrationId:isString,owner:isString,id:isString,name:isString,kind:isString,confirmed:strings,days:strings,complimentary:optional(isBoolean)
}));
const anonymousDays=arrayOf((value:unknown):value is EventReviewData['anonymousDays'][number]=>hasFields<EventReviewData['anonymousDays'][number]>(value,{date:isString,total:isInteger}));
const activity=arrayOf((value:unknown):value is EventReviewData['activity'][number]=>hasFields<EventReviewData['activity'][number]>(value,{
 action:isString,personName:nullable(isString),reason:isString,detail:isString,occurredAt:isInteger
}));
const settings=(value:unknown):value is ReviewSettings=>hasFields<ReviewSettings>(value,{payment_url:isString,instructions:isString});
const reviewData=(value:unknown):value is EventReviewData=>hasFields<EventReviewData>(value,{
 finalized:optional(isBoolean),skipPaymentEmails:optional(isBoolean),revision:isInteger,ended:isBoolean,open:isBoolean,canFinance:isBoolean,rentalCents:isInteger,
 days:strings,people,anonymousDays,anonymousPeople:isInteger,deletedAccounts:isInteger,settings:optional(settings),activity
});
export function eventReviewRequest(id:string,proof:string,body?:undefined,signal?:AbortSignal):Promise<EventReviewData>;
export function eventReviewRequest(id:string,proof:string,body:object,signal?:AbortSignal):Promise<void>;
export async function eventReviewRequest(id:string,proof:string,body?:object,signal?:AbortSignal):Promise<EventReviewData|void>{
 const response=await fetch('/api/event-review/'+encodeURIComponent(id),{method:body?'POST':'GET',credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof,...(body && {'Content-Type':'application/json','X-CSRF-Token':proof})},...(body && {body:JSON.stringify({...body,operationId:crypto.randomUUID()})}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15_000)]):AbortSignal.timeout(15_000)});
 if(response.ok&&body){
  if(!await hasEventRevisionAcknowledgment(response)){throw new EventReviewRequestError(response.status,'Attendance review change could not be confirmed. Reload before trying again.');}
  return;
 }
 const value:unknown=await response.json();
 if(!response.ok){throw new EventReviewRequestError(response.status,responseError(value,'Attendance review could not be loaded'));}
 if(!reviewData(value)){throw new EventReviewRequestError(response.status,'Invalid attendance review response');}
 return value;
}
