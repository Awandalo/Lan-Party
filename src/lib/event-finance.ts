import type {BillLine,CombinedBill} from './event-billing';
import type {PaymentInfoPreview,PaymentInfoRecipient} from './payment-info';
import {arrayOf,hasFields,isBoolean,isInteger,isString,nullable,optional,responseError} from './response-fields';
export interface FinanceData {finalized:boolean;canManagePayments?:boolean;canSkipPaymentEmails?:boolean;skipPaymentEmails?:boolean;revision?:number;title?:string;ended?:boolean;open?:boolean;closedAt?:number;rentalCents:number;participantDays:number;dailyRateCents:number;complimentaryDays?:number;bills:Array<Omit<CombinedBill,'owner'>&{owner:string|null;id?:string;paid?:number}>}
export interface MemberBillData {finalized:boolean;closedAt?:number;dailyRateCents?:number;bill?:{lines:Array<BillLine>;totalCents:number;paid:number;paymentUrl:string;instructions:string}|null}
export class FinanceRequestError extends Error {constructor(public status:number,message:string){super(message);}}
interface PaymentInfoSendResult {revision:number;remaining:number;stopped?:boolean}
type FinanceBill=FinanceData['bills'][number];
type MemberBill=NonNullable<MemberBillData['bill']>;
const strings=arrayOf(isString);
const billLines=arrayOf((value:unknown):value is BillLine=>hasFields<BillLine>(value,{
 name:isString,kind:isString,days:strings,complimentary:isBoolean,totalCents:isInteger
}));
const financeBills=arrayOf((value:unknown):value is FinanceBill=>hasFields<FinanceBill>(value,{
 owner:nullable(isString),id:optional(isString),paid:optional(isInteger),lines:billLines,totalCents:isInteger
}));
const memberBill=(value:unknown):value is MemberBill=>hasFields<MemberBill>(value,{
 lines:billLines,totalCents:isInteger,paid:isInteger,paymentUrl:isString,instructions:isString
});
const financeData=(value:unknown):value is FinanceData=>hasFields<FinanceData>(value,{
 finalized:isBoolean,canManagePayments:optional(isBoolean),canSkipPaymentEmails:optional(isBoolean),skipPaymentEmails:optional(isBoolean),
 revision:optional(isInteger),title:optional(isString),ended:optional(isBoolean),open:optional(isBoolean),closedAt:optional(isInteger),
 rentalCents:isInteger,participantDays:isInteger,dailyRateCents:isInteger,complimentaryDays:optional(isInteger),bills:financeBills
});
const memberBillData=(value:unknown):value is MemberBillData=>hasFields<MemberBillData>(value,{
 finalized:isBoolean,closedAt:optional(isInteger),dailyRateCents:optional(isInteger),bill:optional(nullable(memberBill))
});
const paymentRecipients=arrayOf((value:unknown):value is PaymentInfoRecipient=>hasFields<PaymentInfoRecipient>(value,{
 key:isString,name:isString,email:isString,text:isString,kind:(v):v is PaymentInfoRecipient['kind']=>v==='Member'||v==='Invited guest',
 state:(v):v is PaymentInfoRecipient['state']=>v==='ready'||v==='sending'||v==='sent'||v==='failed'||v==='unknown'
}));
const paymentPreview=(value:unknown):value is PaymentInfoPreview=>hasFields<PaymentInfoPreview>(value,{
 revision:isInteger,previewToken:isString,missingInstructions:isBoolean,sendBlockedReason:optional(isString),recipients:paymentRecipients
});
const paymentSendResult=(value:unknown):value is PaymentInfoSendResult=>hasFields<PaymentInfoSendResult>(value,{
 revision:isInteger,remaining:isInteger,stopped:optional(isBoolean)
});
export function financeRequest(id:string,proof:string,manager:true,body?:undefined,signal?:AbortSignal):Promise<FinanceData>;
export function financeRequest(id:string,proof:string,manager:false,body?:undefined,signal?:AbortSignal):Promise<MemberBillData>;
export function financeRequest<T extends {action:'payment-info-preview'}>(id:string,proof:string,manager:true,body:T,signal?:AbortSignal):Promise<PaymentInfoPreview>;
export function financeRequest<T extends {action:'send-payment-info'}>(id:string,proof:string,manager:true,body:T,signal?:AbortSignal):Promise<PaymentInfoSendResult>;
export function financeRequest(id:string,proof:string,manager:true,body:object,signal?:AbortSignal):Promise<void>;
export async function financeRequest(id:string,proof:string,manager:boolean,body?:object,signal?:AbortSignal):Promise<FinanceData|MemberBillData|PaymentInfoPreview|PaymentInfoSendResult|void>{
 const response=await fetch('/api/event-finance/'+encodeURIComponent(id)+(manager?'/manage':''),{method:body?'POST':'GET',credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof,...(body && {'Content-Type':'application/json','X-CSRF-Token':proof})},...(body && {body:JSON.stringify({...body,operationId:crypto.randomUUID()})}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15_000)]):AbortSignal.timeout(15_000)});
 const value:unknown=await response.json();
 if(!response.ok){throw new FinanceRequestError(response.status,responseError(value,'Finance could not be loaded'));}
 const action=body&&'action' in body?body.action:undefined;
 if(action==='payment-info-preview'){
  if(paymentPreview(value)){return value;}
 }else if(action==='send-payment-info'){
  if(paymentSendResult(value)){return value;}
 }else if(body){
  return;
 }else if((manager&&financeData(value))||(!manager&&memberBillData(value))){
  return value;
 }
 throw new FinanceRequestError(response.status,'Invalid finance response');
}
export {euro} from './currency';

export type BillPaymentFilter='all'|'paid'|'unpaid';
export function filterBillsByPayment<T extends {totalCents:number;paid?:number}>(bills:Array<T>,filter:BillPaymentFilter):Array<T>{
 return bills.filter(bill=>filter==='all'||bill.totalCents>0&&(filter==='paid'?!!bill.paid:!bill.paid));
}
