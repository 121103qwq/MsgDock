import {packetText,digest,permits,verify} from '../client/crypto.mjs'
import {type Env,type Data,type Session,type Device,check,id,binary,box,day,response,room,publicUser,limited} from './shared'
import {revoke} from './auth'

type Row={id:string;info:string;clip:number;created:number;expires:number}
const allowed=(d:Device,kind:string)=>permits(d,kind)
const ttl=(kind:string)=>kind==='sms'?30*day:7*day
export async function devices(env:Env,s:Session,method:string,b:Data) {
 const {u,d}=s
 check(d.role!=='guest','forbidden',403)
 if(method==='DELETE'){
   check(id(b.id))
   await revoke(env,s,b.id)
   return response({ok:true})
 }
 if(method==='PATCH'){
   check(d.platform!=='web'&&typeof b.clip==='boolean')
   const changed=await env.DB.prepare('UPDATE devices SET clip=? WHERE id=? AND token=? AND active=1').bind(+b.clip,d.id,s.hash).run()
   check(changed.meta.changes,'unauthorized',401)
   await room(env,u.id).push('devices')
   return response({ok:true})
 }
 check(method==='GET')
 const rows=await env.DB.prepare('SELECT id,info,created,expires,clip FROM devices WHERE uid=? AND epoch=? AND active=1 AND expires>? LIMIT 40')
   .bind(u.id,u.epoch,Date.now()).all<Row>()
 const live=await room(env,u.id).online()
 return response({user:publicUser(u),devices:rows.results.map(row=>{
   const info:Device=JSON.parse(row.info)
   return {...info,clip:!!row.clip,online:live.includes(row.id),created:row.created,expires:row.expires}
 })})
}
function packet(b:Data,s:Session) {
 const {id:eid,uid,epoch,kid,from,kind,at,epk,boxes,cipher,signature}=b
 check(id(eid)&&uid===s.u.id&&epoch===s.u.epoch&&from===s.d.id,'bad_sender',403)
 check(kid===JSON.parse(s.u.profile).root,'wrong_generation',409)
 check(['sms','notice','clip'].includes(kind)&&Number.isSafeInteger(at)&&binary(epk,87)&&box(cipher,50000)&&binary(signature,86))
 check(boxes && typeof boxes==='object' && !Array.isArray(boxes))
 const keys=Object.keys(boxes)
 check(keys.length>0 && keys.length<=34 && keys.every(k=>(id(k)||k===kind)&&box(boxes[k],81)&&boxes[k].length===81))
 return {id:eid,uid,epoch,kid,from,kind,at,epk,boxes,cipher,signature}
}
export async function publish(env:Env,s:Session,b:Data,ctx:ExecutionContext) {
 const {u,d}=s
 check(d.platform!=='web'&&['owner','linked'].includes(d.role),'read_only',403)
 await limited(env.SEND_LIMIT,d.id)
 const p=packet(b.packet||{},s),now=Date.now()
 const live=b.live===true
 check(p.at<=now+30000 && p.at>=now-(live?15000:ttl(p.kind)),'event_expired',410)
 if(p.kind==='clip')check(live && d.clip,'clipboard_disabled',403)
 if(d.role==='linked')check(allowed(d,p.kind),'forbidden',403)
 check(await verify(d.sign,p.signature,packetText(p)),'bad_signature',403)
 const archive=!!p.boxes[p.kind]
 const targets=Object.keys(p.boxes).filter(k=>k!==p.kind)
 check(!(live&&archive) && (targets.length||archive) && !targets.includes(d.id))
 const packed=JSON.stringify(p)
 const fingerprint=await digest(packetText(p))
 if(!live){
   const prior=await env.DB.prepare('SELECT seq,fingerprint FROM events WHERE uid=? AND src=? AND eid=?').bind(u.id,d.id,p.id).first<{seq:number;fingerprint:string}>()
   if(prior) {
     check(prior.fingerprint===fingerprint,'event_conflict',409)
     return response({seq:prior.seq,duplicate:true})
   }
 }
 if(targets.length) {
   const rows=await env.DB.prepare('SELECT id,info,clip FROM devices WHERE uid=? AND epoch=? AND active=1 AND expires>? AND id IN (SELECT value FROM json_each(?))')
    .bind(u.id,u.epoch,now,JSON.stringify(targets)).all<Row>()
   check(rows.results.length===targets.length,'targets_changed',409)
   for(const row of rows.results) {
     const t={...JSON.parse(row.info),clip:!!row.clip}
     check(allowed(t,p.kind)&&t.role!=='web'&&(live?t.role==='guest'||p.kind==='clip':t.role!=='guest'),'targets_changed',409)
   }
 }
 if(live) {
   const count=await room(env,u.id).push('live',targets,JSON.stringify({packet:p,source:d}),u.epoch)
   return response({online:count})
 }
 // Conditional insert closes the race between directory lookup and revocation.
 const result=await env.DB.prepare(
   'INSERT INTO events(uid,epoch,src,eid,kind,archive,targets,payload,fingerprint,expires) '+
   'SELECT id,epoch,?,?,?,?,?,?,?,? FROM users WHERE id=? AND epoch=? AND version=? '+
   'AND EXISTS (SELECT 1 FROM devices WHERE id=? AND token=? AND active=1 AND expires>?) '+
   'ON CONFLICT(uid,src,eid) DO NOTHING RETURNING seq')
  .bind(d.id,p.id,p.kind,+archive,JSON.stringify(targets),packed,fingerprint,p.at+ttl(p.kind),u.id,u.epoch,u.version,d.id,s.hash,now).all<{seq:number}>()
 if(!result.results.length){
   const old=await env.DB.prepare('SELECT seq,fingerprint FROM events WHERE uid=? AND src=? AND eid=?').bind(u.id,d.id,p.id).first<{seq:number;fingerprint:string}>()
   check(old, 'targets_changed',409)
   check(old.fingerprint===fingerprint,'event_conflict',409)
   return response({seq:old.seq,duplicate:true})
 }
 ctx.waitUntil(room(env,u.id).push('sync',archive?undefined:targets,undefined,u.epoch,d.id).catch(()=>{}))
 return response({seq:result.results[0].seq})
}
export async function feed(env:Env,s:Session,url:URL) {
 const {u,d}=s
 check(d.role!=='guest','guest_live_only',403)
 const after=Number(url.searchParams.get('after')||0)
 check(Number.isSafeInteger(after)&&after>=0)
 const sms=allowed(d,'sms'),notice=allowed(d,'notice')
 const archive=d.role==='web'||d.role==='owner'
 const floor=archive?Math.max(sms?u.floor_sms:0,notice?u.floor_notice:0):0
 const result=await env.DB.prepare(
   'SELECT e.seq,e.payload,d.info FROM events e JOIN devices d ON d.id=e.src AND d.uid=e.uid '+
   'WHERE e.uid=? AND e.epoch=? AND e.seq>? AND e.expires>? '+
   'AND e.kind IN (?,?) AND ((e.archive=1 AND ?=1) OR EXISTS(SELECT 1 FROM json_each(e.targets) WHERE value=?)) '+
   'ORDER BY e.seq LIMIT 51')
 .bind(u.id,u.epoch,after,Date.now(),sms?'sms':'',notice?'notice':'',+archive,d.id)
 .all<{seq:number;payload:string;info:string}>()
 const rows=result.results.slice(0,50).map(r=>({seq:r.seq,source:JSON.parse(r.info),packet:JSON.parse(r.payload)}))
 return response({rows,more:result.results.length>50,gap:after>0&&after<floor,after:rows.at(-1)?.seq??after})
}
