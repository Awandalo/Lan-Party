import {useEffect, useState, useSyncExternalStore} from 'react';
import {useAuth} from './auth';
import {useAdministration} from './administration';
import {isMemberNumber} from './member-number';
import {ACHIEVEMENTS} from './achievements';
import type {MemberDetail, MemberPage, MemberSummary} from './members';
import {arrayOf,hasFields,isBoolean,isInteger,isObject,isString,nullable} from './response-fields';
function member(value:unknown):value is MemberSummary {
 return hasFields<MemberSummary>(value,{userId:isString,nickname:nullable(isString),memberNumber:isMemberNumber,
  status:(v):v is MemberSummary['status']=>v==='active'||v==='disabled'||v==='deactivated'||v==='admin-disabled'||v==='deleting',
  roles:arrayOf((role):role is MemberSummary['roles'][number]=>hasFields(role,{code:isString,name:isString,active:isBoolean}))});
}
const validAttendanceEvent=(value:unknown):value is MemberDetail['attendance']['events'][number]=>hasFields(value,{id:isString,title:isString,venue:nullable(isString),achievementsEnabled:isBoolean,
  days:(days):days is Array<string>=>arrayOf((day):day is string=>isString(day)&&/^\d{4}-\d{2}-\d{2}$/.test(day))(days)&&days.length>0});
function validAttendance(history:unknown):history is MemberDetail['attendance'] {
 return hasFields<MemberDetail['attendance']>(history,{available:isBoolean,hasMore:isBoolean,events:arrayOf(validAttendanceEvent,100)})&&(history.available||!history.events.length&&!history.hasMore);
}
function validTitle(title:unknown):title is MemberDetail['achievementTitle'] {
 return hasFields<MemberDetail['achievementTitle']>(title,{available:isBoolean,code:(code):code is MemberDetail['achievementTitle']['code']=>code===null||ACHIEVEMENTS.some(def=>def.code===code)})&&(title.code===null||title.available);
}
function detailRow(row:unknown):row is MemberDetail {
 return member(row)&&hasFields(row,{email:isString,firstName:nullable(isString),lastName:nullable(isString),prefix:nullable(isString),
  verified:isBoolean,createdAt:isInteger,attendance:validAttendance,achievementTitle:validTitle});
}
function valid(value: unknown, detail: boolean): value is MemberPage | {member:MemberDetail} {
 if (!isObject(value)) {return false;}
 if (detail) {return 'member'in value&&detailRow(value.member);}
 return hasFields<MemberPage>(value,{members:arrayOf(member,50),nextCursor:nullable((cursor):cursor is string=>isString(cursor)&&cursor.length<=140)});
}
export function useMemberRead(href: string, detail: boolean) {
 const {session,status,memberReads}=useAuth(),access=useAdministration(),[retry,setRetry]=useState(0);
 const result=useSyncExternalStore(memberReads.subscribe,()=>memberReads.get(href));
 const proof=session?.csrfToken;
 const allowed=!!session && status==='ready' && access.status==='ready' && access.sections.includes('users');
 const revision=access.revision;
 useEffect(()=>{
  if (!allowed || !proof) {return;}
  memberReads.read(href,signal=>loadMemberRead(href,detail,proof,signal),5000);
 // Mutations advance the view revision; unchanged route/focus checks keep it stable. Identity/access failures still clear and fence reads.
 },[memberReads,allowed,proof,revision,href,detail,retry]);
 return {data:allowed?result?.data??null:null,message:allowed?result?.message??'':'',loading:!allowed || !result || result.loading,retry:()=>{memberReads.expire(href);setRetry(n=>n+1);}};
}

export async function loadMemberRead(href:string,detail:boolean,proof:string,signal:AbortSignal) {
   let data:MemberPage|{member:MemberDetail}|null=null,message='';
   try {
    const response=await fetch(href,{credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof},signal:AbortSignal.any([signal,AbortSignal.timeout(15_000)])});
    if ([401,403].includes(response.status)) {message='Member access is restricted. Your account is not allowed to view members.';}
    else if (response.status===404) {message='Member not found.';}
    else if (response.status===400) {message='Invalid search or page. Check the search input and start from the first page.';}
    else if (response.status===409) {message='Your session changed. Reload before viewing members.';}
    else if (!response.ok) {message='Members are temporarily unavailable. Please try again.';}
    else {const value:unknown=await response.json();if(!valid(value,detail)){throw Error('Invalid response');}data=value;}
   } catch {message='Members are temporarily unavailable. Please try again.';}
   return {data,message};
}
