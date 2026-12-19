import { requireFixtureRoot } from './fixture-root';
import {fixtureBody,fixtureNumber,fixtureString} from './fixture-input';
import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router';
import App from '../../../src/App';
import {eventDates} from '../../../src/lib/event-time';
import type {EventLog, EventVenue, ManagedEvent} from '../../../src/lib/event-management';
import '../../../src/CSS/main.css';
// Fictional browser fixture: intercept all API transport; never reach providers/D1.
const template={id:'10000000-0000-4000-8000-000000000001',name:'Fictional LAN Hall',addressLine:'Example Street 1',postalCode:'0000 AA',city:'Example Town',countryCode:'NL',instructions:'Parking at side entrance',directionsUrl:'',capacity:32,rentalCents:15_000,revision:0,active:1};
const {name,addressLine,postalCode,city,countryCode,instructions,directionsUrl}=template;
const sampleVenue:EventVenue={name,addressLine,postalCode,city,countryCode,instructions,directionsUrl};
let rows:Array<ManagedEvent>=[{id:'20000000-0000-4000-8000-000000000001',title:'Fictional weekend LAN',description:JSON.stringify({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Bring your setup and join a weekend of games.'}]}]}),startsAt:Date.parse('2030-11-01T17:00:00Z')/1000,endsAt:Date.parse('2030-11-03T19:00:00Z')/1000,days:[{date:'2030-11-01'},{date:'2030-11-02'},{date:'2030-11-03'}],status:'draft',registrationStatus:'closed',listed:0,templateActive:1,revision:0,registrationHistory:0,venue:sampleVenue,capacity:32,rentalCents:15_000,minimumParticipants:8,maxGuests:1,locationId:template.id}],denied=false;
const entries:Array<EventLog>=[];
const homePreview=new URLSearchParams(location.search).get('home');
if(new URLSearchParams(location.search).get('legacy')==='1'){rows[0].endsAt=Date.parse('2030-11-03T19:32:17Z')/1000;}
if(new URLSearchParams(location.search).get('history')==='anonymous'){rows[0].registrationHistory=1;}
if(new URLSearchParams(location.search).get('event')==='published'){Object.assign(rows[0],{status:'published',listed:1});}
if(new URLSearchParams(location.search).get('event')==='cancelled'){Object.assign(rows[0],{status:'cancelled',listed:0});}
if(homePreview==='published'){Object.assign(rows[0],{status:'published',listed:1});}
if(homePreview==='empty'){rows=[];}
window.fetch=async(input,options)=>{
 const url=new URL(String(input),location.origin);
 if(url.pathname==='/api/auth/session'){return Response.json({account:{userId:'fictional-viewer',nickname:'Fictional planner',memberNumber:'11'},csrfToken:'a'.repeat(64),emailVerified:true});}
 if(url.pathname==='/api/manage/capabilities'){return Response.json({sections:denied?[]:['events','locations'],authorization:(denied?'c':'b').repeat(64)});}
 if(denied){return Response.json({},{status:403});}
 if(url.pathname==='/api/manage/locations'){return Response.json({locations:[template]});}
 if(url.pathname.startsWith('/api/event-participants/')){
  const body=fixtureBody(options?.body),event=rows.find(r=>url.pathname.endsWith(r.id));
  if(!event||options?.method!=='POST'||(body.action!=='open'&&body.action!=='close')||event.status!=='published'||body.revision!==event.revision||Number(event.endsAt)<=Date.now()/1000){return Response.json({error:'Event changed. Reload before trying again.'},{status:409});}
  Object.assign(event,{registrationStatus:body.action==='open'?'open':'closed',revision:Number(event.revision)+1});
  entries.unshift({sequence:String(entries.length+1),occurredAt:1_793_500_000,operation:'event.update',fields:'["registration"]',title:event.title,actorName:null});return Response.json({revision:event.revision});
 }
 if(url.pathname==='/api/events'||url.pathname.startsWith('/api/events/')){
  const published=rows.filter(r=>r.status==='published'&&r.listed===1).map(r=>({id:r.id,title:r.title,description:r.description,startsAt:r.startsAt,endsAt:r.endsAt,registrationStatus:r.registrationStatus,venue:r.venue,days:r.days.map(d=>({...d,remaining:32}))}));
  const event=published.find(r=>url.pathname.endsWith(String(r.id)));
  return url.pathname==='/api/events'?Response.json({events:published}):event?Response.json({event}):Response.json({error:'Not found'},{status:404});
 }
 if(url.pathname==='/api/manage/events'){
  if(options?.method==='POST'){
   const body=fixtureBody(options.body),action=fixtureString(body.action,'event action');
   const id=body.id===null||body.id===undefined?crypto.randomUUID():fixtureString(body.id,'event id'),old=rows.find(e=>e.id===id);
   if(['publish','unpublish','cancel'].includes(action)&&old){
    Object.assign(old,{listed:action==='publish'?1:0,status:action==='cancel'?'cancelled':'published',registrationStatus:action==='publish'&&Number(old.endsAt)>Date.now()/1000?'open':'closed',revision:Number(old.revision)+1});
   }else if(action==='delete'){
    rows=rows.filter(e=>e.id!==id);
   }else{
    const startsAt=fixtureNumber(body.startsAt,'event startsAt'),endsAt=fixtureNumber(body.endsAt,'event endsAt');
    const days=eventDates(startsAt,endsAt).map(date=>({date}));
    const details={...body,title:fixtureString(body.title,'event title'),startsAt,endsAt,description:JSON.stringify(body.description),days};
    if(old){
     Object.assign(old,details,{revision:Number(old.revision)+1});
    }else{
     const source=rows.find(e=>e.id===body.sourceId);
     rows.push({...details,minimumParticipants:fixtureNumber(body.minimumParticipants,'event minimumParticipants'),maxGuests:fixtureNumber(body.maxGuests,'event maxGuests'),registrationHistory:0,listed:0,templateActive:1,id,status:'draft',registrationStatus:'closed',revision:0,locationId:source?.locationId??template.id,venue:source?.venue??sampleVenue,capacity:source?.capacity??template.capacity,rentalCents:source?.rentalCents??template.rentalCents});
    }
   }
   const title=fixtureString(body.title??old?.title,'event log title');
   entries.unshift({sequence:String(entries.length+1),occurredAt:1_793_500_000,operation:'event.'+action,fields:'["details"]',title,actorName:null});return Response.json({id});
  }
  const search=url.searchParams.get('search')??'',status=url.searchParams.get('status')??'all';return Response.json({events:rows.filter(r=>String(r.title).toLowerCase().includes(search.toLowerCase())&&(status==='all'||(r.status==='published'&&!r.listed?'unpublished':r.status)===status)),templates:[template],canCreate:true,canUpdate:true,canDelete:true,canPublish:true,canCancel:true,canManageRegistrations:true});
 }
 if(url.pathname==='/api/manage/event-activity'){return Response.json({entries,nextBefore:null});}
 throw Error('Unexpected transport blocked in Events fixture');
};
const revoke=document.createElement('button');revoke.textContent='Fixture: revoke event access';revoke.style.cssText='position:fixed;right:0;bottom:0;z-index:999';revoke.onclick=()=>{denied=true;new BroadcastChannel('lan-auth-invalidation').postMessage('invalidate');};document.body.append(revoke);
history.replaceState(null,'',homePreview?'/':location.pathname.startsWith('/manage/')?location.pathname:'/manage/events');createRoot(requireFixtureRoot()).render(<BrowserRouter><App/></BrowserRouter>);
