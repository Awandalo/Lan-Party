import { hasAsciiControl } from '../../src/lib/ascii-control';
import { verify } from '@otplib/totp';
import { crypto as otpCrypto } from '@otplib/plugin-crypto-web';
import { base32 } from '@otplib/plugin-base32-scure';
import { accountId, serverTime } from './database';
import { fromHex, toHex } from './encoding';

export interface MfaKeys { MFA_ENCRYPTION_KEYS?: string; MFA_ACTIVE_KEY_ID?: string }
export interface MfaContext { environment:'local'|'dev'|'prod'; userId:string; id:string; purpose:'pending'|'active' }
export interface EncryptedMfaSecret { ciphertext:string; nonce:string; keyId:string }
const encoder=new TextEncoder();
export function randomMfaToken(){return toHex(crypto.getRandomValues(new Uint8Array(32)));}
export async function mfaDigest(purpose:string,value:string){
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(['lan-party:mfa:v1',purpose,value])))));
}
function aad(context:MfaContext){
  accountId(context.userId);accountId(context.id);
  if(!['local','dev','prod'].includes(context.environment)||!['pending','active'].includes(context.purpose)){throw Error('MFA context unavailable');}
  return encoder.encode(JSON.stringify(['lan-party:totp:v1',context.environment,context.userId,context.id,context.purpose]));
}
function keys(config:MfaKeys){
  try{
    const ring:unknown=JSON.parse(config.MFA_ENCRYPTION_KEYS??'');
    if(!ring||typeof ring!=='object'||Array.isArray(ring)){throw Error();}
    const entries:Array<[string,unknown]>=Object.entries(ring);
    if(entries.length<1||entries.length>4||!entries.every((entry):entry is [string,string]=>/^[-\w]{1,32}$/.test(entry[0])&&typeof entry[1]==='string'&&!!fromHex(entry[1],32))){throw Error();}
    if(new Set(entries.map(([,key])=>key)).size!==entries.length){throw Error();}
    const activeId=config.MFA_ACTIVE_KEY_ID, byId=new Map(entries);
    if(!activeId||!byId.has(activeId)){throw Error();}
    return {activeId,byId};
  }catch{throw Error('MFA key configuration unavailable');}
}
export function mfaKeysReady(config:MfaKeys){try{keys(config);return true;}catch{return false;}}
export function generateTotpSecret(){return base32.encode(crypto.getRandomValues(new Uint8Array(20))).replace(/=+$/,'');}
function secretBytes(secret:string){
  if(!/^[A-Z2-7]{32}$/.test(secret)){throw Error('MFA secret unavailable');}
  const bytes=base32.decode(secret);if(bytes.length!==20){throw Error('MFA secret unavailable');}return bytes;
}
export async function encryptTotpSecret(secret:string,config:MfaKeys,context:MfaContext):Promise<EncryptedMfaSecret>{
  const {activeId:keyId,byId}=keys(config),nonce=crypto.getRandomValues(new Uint8Array(12));
  const key=await importMfaKey(byId.get(keyId),'encrypt');
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:aad(context),tagLength:128},key,secretBytes(secret));
  return {ciphertext:toHex(new Uint8Array(ciphertext)),nonce:toHex(nonce),keyId};
}
export async function decryptTotpSecret(sealed:EncryptedMfaSecret,config:MfaKeys,context:MfaContext){
  try{
    const {byId}=keys(config),bytes=fromHex(sealed.ciphertext,36),nonce=fromHex(sealed.nonce,12),raw=byId.get(sealed.keyId);
    if(!bytes||!nonce||!raw){throw Error();}
    const key=await importMfaKey(raw,'decrypt');
    const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce,additionalData:aad(context),tagLength:128},key,bytes);
    if(decoded.byteLength!==20){throw Error();}return base32.encode(new Uint8Array(decoded)).replace(/=+$/,'');
  }catch{throw Error('MFA secret unavailable');}
}
export async function verifyTotp(secret:string,token:string,now:number,afterStep=-1):Promise<number|null>{
  serverTime(now);if(!Number.isSafeInteger(afterStep)||afterStep< -1){throw Error('MFA step unavailable');}
  if(!/^\d{6}$/.test(token)){return null;}
  const result=await verify({secret:secretBytes(secret),token,crypto:otpCrypto,algorithm:'sha1',digits:6,period:30,
    epoch:now,epochTolerance:30,...(afterStep>=0 && {afterTimeStep:afterStep})});
  return result.valid?result.timeStep:null;
}
export function provisioningUri(secret:string,label:string){
  secretBytes(secret);
  if(!label||label.length>80||hasAsciiControl(label)){throw Error('MFA label unavailable');}
  return `otpauth://totp/${encodeURIComponent('LAN Party:'+label)}?`+new URLSearchParams({secret,issuer:'LAN Party',algorithm:'SHA1',digits:'6',period:'30'});
}
export async function recoveryVerifier(userId:string,setId:string,code:string){
  accountId(userId);accountId(setId);
  const normalized=code.toUpperCase().replaceAll(/[ -]/g,'');
  if(!/^[A-Z2-7]{26}$/.test(normalized)){return null;}
  return mfaDigest('recovery',JSON.stringify([userId,setId,normalized]));
}
export async function generateRecoveryCodes(userId:string,setId:string){
  const codes=Array.from({length:10},()=>{
    const parts=base32.encode(crypto.getRandomValues(new Uint8Array(16))).replace(/=+$/,'').match(/.{1,4}/g);
    if(!parts){throw Error('Recovery codes unavailable');}
    return parts.join('-');
  });
  const verifiers=await Promise.all(codes.map(code=>recoveryVerifier(userId,setId,code)));
  if(!verifiers.every((value):value is string=>value!==null)||new Set(verifiers).size!==10){throw Error('Recovery codes unavailable');}
  return {codes,verifiers};
}

async function importMfaKey(raw:string|undefined,usage:'encrypt'|'decrypt'){
  const bytes=raw?fromHex(raw,32):null;
  if(!bytes){throw Error('MFA key configuration unavailable');}
  return crypto.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,[usage]);
}

// Deliberately separate from the fixed-size TOTP envelope. The entire operation
// binding is authenticated; no display payload is valid in another context.
export async function sealRecoveryDisplay(codes:Array<string>,config:MfaKeys,binding:string){
  const {activeId:keyId,byId}=keys(config),nonce=crypto.getRandomValues(new Uint8Array(12));
  if(codes.length!==10||new Set(codes).size!==10||codes.some(c=>!/^([A-Z2-7]{4}-){6}[A-Z2-7]{2}$/.test(c))){throw Error('Recovery display unavailable');}
  const key=await importMfaKey(byId.get(keyId),'encrypt');
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:encoder.encode('lan-party:recovery-display:v1:'+binding)},key,encoder.encode(JSON.stringify(codes)));
  return {ciphertext:toHex(new Uint8Array(ciphertext)),nonce:toHex(nonce),keyId};
}
export async function openRecoveryDisplay(sealed:EncryptedMfaSecret,config:MfaKeys,binding:string):Promise<Array<string>>{
  const {byId}=keys(config),raw=byId.get(sealed.keyId),bytes=fromHex(sealed.ciphertext,sealed.ciphertext.length/2),nonce=fromHex(sealed.nonce,12);
  if(!raw||!bytes||!nonce||bytes.length>1024){throw Error('Recovery display unavailable');}
  const key=await importMfaKey(raw,'decrypt');
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce,additionalData:encoder.encode('lan-party:recovery-display:v1:'+binding)},key,bytes);
  const codes:unknown=JSON.parse(new TextDecoder().decode(plain));
  if(!Array.isArray(codes)||codes.length!==10||new Set(codes).size!==10||!codes.every((code:unknown):code is string=>typeof code==='string'&&/^([A-Z2-7]{4}-){6}[A-Z2-7]{2}$/.test(code))){throw Error('Recovery display unavailable');}
  return codes;
}
