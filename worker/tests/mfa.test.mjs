import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {before,test} from 'node:test';
const require=createRequire(import.meta.url),wr=createRequire(require.resolve('wrangler/package.json'));
const {Miniflare,convertV4MiniflareOptions}=wr('miniflare'),{build}=wr('esbuild');
const origin='http://127.0.0.1:5173',keyConfig={MFA_ENCRYPTION_KEYS:JSON.stringify({fixture:'44'.repeat(32)}),MFA_ACTIVE_KEY_ID:'fixture'};
const profile={nickname:'MFA Fixture',firstName:'Fictional',lastName:'Participant',email:'mfa@example.test',password:'fictional initial password'};
let script,migrations;
before(async()=>{
 script=(await build({stdin:{resolveDir:fileURLToPath(new URL('../../',import.meta.url)),contents:`
  import app from './worker/index';import * as foundation from './worker/auth/mfa-crypto';
  import * as enrollment from './worker/auth/mfa-enrollment';import {localMailbox} from './worker/auth/email';
  import {issueSession,D1SessionStore,resolveSession} from './worker/auth/sessions';
  import {completePrimary,pendingLogin,completeMfa} from './worker/auth/mfa-login';
  import {LoginLimiter} from './worker/auth/login-limits';
  import * as management from './worker/auth/mfa-management';
  import * as regeneration from './worker/auth/mfa-regeneration';
  import {generate} from '@otplib/totp';import {crypto as otpCrypto} from '@otplib/plugin-crypto-web';import {base32} from '@otplib/plugin-base32-scure';
  globalThis.fetch=async(url,init)=>{
    if(String(url)==='https://challenges.cloudflare.com/turnstile/v0/siteverify')return Response.json({success:JSON.parse(init.body).response==='synthetic-mfa-proof',hostname:'127.0.0.1',action:'login'});
    throw Error('No external requests allowed in MFA fixture');
  };
  let fixtureTime;const realNow=Date.now.bind(Date);Date.now=()=>fixtureTime??realNow();
  let failNotices=false,notices=[];const originalSend=localMailbox.send.bind(localMailbox);
  localMailbox.send=async mail=>{if(mail.purpose?.startsWith('mfa-')){notices.push(mail.purpose);if(failNotices)throw Error('Synthetic notification failure');}return originalSend(mail);};
  export default {async fetch(request,env){
   if(new URL(request.url).pathname!=='/fixture')return app.fetch(request,env);
   const {action,args=[]}=await request.json();try{
    if(action==='clock'){fixtureTime=args[0]===null?undefined:args[0]*1000;return Response.json(true);}
    if(action==='take')return Response.json(localMailbox.take('mfa@example.test',Math.floor(Date.now()/1000),'email-verification'));
    if(action==='notices')return Response.json(notices);
    if(action==='failNotices'){failNotices=true;return Response.json(true);}
    if(action==='resetmail')return Response.json(localMailbox.take('mfa@example.test',Math.floor(Date.now()/1000),'password-reset'));
    if(action==='challengeAt')return Response.json(!!await pendingLogin(env.DB,...args));
    if(action==='signals'){fixtureTime=realNow();const limiter=await LoginLimiter.create(env.DB,env.AUTH_RATE_LIMIT_SECRET,args[0]);for(let i=0;i<60;i++)await limiter.observe();return Response.json(true);}
    if(action==='missingKeys'){
      const row=await pendingLogin(env.DB,args[0],args[1],args[3]);
      const limiter=await LoginLimiter.create(env.DB,env.AUTH_RATE_LIMIT_SECRET,'loopback'),held=await limiter.reserveMfa(row.user_id,row.token_digest);
      try{return Response.json(await completeMfa(env.DB,row,args[2],'recovery',{},'local',args[3],held));}finally{await held.finish(false);}
    }
    if(action==='generate')return Response.json(await generate({...args[0],secret:base32.decode(args[0].secret),crypto:otpCrypto}));
    if(action==='activate'){
     const statements=await enrollment.prepareEnrollmentActivation(env.DB,...args);
     const results=await env.DB.batch(statements);return Response.json(results.map(r=>r.results.length));
    }
    if(action==='activateRace'){
     const statements=await enrollment.prepareEnrollmentActivation(env.DB,...args);
     await env.DB.prepare('UPDATE users SET auth_version=auth_version+1 WHERE id=?').bind(args[0].userId).run();
     return Response.json((await env.DB.batch(statements)).map(r=>r.results.length));
    }
    if(action==='redeem')return Response.json(await(await enrollment.prepareRecoveryRedemption(env.DB,...args)).first());
    if(action==='redeemRollback')return Response.json(await env.DB.batch([await enrollment.prepareRecoveryRedemption(env.DB,...args),env.DB.prepare('INSERT INTO auth_totp_factors SELECT * FROM auth_totp_factors')]));
    if(action==='replay')return Response.json(await enrollment.prepareTotpReplayUpdate(env.DB,...args).first());
    if(action==='issue')return Response.json(await issueSession(new D1SessionStore(env.DB),...args));
    if(action==='resolve')return Response.json(await resolveSession(env.DB,...args));
    if(action==='primary')return Response.json(await completePrimary(env.DB,...args));
    if(action==='expiredLease'){
      const row=await pendingLogin(env.DB,args[0],args[1],args[3]);
      const limiter=await LoginLimiter.create(env.DB,env.AUTH_RATE_LIMIT_SECRET,'loopback');
      const held=await limiter.reserveMfa(row.user_id,row.token_digest);
      await env.DB.prepare('UPDATE registration_rate_limits SET expires_at=0').run();
      return Response.json(await completeMfa(env.DB,row,args[2],'recovery',env,'local',args[3],held));
    }
    if(foundation[action])return Response.json(await foundation[action](...args));
    if(enrollment[action])return Response.json(await enrollment[action](...(action==='requireEnrollmentActivation'?args:[env.DB,...args])));
    if(management[action])return Response.json(await management[action](env.DB,...args));
    if(regeneration[action])return Response.json(await regeneration[action](env.DB,...args));
    throw Error();
   }catch{return Response.json({error:'Fictional operation rejected'},{status:409});}
  }};`},bundle:true,write:false,format:'esm',platform:'browser'})).outputFiles[0].text;
 migrations=[];
 for(const name of(await readdir(new URL('../../migrations/',import.meta.url))).filter(n=>/^\d{4}_.*\.sql$/.test(n)).sort()){
  let rest=(await readFile(new URL('../../migrations/'+name,import.meta.url),'utf8')).replaceAll(/--[^\n]*/g,'').trim();
  const parts=[];
  while(rest){const end=rest.startsWith('CREATE TRIGGER')?rest.indexOf('\nEND;')+5:rest.indexOf(';')+1;if(end<=0||end===4){throw Error('Incomplete migration');}parts.push(rest.slice(0,end));rest=rest.slice(end).trim();}migrations.push(parts);
 }
});

const cookieJar=response=>response.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
async function enrollHttp({request,seed,call}){
 const original=await seed(),Cookie=original.cookie;
 const csrf=(await(await request('session',undefined,{Cookie})).json()).csrfToken;
 const headers={Cookie,'X-CSRF-Token':csrf};
 const start=await request('mfa/enroll/start',{},headers);assert.equal(start.status,200);
 const setup=await start.json(),code=await call('generate',{secret:setup.secret,epoch:Math.floor(Date.now()/1000)});
 const staged=await request('mfa/enroll/verify',{token:setup.token,code},headers);assert.equal(staged.status,200);
 const codes=await staged.json();
 const activate=()=>request('mfa/enroll/activate',{token:setup.token,acknowledgment:codes.acknowledgment},headers);
 return {...original,setup,codes,activate,headers};
}
async function challengeHttp(request){
 const login=await request('login',{email:profile.email,password:profile.password});assert.equal(login.status,200);
 assert.equal((await login.json()).next,'/mfa');const Cookie=cookieJar(login);
 const response=await request('mfa/challenge',undefined,{Cookie});assert.equal(response.status,200);
 const challenge=await response.json();return {Cookie,'X-CSRF-Token':challenge.csrfToken};
}
async function managementFixture(fixture){
 const enrolled=await enrollHttp(fixture),activated=await enrolled.activate();assert.equal(activated.status,200);
 const Cookie=cookieJar(activated),body=await(await fixture.request('session',undefined,{Cookie})).json();
 const headers={Cookie,'X-CSRF-Token':body.csrfToken};
 const digest=createHash('sha256').update('lan-party:session:v1:'+Cookie.split(';')[0].split('=')[1]).digest('hex');
 const user=await fixture.db.prepare('SELECT id,auth_version FROM users').first();
 const c={userId:user.id,authVersion:user.auth_version,sessionDigest:digest,browserDigest:await fixture.call('mfaDigest','management-browser',digest),now:Math.floor(Date.now()/1000)};
 const start=async purpose=>{const r=await fixture.request('mfa/manage/start',{purpose},headers);assert.equal(r.status,200);return r.json();};
 const prove=async(tx,code=enrolled.codes.codes[0])=>{const r=await fixture.request('mfa/manage/verify',{token:tx.token,method:'recovery',code},headers);return r.ok&&tx.regeneration?fixture.request('mfa/manage/reveal',{token:tx.token},headers):r;};
 const finish=(tx,proof)=>fixture.request('mfa/manage/finish',{token:tx.token,acknowledgment:proof.acknowledgment,confirmed:true},headers);
 return {...enrolled,headers,c,start,prove,finish};
}

void test('last recovery code spent on login cannot authorize management or be replayed as its proof',()=>local(async fixture=>{
 const {db,request}=fixture,enrolled=await enrollHttp(fixture);await enrolled.activate();
 // Model a lost authenticator and nine previously consumed fictional codes.
 await db.prepare(`UPDATE auth_mfa_recovery_codes SET consumed_at=created_at WHERE verifier NOT IN
  (SELECT verifier FROM auth_mfa_recovery_codes ORDER BY verifier LIMIT 1)`).run();
 const remaining=await db.prepare('SELECT verifier FROM auth_mfa_recovery_codes WHERE consumed_at IS NULL').first('verifier');
 const user=await db.prepare('SELECT id FROM users').first('id'),set=await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id');
 let finalCode;
 for(const code of enrolled.codes.codes){if(await fixture.call('recoveryVerifier',user,set,code)===remaining){finalCode=code;}}
 const pending=await challengeHttp(request),login=await request('mfa/complete',{method:'recovery',code:finalCode},pending);
 assert.equal(login.status,200);
 const Cookie=cookieJar(login),session=await(await request('session',undefined,{Cookie})).json();
 const headers={Cookie,'X-CSRF-Token':session.csrfToken};
 const start=await request('mfa/manage/start',{purpose:'regenerate'},headers);assert.equal(start.status,200);
 const tx=await start.json();
 assert.equal((await request('mfa/manage/verify',{token:tx.token,method:'recovery',code:finalCode},headers)).status,401);
 assert.equal((await request('mfa/manage/finish',{token:tx.token,acknowledgment:'00'.repeat(32),confirmed:true},headers)).status,428);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),1);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE consumed_at IS NULL').first('n'),0);
}));

void test('losing a regeneration display after spending the last recovery proof preserves the factor but leaves no usable codes',()=>local(async fixture=>{
 const {db,request}=fixture,m=await managementFixture(fixture);
 const verifier=await fixture.call('recoveryVerifier',m.c.userId,await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),m.codes.codes[0]);
 await db.prepare('UPDATE auth_mfa_recovery_codes SET consumed_at=created_at WHERE verifier<>?').bind(verifier).run();
 const old=await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id');
 const tx=await m.start('regenerate');assert.equal((await m.prove(tx)).status,200);
 // Discard the one-time display/acknowledgment, then cancel exactly as an interrupted browser would.
 assert.equal((await request('mfa/manage/cancel',{token:tx.token},m.headers)).status,200);
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),old);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE consumed_at IS NULL').first('n'),0);
 assert.equal((await request('session',undefined,m.headers)).status,200);
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
}));

void test('pending challenges cannot authorize security methods, management, logout, or enrollment, and a new login supersedes the old context',()=>local(async fixture=>{
 const {request}=fixture,m=await managementFixture(fixture),first=await challengeHttp(request);
 for(const [route,input] of [['session',undefined],['mfa/status',undefined],['mfa/enroll/start',{}],['mfa/manage/start',{purpose:'disable'}],['logout',{}]]){
  assert.notEqual((await request(route,input,first)).status,200,route+' accepted a pending context');
 }
 const second=await request('login',{email:profile.email,password:profile.password},first);
 assert.equal((await second.clone().json()).next,'/mfa');
 assert.equal((await request('mfa/challenge',undefined,first)).status,401);
 const Cookie=cookieJar(second),challenge=await(await request('mfa/challenge',undefined,{Cookie})).json();
 assert.equal((await request('mfa/complete',{method:'recovery',code:m.codes.codes[0]},{Cookie,'X-CSRF-Token':challenge.csrfToken})).status,200);
}));

void test('MFA disable preserves account identity, credentials, roles and member history while revoking MFA and sessions',()=>local(async fixture=>{
 const {db,request,call}=fixture,m=await managementFixture(fixture);
 await db.prepare('INSERT INTO registration_rate_limits(key_hash,hits,expires_at) VALUES (?,7,?)').bind('fa'.repeat(32),m.c.now+900).run();
 await db.prepare('INSERT INTO auth_email_daily_budget(utc_day,attempts) VALUES (?,12)').bind(Math.floor(m.c.now/86_400)*86_400).run();
 await db.prepare("INSERT INTO user_roles(user_id,role_id,assigned_at) SELECT ?,id,? FROM roles WHERE code='admin'").bind(m.c.userId,m.c.now).run();
 const tables=['user_password_credentials','user_nicknames','member_numbers','user_roles','registration_rate_limits','auth_email_daily_budget'];
 const before={};for(const table of tables.filter(t=>t!=='registration_rate_limits')){before[table]=(await db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results;}
 const identity=await db.prepare('SELECT id,email,email_normalized,first_name,last_name,status,email_verified_at FROM users').first();
 const tx=await m.start('disable'),checked=await m.prove(tx);assert.equal(checked.status,200);const proof=await checked.json();
 assert.equal((await request('mfa/manage/finish',{token:tx.token,acknowledgment:proof.acknowledgment,confirmed:false},m.headers)).status,400);
 const result=await m.finish(tx,proof);assert.equal(result.status,200);assert.equal((await result.clone().json()).notification,'attempted');
 const Cookie=cookieJar(result),current=await request('session',undefined,{Cookie});assert.equal(current.status,200);
 const newCsrf=(await current.json()).csrfToken;
 assert.equal((await request('session',undefined,m.headers)).status,401);
 assert.deepEqual(await db.prepare('SELECT id,email,email_normalized,first_name,last_name,status,email_verified_at FROM users').first(),identity);
 for(const [table,rows] of Object.entries(before)){assert.deepEqual((await db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results,rows,table);}
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),0);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),0);
 assert.equal(await db.prepare('SELECT hits FROM registration_rate_limits WHERE key_hash=?').bind('fa'.repeat(32)).first('hits'),7);
 assert.equal((await(await request('login',{email:profile.email,password:profile.password})).json()).next,'/account');
 assert.deepEqual(await call('notices'),['mfa-enabled','mfa-disabled']);
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 assert.notEqual((await request('mfa/manage/start',{purpose:'disable'},{Cookie})).status,200);
 const reenroll=await request('mfa/enroll/start',{}, {Cookie,'X-CSRF-Token':newCsrf});assert.equal(reenroll.status,200);
 assert.notEqual((await reenroll.json()).secret,m.setup.secret);
}));

void test('regeneration stages ten codes once, retains the old set until acknowledgment, and preserves the original proof timestamp',()=>local(async fixture=>{
 const {db,request,call}=fixture,m=await managementFixture(fixture);
 const old=await db.prepare('SELECT recovery_set_id,last_step FROM auth_totp_factors').first(),tx=await m.start('regenerate');
 const checked=await m.prove(tx);assert.equal(checked.status,200);const proof=await checked.json();assert.equal(proof.codes.length,10);
 assert.equal((await m.prove(tx)).status,401);
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),old.recovery_set_id);
 assert.equal((await request('mfa/manage/finish',{token:tx.token,acknowledgment:'00'.repeat(32),confirmed:true},m.headers)).status,503);
 const staged=await db.prepare("SELECT proof_verified_at AS verified_at,new_set_id AS recovery_set_id FROM auth_mfa_regeneration_operations").first();
 // A later acknowledgment must carry the earlier purpose-bound proof, not renew it.
 let result;
 try{
  await call('clock',Math.max(Math.floor(Date.now()/1000),staged.verified_at+2));
  result=await m.finish(tx,proof);assert.equal(result.status,200);
 const sessionDigest=createHash('sha256').update('lan-party:session:v1:'+cookieJar(result).split(';')[0].split('=')[1]).digest('hex');
 const assurance=await db.prepare('SELECT verified_at FROM auth_session_mfa WHERE session_digest=?').bind(sessionDigest).first();
 assert.equal(assurance.verified_at,staged.verified_at);
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),staged.recovery_set_id);
 assert.equal(await db.prepare('SELECT last_step FROM auth_totp_factors').first('last_step'),old.last_step);
 const headers=await challengeHttp(request);
 assert.equal((await request('mfa/complete',{method:'recovery',code:m.codes.codes[1]},headers)).status,401);
 assert.equal((await request('mfa/complete',{method:'recovery',code:proof.codes[0]},headers)).status,200);
 }finally{await call('clock',null);}
}));

void test('cancelled and lost regeneration displays preserve the active set and stale proof cannot activate',()=>local(async fixture=>{
 const {db,request,raw}=fixture,m=await managementFixture(fixture),old=await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id');
 const tx=await m.start('regenerate'),proof=await(await m.prove(tx)).json();
 assert.equal((await request('mfa/manage/cancel',{token:tx.token},m.headers)).status,200);
 assert.equal((await m.finish(tx,proof)).status,410);
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),old);
 const next=await m.start('regenerate'),saved=await(await m.prove(next,m.codes.codes[1])).json();
 assert.equal((await raw('finishRegeneration',{...m.c,now:m.c.now+121},next.token,saved.acknowledgment)).status,409);
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),old);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE set_id=? AND consumed_at IS NULL').bind(old).first('n'),8);
}));

void test('management concurrency and injected write failures cannot partially disable or replace recovery sets',()=>local(async fixture=>{
 const {db,request}=fixture,m=await managementFixture(fixture);
 const starts=await Promise.all([request('mfa/manage/start',{purpose:'disable'},m.headers),request('mfa/manage/start',{purpose:'regenerate'},m.headers)]);
 assert.equal(starts.filter(r=>r.status===200).length,1);const won=await starts.find(r=>r.status===200).json();
 await request('mfa/manage/cancel',{token:won.token},m.headers);
 const tx=await m.start('disable'),proof=await(await m.prove(tx)).json();
 await db.exec("CREATE TRIGGER fixture_disable_abort BEFORE DELETE ON auth_totp_factors BEGIN SELECT RAISE(ABORT,'fictional'); END;");
 assert.equal((await m.finish(tx,proof)).status,503);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),1);
 assert.equal((await request('session',undefined,m.headers)).status,200);
 await db.exec('DROP TRIGGER fixture_disable_abort;');
 const attempts=await Promise.all([m.finish(tx,proof),m.finish(tx,proof)]);assert.equal(attempts.filter(r=>r.status===200).length,1);
}));

void test('management requires recent primary proof, valid keys, correct session, CSRF and purpose; stale generations invalidate it',()=>local(async fixture=>{
 const {request,raw,db}=fixture,m=await managementFixture(fixture);
 assert.equal((await request('mfa/manage/start',{purpose:'disable'},{Cookie:m.headers.Cookie})).status,403);
 assert.equal((await request('mfa/manage/start',{purpose:'disable'},{...m.headers,Origin:'https://evil.example.test'})).status,403);
 assert.equal((await raw('beginManagement',m.c,'disable',{},'local')).status,409);
 await db.prepare('UPDATE auth_recent_authentication SET authenticated_at=authenticated_at-121,expires_at=expires_at-121').run();
 assert.equal((await request('mfa/manage/start',{purpose:'disable'},m.headers)).status,428);
 await db.prepare('UPDATE auth_recent_authentication SET authenticated_at=?,expires_at=?').bind(m.c.now,m.c.now+300).run();
 const tx=await m.start('disable');
 assert.equal((await m.prove(tx,'A'.repeat(26))).status,401);
 const proof=await(await m.prove(tx)).json();
 await db.prepare('UPDATE users SET auth_version=auth_version+1').run();
 assert.equal((await m.finish(tx,proof)).status,401);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),1);
}));

void test('MFA notifications happen only after commits and failures do not reverse management changes',()=>local(async fixture=>{
 const {request,call}=fixture,m=await managementFixture(fixture),tx=await m.start('regenerate');
 const proof=await(await m.prove(tx)).json();assert.deepEqual(await call('notices'),['mfa-enabled']);
 await call('failNotices');const result=await m.finish(tx,proof);assert.equal(result.status,200);assert.equal((await result.clone().json()).notification,'unconfirmed');
 assert.equal((await request('session',undefined,{Cookie:cookieJar(result)})).status,200);
 assert.deepEqual(await call('notices'),['mfa-enabled','mfa-regenerated']);
}));

void test('management TOTP proof is purpose-bound and single-use, including cancellation and rejected recovery-code replay',()=>local(async fixture=>{
 const {request,call,db}=fixture,m=await managementFixture(fixture),tx=await m.start('regenerate');
 const code=await call('generate',{secret:m.setup.secret,epoch:Math.floor(Date.now()/1000)+30});
 const checked=await request('mfa/manage/verify',{token:tx.token,method:'totp',code},m.headers);assert.equal(checked.status,200);
 await request('mfa/manage/cancel',{token:tx.token},m.headers);
 const next=await m.start('disable');
 assert.equal((await request('mfa/manage/verify',{token:next.token,method:'totp',code},m.headers)).status,401);
 const proof=await(await m.prove(next)).json();
 await request('mfa/manage/cancel',{token:next.token},m.headers);
 const third=await m.start('disable');assert.equal((await m.prove(third)).status,401);
 assert.equal((await m.finish(third,proof)).status,503);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),1);
}));

void test('regeneration acknowledgment rolls back on generation-write failure and concurrent acknowledgment has one winner',()=>local(async fixture=>{
 const {db,request,call}=fixture,m=await managementFixture(fixture),old=await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id');
 const tx=await m.start('regenerate'),proof=await(await m.prove(tx)).json();
 await db.exec("CREATE TRIGGER fixture_regen_abort BEFORE UPDATE OF auth_version ON users BEGIN SELECT RAISE(ABORT,'fictional'); END;");
 assert.equal((await m.finish(tx,proof)).status,503);
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),old);
 assert.equal((await request('session',undefined,m.headers)).status,200);
 assert.deepEqual(await call('notices'),['mfa-enabled']);
 await db.exec('DROP TRIGGER fixture_regen_abort;');
 const results=await Promise.all([m.finish(tx,proof),m.finish(tx,proof)]);assert.equal(results.filter(r=>r.status===200).length,1);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),10);
 assert.deepEqual(await call('notices'),['mfa-enabled','mfa-regenerated']);
}));

void test('local acknowledgment activates atomically and replaces the session and CSRF; duplicate/lost responses are safe',()=>local(async fixture=>{
 const {request,db}=fixture,{activate,headers,codes}=await enrollHttp(fixture);
 const results=await Promise.all([activate(),activate()]);assert.equal(results.filter(r=>r.status===200).length,1);
 const Cookie=cookieJar(results.find(r=>r.status===200));
 assert.equal((await request('session',undefined,headers)).status,401);
 const current=await request('session',undefined,{Cookie});assert.equal(current.status,200);
 assert.notEqual((await current.json()).csrfToken,headers['X-CSRF-Token']);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_session_mfa').first('n'),1);
 const pending=await challengeHttp(request);
 assert.equal((await request('mfa/complete',{method:'recovery',code:codes.codes[0]},pending)).status,200);
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
}));

void test('pending cookies grant no protected access; browser, origin and CSRF are bound; cancellation and expiry require primary login',()=>local(async fixture=>{
 const {request,db}=fixture,{activate}=await enrollHttp(fixture);assert.equal((await activate()).status,200);
 let headers=await challengeHttp(request);
 assert.equal((await request('session',undefined,headers)).status,401);
 assert.equal((await request('security/methods',undefined,headers)).status,401); // Pending MFA cannot authorize settings.
 assert.equal((await request('logout',{},headers)).status,401);
 assert.equal((await request('mfa/complete',{method:'totp',code:'000000'},{Cookie:headers.Cookie})).status,403);
 assert.equal((await request('mfa/complete',{method:'totp',code:'000000'},{...headers,Origin:'https://evil.example.test'})).status,403);
 assert.equal((await request('mfa/challenge',undefined,{Cookie:headers.Cookie.replace(/lan_mfa_local_browser=[a-f0-9]+/,'lan_mfa_local_browser='+'00'.repeat(32))})).status,401);
 assert.equal((await request('mfa/cancel',{},headers)).status,200);
 assert.equal((await request('mfa/challenge',undefined,headers)).status,401);
 headers=await challengeHttp(request);
 await db.prepare("UPDATE auth_mfa_transactions SET phase='cancelled' WHERE purpose='login' AND phase='pending'").run();
 assert.equal((await request('mfa/challenge',undefined,headers)).status,401);
}));

void test('TOTP login advances replay cutoff, concurrent completion has one winner, and same-step replay fails',()=>local(async fixture=>{
 const {request,db,call}=fixture,{activate,setup}=await enrollHttp(fixture);assert.equal((await activate()).status,200);
 // Enrollment already consumed this step. Move fixture cutoff back solely to test a fresh login code.
 const factor=await db.prepare('SELECT * FROM auth_totp_factors').first();
 await db.exec('DROP TRIGGER auth_mfa_step_monotonic;');await db.prepare('UPDATE auth_totp_factors SET last_step=?').bind(factor.last_step-1).run();
 const headers=await challengeHttp(request),codeTime=Math.floor(Date.now()/1000),code=await call('generate',{secret:setup.secret,epoch:codeTime});
 const results=await Promise.all([request('mfa/complete',{method:'totp',code},headers),request('mfa/complete',{method:'totp',code},headers)]);
 assert.equal(results.filter(r=>r.status===200).length,1);
 const next=await challengeHttp(request);assert.equal((await request('mfa/complete',{method:'totp',code},next)).status,401);
 assert.equal(await db.prepare('SELECT last_step FROM auth_totp_factors').first('last_step'),Math.floor(codeTime/30));
}));

void test('recovery redemption and session issuance roll back together, are single-use across challenges, and survive generation revocation',()=>local(async fixture=>{
 const {request,db}=fixture,{activate,codes}=await enrollHttp(fixture);await activate();
 const headers=await challengeHttp(request);
 await db.exec("CREATE TRIGGER fixture_session_failure BEFORE INSERT ON auth_session_mfa BEGIN SELECT RAISE(ABORT,'fictional'); END;");
 assert.equal((await request('mfa/complete',{method:'recovery',code:codes.codes[0]},headers)).status,503);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE consumed_at IS NOT NULL').first('n'),0);
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE purpose='login' AND phase='pending'").first('n'),1);
 await db.exec('DROP TRIGGER fixture_session_failure;');
 assert.equal((await request('mfa/complete',{method:'recovery',code:codes.codes[0]},headers)).status,200);
 const next=await challengeHttp(request);assert.equal((await request('mfa/complete',{method:'recovery',code:codes.codes[0]},next)).status,401);
 await db.prepare('UPDATE users SET auth_version=auth_version+1').run();
 assert.equal((await request('mfa/complete',{method:'recovery',code:codes.codes[1]},next)).status,401);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),1);
}));

void test('five confirmed failures restrict challenge and user/IP across restarts without counting successful or pending checks',()=>local(async fixture=>{
 const {request}=fixture,{activate,codes}=await enrollHttp(fixture);await activate();
 const fixed={'CF-Connecting-IP':'203.0.113.77'},headers={...await challengeHttp(request),...fixed};
 for(let i=0;i<4;i++){assert.equal((await request('mfa/complete',{method:'recovery',code:'A'.repeat(26)},headers)).status,401);}
 assert.equal((await request('mfa/complete',{method:'recovery',code:codes.codes[0]},headers)).status,200);
 const next={...await challengeHttp(request),...fixed};
 assert.equal((await request('mfa/complete',{method:'recovery',code:'A'.repeat(26)},next)).status,401);
 const blocked=await request('mfa/complete',{method:'recovery',code:codes.codes[1]},next);
 assert.equal(blocked.status,429);assert.ok(Number(blocked.headers.get('Retry-After'))>0);
 assert.equal((await request('mfa/complete',{method:'recovery',code:codes.codes[1]},await challengeHttp(request))).status,200);
}));

void test('account ten-failure ceiling spans IPs and challenge restarts; generation change cannot bypass it',()=>local(async fixture=>{
 const {request}=fixture,{activate,codes}=await enrollHttp(fixture);await activate();
 for(let i=0;i<10;i++){
  const headers=await challengeHttp(request);assert.equal((await request('mfa/complete',{method:'recovery',code:'A'.repeat(26)},headers)).status,401);
 }
 const response=await request('mfa/complete',{method:'recovery',code:codes.codes[0]},await challengeHttp(request));assert.equal(response.status,429);
}));

void test('expired lease cannot consume recovery proof or create a session; a later lease recovers safely',()=>local(async fixture=>{
 const {request,call,db}=fixture,{activate,codes}=await enrollHttp(fixture);await activate();
 const headers=await challengeHttp(request),parts=Object.fromEntries(headers.Cookie.split('; ').map(c=>c.split('=')));
 assert.equal(await call('expiredLease',parts.lan_mfa_local_pending,parts.lan_mfa_local_browser,codes.codes[0],Math.floor(Date.now()/1000)),null);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE consumed_at IS NOT NULL').first('n'),0);
 assert.equal((await request('mfa/complete',{method:'recovery',code:codes.codes[0]},headers)).status,200);
}));

void test('shared abuse signals require server-verified single-use Turnstile without spending a recovery code first',()=>local(async fixture=>{
 const {request,call,db}=fixture,{activate,codes}=await enrollHttp(fixture);await activate();
 const headers={...await challengeHttp(request),'CF-Connecting-IP':'203.0.113.88'};
 await call('signals','203.0.113.88');
 const input={method:'recovery',code:codes.codes[0]};
 assert.equal((await request('mfa/complete',input,headers)).status,403);
 assert.equal((await request('mfa/complete',{...input,turnstileToken:'incorrect-fixture-proof'},headers)).status,403);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE consumed_at IS NOT NULL').first('n'),0);
 assert.equal((await request('mfa/complete',{...input,turnstileToken:'synthetic-mfa-proof'},headers)).status,200);
}));

void test('pending expiry, missing encryption keys and stale generations fail closed without consuming proof',()=>local(async fixture=>{
 const {request,raw,call,db}=fixture,{activate,codes}=await enrollHttp(fixture);await activate();
 const headers=await challengeHttp(request),parts=Object.fromEntries(headers.Cookie.split('; ').map(c=>c.split('='))),now=Math.floor(Date.now()/1000);
 assert.equal(await call('challengeAt',parts.lan_mfa_local_pending,parts.lan_mfa_local_browser,now+301),false);
 assert.equal((await raw('missingKeys',parts.lan_mfa_local_pending,parts.lan_mfa_local_browser,codes.codes[0],now)).status,409);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE consumed_at IS NOT NULL').first('n'),0);
 // A newly completed primary login cancels only this browser's preceding challenge.
 const newLogin=await request('login',{email:profile.email,password:profile.password},{Cookie:headers.Cookie});assert.equal(newLogin.status,200);
 assert.equal((await request('mfa/challenge',undefined,headers)).status,401);
}));

void test('normal password recovery revokes sessions and pending challenges but never removes the MFA factor or recovery set',()=>local(async fixture=>{
 const {request,call,db}=fixture,{activate,codes}=await enrollHttp(fixture);const active=await activate();
 const pending=await challengeHttp(request);
 assert.equal((await request('forgot-password',{email:profile.email})).status,202);
 const mail=await call('resetmail'),url=new URL(mail.url),fragment=new URLSearchParams(url.hash.slice(1));
 const reset=await request('reset-password',{userId:fragment.get('user'),token:fragment.get('token'),password:'fictional replacement password'});assert.equal(reset.status,200);
 assert.equal((await request('session',undefined,{Cookie:cookieJar(active)})).status,401);
 assert.equal((await request('mfa/challenge',undefined,pending)).status,401);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),1);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE consumed_at IS NULL').first('n'),10);
 const login=await request('login',{email:profile.email,password:'fictional replacement password'});assert.equal((await login.clone().json()).next,'/mfa');
 const Cookie=cookieJar(login),state=await(await request('mfa/challenge',undefined,{Cookie})).json();
 assert.equal((await request('mfa/complete',{method:'recovery',code:codes.codes[0]},{Cookie,'X-CSRF-Token':state.csrfToken})).status,200);
}));
async function local(run,{legacy=false,regeneration=true,cleanup=true}={}){
 const instance=new Miniflare(convertV4MiniflareOptions({modules:true,script,cf:false,compatibilityDate:'2026-10-11',d1Databases:{DB:randomUUID()},
  bindings:{REGISTRATION_MODE:'local-only',AUTH_SESSION_MODE:'local-only',AUTH_EMAIL_TRANSPORT:'local',AUTH_PUBLIC_ORIGIN:origin,
   AUTH_LOCAL_MAIL_SECRET:'33'.repeat(32),PASSWORD_PEPPER:'11'.repeat(32),AUTH_RATE_LIMIT_SECRET:'22'.repeat(32),...keyConfig,
   AUTH_TURNSTILE_SITE_KEY:'synthetic-site-key',TURNSTILE_SECRET_KEY:'synthetic-only-turnstile-secret'}}));
 try{
  const db=await instance.getD1Database('DB');const apply=n=>db.batch(migrations[n-1].map(s=>db.prepare(s)));
  for(let n=1;n<=12;n++){await apply(n);}if(!legacy){for(let n=13;n<=(regeneration?(cleanup?migrations.length:15):14);n++){await apply(n);}}
  let ordinal=0;
  const request=(path,input,headers={})=>instance.dispatchFetch(origin+'/api/auth/'+path,{method:input===undefined?'GET':'POST',...(input!==undefined && {body:JSON.stringify(input)}),headers:{Origin:origin,'X-LAN-Request':'1','Content-Type':'application/json','CF-Connecting-IP':`203.0.113.${++ordinal}`,...headers}});
  const raw=(action,...args)=>instance.dispatchFetch(origin+'/fixture',{method:'POST',body:JSON.stringify({action,args})});
  const call=async(action,...args)=>{const r=await raw(action,...args);assert.equal(r.status,200,action+' rejected');return r.json();};
  const seed=async()=>{
   assert.equal((await request('register',profile)).status,202);
   const link=new URL((await call('take')).url),proof=new URLSearchParams(link.hash.slice(1));
   assert.equal((await request('verify-email',{userId:proof.get('user'),token:proof.get('token')})).status,200);
   const login=await request('login',{email:profile.email,password:profile.password});assert.equal(login.status,200);
   const cookie=login.headers.get('set-cookie').split(';')[0],token=cookie.split('=')[1],sessionDigest=createHash('sha256').update('lan-party:session:v1:'+token).digest('hex');
   const user=await db.prepare('SELECT id,auth_version FROM users').first(),now=Math.floor(Date.now()/1000);
   await db.prepare(`INSERT INTO auth_recent_authentication(session_digest,user_id,auth_version,method,authenticated_at,expires_at)
    VALUES (?,?,?,'password',?,?) ON CONFLICT(session_digest) DO NOTHING`).bind(sessionDigest,user.id,user.auth_version,now,now+300).run();
   return {c:{userId:user.id,authVersion:user.auth_version,sessionDigest,browserDigest:'aa'.repeat(32),now},cookie,token};
  };
  const begin=c=>call('beginEnrollment',c,keyConfig,'local','MFA Fixture #0011');
  const stage=async c=>{const setup=await begin(c);const code=await call('generate',{secret:setup.secret,epoch:c.now});
   const codes=await call('verifyEnrollment',c,setup.token,code,keyConfig,'local','22'.repeat(32));return {setup,codes};};
  await run({db,apply,instance,raw,call,request,seed,begin,stage});
 }finally{
  try{await instance.dispatchFetch(origin+'/fixture',{method:'POST',body:JSON.stringify({action:'clock',args:[null]})});}
  finally{await instance.dispose();}
 }
}

void test('MFA crypto uses RFC SHA1 vectors and enforces six digits, clock window and replay cutoff in workerd',()=>local(async({call})=>{
 const secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
 for(const [time,eight] of [[59,'94287082'],[1_111_111_109,'07081804'],[1_111_111_111,'14050471'],[1_234_567_890,'89005924'],[2_000_000_000,'69279037'],[20_000_000_000,'65353130']]){
  assert.equal(await call('verifyTotp',secret,eight.slice(-6),time),Math.floor(time/30));
 }
 const epoch=1_234_567_890,code='005924',step=Math.floor(epoch/30);
 assert.equal(await call('verifyTotp',secret,code,epoch+30),step);
 assert.equal(await call('verifyTotp',secret,code,epoch-30),step);
 for(const time of [epoch-60,epoch+60]){assert.equal(await call('verifyTotp',secret,code,time),null);}
 assert.equal(await call('verifyTotp',secret,code,epoch,step),null);
 assert.equal(await call('verifyTotp',secret,'89005924',epoch),null);
}));

void test('AES-GCM rejects tampering, wrong context and missing/wrong keys; key IDs support rotation',()=>local(async({call,raw})=>{
 const context={userId:randomUUID(),id:randomUUID(),environment:'local',purpose:'pending'},secret=await call('generateTotpSecret');
 const sealed=await call('encryptTotpSecret',secret,keyConfig,context),second=await call('encryptTotpSecret',secret,keyConfig,context);
 assert.notEqual(sealed.nonce,second.nonce);assert.equal(sealed.ciphertext.length,72);assert.equal(sealed.nonce.length,24);
 assert.equal(await call('decryptTotpSecret',sealed,keyConfig,context),secret);
 const ring={MFA_ENCRYPTION_KEYS:JSON.stringify({fixture:'44'.repeat(32),next:'55'.repeat(32)}),MFA_ACTIVE_KEY_ID:'next'};
 assert.equal(await call('decryptTotpSecret',sealed,ring,context),secret);
 assert.equal((await call('encryptTotpSecret',secret,ring,context)).keyId,'next');
 for(const changed of [{...context,userId:randomUUID()},{...context,id:randomUUID()},{...context,purpose:'active'},{...context,environment:'dev'}]){assert.equal((await raw('decryptTotpSecret',sealed,keyConfig,changed)).status,409);}
 for(const invalid of [{},{...keyConfig,MFA_ACTIVE_KEY_ID:'missing'},{MFA_ENCRYPTION_KEYS:JSON.stringify({fixture:'66'.repeat(32)}),MFA_ACTIVE_KEY_ID:'fixture'}]){assert.equal((await raw('decryptTotpSecret',sealed,invalid,context)).status,409);}
 assert.equal((await raw('decryptTotpSecret',{...sealed,ciphertext:(sealed.ciphertext[0]==='0'?'1':'0')+sealed.ciphertext.slice(1)},keyConfig,context)).status,409);
}));

void test('recovery codes use ten independent 128-bit values and account/set-bound non-reversible verifiers',()=>local(async({call})=>{
 const user=randomUUID(),set=randomUUID(),result=await call('generateRecoveryCodes',user,set);
 assert.equal(result.codes.length,10);assert.equal(new Set(result.codes).size,10);
 assert.equal(new Set(result.verifiers).size,10);
 for(let n=0;n<10;n++){
  assert.equal(result.codes[n].replaceAll('-','').length,26);
  assert.match(result.verifiers[n],/^[a-f0-9]{64}$/);
  assert.equal(await call('recoveryVerifier',user,set,result.codes[n].toLowerCase()),result.verifiers[n]);
  assert.notEqual(await call('recoveryVerifier',user,randomUUID(),result.codes[n]),result.verifiers[n]);
  assert.notEqual(await call('recoveryVerifier',randomUUID(),set,result.codes[n]),result.verifiers[n]);
 }
 assert.equal(await call('recoveryVerifier',user,set,'invalid'),null);
}));

void test('0013 preserves populated existing accounts, credentials, sessions, roles and member history',()=>local(async({db,seed,apply,request})=>{
 const {cookie}=await seed(),tables=['users','user_password_credentials','user_auth_providers','auth_sessions','auth_recent_authentication','member_numbers','user_roles','registration_rate_limits'];
 const userId=await db.prepare('SELECT id FROM users').first('id');
 await db.prepare("INSERT INTO user_roles(user_id,role_id,assigned_at) SELECT ?,id,unixepoch() FROM roles WHERE code='admin'").bind(userId).run();
 await db.prepare("INSERT INTO user_auth_providers(id,user_id,provider,identity_namespace,provider_subject,linked_at) VALUES (?,?,'google','https://accounts.google.com','fictional-mfa-subject',unixepoch())").bind(randomUUID(),userId).run();
 const snapshot=()=>Promise.all(tables.map(t=>db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all().then(r=>r.results)));
 const before=await snapshot();await apply(13);assert.deepEqual(await snapshot(),before);
 for(const table of ['auth_totp_factors','auth_mfa_transactions','auth_mfa_recovery_codes','auth_session_mfa']){
  assert.equal(await db.prepare('SELECT count(*) n FROM '+table).first('n'),0);
  assert.equal((await db.prepare('PRAGMA table_list').all()).results.find(r=>r.name===table).strict,1);
 }
 assert.equal((await request('session',undefined,{Cookie:cookie})).status,200);
 assert.equal((await request('login',{email:profile.email,password:profile.password})).status,200);
 assert.equal(await db.prepare('PRAGMA foreign_keys').first('foreign_keys'),1);
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 assert.equal(await db.prepare('PRAGMA quick_check').first('quick_check'),'ok');
},{legacy:true}));

void test('enrollment encrypts pending secrets and stages codes once without activating; lost display is safe',()=>local(async({db,seed,begin,call,raw})=>{
 const {c}=await seed(),setup=await begin(c),row=await db.prepare('SELECT * FROM auth_mfa_transactions').first();
 assert.equal(row.phase,'pending');assert.equal(row.expires_at-row.created_at,600);
 for(const value of [setup.secret,setup.token,setup.uri]){assert.equal(JSON.stringify(row).includes(value),false);}
 assert.equal(new URL(setup.uri).protocol,'otpauth:');assert.ok(!setup.uri.includes(profile.email));
 const code=await call('generate',{secret:setup.secret,epoch:c.now});
 const recovery=await call('verifyEnrollment',c,setup.token,code,keyConfig,'local','22'.repeat(32));
 assert.equal(recovery.codes.length,10);
 assert.equal(await call('redeem',c.userId,c.authVersion,row.factor_id,recovery.codes[0],c.now),null);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),0);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),10);
 const stored=JSON.stringify((await db.prepare('SELECT * FROM auth_mfa_recovery_codes').all()).results);
 for(const code of recovery.codes){assert.equal(stored.includes(code),false);}
 assert.equal((await raw('verifyEnrollment',c,setup.token,code,keyConfig,'local','22'.repeat(32))).status,409);
 assert.equal(await call('requireEnrollmentActivation'),true);
 // Without the one-time acknowledgment (lost response), even the prepared batch cannot activate.
 assert.deepEqual(await call('activate',c,setup.token,'00'.repeat(32),keyConfig,'local'),[0,0,0]);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),0);
 assert.equal(await call('cancelEnrollment',c,setup.token),true);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),0);
 const cancelled=await db.prepare('SELECT * FROM auth_mfa_transactions').first();
 assert.equal(cancelled.phase,'cancelled');assert.equal(cancelled.secret_ciphertext,null);assert.equal(cancelled.ack_digest,null);
 await begin(c);
}));

void test('enrollment binds session/browser/account/generation and requires recent primary proof',()=>local(async({db,seed,begin,raw,call})=>{
 const {c}=await seed();
 for(const wrong of [{...c,userId:randomUUID()},{...c,sessionDigest:'bb'.repeat(32)},{...c,authVersion:1},{...c,now:c.now+120}]){assert.equal((await raw('beginEnrollment',wrong,keyConfig,'local','MFA Fixture')).status,409);}
 const setup=await begin(c),code=await call('generate',{secret:setup.secret,epoch:c.now});
 for(const wrong of [{...c,userId:randomUUID()},{...c,sessionDigest:'bb'.repeat(32)},{...c,browserDigest:'bb'.repeat(32)},{...c,authVersion:1},{...c,now:c.now+601}]){
  assert.equal((await raw('verifyEnrollment',wrong,setup.token,code,keyConfig,'local','22'.repeat(32))).status,409);
 }
 await db.prepare('UPDATE users SET auth_version=auth_version+1').run();
 assert.equal((await raw('verifyEnrollment',c,setup.token,code,keyConfig,'local','22'.repeat(32))).status,409);
 const row=await db.prepare('SELECT phase,secret_ciphertext FROM auth_mfa_transactions').first();assert.equal(row.phase,'cancelled');assert.equal(row.secret_ciphertext,null);
}));

void test('expired enrollment can restart without activating and without retaining temporary secret material',()=>local(async({db,seed,begin,call})=>{
 const {c}=await seed(),old=await begin(c),later={...c,now:c.now+601};
 await db.prepare('UPDATE auth_recent_authentication SET authenticated_at=?,expires_at=?').bind(later.now,later.now+300).run();
 await begin(later);
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE phase='pending'").first('n'),1);
 const row=await db.prepare("SELECT secret_ciphertext,phase FROM auth_mfa_transactions WHERE phase='cancelled'").first();
 assert.equal(row.secret_ciphertext,null);assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),0);
 assert.equal(await call('cancelEnrollment',later,old.token),false);
}));

void test('concurrent enrollment proof cannot replay or duplicate recovery sets; failed staging rolls back',()=>local(async({db,seed,begin,call,raw})=>{
 const {c}=await seed(),setup=await begin(c),code=await call('generate',{secret:setup.secret,epoch:c.now});
 await db.exec("CREATE TRIGGER fixture_code_failure BEFORE INSERT ON auth_mfa_recovery_codes BEGIN SELECT RAISE(ABORT,'fictional'); END;");
 assert.equal((await raw('verifyEnrollment',c,setup.token,code,keyConfig,'local','22'.repeat(32))).status,409);
 assert.equal(await db.prepare('SELECT phase FROM auth_mfa_transactions').first('phase'),'pending');
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),0);
 await db.exec('DROP TRIGGER fixture_code_failure;');
 const results=await Promise.all([raw('verifyEnrollment',c,setup.token,code,keyConfig,'local','22'.repeat(32)),raw('verifyEnrollment',c,setup.token,code,keyConfig,'local','22'.repeat(32))]);
 assert.equal(results.filter(r=>r.status===200).length,1);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),10);
}));

void test('prepared activation is atomic, rejects duplicates, revokes old sessions and login requires MFA',()=>local(async({db,seed,stage,call,raw,request})=>{
 const {c,cookie}=await seed(),{setup,codes}=await stage(c);
 await db.exec("CREATE TRIGGER fixture_activation_failure BEFORE INSERT ON auth_totp_factors BEGIN SELECT RAISE(ABORT,'fictional'); END;");
 assert.equal((await raw('activate',c,setup.token,codes.acknowledgment,keyConfig,'local')).status,409);
 assert.equal(await db.prepare('SELECT phase FROM auth_mfa_transactions').first('phase'),'verified');
 assert.equal((await request('session',undefined,{Cookie:cookie})).status,200);
 await db.exec('DROP TRIGGER fixture_activation_failure;');
 const result=await call('activate',c,setup.token,codes.acknowledgment,keyConfig,'local');assert.deepEqual(result,[1,0,1]);
 assert.equal((await raw('activate',c,setup.token,codes.acknowledgment,keyConfig,'local')).status,409);
 assert.equal((await request('session',undefined,{Cookie:cookie})).status,401);
 assert.equal(await db.prepare('SELECT auth_version FROM users').first('auth_version'),1);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),1);
 const login=await request('login',{email:profile.email,password:profile.password});assert.equal(login.status,200);assert.equal((await login.json()).next,'/mfa');
 for(const route of ['start','verify','activate','cancel']){assert.equal((await request('mfa/enroll/'+route,{})).status,401);}
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
}));

void test('active recovery codes are single-use under concurrency and stale generations cannot redeem',()=>local(async({db,seed,stage,call,raw})=>{
 const {c}=await seed(),{setup,codes}=await stage(c);await call('activate',c,setup.token,codes.acknowledgment,keyConfig,'local');
 const factor=await db.prepare('SELECT * FROM auth_totp_factors').first();
 const args=[c.userId,1,factor.factor_id,codes.codes[0],c.now];
 assert.equal((await raw('redeemRollback',...args)).status,409);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE consumed_at IS NOT NULL').first('n'),0);
 const results=await Promise.all([call('redeem',...args),call('redeem',...args)]);
 assert.equal(results.filter(Boolean).length,1);assert.equal(await call('redeem',...args),null);
 assert.equal(await call('redeem',c.userId,0,factor.factor_id,codes.codes[1],c.now),null);
 assert.equal(await call('redeem',c.userId,1,randomUUID(),codes.codes[1],c.now),null);
 assert.equal((await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE consumed_at IS NOT NULL').first('n')),1);
 const rows=await db.prepare('SELECT verifier FROM auth_mfa_recovery_codes WHERE consumed_at IS NOT NULL').all();
 assert.equal((await raw('recoveryVerifier',c.userId,factor.recovery_set_id,codes.codes[0])).status,200);assert.equal(rows.results.length,1);
}));

void test('enrollment confirmed-failure throttling allows a correct fifth attempt and never spends login allowances',async()=>{
 for(const failures of [4,5]){await local(async({db,seed,begin,call,raw,request})=>{
  const {c}=await seed(),setup=await begin(c),valid=await call('generate',{secret:setup.secret,epoch:c.now});
  const window=new Set(await Promise.all([-30,0,30].map(offset=>call('generate',{secret:setup.secret,epoch:c.now+offset}))));
  const wrong=['000000','111111','222222','333333'].find(code=>!window.has(code));
  for(let i=0;i<failures;i++){assert.equal((await raw('verifyEnrollment',c,setup.token,wrong,keyConfig,'local','22'.repeat(32))).status,409);}
  const result=await raw('verifyEnrollment',c,setup.token,valid,keyConfig,'local','22'.repeat(32));
  assert.equal(result.status,failures===4?200:409);
  assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),failures===4?10:0);
  assert.equal((await request('login',{email:profile.email,password:profile.password})).status,200);
 });}
});

void test('TOTP replay state advances atomically and cannot move backward',()=>local(async({db,seed,stage,call})=>{
 const {c}=await seed(),{setup,codes}=await stage(c);await call('activate',c,setup.token,codes.acknowledgment,keyConfig,'local');
 const f=await db.prepare('SELECT * FROM auth_totp_factors').first();
 const results=await Promise.all([call('replay',c.userId,1,f.factor_id,f.last_step,f.last_step+1,c.now),call('replay',c.userId,1,f.factor_id,f.last_step,f.last_step+1,c.now)]);
 assert.equal(results.filter(Boolean).length,1);assert.equal(await call('replay',c.userId,1,f.factor_id,f.last_step,f.last_step+1,c.now),null);
 await assert.rejects(()=>db.prepare('UPDATE auth_totp_factors SET last_step=?').bind(f.last_step).run());
}));

void test('session resolution rejects unassured MFA sessions even when inserted outside the issuer',()=>local(async({db,seed,stage,call})=>{
 const {c,token}=await seed(),{setup,codes}=await stage(c);await call('activate',c,setup.token,codes.acknowledgment,keyConfig,'local');
 assert.equal(await call('resolve',token,c.now),null);
 const rawToken='cc'.repeat(32),digest=createHash('sha256').update('lan-party:session:v1:'+rawToken).digest('hex');
 await db.prepare('INSERT INTO auth_sessions(id,user_id,token_digest,auth_version,created_at,expires_at) VALUES (?,?,?,1,?,?)').bind(randomUUID(),c.userId,digest,c.now,c.now+604_800).run();
 assert.equal(await call('resolve',rawToken,c.now),null);
 const factor=await db.prepare('SELECT factor_id FROM auth_totp_factors').first('factor_id');
 await assert.rejects(()=>db.prepare(`INSERT INTO auth_session_mfa(session_digest,user_id,auth_version,factor_id,method,verified_at,primary_method,primary_authenticated_at)
  VALUES (?,?,1,?,'totp',?,'password',?)`).bind(digest,c.userId,factor,c.now+1,c.now).run());
 await db.prepare(`INSERT INTO auth_session_mfa(session_digest,user_id,auth_version,factor_id,method,verified_at,primary_method,primary_authenticated_at)
  VALUES (?,?,1,?,'totp',?,'password',?)`).bind(digest,c.userId,factor,c.now,c.now).run();
 assert.equal((await call('resolve',rawToken,c.now)).userId,c.userId);
 await db.prepare('UPDATE users SET auth_version=auth_version+1').run();
 assert.equal(await call('resolve',rawToken,c.now),null);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_session_mfa').first('n'),0);
}));

void test('partial MFA schema fails closed while missing schema supports old non-MFA accounts',()=>local(async({db,seed,request})=>{
 const {cookie}=await seed();await db.exec('CREATE TABLE auth_totp_factors (user_id TEXT);');
 assert.equal((await request('session',undefined,{Cookie:cookie})).status,503);
},{legacy:true}));

void test('concurrent activation has one winner and a changed generation prevents a prepared activation',async()=>{
 await local(async({db,seed,stage,raw})=>{
  const {c}=await seed(),{setup,codes}=await stage(c);
  const responses=await Promise.all([raw('activate',c,setup.token,codes.acknowledgment,keyConfig,'local'),raw('activate',c,setup.token,codes.acknowledgment,keyConfig,'local')]);
  const bodies=await Promise.all(responses.map(r=>r.json()));
  assert.equal(bodies.filter(body=>Array.isArray(body)&&body[0]===1).length,1);
  assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),1);
  assert.equal(await db.prepare('SELECT auth_version FROM users').first('auth_version'),1);
 });
 await local(async({db,seed,stage,call})=>{
  const {c}=await seed(),{setup,codes}=await stage(c);
  assert.deepEqual(await call('activateRace',c,setup.token,codes.acknowledgment,keyConfig,'local'),[0,0,0]);
  assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),0);
 });
});

void test('an unrecognized MFA build flag does not expose enrollment UI outside the approved browser context',async()=>{
 const result=await build({entryPoints:['src/lib/mfa-mode.ts'],bundle:true,write:false,format:'esm',platform:'node',define:{'import.meta.env.DEV':'false','import.meta.env.VITE_MFA_MODE':'"hosted-dev"'}});
 const module=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
 assert.equal(module.MFA_ENROLLMENT_AVAILABLE,false);
});


void test('one-time regeneration reveal is server atomic, explicit, and rolls back a failed verifier insertion',()=>local(async fixture=>{
 const {db,request}=fixture,m=await managementFixture(fixture),tx=await m.start('regenerate');
 const checked=await request('mfa/manage/verify',{token:tx.token,method:'recovery',code:m.codes.codes[0]},m.headers);
 assert.equal(checked.status,200);assert.deepEqual(await checked.json(),{verified:true});
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),10);
 await db.exec("CREATE TRIGGER fixture_reveal_abort BEFORE INSERT ON auth_mfa_recovery_codes BEGIN SELECT RAISE(ABORT,'fictional'); END;");
 assert.equal((await request('mfa/manage/reveal',{token:tx.token},m.headers)).status,503);
 assert.deepEqual(await db.prepare('SELECT phase,new_set_id,acknowledgment_digest FROM auth_mfa_regeneration_operations').first(),{phase:'prepared',new_set_id:null,acknowledgment_digest:null});
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),10);
 await db.exec('DROP TRIGGER fixture_reveal_abort;');
 const races=await Promise.all([request('mfa/manage/reveal',{token:tx.token},m.headers),request('mfa/manage/reveal',{token:tx.token},m.headers)]);
 assert.equal(races.filter(r=>r.status===200).length,1);
 const issued=await races.find(r=>r.status===200).json();assert.equal(issued.codes.length,10);
 const repeated=await request('mfa/manage/reveal',{token:tx.token},m.headers);assert.equal(repeated.status,503);assert.equal((await repeated.text()).includes(issued.codes[0]),false);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),20);
 assert.equal((await request('mfa/manage/reveal',{token:tx.token},{Cookie:m.headers.Cookie})).status,403);
}));

void test('no regeneration-age deadline: an old pending set survives stale proof and activates unchanged after real reauthentication',()=>local(async fixture=>{
 const {db,request,call}=fixture,m=await managementFixture(fixture),token='bc'.repeat(32),digest=await call('mfaDigest','regeneration',token);
 const factor=await db.prepare('SELECT factor_id,recovery_set_id FROM auth_totp_factors').first();
 // A valid, long-lived current session and an operation opened yesterday. No clock rewrite or disabled trigger.
 const created=m.c.now-86_400;
 await db.prepare(`INSERT INTO auth_mfa_regeneration_operations(operation_digest,user_id,session_digest,auth_version,factor_id,old_set_id,phase,created_at,primary_method,primary_authenticated_at)
 VALUES(?,?,?,?,?,?,'prepared',?,'password',?)`).bind(digest,m.c.userId,m.c.sessionDigest,m.c.authVersion,factor.factor_id,factor.recovery_set_id,created,created).run();
 const proof=await request('mfa/manage/verify',{token,method:'recovery',code:m.codes.codes[0]},m.headers);assert.equal(proof.status,200);
 const reveal=await request('mfa/manage/reveal',{token},m.headers);assert.equal(reveal.status,200);const displayed=await reveal.json();
 const staged=await db.prepare('SELECT new_set_id FROM auth_mfa_regeneration_operations').first('new_set_id');
 await db.prepare('UPDATE auth_recent_authentication SET authenticated_at=authenticated_at-121,expires_at=expires_at-121').run();
 const stale=await request('mfa/manage/finish',{token,acknowledgment:displayed.acknowledgment,confirmed:true},m.headers);assert.equal(stale.status,428);
 assert.equal((await(await request('mfa/manage/check',{token},m.headers)).json()).seen,true);
 assert.equal(await db.prepare('SELECT new_set_id FROM auth_mfa_regeneration_operations').first('new_set_id'),staged);
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),factor.recovery_set_id);
 assert.equal((await request('security/reauth-password',{password:profile.password},m.headers)).status,200);
 assert.equal((await request('mfa/manage/verify',{token,method:'recovery',code:m.codes.codes[1]},m.headers)).status,200);
 assert.equal((await request('mfa/manage/reveal',{token},m.headers)).status,503);
 const done=await request('mfa/manage/finish',{token,acknowledgment:displayed.acknowledgment,confirmed:true},m.headers);assert.equal(done.status,200);
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),staged);
 assert.equal(await db.prepare('SELECT created_at FROM auth_mfa_regeneration_operations').first('created_at'),created);
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
},{}));

void test('regeneration session revocation cancels only the pending set and never turns it into active recovery codes',()=>local(async fixture=>{
 const {db}=fixture,m=await managementFixture(fixture),tx=await m.start('regenerate'),shown=await(await m.prove(tx)).json();
 const original=await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id');
 assert.equal(shown.codes.length,10);
 await db.prepare('UPDATE auth_sessions SET revoked_at=created_at WHERE token_digest=?').bind(m.c.sessionDigest).run();
 assert.equal(await db.prepare('SELECT phase FROM auth_mfa_regeneration_operations').first('phase'),'cancelled');
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),original);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes WHERE set_id<>?').bind(original).first('n'),0);
 assert.equal((await m.finish(tx,shown)).status,401);
}));

void test('additive 0015 preserves populated auth state; missing regeneration schema fails closed without blocking normal MFA',()=>local(async fixture=>{
 const {db,apply,request}=fixture,m=await managementFixture(fixture);
 const original=await db.prepare('SELECT factor_id,recovery_set_id FROM auth_totp_factors').first();
 assert.equal((await request('mfa/manage/start',{purpose:'regenerate'},m.headers)).status,503);
 assert.equal((await request('session',undefined,m.headers)).status,200);
 const tables=['users','user_password_credentials','user_auth_providers','member_numbers','auth_totp_factors','auth_mfa_recovery_codes'];
 const before={};for(const table of tables){before[table]=(await db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results;}
 await apply(15);
 for(const table of tables){assert.deepEqual((await db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results,before[table]);}
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_regeneration_operations').first('n'),0);
 assert.deepEqual(await db.prepare('SELECT factor_id,recovery_set_id FROM auth_totp_factors').first(),original);
 const columns=(await db.prepare('PRAGMA table_info(auth_mfa_regeneration_operations)').all()).results;
 assert.equal(columns.some(c=>/expires|deadline|ciphertext|plaintext/.test(c.name)),false);
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 assert.equal((await db.prepare('PRAGMA quick_check').first()).quick_check,'ok');
 assert.equal((await request('mfa/manage/start',{purpose:'regenerate'},m.headers)).status,200);
},{regeneration:false}));

void test('uncertain regeneration activation is discoverable without replaying writes or notifications',()=>local(async fixture=>{
 const {request,call}=fixture,m=await managementFixture(fixture),tx=await m.start('regenerate'),shown=await(await m.prove(tx)).json();
 const pending=await(await request('mfa/manage/check',{token:tx.token},m.headers)).json();
 assert.deepEqual(Object.keys(pending).sort(),['mfaRequired','phase','primaryRequired','seen']);assert.equal(pending.seen,true);
 const committed=await m.finish(tx,shown);assert.equal(committed.status,200);
 // Keep only the HTTP session effect, modeling a lost body. Do not replay finish.
 const Cookie=cookieJar(committed),session=await(await request('session',undefined,{Cookie})).json(),headers={Cookie,'X-CSRF-Token':session.csrfToken};
 const status=await request('mfa/manage/check',{token:tx.token},headers);assert.equal(status.status,200);
 assert.deepEqual(await status.json(),{phase:'activated',seen:true,primaryRequired:false,mfaRequired:false});
 assert.equal((await request('mfa/manage/reveal',{token:tx.token},headers)).status,410);
 assert.deepEqual(await call('notices'),['mfa-enabled','mfa-regenerated']);
}));

void test('ordinary session expiry rejects no-timer regeneration without changing its active set',()=>local(async fixture=>{
 const {db,request,call}=fixture,m=await managementFixture(fixture);
 const factor=await db.prepare('SELECT factor_id,recovery_set_id FROM auth_totp_factors').first();
 const sessionToken='dc'.repeat(32),sessionDigest=createHash('sha256').update('lan-party:session:v1:'+sessionToken).digest('hex');
 const token='ed'.repeat(32),opDigest=await call('mfaDigest','regeneration',token),created=m.c.now-100;
 // Seed an already-expired, otherwise consistent session; never update immutable MFA assurance.
 await db.prepare('INSERT INTO auth_sessions(id,user_id,token_digest,auth_version,created_at,expires_at) VALUES(?,?,?,?,?,?)')
  .bind(randomUUID(),m.c.userId,sessionDigest,m.c.authVersion,created,m.c.now-1).run();
 await db.prepare(`INSERT INTO auth_session_mfa(session_digest,user_id,auth_version,factor_id,method,verified_at,primary_method,primary_authenticated_at)
 VALUES(?,?,?,?,'totp',?,'password',?)`).bind(sessionDigest,m.c.userId,m.c.authVersion,factor.factor_id,created,created).run();
 await db.prepare(`INSERT INTO auth_mfa_regeneration_operations(operation_digest,user_id,session_digest,auth_version,factor_id,old_set_id,phase,created_at,primary_method,primary_authenticated_at)
 VALUES(?,?,?,?,?,?,'prepared',?,'password',?)`).bind(opDigest,m.c.userId,sessionDigest,m.c.authVersion,factor.factor_id,factor.recovery_set_id,created,created).run();
 const headers={Cookie:'__Host-lan_session='+sessionToken,'X-CSRF-Token':m.headers['X-CSRF-Token']};
 assert.equal((await request('mfa/manage/finish',{token,acknowledgment:'00'.repeat(32),confirmed:true},headers)).status,401);
 assert.equal((await request('mfa/manage/check',{token},headers)).status,401);
 assert.equal(await db.prepare('SELECT recovery_set_id FROM auth_totp_factors').first('recovery_set_id'),factor.recovery_set_id);
 assert.equal(await db.prepare('SELECT phase FROM auth_mfa_regeneration_operations').first('phase'),'prepared');
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
}));

void test('a different live session cannot adopt a revealed regeneration even for the same account',()=>local(async fixture=>{
 const {request,db}=fixture,m=await managementFixture(fixture),tx=await m.start('regenerate'),shown=await(await m.prove(tx)).json();
 const pending=await challengeHttp(request),login=await request('mfa/complete',{method:'recovery',code:m.codes.codes[1]},pending);assert.equal(login.status,200);
 const Cookie=cookieJar(login),session=await(await request('session',undefined,{Cookie})).json(),headers={Cookie,'X-CSRF-Token':session.csrfToken};
 const denied=await request('mfa/manage/check',{token:tx.token,regeneration:true},headers);assert.equal(denied.status,410);assert.equal((await denied.json()).code,'regeneration_ended');
 assert.equal((await request('mfa/manage/finish',{token:tx.token,regeneration:true,acknowledgment:shown.acknowledgment,confirmed:true},headers)).status,410);
 assert.equal(await db.prepare('SELECT phase FROM auth_mfa_regeneration_operations').first('phase'),'revealed');
 assert.equal((await request('mfa/manage/check',{token:tx.token,regeneration:true},m.headers)).status,200);
}));

void test('expired enrollment start requests reauthentication before staging and succeeds only after explicit fresh proof',()=>local(async({request,seed,db,call})=>{
 const {cookie,c}=await seed();await call('clock',c.now);
 const session=await(await request('session',undefined,{Cookie:cookie})).json();
 const headers={Cookie:cookie,'X-CSRF-Token':session.csrfToken};
 await db.prepare('UPDATE auth_recent_authentication SET authenticated_at=?,expires_at=? WHERE session_digest=?').bind(c.now-121,c.now+179,c.sessionDigest).run();
 const result=await request('mfa/enroll/start',{},headers);
 assert.equal(result.status,428);assert.equal((await result.json()).code,'reauth_required');
 await db.prepare('UPDATE auth_recent_authentication SET authenticated_at=?,expires_at=? WHERE session_digest=?').bind(c.now-120,c.now+180,c.sessionDigest).run();
 assert.equal((await request('mfa/enroll/start',{},headers)).status,428,'exact two-minute boundary still requires fresh proof');
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE purpose='enroll'").first('n'),0);
 assert.equal((await request('mfa/enroll/start',{}, {...headers,'X-CSRF-Token':'invalid'})).status,403);
 assert.equal((await request('security/reauth-password',{password:'incorrect fictional password'},headers)).status,401);
 assert.equal((await request('mfa/enroll/start',{},headers)).status,428);
 assert.equal((await request('security/reauth-password',{password:profile.password},headers)).status,200);
 const started=await request('mfa/enroll/start',{},headers);assert.equal(started.status,200);
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE purpose='enroll' AND phase='pending'").first('n'),1);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),0,'fresh primary proof does not itself enable MFA');
 const setup=await started.json();assert.equal((await request('mfa/enroll/cancel',{token:setup.token},headers)).status,200);
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE phase='pending'").first('n'),0);
},{}));

void test('unfinished enrollment blocks a second start even after reloading client state',()=>local(async({request,seed,db})=>{
 const {cookie}=await seed();const session=await(await request('session',undefined,{Cookie:cookie})).json();const headers={Cookie:cookie,'X-CSRF-Token':session.csrfToken};
 assert.equal((await request('mfa/enroll/start',{},headers)).status,200);
 assert.equal((await request('mfa/enroll/start',{},headers)).status,409);
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE purpose='enroll' AND phase='pending'").first('n'),1);
}));

void test('explicit enrollment restart requires confirmation, CSRF and fresh proof and invalidates only unfinished setup',()=>local(async({request,seed,db,call})=>{
 const {cookie,c}=await seed();await call('clock',c.now);const session=await(await request('session',undefined,{Cookie:cookie})).json(),headers={Cookie:cookie,'X-CSRF-Token':session.csrfToken};
 const old=await(await request('mfa/enroll/start',{},headers)).json();
 const status=await(await request('mfa/status',undefined,headers)).json();assert.deepEqual(Object.keys(status).sort(),['enabled','enrollmentAvailable','pendingEnrollment']);assert.deepEqual(Object.keys(status.pendingEnrollment),['expiresAt']);
 assert.equal((await request('mfa/enroll/start',{restart:true},headers)).status,400);
 assert.equal((await request('mfa/enroll/start',{restart:true,confirmed:true},{...headers,'X-CSRF-Token':'invalid'})).status,403);
 await db.prepare('UPDATE auth_recent_authentication SET authenticated_at=?,expires_at=? WHERE session_digest=?').bind(c.now-120,c.now+180,c.sessionDigest).run();
 assert.equal((await request('mfa/enroll/start',{restart:true,confirmed:true},headers)).status,428);
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE phase='pending'").first('n'),1);
 assert.equal((await request('security/reauth-password',{password:profile.password},headers)).status,200);
 const restarted=await request('mfa/enroll/start',{restart:true,confirmed:true},headers);assert.equal(restarted.status,200);const next=await restarted.json();assert.notEqual(next.token,old.token);
 assert.equal((await request('mfa/enroll/cancel',{token:old.token},headers)).status,409,'old handle cannot cancel the replacement');
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE phase='pending'").first('n'),1);
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE phase='cancelled' AND secret_ciphertext IS NULL").first('n'),1);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),0);
 assert.equal((await request('mfa/enroll/cancel',{token:next.token},headers)).status,200);
 assert.equal((await(await request('mfa/status',undefined,headers)).json()).pendingEnrollment,undefined);
 assert.equal((await request('mfa/enroll/start',{},headers)).status,200,'confirmed cancellation supports immediate fresh setup');
},{}));

void test('failed enrollment restart rolls back old staged codes and setup; successful restart removes staged codes',()=>local(async({request,seed,db,stage,call})=>{
 const {cookie,c}=await seed();await call('clock',c.now);const {setup}=await stage(c),session=await(await request('session',undefined,{Cookie:cookie})).json(),headers={Cookie:cookie,'X-CSRF-Token':session.csrfToken};
 const before=(await db.prepare('SELECT * FROM auth_mfa_transactions').all()).results,codes=(await db.prepare('SELECT * FROM auth_mfa_recovery_codes').all()).results;assert.equal(codes.length,10);
 await db.prepare("CREATE TRIGGER fixture_reject_restart BEFORE INSERT ON auth_mfa_transactions BEGIN SELECT RAISE(ABORT,'fictional insert failure'); END").run();
 assert.equal((await request('mfa/enroll/start',{restart:true,confirmed:true},headers)).status,503);
 assert.deepEqual((await db.prepare('SELECT * FROM auth_mfa_transactions').all()).results,before);assert.deepEqual((await db.prepare('SELECT * FROM auth_mfa_recovery_codes').all()).results,codes);
 await db.prepare('DROP TRIGGER fixture_reject_restart').run();
 assert.equal((await request('mfa/enroll/start',{restart:true,confirmed:true},headers)).status,200);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_codes').first('n'),0);
 assert.equal((await request('mfa/enroll/cancel',{token:setup.token},headers)).status,409);
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
}));

void test('enrollment restart cannot remove active MFA or active recovery codes',()=>local(async fixture=>{
 const {db,request}=fixture,m=await managementFixture(fixture),factor=await db.prepare('SELECT * FROM auth_totp_factors').first(),codes=(await db.prepare('SELECT * FROM auth_mfa_recovery_codes').all()).results;
 const result=await request('mfa/enroll/start',{restart:true,confirmed:true},m.headers);assert.equal(result.status,409);assert.equal((await result.json()).code,'mfa_enabled');
 assert.deepEqual(await db.prepare('SELECT * FROM auth_totp_factors').first(),factor);assert.deepEqual((await db.prepare('SELECT * FROM auth_mfa_recovery_codes').all()).results,codes);
}));


void test('enrollment restart rolls back retirement if fresh-proof guard is lost inside the atomic batch',()=>local(async({request,seed,db,stage,call})=>{
 const {cookie,c}=await seed();await call('clock',c.now);await stage(c);const session=await(await request('session',undefined,{Cookie:cookie})).json(),headers={Cookie:cookie,'X-CSRF-Token':session.csrfToken};
 const before=(await db.prepare('SELECT * FROM auth_mfa_transactions').all()).results,codes=(await db.prepare('SELECT * FROM auth_mfa_recovery_codes').all()).results;
 await db.prepare("CREATE TRIGGER fixture_expire_proof BEFORE UPDATE OF phase ON auth_mfa_transactions WHEN NEW.phase='cancelled' BEGIN DELETE FROM auth_recent_authentication; END").run();
 assert.equal((await request('mfa/enroll/start',{restart:true,confirmed:true},headers)).status,503);
 assert.deepEqual((await db.prepare('SELECT * FROM auth_mfa_transactions').all()).results,before);assert.deepEqual((await db.prepare('SELECT * FROM auth_mfa_recovery_codes').all()).results,codes);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_recent_authentication').first('n'),1);
}));

void test('concurrent explicitly confirmed enrollment restarts leave one usable pending setup',()=>local(async({request,seed,db,call})=>{
 const {cookie,c}=await seed();await call('clock',c.now);const session=await(await request('session',undefined,{Cookie:cookie})).json(),headers={Cookie:cookie,'X-CSRF-Token':session.csrfToken};
 assert.equal((await request('mfa/enroll/start',{},headers)).status,200);
 const results=await Promise.all([request('mfa/enroll/start',{restart:true,confirmed:true},headers),request('mfa/enroll/start',{restart:true,confirmed:true},headers)]);
 for(const result of results){assert.equal(result.status,200);}
 assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE phase='pending'").first('n'),1);assert.equal(await db.prepare("SELECT count(*) n FROM auth_mfa_transactions WHERE phase='cancelled'").first('n'),2);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_totp_factors').first('n'),0);
}));

void test('retired provider proof cannot create pending authentication or authorize enrollment; actual password confirmation restores eligibility',()=>local(async({request,seed,db,raw})=>{
 const {c,cookie}=await seed();const current=await(await request('session',undefined,{Cookie:cookie})).json();
 const headers={Cookie:cookie,'X-CSRF-Token':current.csrfToken};
 await db.prepare("UPDATE auth_recent_authentication SET method='google' WHERE session_digest=?").bind(c.sessionDigest).run();
 const rejected=await raw('primary',{userId:c.userId,authVersion:c.authVersion,status:'active',emailVerifiedAt:c.now},'google',c.now);
 assert.equal(rejected.status,409);
 assert.equal((await request('mfa/enroll/start',{},headers)).status,428);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_transactions').first('n'),0);
 assert.equal((await request('security/reauth-password',{password:profile.password},headers)).status,200);
 assert.equal((await request('mfa/enroll/start',{},headers)).status,200);
},{cleanup:false}));

void test('retired provider assurance cannot authorize regeneration or Account Security replacement',()=>local(async fixture=>{
 const {headers,c}=await managementFixture(fixture),{db,request}=fixture;
 await db.prepare("UPDATE auth_recent_authentication SET method='google' WHERE session_digest=?").bind(c.sessionDigest).run();
 const before=(await db.prepare('SELECT * FROM auth_mfa_recovery_codes').all()).results;
 assert.equal((await request('mfa/manage/start',{purpose:'regenerate'},headers)).status,428);
 assert.equal((await request('mfa/recovery/from-session',{confirmed:true},headers)).status,428);
 assert.deepEqual((await db.prepare('SELECT * FROM auth_mfa_recovery_codes').all()).results,before);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_regeneration_operations').first('n'),0);
 assert.equal(await db.prepare('SELECT count(*) n FROM auth_mfa_recovery_operations').first('n'),0);
},{cleanup:false}));


void test('0016 removes retired schema, preserves active credentials and MFA, and invalidates all old authority',()=>local(async fixture=>{
 const {db,apply,request}=fixture,m=await managementFixture(fixture);
 await db.prepare("INSERT INTO user_auth_providers(id,user_id,provider,identity_namespace,provider_subject,linked_at) VALUES (?,?,'google','https://accounts.google.com','synthetic-retired-subject',?)").bind(randomUUID(),m.c.userId,m.c.now).run();
 const tables=['users','user_password_credentials','auth_totp_factors','auth_mfa_recovery_codes','member_numbers','user_nicknames'];
 const before={};for(const t of tables){before[t]=(await db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()).results;}
 await apply(16);
 for(const t of tables){assert.deepEqual((await db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()).results,before[t],t);}
 const schema=(await db.prepare("SELECT name,sql FROM sqlite_schema WHERE sql IS NOT NULL").all()).results;
 assert.equal(schema.some(o=>/google|oidc|user_auth_providers|auth_password_setup/i.test(o.sql)),false);
 for(const t of ['auth_recent_authentication','auth_mfa_transactions','auth_session_mfa','auth_mfa_recovery_operations','auth_mfa_regeneration_operations']){assert.equal(await db.prepare('SELECT count(*) n FROM '+t).first('n'),0,t);}
 assert.equal((await request('session',undefined,m.headers)).status,401);
 const pending=await challengeHttp(request);
 assert.equal((await request('security/methods',undefined,pending)).status,401);
 const login=await request('mfa/complete',{method:'recovery',code:m.codes.codes[0]},pending);assert.equal(login.status,200);
 assert.deepEqual(await(await request('security/methods',undefined,{Cookie:cookieJar(login)})).json(),{password:true});
 assert.equal(await db.prepare('PRAGMA quick_check').first('quick_check'),'ok');assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
},{cleanup:false}));

void test('0016 failure rolls schema, credentials, factors and session revocation back atomically',()=>local(async fixture=>{
 const {db}=fixture;await managementFixture(fixture);
 const schema=async()=>(await db.prepare("SELECT name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name").all()).results;
 const before=await schema(),sessions=(await db.prepare('SELECT * FROM auth_sessions ORDER BY id').all()).results;
 const statements=migrations[15].map(s=>db.prepare(s));statements.splice(12,0,db.prepare("SELECT json('intentional local migration rollback')"));
 await assert.rejects(db.batch(statements));assert.deepEqual(await schema(),before);
 assert.deepEqual((await db.prepare('SELECT * FROM auth_sessions ORDER BY id').all()).results,sessions);
 assert.equal(await db.prepare('PRAGMA quick_check').first('quick_check'),'ok');
},{cleanup:false}));

async function resetStatements(db){
 const sql=(await readFile(new URL('../../scripts/sql/reset-dev-data.sql',import.meta.url),'utf8')).replaceAll(/--[^\n]*/g,'');
 assert.doesNotMatch(sql,/DROP|PRAGMA|sqlite_|_cf_|d1_migrations|member_numbers/i);
 return sql.split(';').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s));
}
void test('DEV reset removes disposable accounts but retains migration history, ledger, quotas and unrelated metadata; fresh MFA registration works',()=>local(async fixture=>{
 const {db,request}=fixture,m=await managementFixture(fixture);
 await db.exec('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT); CREATE TABLE unrelated_fixture(value TEXT);');
 await db.prepare("INSERT INTO d1_migrations VALUES(1,'synthetic-history')").run();await db.prepare("INSERT INTO unrelated_fixture VALUES('keep')").run();
 await db.prepare('INSERT INTO auth_email_daily_budget VALUES(?,12)').bind(Math.floor(m.c.now/86_400)*86_400).run();
 const retained=['d1_migrations','unrelated_fixture','member_numbers','sqlite_sequence','roles','permissions','role_permissions','registration_rate_limits','auth_email_daily_budget','auth_email_budget_extensions'];
 const before={};for(const t of retained){before[t]=(await db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()).results;}
 const deletedAccounts=await db.prepare('SELECT count(*) n FROM users').first('n');
 await db.batch(await resetStatements(db));assert.equal(await db.prepare('SELECT count(*) n FROM users').first('n'),0);
 for(const t of retained){const after=(await db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()).results;
  if(t==='sqlite_sequence'){
   // Deletion now appends anonymized User Log events. Other sequences, including
   // the immutable member-number ledger, must still remain exactly unchanged.
   assert.deepEqual(after.filter(r=>r.name!=='user_activity'),before[t].filter(r=>r.name!=='user_activity'),t);
   assert.equal(after.find(r=>r.name==='user_activity').seq,before[t].find(r=>r.name==='user_activity').seq+deletedAccounts);
  }else {assert.deepEqual(after,before[t],t);}
 }
 assert.equal((await request('session',undefined,m.headers)).status,401);
 const fresh=await enrollHttp(fixture),activated=await fresh.activate();assert.equal(activated.status,200);
 const id=await db.prepare('SELECT id FROM users').first('id');assert.notEqual(id,m.c.userId);
 assert.equal(await db.prepare('SELECT member_number FROM member_numbers WHERE user_id=?').bind(id).first('member_number'),12);
 const pending=await challengeHttp(request),done=await request('mfa/complete',{method:'recovery',code:fresh.codes.codes[0]},pending);assert.equal(done.status,200);
 assert.deepEqual(await(await request('security/methods',undefined,{Cookie:cookieJar(done)})).json(),{password:true});
 assert.equal((await request('mfa/complete',{method:'recovery',code:fresh.codes.codes[0]},pending)).status,401);
 assert.equal(await db.prepare('PRAGMA quick_check').first('quick_check'),'ok');assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
}));
void test('DEV reset write failure rolls back disposable data without restoring spent proof',()=>local(async fixture=>{
 const {db}=fixture,m=await managementFixture(fixture);
 const tables=['users','user_password_credentials','auth_totp_factors','auth_mfa_recovery_codes','auth_sessions'];
 const before={};for(const t of tables){before[t]=(await db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()).results;}
 const statements=await resetStatements(db);statements.splice(3,0,db.prepare("SELECT json('intentional local reset rollback')"));
 await assert.rejects(db.batch(statements));for(const t of tables){assert.deepEqual((await db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()).results,before[t],t);}
 assert.equal(m.codes.codes.length,10);assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
}));


void test('enrollment QR uses the authenticated account nickname and never private names or submitted labels',()=>local(async({request,seed,db})=>{
 const s=await seed(),Cookie=s.cookie,headers={Cookie,'X-CSRF-Token':(await(await request('session',undefined,{Cookie})).json()).csrfToken};
 await db.prepare('UPDATE user_nicknames SET nickname=?').bind('Fictional Member').run();
 const rejected=await request('mfa/enroll/start',{label:'Another member'},headers);assert.equal(rejected.status,400);
 const response=await request('mfa/enroll/start',{},headers);assert.equal(response.status,200);
 const setup=await response.json(),uri=new URL(setup.uri);assert.equal(decodeURIComponent(uri.pathname.slice(1)),'LAN Party:Fictional Member');
 assert.equal(uri.searchParams.get('issuer'),'LAN Party');assert.equal(uri.searchParams.get('secret'),setup.secret);
 assert.ok(!setup.uri.includes(profile.email));assert.ok(!setup.uri.includes(profile.lastName));
}));
