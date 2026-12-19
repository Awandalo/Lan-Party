import {feedbackLabel} from '../lib/feedback';
import type {FeedbackItem} from '../lib/feedback';
export const feedbackPrivacy='Please do not include passwords, recovery codes, contact details or sensitive participant information.';
export function FeedbackState({loading,error,retry,refreshing=false}:{loading:boolean;error:string;retry:()=>void;refreshing?:boolean}){return <><p className="feedback-progress" role="status">{loading?(refreshing?'Checking for updates…':'Loading feedback…'):'\u00a0'}</p>{error&&<div role="alert"><p>{error}</p><button type="submit" className="button button-secondary" onClick={retry}>Reload</button></div>}</>;}
export function FeedbackLabels({item}:{item:FeedbackItem}){return <div className="feedback-labels"><span>{item.kind==='bug'?'Bug report':'Feature request'}</span><span>Decision: {feedbackLabel(item.decision)}</span><span>Progress: {feedbackLabel(item.progress)}</span></div>;}
export function FeedbackDelta({text}:{text:string}){
 let changes:Array<{key:string;before:string;after:string}>;
 try{
  const delta:unknown=JSON.parse(text);
  if(!delta||typeof delta!=='object'||Array.isArray(delta)){throw Error('Invalid change details');}
  const pairs:Array<[string,unknown]>=Object.entries(delta);
  const entries=pairs.map(([key,value])=>{if(!value||typeof value!=='object'||Array.isArray(value)||!('before' in value)||!('after' in value)){throw Error('Invalid field details');}return {key,before:value.before,after:value.after};});
  // Older records include both triage fields even when just one changed.
  // Filter presentation only; retain the original event and independent values.
  changes=entries.flatMap(value=>value.before===value.after?[]:[{
   key:value.key,before:feedbackLabel(String(value.before??'None')),after:feedbackLabel(String(value.after??'None')),
  }]);
 }catch{return <p>Change details unavailable.</p>;}
 return changes.length?<dl>{changes.map(({key,before,after})=><div key={key}><dt>{feedbackLabel(key)}</dt><dd>{before} → {after}</dd></div>)}</dl>:<p>No field changes recorded.</p>;
}
