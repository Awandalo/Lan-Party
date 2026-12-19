import {arrayOf,hasFields,isBoolean,isInteger,isString,nullable,optional,responseError} from './response-fields';
import {isEventRevisionAcknowledgment} from './event-revision-acknowledgment';
import {requestEvent} from './event-request';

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
 const {ok,status,value}=await requestEvent('/api/event-review/'+encodeURIComponent(id),proof,body,signal);
 if(!ok){throw new EventReviewRequestError(status,responseError(value,'Attendance review could not be loaded'));}
 if(body){
  if(!isEventRevisionAcknowledgment(value)){throw new EventReviewRequestError(status,'Attendance review change could not be confirmed. Reload before trying again.');}
  return;
 }
 if(!reviewData(value)){throw new EventReviewRequestError(status,'Invalid attendance review response');}
 return value;
}
