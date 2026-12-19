import { hasAsciiControl } from '../src/lib/ascii-control';
import type {JsonValue} from '../src/lib/json-value';
import {isJsonObject} from './json-input';
import {NewsError} from './news-data';
export async function pollsReady(db:D1Database){return !!await db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='news_poll_selections'").first();}
export type PollMode='single'|'multiple';
export function pollDraft(p:JsonValue):{mode:PollMode;options:Array<string>}{
 if(!isJsonObject(p)){throw new NewsError(400,'Check poll choices');}
 const {mode,options:submitted}=p;
 if(Object.keys(p).sort().join(',')!=='mode,options'||mode!=='single'&&mode!=='multiple'||!Array.isArray(submitted)||submitted.length<2||submitted.length>8||!submitted.every((option):option is string=>typeof option==='string'&&!!option.trim()&&option.trim().length<=120&&!hasAsciiControl(option))){throw new NewsError(400,'Choose a voting mode and 2–8 answers up to 120 characters');}
 const options=submitted.map(o=>o.trim());if(new Set(options.map(o=>o.toLocaleLowerCase('en'))).size!==options.length){throw new NewsError(400,'Each answer must be different');}
 return {mode,options};
}
export async function pollSummaries(db:D1Database,ids:Array<string>){
 if(!ids.length||!await pollsReady(db)){return new Map<string,PollSummary>();}
 const input=JSON.stringify(ids),rows=(await db.prepare('SELECT p.*,(SELECT count(*) FROM news_poll_ballots b WHERE b.poll_id=p.article_id) AS voters FROM news_polls p WHERE p.article_id IN (SELECT value FROM json_each(?))').bind(input).all<{article_id:string;mode:PollMode;closed:number;locked:number;revision:number;voters:number}>()).results;
 const options=(await db.prepare('SELECT o.poll_id,o.id,o.label,(SELECT count(*) FROM news_poll_selections s WHERE s.poll_id=o.poll_id AND s.option_id=o.id) AS votes FROM news_poll_options o WHERE o.poll_id IN (SELECT value FROM json_each(?)) ORDER BY o.poll_id,o.sort_order').bind(input).all<{poll_id:string;id:string;label:string;votes:number}>()).results;
 return new Map(rows.map(p=>[p.article_id,{mode:p.mode,closed:p.closed===1,locked:p.locked===1,revision:p.revision,voters:p.voters,options:options.filter(o=>o.poll_id===p.article_id).map(({id,label,votes})=>({id,label,votes}))}]));
}
export interface PollSummary {mode:PollMode;closed:boolean;locked:boolean;revision:number;voters:number;options:Array<{id:string;label:string;votes:number}>}
