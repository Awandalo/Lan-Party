import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {before} from 'node:test';
const require=createRequire(import.meta.url),wr=createRequire(require.resolve('wrangler/package.json'));
const {Miniflare,convertV4MiniflareOptions}=wr('miniflare'),{build}=wr('esbuild');
const origin='http://127.0.0.1:5173';
let script,migrations;
before(async()=>{
 const pageShell=await readFile(new URL('../../../index.html',import.meta.url),'utf8');
 script=(await build({stdin:{resolveDir:fileURLToPath(new URL('../../../',import.meta.url)),contents:`
 import app from './worker/index';import {sessionCsrfToken} from './worker/auth/csrf';import {generateToken,digestToken} from './worker/auth/tokens';
 import {localMailbox,EmailDeliveryError} from './worker/auth/email';
 import {deleteAccount} from './worker/auth/account-deletion';
 let paymentOutcome='sent';const paymentMessages=[],providerMessages=[];let rejectRegistrationMail=false;const originalMail=localMailbox.send.bind(localMailbox);localMailbox.send=async mail=>{if(rejectRegistrationMail&&mail.purpose==='event-registration')throw Error('Fictional mail failure');if(mail.purpose==='event-payment'){paymentMessages.push(mail);if(paymentOutcome!=='sent')throw new EmailDeliveryError(paymentOutcome);await originalMail(mail);return {id:crypto.randomUUID()};}return originalMail(mail);};
 globalThis.fetch=async(url,options)=>{
  if(String(url)!=='https://api.resend.com/emails')throw Error('External requests are disabled in this fixture');
  providerMessages.push(JSON.parse(options.body));
  return Response.json({id:crypto.randomUUID()});
 };
 const background=new Set();
 export default{async fetch(request,env,ctx){const path=new URL(request.url).pathname;
 if(!path.startsWith('/api/'))env={...env,ASSETS:{fetch:async asset=>new URL(asset.url).pathname==='/index.html'
  ?new Response(${JSON.stringify(pageShell)},{headers:{'Content-Type':'text/html; charset=utf-8','ETag':'"fixture-shell"','Cache-Control':'public, max-age=31536000'}})
  :new Response(null,{status:404})}};
 if(path==='/fixture-news-delete'){await deleteAccount(env.DB,request.headers.get('X-Fixture-Actor'),0,request.headers.get('X-Fixture-Digest'));return new Response('deleted');}
 if(path==='/fixture-payment-emails')return Response.json(paymentMessages);
 if(path==='/fixture-payment-provider')return Response.json(providerMessages);
 if(path==='/fixture-news-comment-maintenance'){const tasks=[];await app.scheduled({cron:'0 3 * * *'},{...env,AUTH_ENVIRONMENT:'dev'},{waitUntil:task=>tasks.push(task)});await Promise.all(tasks);return new Response('purged');}
 if(path==='/fixture-drain'){await Promise.all([...background]);return new Response('drained');}
 if(path==='/fixture-registration-maintenance'){await app.scheduled({cron:'0 3 * * *'},{...env,AUTH_ENVIRONMENT:'dev'},ctx);return new Response('scheduled');}
 const runtime=ctx;ctx={waitUntil(task){background.add(task);runtime.waitUntil(task.finally(()=>background.delete(task)));}};
 if(path!='/fixture'){
  if(['sent','failed','unknown'].includes(request.headers.get('X-Fixture-Payment-Outcome')))paymentOutcome=request.headers.get('X-Fixture-Payment-Outcome');
  if(request.headers.get('X-Fixture-Mail-Failure')==='1')rejectRegistrationMail=true;
  const registrationFence=request.headers.get('X-Fixture-Registration-Fence');
  if(registrationFence){
   let batchCount=0;
   const db=new Proxy(env.DB,{get(target,key){if(key==='batch')return async statements=>{if(++batchCount===(request.headers.get('X-Fixture-Payment-Commit')==='1'?1:2)){
    if(registrationFence==='session')await env.DB.prepare('UPDATE auth_sessions SET revoked_at=unixepoch() WHERE token_digest=?').bind(request.headers.get('X-Fixture-Digest')).run();
    if(registrationFence==='generation')await env.DB.prepare('UPDATE users SET auth_version=auth_version+1 WHERE id=?').bind(request.headers.get('X-Fixture-Actor')).run();
    if(registrationFence==='permission')await env.DB.prepare("DELETE FROM user_roles WHERE user_id=?").bind(request.headers.get('X-Fixture-Actor')).run();
    if(registrationFence==='close')await env.DB.prepare("UPDATE events SET registration_status='closed' WHERE id=?").bind(request.headers.get('X-Fixture-Event')).run();
   }return target.batch(statements);};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
   return app.fetch(request,{...env,DB:db},ctx);
  }
  // Poll-only test interleaving, after preflight and before the atomic ballot write.
  const lockPoll=request.headers.get('X-Fixture-Poll-Lock');
  if(lockPoll&&path==='/api/manage/news'){
   const db=new Proxy(env.DB,{get(target,key){if(key==='batch')return async statements=>{
    await env.DB.batch([env.DB.prepare('INSERT INTO news_poll_ballots(poll_id,user_id,revision,updated_at,window_started_at,changes) VALUES(?,?,1,unixepoch(),unixepoch(),1)').bind(lockPoll,request.headers.get('X-Fixture-Actor')),env.DB.prepare('INSERT INTO news_poll_selections(poll_id,user_id,option_id) SELECT ?,?,id FROM news_poll_options WHERE poll_id=? ORDER BY sort_order LIMIT 1').bind(lockPoll,request.headers.get('X-Fixture-Actor'),lockPoll)]);
    return target.batch(statements);};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
   return app.fetch(request,{...env,DB:db},ctx);
  }
  const pollFence=request.headers.get('X-Fixture-Poll-Fence');
  if(pollFence&&path.startsWith('/api/polls/')){
   const db=new Proxy(env.DB,{get(target,key){if(key==='batch')return async statements=>{
    if(pollFence==='close')await env.DB.prepare('UPDATE news_polls SET closed=1,revision=revision+1 WHERE article_id=?').bind(path.slice('/api/polls/'.length)).run();
    if(pollFence==='unpublish')await env.DB.prepare("UPDATE news_articles SET publication_status='archived' WHERE id=?").bind(path.slice('/api/polls/'.length)).run();
    return target.batch(statements);};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
   return app.fetch(request,{...env,DB:db},ctx);
  }
  if(request.headers.get('X-Fixture-Read-Profile')==='1'){
   const sqls=[],tasks=[],prepared=new WeakMap();let batches=0,batchStatements=0;
   const statement=(value,sql)=>{
    const wrapped=new Proxy(value,{get(target,key){if(key==='bind')return(...args)=>statement(target.bind(...args),sql);const entry=Reflect.get(target,key);if(['first','all','run'].includes(key))return(...args)=>{sqls.push(sql);return entry.apply(target,args);};return typeof entry==='function'?entry.bind(target):entry;}});
    prepared.set(wrapped,value);
    return wrapped;
   };
   const db=new Proxy(env.DB,{get(target,key){
    if(key==='prepare')return sql=>statement(target.prepare(sql),sql);
    if(key==='batch')return statements=>{batches++;batchStatements+=statements.length;return target.batch(statements.map(s=>prepared.get(s)));};
    const entry=Reflect.get(target,key);return typeof entry==='function'?entry.bind(target):entry;
   }});
   const allowlist=request.headers.get('X-Fixture-Dev-Allowlist');
   if(allowlist&&path.startsWith('/api/event-finance/')){
    const devOrigin='https://dev.lan-party.club';
    request=new Request(devOrigin+path,request);
    env={...env,AUTH_ENVIRONMENT:'dev',AUTH_SESSION_MODE:'hosted-dev',AUTH_PUBLIC_ORIGIN:devOrigin,AUTH_EMAIL_TRANSPORT:'resend',AUTH_DEV_RECIPIENT_ALLOWLIST:allowlist,RESEND_API_KEY:'fictional-fixture-key',AUTH_EMAIL_PROVIDER_DAILY_LIMIT:'100',AUTH_EMAIL_PROVIDER_MONTHLY_LIMIT:'3000'};
   }
   const response=await app.fetch(request,{...env,DB:db},{waitUntil:p=>tasks.push(p)});
   response.headers.set('X-Fixture-Background-Cleanup',String(tasks.length));
   response.headers.set('X-Fixture-Role-Schema-Reads',String(sqls.filter(s=>s.includes("name IN ('rbac_state','role_activity')")).length));
   response.headers.set('X-Fixture-Feedback-Schema-Reads',String(sqls.filter(s=>s.includes("name IN ('feedback_requests','feedback_events','feedback_reads')")).length));
   response.headers.set('X-Fixture-Foreground-Queries',String(sqls.length));
   response.headers.set('X-Fixture-D1-Calls',String(sqls.length+batches));
   response.headers.set('X-Fixture-D1-Batch-Statements',String(batchStatements));
   for(const task of tasks)ctx.waitUntil(task);
   return response;
  }
  // Test-only interleaving: invoke the real RBAC endpoint after lifecycle
  // prechecks, before its transaction. Never included in the deployed Worker.
  // Test-only retained-history interleaving after preflight, before the batch.
  const historyEvent=request.headers.get('X-Fixture-Event-History');
  if(historyEvent){
   const db=new Proxy(env.DB,{get(target,key){if(key==='batch')return async statements=>{await env.DB.prepare('INSERT INTO anonymous_event_registrations(event_id,total) VALUES (?,1)').bind(historyEvent).run();return target.batch(statements);};const entry=Reflect.get(target,key);return typeof entry==='function'?entry.bind(target):entry;}});
   return app.fetch(request,{...env,DB:db},ctx);
  }
  const member=request.headers.get('X-Fixture-Rbac-Remove');
  if(!member)return app.fetch(request,env,ctx);
  let removalStatus=0;
  const queries=new WeakMap();
  const statement=(value,sql)=>{const wrapped=new Proxy(value,{get(target,key){if(key==='bind')return(...args)=>statement(target.bind(...args),sql);const entry=Reflect.get(target,key);return typeof entry==='function'?entry.bind(target):entry;}});queries.set(wrapped,sql);return wrapped;};
  const db=new Proxy(env.DB,{get(target,key){
   if(key==='prepare')return sql=>statement(target.prepare(sql),sql);
   if(key==='batch')return async statements=>{
    if(statements.some(s=>queries.get(s)?.startsWith('INSERT INTO account_lifecycle'))){
     const headers=new Headers(request.headers);headers.delete('Content-Length');
     const removal=await app.fetch(new Request(new URL('/api/manage/users/'+member+'/roles',request.url),{method:'POST',headers,body:JSON.stringify({action:'remove',accountId:member,roleId:'1ff3ba6a-1567-4b90-bd5f-74d4d35a7ca7',revision:Number(request.headers.get('X-Fixture-Rbac-Revision')),operationId:crypto.randomUUID()})}),env);
     removalStatus=removal.status;
    }
    return target.batch(statements);
   };
   const entry=Reflect.get(target,key);return typeof entry==='function'?entry.bind(target):entry;
  }});
  const response=await app.fetch(request,{...env,DB:db},ctx);response.headers.set('X-Fixture-Rbac-Status',String(removalStatus));return response;
 }
 const token=generateToken();const digest=await digestToken(token,'session');return Response.json({token,digest,csrf:await sessionCsrfToken(digest,env.AUTH_RATE_LIMIT_SECRET)});}};`},bundle:true,write:false,format:'esm',platform:'browser'})).outputFiles[0].text;
 migrations=[];
 for(const name of(await readdir(new URL('../../../migrations/',import.meta.url))).filter(n=>/^\d{4}_.*\.sql$/.test(n)).sort()){
 let rest=(await readFile(new URL('../../../migrations/'+name,import.meta.url),'utf8')).replaceAll(/--[^\n]*/g,'').trim();
 const parts=[];
 while(rest){const end=rest.startsWith('CREATE TRIGGER')?rest.indexOf('\nEND;')+5:rest.indexOf(';')+1;if(end<=0||end===4){throw Error('Incomplete SQL '+name);}parts.push(rest.slice(0,end));rest=rest.slice(end).trim();}migrations.push(parts);
 }
});
async function local(run,count){
 const simulator=new Miniflare(convertV4MiniflareOptions({modules:true,script,compatibilityDate:'2026-10-11',cf:false,d1Databases:{DB:randomUUID()},bindings:{AUTH_RATE_LIMIT_SECRET:'33'.repeat(32),AUTH_SESSION_MODE:'local-only',AUTH_EMAIL_TRANSPORT:'local',AUTH_PUBLIC_ORIGIN:origin}}));
 try{
 const db=await simulator.getD1Database('DB'),sql=(q,...args)=>db.prepare(q).bind(...args);
 const migrate=(index,after=[])=>db.batch([...migrations[index-1],...after].map(p=>db.prepare(p)));
 for(const parts of migrations.slice(0,count)){await db.batch(parts.map(p=>db.prepare(p)));}
 const value=async()=> (await simulator.dispatchFetch(origin+'/fixture')).json();
 const user=async({admin=false,genuine=false}={})=>{
 const id=randomUUID(),time=await sql('SELECT unixepoch() n').first('n'),session=await value();
 await sql("INSERT INTO users(id,first_name,last_name,email,email_normalized,email_verified_at,created_at,updated_at) VALUES (?,'Fictional','Person',?,?,?,?,?)",id,id+'@example.test',id+'@example.test',time-10,time-10,time-10).run();
  if(genuine){await sql("INSERT INTO user_roles(user_id,role_id,assigned_at) SELECT ?,id,0 FROM roles WHERE code='admin'",id).run();}
 if(admin){
 await sql("INSERT OR IGNORE INTO roles(id,code,name,is_active,created_at,updated_at) VALUES ('30000000-0000-4000-8000-000000000001','fixture_admin','Fictional delegated staff',1,0,0)").run();
 await sql("INSERT OR IGNORE INTO role_permissions(role_id,permission_id,granted_at) SELECT '30000000-0000-4000-8000-000000000001',permission_id,0 FROM role_permissions WHERE role_id='1ff3ba6a-1567-4b90-bd5f-74d4d35a7ca7'").run();
 await sql("INSERT INTO user_roles(user_id,role_id,assigned_at) VALUES (?,'30000000-0000-4000-8000-000000000001',0)",id).run();
 }
 await sql('INSERT INTO auth_sessions(id,user_id,token_digest,auth_version,created_at,expires_at) VALUES (?,?,?,0,?,?)',randomUUID(),id,session.digest,time-1,time+604_800).run();return{id,...session};
 };
 const request=(path,u,input,headers={})=>simulator.dispatchFetch(origin+'/api/'+path,{method:input===undefined?'GET':'POST',headers:{'X-LAN-Request':'1',...(u && {Cookie:'__Host-lan_session='+u.token}),...(input!==undefined && {'Content-Type':'application/json',Origin:origin}),...headers},...(input!==undefined && {body:JSON.stringify(input)})});
 const drain=()=>simulator.dispatchFetch(origin+'/fixture-drain');
 await run({db,sql,user,value,request,migrate,drain,fetch:(url,options)=>simulator.dispatchFetch(url,options)});
 assert.equal(await sql('PRAGMA quick_check').first('quick_check'),'ok');assert.deepEqual((await sql('PRAGMA foreign_key_check').all()).results,[]);
 }finally{await simulator.dispose();}
}

export {local};
