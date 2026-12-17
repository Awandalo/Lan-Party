import SwitchInput from './SwitchInput';
import {useId,useState} from 'react';
import type {Catalogue} from '../lib/roles';
import {groups,groupLabels,groupIcons,permissionLabel} from '../lib/role-presentation';
import Icon from './Icon';
export default function RolePermissions({catalogue,ids,onChange,editing=false,modules}:{catalogue:Catalogue;ids:Array<string>;onChange:(ids:Array<string>)=>void;editing?:boolean;modules?:Array<string>}){
 const available=groups(catalogue).filter(group=>!modules||modules.includes(group)),[expanded,setExpanded]=useState<Array<string>>([]),uid=useId();
 return <section className="permission-groups" aria-label="Permissions"><div className="permissions-heading"><div><h2>Permissions</h2><p>{editing?'Choose what this role is allowed to do.':'Explore the access included in this role.'}</p></div><button type="button" className="text-action" onClick={()=>setExpanded(expanded.length?[]:available)}>{expanded.length?'Collapse all':'Expand all'}</button></div>
  {!available.length&&<p>Select categories in the previous step to configure permissions. No permissions are granted automatically.</p>}
  {available.map(group=>{const permissions=catalogue.permissions.filter(p=>p.code.startsWith(group+'.')),open=expanded.includes(group),count=permissions.filter(p=>ids.includes(p.id)).length,id=uid+'-'+group;
   return <div className={'permission-group'+(open?' is-open':'')} key={group}><h3><button type="button" className="permission-group-trigger" aria-expanded={open} aria-controls={id} onClick={()=>setExpanded(old=>open?old.filter(g=>g!==group):[...old,group])}><span className="role-icon"><Icon name={groupIcons[group]??'grid'}/></span><span>{groupLabels[group]??group}<small>{count} of {permissions.length} enabled</small></span><Icon name="arrow"/></button></h3><div className="permission-collapse" id={id} inert={!open}><div><div className="permission-items">{permissions.map(permission=><label className="permission-row" key={permission.id}><span><strong>{permissionLabel(permission.code)}</strong><small>{permission.description}{permission.protected?' · Administrator-controlled':''}</small></span><SwitchInput aria-label={permissionLabel(permission.code)} checked={ids.includes(permission.id)} disabled={!editing||permission.protected&&!catalogue.administrator} onChange={event=>onChange(event.target.checked?[...ids,permission.id]:ids.filter(id=>id!==permission.id))}/></label>)}</div></div></div></div>;
  })}<p className="role-footnote">Permission categories for future features do not make those features available.</p>
 </section>;
}
