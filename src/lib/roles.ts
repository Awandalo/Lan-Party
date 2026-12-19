import {useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {useAuth} from './auth';
import type {ActivityEntry,ActivityPage} from './role-activity';
import {arrayOf,hasFields,isBoolean,isInteger,isString,nullable,optional} from './response-fields';
export interface Role {id:string;code:string;name:string;description:string|null;isActive:number;isProtected:number;assignedMemberCount?:number}
export interface Catalogue {revision:number;administrator:boolean;deletionAvailable?:boolean;roles:Array<Role>;permissions:Array<{id:string;code:string;description:string;protected:boolean}>;mappings:Array<{roleId:string;permissionId:string;grantedAt:number}>;assignments?:Array<{roleId:string;assignedAt:number}>;effectivePermissions?:Array<string>}
export const builtIn=(role:Role)=>['1ff3ba6a-1567-4b90-bd5f-74d4d35a7ca7','193e06d9-4dfa-4ef9-80f2-9d457b6b7b5f'].includes(role.id);
const flag=(value:unknown):value is 0|1=>value===0||value===1;
const name=nullable(isString),optionalName=optional(name);
const permissionKey={id:isString,code:isString};
const validCatalogue=(value:unknown):value is Catalogue=>hasFields<Catalogue>(value,{
 revision:isInteger,administrator:isBoolean,deletionAvailable:optional(isBoolean),
 roles:arrayOf((role):role is Role=>hasFields<Role>(role,{id:isString,code:isString,name:isString,description:name,
  isActive:flag,isProtected:flag,assignedMemberCount:optional((count):count is number=>isInteger(count)&&count>=0)}),200),
 permissions:arrayOf((permission):permission is Catalogue['permissions'][number]=>hasFields(permission,{...permissionKey,description:isString,protected:isBoolean}),100),
 mappings:arrayOf((mapping):mapping is Catalogue['mappings'][number]=>hasFields(mapping,{roleId:isString,permissionId:isString,grantedAt:isInteger}),20_000),
 assignments:optional(arrayOf((assignment):assignment is NonNullable<Catalogue['assignments']>[number]=>hasFields(assignment,{roleId:isString,assignedAt:isInteger}))),
 effectivePermissions:optional(arrayOf(isString)),
});
const validActivity=(value:unknown):value is ActivityPage=>hasFields<ActivityPage>(value,{
 entries:arrayOf((entry):entry is ActivityEntry=>hasFields<ActivityEntry>(entry,{sequence:isString,occurredAt:isInteger,
  actorId:isString,operation:isString,roleId:isString,delta:isString,operationId:isString,accountId:name,
  actorName:optionalName,accountName:optionalName,roleName:optionalName}),20),
 nextBefore:name,permissions:optional(arrayOf((permission):permission is {id:string;code:string}=>hasFields(permission,permissionKey),100)),
});
const roleChecks={roles:validCatalogue,activity:validActivity};
interface RoleReaders {roles:Catalogue;activity:ActivityPage}
type RoleRead<T>={data:T|null;message:string;loading:boolean;reload:()=>void};
export function useRoleRead(href:string,section?:'roles'):RoleRead<Catalogue>;
export function useRoleRead(href:string,section:'activity'):RoleRead<ActivityPage>;
export function useRoleRead(href:string,section:keyof RoleReaders='roles'){
 const auth=useAuth(),proof=auth.session?.csrfToken,principal=auth.session?.account.userId;
 const {roleReads}=auth;
 const sections=auth.administration?.sections.join(',');
 const allowed=auth.status==='ready'&&auth.administration?.status==='ready'&&auth.administration.sections.includes(section)&&(!href.startsWith('/api/manage/users/')||auth.administration.sections.includes('users'));
 const revision=auth.administration?.revision;
 const [retry,setRetry]=useState(0);
 const result=useSyncExternalStore(roleReads.subscribe,()=>roleReads.get(href));
 useEffect(()=>{
  if(!allowed||!proof){return;}
  roleReads.read(href,section,signal=>loadRoleRead(href,section,proof,signal),5000);
 },[roleReads,allowed,proof,principal,href,revision,retry,section,sections]);
 const value=result?.data;
 const data=useMemo(()=>allowed&&roleChecks[section](value)?value:null,[allowed,section,value]);
 return {data,message:allowed?result?.message??'':'',loading:!allowed||!result||result.loading,reload:()=>{roleReads.expire(href);setRetry(n=>n+1);}};
}
export function useRoleMutation(){
 const auth=useAuth(),[pending,setPending]=useState(false),setMessage=auth.setRoleFeedback;
 async function save(href:string,body:object,successMessage='Change saved.'){
  if(pending||!auth.session){return false;}setPending(true);setMessage('');
  try{
   const response=await fetch(href,{method:'POST',credentials:'same-origin',redirect:'error',headers:{'Content-Type':'application/json','X-LAN-Request':'1','X-LAN-Session-Proof':auth.session.csrfToken,'X-CSRF-Token':auth.session.csrfToken},body:JSON.stringify({...body,operationId:crypto.randomUUID()}),signal:AbortSignal.timeout(15_000)});
   if(!response.ok){const result:unknown=await response.json().catch(()=>null);setMessage(response.status===409&&hasFields(result,{code:isString})&&result.code==='role_assigned'?'Unassign this role from every member before deleting it, including inactive accounts.':response.status===409?'The state changed or this operation was processed. Reload and review before submitting again.':response.status===403?'This change is restricted.':'The change could not be confirmed. Reload and inspect the activity log before submitting again.');return false;}
   setMessage(successMessage);return true;
  }catch{setMessage('The outcome is unknown. Reload and inspect the activity log before submitting again.');return false;}
  finally{setPending(false);await auth.invalidateAdministration();}
 }
 return {save,pending,message:auth.roleFeedback};
}

export async function loadRoleRead(href:string,section:'roles'|'activity',proof:string,signal:AbortSignal) {
   let data:unknown=null,message='';
   try{
    const response=await fetch(href,{credentials:'same-origin',redirect:'error',headers:{'X-LAN-Request':'1','X-LAN-Session-Proof':proof},signal:AbortSignal.any([signal,AbortSignal.timeout(15_000)])});
    if(response.ok){const value:unknown=await response.json();if(!roleChecks[section](value)){throw Error('Invalid role response');}data=value;}
    else {message=[401,403].includes(response.status)?'Access is restricted.':'Role information is unavailable. Reload to check the current state.';}
   }catch{message='Role information is unavailable. Reload to check the current state.';}
   return {data,message};
}
