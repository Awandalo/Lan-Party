import {useEffect,useLayoutEffect,useId,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {useAuth} from '../lib/auth';
import {useRoleRead} from '../lib/roles';
import type {Role} from '../lib/roles';
import {permissionLabel,administratorRole} from '../lib/role-presentation';
import {useUnsavedRole} from '../lib/use-unsaved-role';
import {useMemberLifecycle} from '../lib/use-member-lifecycle';
import {saveMemberChanges,toggleRoleChange} from '../lib/member-save';
import type {AccountCommand,RoleChange} from '../lib/member-save';
import MemberAccountControl from './MemberAccountControl';
function ReviewMember({identity,summary,onConfirm,onClose}:{identity:string;summary:Array<string>;onConfirm:()=>void;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),[checked,setChecked]=useState(false);
 useEffect(()=>{dialog.current?.showModal();},[]);
 return <dialog className="role-wizard member-review" ref={dialog} aria-label="Review member changes" onClose={onClose}><h2>Review member changes</h2><p>{identity}</p><ul>{summary.map((line,index)=><li key={index}>{line}</li>)}</ul><p>Role changes save individually, removals first. If any step fails, remaining changes stop. Saved changes are not automatically undone. Invitation delivery is separate from recipient activation.</p><button type="button" className="member-state-switch" role="switch" aria-checked={checked} onClick={()=>setChecked(value=>!value)}><span aria-hidden="true"/><span>I reviewed these member changes</span></button><div className="wizard-actions"><button type="submit" className="button button-secondary" onClick={()=>dialog.current?.close()}>Back to editing</button><button type="submit" className="button" disabled={!checked} onClick={()=>{onConfirm();dialog.current?.close();}}>Confirm review</button></div></dialog>;
}
export default function MemberRoleEditor({userId,eligible,fallback,memberLabel='',children}:{userId:string;eligible:boolean;fallback:ReactNode;memberLabel?:string;children:(editor:ReactNode,actions:ReactNode,accountEditor?:ReactNode)=>ReactNode}){
 const auth=useAuth(),read=useRoleRead('/api/manage/users/'+userId+'/roles'),lifecycle=useMemberLifecycle(userId);
 const [changes,setChanges]=useState<Array<RoleChange>>([]),[intent,setIntent]=useState<AccountCommand|null>(null),[query,setQuery]=useState(''),[active,setActive]=useState(-1);
 const [pending,setPending]=useState(false),[feedback,setFeedback]=useState(''),[accountFeedback,setAccountFeedback]=useState(''),[blocked,setBlocked]=useState(false),[review,setReview]=useState(false),[reviewOpen,setReviewOpen]=useState(false),[message,setMessage]=useState('');
 const id=useId(),saving=useRef(false),context=auth.session?.account.userId+':'+auth.session?.csrfToken,currentContext=useRef(context);
 useLayoutEffect(()=>{currentContext.current=context;return()=>{currentContext.current='';};},[context]);
 const [draftContext,setDraftContext]=useState(context);
 if(draftContext!==context){setDraftContext(context);setChanges([]);setIntent(null);setReview(false);setReviewOpen(false);setFeedback('');setAccountFeedback('');setBlocked(false);}
 const version=JSON.stringify([read.data?.revision,lifecycle.data?.version,lifecycle.data?.invitationId]);
 const [reviewVersion,setReviewVersion]=useState(version);
 if(reviewVersion!==version){setReviewVersion(version);setReview(false);setReviewOpen(false);}
 useUnsavedRole((changes.length>0||!!intent)&&!pending);
 if(!auth.administration?.sections.includes('roles')){return children(fallback,null);}
 if(!read.data){return children(<>{fallback}<small>{read.message||'Checking role membership…'}</small></>,null);}
 const data=read.data,self=userId===auth.session?.account.userId,assigned=data.assignments?.map(a=>a.roleId)??[],locked=pending||blocked;
 const restricted=(role:Role)=>!data.administrator&&(!!role.isProtected||role.id===administratorRole||data.mappings.some(m=>m.roleId===role.id&&data.permissions.some(p=>p.id===m.permissionId&&p.protected)));
 const effective=new Set(assigned);
 for(const change of changes){
  if(change.action==='assign'){effective.add(change.roleId);}else{effective.delete(change.roleId);}
 }
 const visible=data.roles.filter(role=>assigned.includes(role.id)||changes.some(c=>c.roleId===role.id)),matches=query.trim()?data.roles.filter(role=>!effective.has(role.id)&&role.isActive&&!restricted(role)&&(role.name.toLowerCase().includes(query.trim().toLowerCase())||role.code.includes(query.trim().toLowerCase()))):[];
 function stage(role:Role){setChanges(old=>toggleRoleChange(old,role.id,assigned.includes(role.id)));setReview(false);setQuery('');setActive(-1);setMessage('');setFeedback('');auth.setRoleFeedback('');}
 function choose(role:Role){if(!self&&eligible&&!locked&&!restricted(role)){stage(role);}}
 function accountIntent(action:AccountCommand['action']|null){if(!lifecycle.data){return;}setIntent(action?{action,userId,operationId:crypto.randomUUID(),version:lifecycle.data.version,issuedAt:lifecycle.data.issuedAt,invitationId:lifecycle.data.invitationId}:null);setReview(false);setAccountFeedback('');}
 async function save(){if((!changes.length&&!intent)||!review||self||saving.current||blocked||!auth.session){return;}saving.current=true;setPending(true);setFeedback('');setAccountFeedback('');
  const result=await saveMemberChanges(fetch,auth.session.csrfToken,userId,changes.map(c=>({...c,accountId:userId,revision:data.revision,operationId:crypto.randomUUID()})),intent,()=>currentContext.current===context&&lifecycle.current());
  if(currentContext.current===context){setChanges(old=>old.filter(c=>!result.savedRoleIds.includes(c.roleId)));if(result.accountSaved){setIntent(null);}if(intent){setAccountFeedback(result.message);}else {setFeedback(result.message);}setReview(false);setBlocked(result.uncertain||!!intent&&!result.accountSaved);}
  saving.current=false;setPending(false);await auth.refresh();
 }
 const editor=<div className="member-role-editor"><ul className="member-roles" aria-label="Assigned roles">{visible.map(role=>{const change=changes.find(c=>c.roleId===role.id);return <li key={role.id} className={'member-role'+(change?' membership-pending':'')}><span>{role.name}{!role.isActive?' (inactive)':''}{change?(change.action==='assign'?' · pending addition':' · pending removal'):''}</span>{!self&&!restricted(role)&&<button type="button" aria-label={change?'Undo '+role.name:'Remove '+role.name} disabled={locked} onClick={()=>stage(role)}>×</button>}</li>;})}</ul>{!visible.length&&<span className="membership-empty">No assigned roles</span>}
  {!self&&<div className="member-role-search"><input role="combobox" aria-label="Add role" aria-expanded={matches.length>0} aria-controls={id} aria-autocomplete="list" aria-activedescendant={active>=0?id+'-'+active:undefined} placeholder="Type a role name and press Enter…" value={query} disabled={locked||!eligible} onChange={event=>{setQuery(event.target.value);setActive(-1);setMessage('');}} onKeyDown={event=>{
   if(event.key==='ArrowDown'){event.preventDefault();setActive(index=>Math.min(index+1,matches.length-1));}else if(event.key==='ArrowUp'){event.preventDefault();setActive(index=>Math.max(index-1,0));}else if(event.key==='Escape'){setQuery('');setActive(-1);}else if(event.key==='Enter'){event.preventDefault();const role=matches.find(r=>r.name.toLowerCase()===query.trim().toLowerCase()||r.code===query.trim().toLowerCase())??(active>=0?matches[active]:matches.length===1?matches[0]:null);if(role){choose(role);}else {setMessage('Choose an existing role from the suggestions.');}}
  }}/>{matches.length>0&&<ul id={id} role="listbox" aria-label="Matching roles">{matches.map((role,index)=><li id={id+'-'+index} key={role.id} role="option" aria-selected={active===index} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(role)}>{role.name}</li>)}</ul>}</div>}
  {self&&<small>You cannot change your own role memberships.</small>}{!eligible&&!self&&<small>This account cannot receive new roles. Existing assignments can still be removed.</small>}{message&&<small role="status">{message}</small>}<details className="member-permissions"><summary>Effective permissions</summary><p>{data.effectivePermissions?.map(permissionLabel).join(', ')||'None'}</p></details>
 </div>;
 const actionLabel=intent?{invite:'Request a reactivation invitation',disable:'Deactivate account',cancel:'Cancel pending invitation'}[intent.action]:'';
 const summary=changes.map(c=>(data.roles.find(r=>r.id===c.roleId)?.name??'Role')+': '+(c.action==='assign'?'Not assigned → Assigned':'Assigned → Not assigned'));
 if(intent){summary.push(actionLabel+': '+(intent.action==='disable'?'Active → Administrator-disabled; preserve names and roles, revoke sessions and pending operations.':intent.action==='invite'?'Disabled → Disabled with a 30-minute invitation; recipient verification is still required.':'Cancel only the exact pending invitation; account remains disabled.'));}
 if(intent?.action==='invite'){summary.push('Retained roles: '+(data.roles.filter(r=>effective.has(r.id)).map(r=>r.name).join(', ')||'None')+'. Any retained elevated or Administrator rights become effective again after recipient verification.');}
 const actions=<div className="member-edit-footer">{(changes.length>0||intent)&&<div className="role-sticky-actions member-role-actions" aria-label="Member editing actions"><div className="role-save-state" role="status"><strong>{pending?'Saving member changes…':blocked?'Check the account result':changes.length+' role change(s)'+(intent?' · '+actionLabel:'')+' · unsaved'}</strong><small>{blocked?(accountFeedback||feedback):review?'Review confirmed. Ready to save.':'Review all staged changes before saving.'}</small></div><div className="role-action-buttons"><button type="submit" className="button button-secondary" disabled={pending} onClick={()=>{setChanges([]);setIntent(null);setReview(false);setBlocked(false);}}>Cancel</button>{blocked?<button type="submit" className="button button-secondary" onClick={()=>window.location.reload()}>Reload member to check</button>:<button type="submit" className="button button-secondary" disabled={locked} onClick={()=>setReviewOpen(true)}>{review?'Review again':'Review changes'}</button>}<button type="submit" className="button" disabled={!review||locked} onClick={()=>void save()}>Save changes</button></div></div>}{feedback&&<p className="membership-feedback" role="status">{feedback}</p>}{reviewOpen&&<ReviewMember identity={memberLabel} summary={summary} onConfirm={()=>setReview(true)} onClose={()=>setReviewOpen(false)}/>}</div>;
 return children(editor,actions,self||!data.administrator?null:<MemberAccountControl snapshot={lifecycle.data} intent={intent} locked={locked} feedback={accountFeedback} onChange={accountIntent}/>);
}
