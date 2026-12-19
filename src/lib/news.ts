import {useEffect,useState} from 'react';
import type {NewsLanguage} from './news-language';
import type {CommentPart,NewsComment,NewsCommentPage} from './news-comments';
import {isNewsReaction, reactionChoices} from './news-reactions';
import type {NewsReactionState} from './news-reactions';
import {arrayOf,hasFields,isBoolean,isInteger,isString,nullable,optional,responseError} from './response-fields';
import type {FieldCheck} from './response-fields';
export interface PollSummary {mode:'single'|'multiple';closed:boolean;locked:boolean;revision:number;voters:number;options:Array<{id:string;label:string;votes:number}>}
export interface PollDraft {mode:'single'|'multiple';options:Array<string>}
export interface NewsArticle {kind?:'poll';poll?:PollSummary;id:string;slug:string;title:string;excerpt:string|null;status:'draft'|'published'|'archived';createdAt:number;updatedAt:number;publishedAt:number|null;editorName:string|null;content?:string;revision?:number;language?:NewsLanguage;commentsOpen?:boolean;commentsRevision?:number}
export interface NewsResponse {articles?:Array<NewsArticle>;article?:NewsArticle;hasMore?:boolean;permissions?:Array<string>;administrator?:boolean;id?:string;commentsAvailable?:boolean}
const textOrNull=nullable(isString);
const validPoll=(value:unknown):value is PollSummary=>hasFields<PollSummary>(value,{
 mode:(v):v is PollSummary['mode']=>v==='single'||v==='multiple',closed:isBoolean,locked:isBoolean,revision:isInteger,voters:isInteger,
 options:arrayOf((option):option is PollSummary['options'][number]=>hasFields(option,{id:isString,label:isString,votes:isInteger})),
});
const validArticle=(value:unknown):value is NewsArticle=>hasFields<NewsArticle>(value,{
 id:isString,slug:isString,title:isString,excerpt:textOrNull,createdAt:isInteger,updatedAt:isInteger,publishedAt:nullable(isInteger),editorName:textOrNull,
 status:(v):v is NewsArticle['status']=>v==='draft'||v==='published'||v==='archived',kind:optional((v):v is 'poll'=>v==='poll'),poll:optional(validPoll),
 content:optional(isString),revision:optional(isInteger),language:optional((v):v is NewsLanguage=>v==='en'||v==='nl'),
 commentsOpen:optional(isBoolean),commentsRevision:optional(isInteger),
});
const validNews=(value:unknown):value is NewsResponse=>hasFields<NewsResponse>(value,{
 articles:optional(arrayOf(validArticle)),article:optional(validArticle),hasMore:optional(isBoolean),
 permissions:optional(arrayOf(isString)),administrator:optional(isBoolean),id:optional(isString),commentsAvailable:optional(isBoolean),
});
const validPart=(value:unknown):value is CommentPart=>hasFields(value,{text:isString})||hasFields(value,{note:isString});
const validComment=(value:unknown):value is NewsComment=>hasFields<NewsComment>(value,{
 id:isString,author:textOrNull,own:isBoolean,state:(v):v is NewsComment['state']=>v==='visible'||v==='deleted'||v==='removed',
 parts:arrayOf(validPart),reason:textOrNull,revision:isInteger,createdAt:isInteger,edited:isBoolean,recoverable:isBoolean,
});
const validComments=(value:unknown):value is NewsCommentPage=>hasFields<NewsCommentPage>(value,{
 open:isBoolean,revision:isInteger,moderator:isBoolean,canManageThread:isBoolean,comments:arrayOf(validComment),next:textOrNull,
});
const validReactions=(value:unknown):value is NewsReactionState=>hasFields<NewsReactionState>(value,{
 reaction:nullable(isNewsReaction),
 counts:(counts):counts is NewsReactionState['counts']=>counts!==null&&typeof counts==='object'&&reactionChoices.every(({id})=>{const count:unknown=Object.getOwnPropertyDescriptor(counts,id)?.value;return isInteger(count)&&count>=0;}),
});
async function requestNews<Result>(check:FieldCheck<Result>,path:string,proof?:string,body?:object,signal?:AbortSignal):Promise<Result>{
 const response=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1',...(proof && {'X-LAN-Session-Proof':proof}),...(body && {'Content-Type':'application/json','X-CSRF-Token':proof??''})},...(body && {body:JSON.stringify(body)}),signal:signal??AbortSignal.timeout(15_000)});
 const data:unknown=await response.json();
 if(!response.ok){throw Error(responseError(data,'News unavailable'));}
 if(!check(data)){throw Error('News response was invalid');}
 return data;
}
export const newsRequest=(path:string,proof?:string,body?:object,signal?:AbortSignal)=>requestNews(validNews,path,proof,body,signal);
export const newsCommentRequest=(path:string,proof?:string,body?:object,signal?:AbortSignal)=>requestNews(validComments,path,proof,body,signal);
export const newsReactionRequest=(path:string,proof?:string,body?:object,signal?:AbortSignal)=>requestNews(validReactions,path,proof,body,signal);
export function useNews(path:string){
 const [state,setState]=useState<{path:string;data:NewsResponse|null;error:string}|null>(null);
 const [currentPath,setCurrentPath]=useState(path);
 if(currentPath!==path){setCurrentPath(path);setState(null);}
 useEffect(()=>{
  const c=new AbortController();
  void newsRequest(path,undefined,undefined,AbortSignal.any([c.signal,AbortSignal.timeout(15_000)]))
   .then(data=>{if(!c.signal.aborted){setState({path,data,error:''});}})
   .catch((error:unknown)=>{if(!c.signal.aborted){setState({path,data:null,error:error instanceof Error?error.message:'News unavailable'});}});
  return()=>c.abort();
 },[path]);
 return state?.path===path?{data:state.data,loading:false,error:state.error}:{data:null,loading:true,error:''};
}
export const newsDate=(timestamp:number)=>new Date(timestamp*1000).toLocaleDateString('en-GB',{timeZone:'Europe/Amsterdam',day:'numeric',month:'short',year:'numeric'});
