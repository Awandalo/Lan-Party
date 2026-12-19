import {createContext,useContext,useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import {useLocation} from 'react-router';
import {useAuth} from './auth';
import {AUTH_UI_AVAILABLE,authUIEnabled} from './auth-mode';
import type {FeedbackReadCache} from './feedback-read-cache';
import {arrayOf,hasFields,isBoolean,isInteger,isObject,isString,nullable,optional,responseError} from './response-fields';
import type {FieldCheck} from './response-fields';
export const FEEDBACK_UI_AVAILABLE=AUTH_UI_AVAILABLE&&authUIEnabled();
export const decisions=['pending','yes','no','maybe'] as const;
export const progressStates=['new','under_review','planned','in_progress','completed','closed'] as const;
export const feedbackLabel=(v:string)=>v.replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());
export interface FeedbackItem {id:string;kind:'bug'|'feature';title:string;description?:string;decision:string;progress:string;revision:number;githubNumber:number|null;closedAt:number|null;createdAt:number;updatedAt:number;unread?:boolean;nickname?:string|null;memberNumber?:string|null}
export interface FeedbackEvent {sequence:string;actorKind:string;anonymized:number;kind:string;body:string|null;delta:string|null;occurredAt:number}
export interface FeedbackPage {requests:Array<FeedbackItem>;nextCursor:string|null}
export interface FeedbackDetail {request:FeedbackItem;events:Array<FeedbackEvent>;nextBefore:string|null;through:string}
const feedbackId=(value:unknown):value is string=>isString(value)&&/^[a-f0-9-]{36}$/.test(value);
const sequence=(value:unknown):value is string=>isString(value)&&/^[1-9][0-9]*$/.test(value);
const nonnegative=(value:unknown):value is number=>isInteger(value)&&value>=0;
const feedbackItem=(value:unknown):value is FeedbackItem=>hasFields<FeedbackItem>(value,{
 id:feedbackId,kind:(v):v is FeedbackItem['kind']=>v==='bug'||v==='feature',title:isString,description:optional(isString),
 decision:(v):v is string=>decisions.some(decision=>decision===v),progress:(v):v is string=>progressStates.some(progress=>progress===v),
 revision:(v):v is number=>isInteger(v)&&v>0,githubNumber:nullable(isInteger),closedAt:nullable(isInteger),
 createdAt:isInteger,updatedAt:isInteger,unread:optional(isBoolean),nickname:optional(nullable(isString)),memberNumber:optional(nullable(isString))
});
const feedbackEvent=(value:unknown):value is FeedbackEvent=>hasFields<FeedbackEvent>(value,{
 sequence,actorKind:(v):v is string=>v==='member'||v==='administrator',
 kind:(v):v is string=>isString(v)&&['created','reply','triage','github_link'].includes(v),
 anonymized:(v):v is number=>v===0||v===1,body:nullable(isString),delta:nullable(isString),occurredAt:isInteger
});
const feedbackItems=arrayOf(feedbackItem,20),feedbackEvents=arrayOf(feedbackEvent,50);
export const validFeedbackPage=(value:unknown):value is FeedbackPage=>hasFields<FeedbackPage>(value,{requests:feedbackItems,nextCursor:nullable(isString)});
export const validFeedbackDetail=(value:unknown):value is FeedbackDetail=>isObject(value)&&!('requests' in value)&&hasFields<FeedbackDetail>(value,{
 request:(v):v is FeedbackItem=>feedbackItem(v)&&isString(v.description),events:feedbackEvents,nextBefore:nullable(isString),through:(v):v is string=>v==='0'||sequence(v)
});
export const validFeedbackRead=(value:unknown):value is FeedbackPage|FeedbackDetail=>validFeedbackPage(value)||validFeedbackDetail(value);
export const validFeedbackCreation=(value:unknown):value is {requestId:string}=>hasFields(value,{requestId:feedbackId});
export class FeedbackFailureError extends Error {constructor(message:string,readonly uncertain=false){super(message);}}
interface FeedbackAccess {reads:FeedbackReadCache;prefetch:(path:string)=>void;memberUnread:number;adminUnread:number;refresh:()=>void;request:(path:string,body?:object,signal?:AbortSignal)=>Promise<object>;context:string}
const Context=createContext<FeedbackAccess|null>(null);
export function FeedbackProvider({children}:{children:ReactNode}){
 const auth=useAuth(),{pathname}=useLocation(),proof=auth.session?.csrfToken,context=auth.session&&auth.status==='ready'&&auth.administration?.status==='ready'?auth.session.account.userId+':'+proof+':'+(auth.administration.authorization??'')+':'+auth.administration.sections.join(','):'';
 const {feedbackReads:reads,refresh:refreshAuth}=auth;
 const [version,setVersion]=useState(0),[counts,setCounts]=useState({context:'',memberUnread:0,adminUnread:0});const lastFocus=useRef(0);
 const request=useCallback(async(path:string,body?:object,signal?:AbortSignal):Promise<object>=>{
  if(!proof||!FEEDBACK_UI_AVAILABLE){throw new FeedbackFailureError('Please log in.');}
  if(body&&!path.endsWith('/read')){reads.invalidate();}
  let response:Response;
  try{response=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof,...(body && {'Content-Type':'application/json','X-CSRF-Token':proof})},...(body && {body:JSON.stringify(body)}),signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(15_000)])});}
  catch{throw new FeedbackFailureError(body?'The outcome could not be confirmed. Retry the same operation or check the saved state before changing it.':'Feedback could not be loaded.',!!body);}
  const data:unknown=await response.json().catch(()=>null);
  if(!response.ok){const message=responseError(data,'Feedback is unavailable. Reload to check the current state.');if([401,403,409].includes(response.status)){reads.fail(path,message);void refreshAuth();}throw new FeedbackFailureError(message);}
  if(!isObject(data)){throw new FeedbackFailureError('Invalid feedback response.',!!body);}if(body&&path.endsWith('/read')){reads.expireLists();}return data;
 },[proof,refreshAuth,reads]);
 const refresh=useCallback(()=>setVersion(v=>v+1),[]);
 useEffect(()=>{if(!context||!FEEDBACK_UI_AVAILABLE){return;}const controller=new AbortController();
  void request('/api/feedback/unread',undefined,controller.signal).then(value=>{if(!controller.signal.aborted&&hasFields<{memberUnread:number;adminUnread:number}>(value,{memberUnread:nonnegative,adminUnread:nonnegative})){setCounts({context,memberUnread:value.memberUnread,adminUnread:value.adminUnread});}}).catch(()=>{if(!controller.signal.aborted){setCounts({context,memberUnread:0,adminUnread:0});}});return()=>controller.abort();
 },[context,pathname,version,request]);
 useEffect(()=>{const focus=()=>{if(Date.now()-lastFocus.current<5000||document.visibilityState==='hidden'){return;}lastFocus.current=Date.now();refresh();};window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[refresh]);
 const current=context&&counts.context===context?counts:{memberUnread:0,adminUnread:0};
 const sections=auth.administration?.sections;
 const prefetch=useCallback((path:string)=>{if(!context||!FEEDBACK_UI_AVAILABLE||path.startsWith('/api/manage/')&&!sections?.includes('feedback')){return;}reads.read(path,async signal=>{const data=await request(path,undefined,signal);if(!validFeedbackRead(data)){throw new FeedbackFailureError('Invalid feedback response.');}return data;});},[context,reads,request,sections]);
 return <Context value={{...current,refresh,request,context,reads,prefetch}}>{children}</Context>;
}
export function useFeedback(){const value=useContext(Context);if(!value){throw Error('Missing FeedbackProvider');}return value;}
export function useFeedbackRead<T extends FeedbackPage|FeedbackDetail>(path:string,check:FieldCheck<T>){
 const {request,context,reads}=useFeedback(),[version,setVersion]=useState(0);
 const state=useSyncExternalStore(reads.subscribe,()=>reads.get(path));
 const reload=useCallback(()=>{reads.expire(path);setVersion(v=>v+1);},[reads,path]);
 useEffect(()=>{if(!context){return;}reads.read(path,async signal=>{const data=await request(path,undefined,signal);if(!check(data)){throw new FeedbackFailureError('Invalid feedback response.');}return data;});},[reads,path,context,request,version,check]);
 const data=state?.data;
 return {data:context&&check(data)?data:null,error:context?state?.error??'':'',loading:!!context&&(!state||state.loading),reload};
}
export const PUBLIC_ISSUE_URL='https://github.com/Awandalo/Lan-Party/issues/new';
// Blank technical scaffold: never auto-copy private submission text or identities.
export const publicFeedbackTemplate='Problem / value:\n\nExpected behavior:\n\nActual behavior / reproduction:\n\nProposed scope:\n\nExclusions:\n\nAcceptance criteria:\n\nReview questions:\n\nPlanning only; implementation requires owner authorization.';
