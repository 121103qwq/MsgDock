import {b64,token} from '../client/crypto.mjs'
import type {Room} from './room'

export interface Env {
 DB:D1Database
 ROOM:DurableObjectNamespace<Room>
 AUTH_LIMIT:RateLimit
 SEND_LIMIT:RateLimit
 PEPPER:string
 ASSETS:Fetcher
}
export type Data=Record<string,any>
export interface Profile {uid:string;epoch:string;root:string;sms:string;notice:string}
export interface Device {
 id:string; platform:'android'|'web'|'windows'; role:'owner'|'web'|'guest'|'linked'
 scope:'sms'|'notice'|'both'; key:string; sign:string; cert?:string; until?:number; clip?:boolean
}
export interface User {
 id:string;name:string;proof:string;recovery:string;profile:string;master:string;mailbox:string;rescue:string
 epoch:string;version:number;risk:string;geo:number;floor_sms:number;floor_notice:number
}
// Ordinary sync requests do not need password verifiers or any encrypted key bundles.
type SessionUser=Pick<User,'id'|'name'|'epoch'|'profile'|'version'|'risk'|'geo'|'floor_sms'|'floor_notice'>
export interface Session {u:SessionUser;d:Device;active:boolean;expires:number;hash:string}
export const day=86400000
export class Failure extends Error {constructor(public status:number,msg:string){super(msg)}}
export function check(ok:unknown,code='invalid_request',status=400):asserts ok {
 if(!ok)throw new Failure(status,code)
}
export const id=(v:unknown):v is string=>typeof v==='string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)
export const binary=(v:unknown,n:number)=>typeof v==='string' && v.length===n && /^[a-zA-Z0-9_-]+$/.test(v)
export const box=(v:unknown,max=10000)=>typeof v==='string'&&v.length<=max&&/^[\w-]{16}\.[\w-]{22,}$/.test(v)
export function userName(v:unknown) {
 check(typeof v==='string'&&/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(v),'invalid_name')
 return v
}
export function deviceInfo(o:Data):Device {
 check(o&&id(o.id)&&binary(o.key,87)&&binary(o.sign,87)&&['android','windows','web'].includes(o.platform))
 check(['owner','web','guest','linked'].includes(o.role)&&['sms','notice','both'].includes(o.scope))
 if(o.role==='web')check(o.platform==='web'&&o.scope==='sms')
 if(o.role==='owner')check(o.platform!=='web'&&o.scope==='both')
 if(o.platform==='web') check(o.role!=='owner')
 return {id:o.id,key:o.key,sign:o.sign,platform:o.platform,role:o.role,scope:o.scope,...(o.until?{until:o.until}:{}),...(o.cert?{cert:o.cert}:{})}
}
export function keyBoxes(o:Data) {
 check(o&&o.profile&&id(o.profile.uid)&&id(o.profile.epoch)&&['root','sms','notice'].every(k=>binary(o.profile[k],87)))
 check(box(o.master,20000)&&box(o.rescue,20000)&&box(o.mailbox,14000))
 const {uid,epoch,root,sms,notice}=o.profile
 return {profile:{uid,epoch,root,sms,notice},master:o.master as string,mailbox:o.mailbox as string,rescue:o.rescue as string}
}
export function headers() {
 return new Headers({'Content-Type':'application/json;charset=UTF-8','Cache-Control':'no-store','Strict-Transport-Security':'max-age=31536000',
   'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin',
   'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"})
}
export function response(v:unknown,status=200,cookie?:{id:string;value:string}) {
 const h=headers()
 if(cookie)h.set('Set-Cookie','__Host-msgsync-'+cookie.id+'='+cookie.value+'; Path=/; Secure; HttpOnly; SameSite=Strict'+(cookie.value?'':'; Max-Age=0'))
 return new Response(JSON.stringify(v),{status,headers:h})
}
const signingKeys=new WeakMap<Env,CryptoKey>()
const encoder=new TextEncoder()
export async function mac(env:Env,purpose:string,value:string) {
 check(env.PEPPER?.length>=32,'not_configured',503)
 let key=signingKeys.get(env)
 if(!key){
   key=await crypto.subtle.importKey('raw',encoder.encode(env.PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign'])
   signingKeys.set(env,key)
 }
 return b64(await crypto.subtle.sign('HMAC',key,encoder.encode(JSON.stringify([purpose,value]))))
}
export function equal(a:string,b:string) {
 if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false
 return crypto.subtle.timingSafeEqual(encoder.encode(a),encoder.encode(b))
}
export async function session(req:Request,env:Env,allowPending=false):Promise<Session> {
 const bearer=req.headers.get('Authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1]
 const tab=req.headers.get('X-MsgSync-Device')
 const key=id(tab)?'__Host-msgsync-'+tab+'=':''
 const raw=bearer || (key&&req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(key))?.slice(key.length))
 check(raw && binary(raw,43),'unauthorized',401)
 const hash=await mac(env,'session',raw)
 const row=await env.DB.prepare(
   'SELECT u.id,u.name,u.epoch,u.profile,u.version,u.risk,u.geo,u.floor_sms,u.floor_notice,d.info,d.active,d.expires,d.clip '+
   'FROM devices d JOIN users u ON u.id=d.uid AND u.epoch=d.epoch WHERE d.token=? AND d.expires>?')
   .bind(hash,Date.now()).first<SessionUser&{info:string,active:number,expires:number,clip:number}>()
 check(row && (row.active || allowPending),'unauthorized',401)
 const d={...JSON.parse(row.info),clip:!!row.clip}
 check(bearer?d.platform!=='web':d.platform==='web'&&d.id===tab,'unauthorized',401)
 return {u:row,d,active:!!row.active,expires:row.expires,hash}
}
export const room=(env:Env,uid:string)=>env.ROOM.getByName(uid)
export function owner(s:Session){check(s.d.role==='owner'&&s.active,'trusted_device_required',403)}
export function publicUser(u:SessionUser) {
 return {name:u.name,risk:u.risk,geo:!!u.geo,profile:JSON.parse(u.profile),version:u.version}
}
export async function limited(limiter:RateLimit,key:string) {
 check((await limiter.limit({key})).success,'slow_down',429)
}
export const externalIP=(r:Request)=>r.headers.get('cf-connecting-ip')||'127.0.0.1'
export async function ticket(env:Env,purpose:string,subject:string,answer:string,data='',ttl=300000) {
 const secret=token()
 await env.DB.prepare('INSERT INTO challenges(id,purpose,subject,answer,data,expires) VALUES (?,?,?,?,?,?)')
  .bind(await mac(env,'ticket',secret),purpose,subject,await mac(env,purpose,answer),data,Date.now()+ttl).run()
 return secret
}
export async function consume(env:Env,secret:string,purpose:string,subject:string,answer:string) {
 check(binary(secret,43) && typeof answer==='string'&&answer.length<160,'invalid_challenge',403)
 const k=await mac(env,'ticket',secret)
 const m=await mac(env,purpose,answer)
 if(purpose==='quiz'){
   const q=await env.DB.prepare('DELETE FROM challenges WHERE id=? AND subject=? AND purpose=? AND expires>? RETURNING answer,data')
     .bind(k,subject,purpose,Date.now()).first<{data:string;answer:string}>()
   check(q && equal(q.answer,m),'invalid_challenge',403)
   return q.data
 }
 // Atomic consumption. A failed attempt can only invalidate this particular challenge.
 const found=await env.DB.prepare('DELETE FROM challenges WHERE id=? AND purpose=? AND subject=? AND answer=? AND expires>? AND attempts<5 RETURNING data')
  .bind(k,purpose,subject,m,Date.now()).first<{data:string}>()
 if(!found) {
   await env.DB.prepare('UPDATE challenges SET attempts=attempts+1 WHERE id=? AND attempts<5').bind(k).run()
   throw new Failure(403,'invalid_challenge')
 }
 return found.data
}
