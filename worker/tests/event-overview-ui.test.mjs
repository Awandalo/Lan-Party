import assert from 'node:assert/strict';
import {createRequire,Module} from 'node:module';
import {test} from 'node:test';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('wrangler/package.json'))('esbuild');
const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {MemoryRouter} from 'react-router';import EventOverviewActions from './src/components/EventOverviewActions';import EventSections from './src/components/EventSections';export {createRegistrationDeadline} from './src/lib/event-registration-deadline';export {eventMenuPosition} from './src/components/EventActionsMenu';export const render=(row,access,pending=false)=>renderToStaticMarkup(<MemoryRouter><EventOverviewActions row={row} access={access} onDelete={()=>{}} onDuplicate={()=>{}} onEdit={()=>{}} onLifecycle={()=>{}} onRegistration={()=>{}} onFinish={()=>{}} pending={pending}/></MemoryRouter>);export const sections=()=>renderToStaticMarkup(<EventSections/>);`},bundle:true,packages:'external',platform:'node',format:'cjs',write:false,loader:{'.css':'empty'}});
const mod=new Module(import.meta.filename);mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(bundle.outputFiles[0].text,import.meta.filename);const {render,sections,eventMenuPosition,createRegistrationDeadline}=mod.exports;
const row={id:'20000000-0000-4000-8000-000000000001',revision:0,status:'draft',listed:0,registrationHistory:0},all={canCreate:true,canUpdate:true,canDelete:true,canPublish:true,canCancel:true},none=Object.fromEntries(Object.keys(all).map(k=>[k,false]));
void test('Overview groups secondary actions in a closed accessible menu and retains the primary edit control',()=>{
 const html=render(row,all);assert.ok(html.includes('aria-haspopup="menu" aria-expanded="false"'));assert.ok(html.includes('aria-label="Event actions" aria-hidden="true" inert=""'));assert.equal((html.match(/role="menuitem"/g)??[]).length,4);
 for(const label of ['Delete event','Duplicate','Cancel event','Publish','Edit Draft']){assert.ok(html.includes(label),label);}
 assert.equal(html.includes('View public page'),false);assert.ok(html.includes('class="event-primary-actions"'));
});
void test('published/terminal states retain the correct public/edit hierarchy and lifecycle actions',()=>{
 const html=render({...row,status:'published',listed:1},all);assert.ok(html.includes('Unpublish'));assert.ok(html.includes('href="/events/'+row.id+'"'));assert.ok(html.includes('View public page'));assert.ok(html.includes('>Edit event</button>'));
 const terminal=render({...row,status:'cancelled'},all);assert.equal((terminal.match(/role="menuitem"/g)??[]).length,2);for(const label of ['Cancel event','Publish','Edit event','View public page']){assert.equal(terminal.includes(label),false,label);}
});
void test('registration menu follows current status, explicit permission, event lifecycle and pending state',()=>{
 const published={...row,status:'published',registrationStatus:'closed',endsAt:Date.now()/1000+86_400},access={...none,canManageRegistrations:true};
 assert.ok(render(published,access).includes('<span>Reopen registration</span>'));assert.equal((render(published,access).match(/role="menuitem"/g)??[]).length,1);
 assert.ok(render({...published,registrationStatus:'open'},access).includes('<span>Close registration</span>'));
 assert.ok(render(published,access,true).includes('A change is being saved.'));
 for(const event of [{...published,status:'draft'},{...published,status:'cancelled'},{...published,status:'archived'},{...published,endsAt:1},{...published,revision:null}]){assert.equal(render(event,access).includes('Reopen registration'),false);}
 assert.equal(render(published,none).includes('Reopen registration'),false);
});
void test('the event deadline notifies the menu to remove registration controls without a refresh',({mock})=>{
 const now=Date.UTC(2030,10,1,18);
 mock.timers.enable({apis:['Date','setTimeout'],now});
 const event={...row,status:'published',registrationStatus:'closed',endsAt:(now+1000)/1000};
 const access={...all,canManageRegistrations:true};
 const deadline=createRegistrationDeadline(event.endsAt);
 let html=render(event,access);
 let updates=0;
 const unsubscribe=deadline.subscribe(()=>{
  updates++;
  html=render(event,access);
 });
 try {
  assert.ok(html.includes('Reopen registration'));
  mock.timers.tick(999);
  assert.equal(updates,0);
  assert.equal(deadline.getSnapshot(),true);
  mock.timers.tick(1);
  assert.equal(updates,1);
  assert.equal(deadline.getSnapshot(),false);
  assert.equal(html.includes('Reopen registration'),false);
  assert.ok(html.includes('Finish event'));
  assert.equal(render({...event,registrationStatus:'open'},access).includes('Close registration'),false);
 } finally {
  unsubscribe();
 }
});
void test('history and current permissions control menu availability without bypassing disabled actions',()=>{
 const history=render({...row,registrationHistory:1},all);assert.equal((history.match(/ disabled=""/g)??[]).length,1);assert.equal((history.match(/Unavailable: this event has registration history./g)??[]).length,1);
 const noAccess=render(row,none);assert.equal(noAccess.includes('aria-haspopup="menu"'),false);assert.equal(noAccess.includes('Edit Draft'),false);
 const update=render(row,{...none,canUpdate:true});assert.equal(update.includes('aria-haspopup="menu"'),false);assert.ok(update.includes('Edit Draft'));
 const publisher=render(row,{...none,canPublish:true});assert.equal((publisher.match(/role="menuitem"/g)??[]).length,1);assert.ok(publisher.includes('Publish'));assert.equal(publisher.includes('Delete event'),false);
});
void test('future sections are explicitly unavailable and introduce no navigation or pretend panels',()=>{
 const html=sections();assert.ok(html.includes('aria-current="page"'));assert.ok(html.includes('>Overview</button>'));assert.equal((html.match(/disabled=""/g)??[]).length,2);assert.equal((html.match(/Coming later/g)??[]).length,2);assert.equal(html.includes('href='),false);assert.equal(html.includes('role="tab"'),false);
});

void test('short-viewport placement keeps a flipped menu below the sticky header and inside horizontal bounds',()=>{
 const rect={top:201.5,bottom:245.5,left:37},space={width:553,height:320,headerBottom:69,menuWidth:288,menuHeight:196,gap:8};
 const position=eventMenuPosition(rect,space);assert.equal(position.above,true);assert.equal(position.top,81);assert.equal(rect.top-space.gap-position.height,81);assert.ok(rect.top-space.gap-position.height>=space.headerBottom+12);
 const narrow={...space,width:305,height:844,menuWidth:241},below=eventMenuPosition({top:100,bottom:144,left:250},narrow);assert.equal(below.above,false);assert.ok(below.left+narrow.menuWidth<=305-12);assert.ok(below.left>=12);assert.equal(below.top,152);
});


void test('Finish event sits beside Edit event and keeps its lifecycle and permission gates',()=>{
 const event={...row,status:'published',endsAt:1},access={...all,canManageRegistrations:true};
 const html=render(event,access);
 assert.ok(html.includes('class="button button-secondary">Finish event</button><button type="submit" class="button">Edit event</button>'));
 assert.equal(html.includes('finish-event-callout'),false);
 for(const endsAt of [null,Date.now()/1000+86_400]){assert.ok(render({...event,endsAt},access).includes('class="button button-secondary">Finish event</button>'));}
 assert.ok(render(event,access,true).includes('disabled=""'));
 for(const changed of [{...event,finalized:1},{...event,status:'draft'},{...event,revision:null}]){assert.equal(render(changed,access).includes('Finish event'),false);}
 assert.equal(render(event,all).includes('Finish event'),false);
});
