import {permissionLabel} from './role-presentation';
import {isObject} from './response-fields';
export interface ActivityEntry {sequence:string;occurredAt:number;actorId:string;actorName?:string|null;operation:string;roleId:string;roleName?:string|null;accountId:string|null;accountName?:string|null;delta:string;operationId:string}
export interface ActivityPage {entries:Array<ActivityEntry>;nextBefore:string|null;permissions?:Array<{id:string;code:string}>}
export const activityOperations:Record<string,string>={'role.create':'Role created','role.update':'Role updated','role.delete':'Role deleted','membership.add':'Role assigned','membership.remove':'Role removed'};
export function membershipAction(entry:ActivityEntry){
 const role=entry.roleName??'Unavailable role',member=entry.accountName??'Former or unavailable member';
 return entry.operation==='membership.add'?`${role} assigned to ${member}`:entry.operation==='membership.remove'?`${role} removed from ${member}`:null;
}
export function activityChanges(entry:ActivityEntry,permissions:ActivityPage['permissions']=[]){
 let delta:object={};try{const raw:unknown=JSON.parse(entry.delta);if(isObject(raw)){delta=raw;}}catch{/* Keep the original record available in technical details. */}
 const rows:Array<{field:string;before:string;after:string}>=[];
 if(entry.operation==='role.delete'){rows.push({field:'Role',before:'Existed',after:'Deleted'});}
 if('fields'in delta&&Array.isArray(delta.fields)){for(const field of delta.fields){if(typeof field==='string'){rows.push({field:{name:'Role name',description:'Description',code:'Role identifier'}[field]??field,before:'Not retained',after:'Not retained'});}}}
 for(const [key,label] of [['active','Role status'],['protected','Administrator protection'],['assigned','Membership'],['permissions','Permissions']]){
  const value:unknown=Object.getOwnPropertyDescriptor(delta,key)?.value;if(!value||typeof value!=='object'||!('before'in value)||!('after'in value)){continue;}
  const pair=value;
  const display=(v:unknown):string=>key==='permissions'&&Array.isArray(v)?v.map(id=>permissionLabel(permissions.find(p=>p.id===id)?.code??String(id))).join(', ')||'None':v===null?'Did not exist':key==='assigned'?(v?'Assigned':'Not assigned'):key==='active'?(v?'Active':'Inactive'):(v?'Protected':'Ordinary');
  if(JSON.stringify(pair.before)!==JSON.stringify(pair.after)||entry.operation==='role.create'){rows.push({field:label,before:display(pair.before),after:display(pair.after)});}
 }
 return rows;
}
