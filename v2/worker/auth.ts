import {approved,token,verify,changeText} from '../client/crypto.mjs'
import {check,mac,equal,session,binary,deviceInfo,keyBoxes,userName,owner,response,day,publicUser,room,
        consume,ticket,limited,externalIP,type Data,type User,type Env,type Device,type Session} from './shared'
import {verifyRisk,visit} from './risk'

export const byName=(env:Env,name:string)=>env.DB.prepare('SELECT * FROM users WHERE name=?').bind(userName(name)).first<User>()
const sets=(u:User)=>({profile:JSON.parse(u.profile),master:u.master,rescue:u.rescue,mailbox:u.mailbox})
function credentials(b:Data) {
 check(binary(b.proof,43)&&binary(b.recovery,43)&&b.proof!==b.recovery,'invalid_proof')
 return keyBoxes(b.boxes)
}
export async function issue(r:Request,env:Env,u:User,b:Data,grant?:Data) {
 const d=deviceInfo(b.device)
 const native=r.headers.get('X-MsgSync-Client')==='native'
 check(native===(d.platform!=='web'),'bad_client')
 const qr=!!grant
 if(qr)check((d.role==='guest'||d.role==='linked')&&await approved(JSON.parse(u.profile),d),'invalid_grant')
 else check(d.role===(native?'owner':'web')&&!d.cert&&!d.until)
 const now=Date.now()
 const expires=d.role==='guest'?d.until!:now+(native?90:1)*day
 check(expires>now && expires<=now+90*day)
 const raw=token()
 const active=qr||!native
 const count=await env.DB.prepare('SELECT count(*) AS n FROM devices WHERE uid=? AND epoch=? AND active=1 AND expires>?').bind(u.id,u.epoch,now).first<number>('n')
 check((count||0)<32,'device_limit',409)
 const inserted=await env.DB.prepare(
   'INSERT INTO devices(id,uid,epoch,info,token,active,expires,created) SELECT ?,id,epoch,?,?,?,?,? FROM users WHERE id=? AND epoch=? AND proof=? AND version=? ON CONFLICT(id) DO NOTHING')
  .bind(d.id,JSON.stringify(d),await mac(env,'session',raw),active?1:0,expires,now,u.id,u.epoch,u.proof,u.version).run()
 check(inserted.meta.changes,'session_changed',409)
 if(d.role!=='guest')await (await visit(r,env,u,b)).run()
 const boxes=qr?undefined:{profile:JSON.parse(u.profile),...(native?{master:u.master}:{mailbox:u.mailbox})}
 if(qr)await room(env,u.id).push('devices')
 return response({user:publicUser(u),device:d,expires,boxes,grant,...(native?{token:raw}:{})},200,native?undefined:{id:d.id,value:raw})
}

export async function auth(r:Request,env:Env,path:string,b:Data) {
 const ip=externalIP(r)
 if(path==='logout') {
   const s=await session(r,env,true)
   await revoke(env,s,s.d.id)
   return response({ok:true},200,s.d.platform==='web'?{id:s.d.id,value:''}:undefined)
 }
 if(path==='activate') {
   const s=await session(r,env,true)
   check(!s.active && s.d.role==='owner' && binary(b.cert,86))
   const d={...s.d,cert:b.cert}
   check(await approved(JSON.parse(s.u.profile),d),'bad_certificate',403)
   const a=await env.DB.prepare('UPDATE devices SET active=1,info=? WHERE id=? AND token=? AND active=0 AND expires>?')
     .bind(JSON.stringify(d),s.d.id,s.hash,Date.now()).run()
   check(a.meta.changes,'session_changed',409)
   await room(env,s.u.id).push('devices')
   return response({ok:true})
 }
 if(path==='settings'||path==='clear-logins') {
   const s=await session(r,env)
   owner(s)
   if(path==='clear-logins')await env.DB.prepare('DELETE FROM logins WHERE uid=?').bind(s.u.id).run()
   if(path==='settings'){
     check(['easy','balanced','strict'].includes(b.risk)&&typeof b.geo==='boolean')
     await env.DB.batch([
       env.DB.prepare('UPDATE users SET risk=?,geo=? WHERE id=? AND epoch=?').bind(b.risk,+b.geo,s.u.id,s.u.epoch),
       env.DB.prepare('UPDATE logins SET region=NULL WHERE uid=? AND ?=0 AND region IS NOT NULL').bind(s.u.id,+b.geo)])
   }
   return response({ok:true})
 }
 await limited(env.AUTH_LIMIT,ip)
 if(path==='register') {
   const name=userName(b.name),boxes=credentials(b),p=boxes.profile
   const d=deviceInfo(b.device)
   check((d.platform==='web'?d.role==='web':d.role==='owner') && !d.until && !d.cert)
   check((r.headers.get('X-MsgSync-Client')==='native')===(d.platform!=='web'),'bad_client')
   const created=await env.DB.prepare('INSERT OR IGNORE INTO users(id,name,proof,recovery,epoch,profile,master,mailbox,rescue,created) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(p.uid,name,await mac(env,'login/'+name,b.proof),await mac(env,'rescue/'+p.uid,b.recovery),
      p.epoch,JSON.stringify(p),boxes.master,boxes.mailbox,boxes.rescue,Date.now()).run()
   check(created.meta.changes,'registration_conflict',409)
   const u=(await byName(env,name))!
   return issue(r,env,u,b)
 }
 if(path==='login') {
   const name=userName(b.name)
   check(binary(b.proof,43))
   const u=await byName(env,name)
   const proof=await mac(env,'login/'+name,b.proof)
   check(u&&equal(u.proof,proof),'invalid_credentials',401)
   const d=deviceInfo(b.device)
   check(d.role==='web'||d.role==='owner')
   const extra=await verifyRisk(r,env,u,b)
   if(extra)return response(extra)
   return issue(r,env,u,b)
 }
 if(path==='recover') {
   const u=await byName(env,userName(b.name))
   check(u,'invalid_credentials',401)
   if(b.trusted){
     const s=await session(r,env)
     owner(s)
     check(s.u.id===u.id&&s.u.epoch===u.epoch,'unauthorized',403)
   }else check(binary(b.recovery,43)&&equal(await mac(env,'rescue/'+u.id,b.recovery),u.recovery),'invalid_credentials',401)
   return response({ticket:await ticket(env,'reset-finish',u.id+'/'+u.epoch+'/'+u.version,u.name),boxes:sets(u)})
 }
 if(path==='finish') {
   const u=await byName(env,userName(b.name))
   check(u,'invalid_credentials',401)
   const boxes=credentials(b),p=boxes.profile
   check(p.uid===u.id)
   await consume(env,b.ticket,'reset-finish',u.id+'/'+u.epoch+'/'+u.version,u.name)
   const old=JSON.parse(u.profile)
   check(p.epoch===u.epoch && p.root!==old.root && p.sms!==old.sms && p.notice!==old.notice &&
     await verify(old.root,b.signature,changeText(b.ticket,{...b,boxes})),'unlock_required',403)
   const update=env.DB.prepare('UPDATE users SET proof=?,recovery=?,epoch=?,profile=?,master=?,mailbox=?,rescue=?,version=version+1 WHERE id=? AND epoch=? AND version=?')
    .bind(await mac(env,'login/'+u.name,b.proof),await mac(env,'rescue/'+u.id,b.recovery),p.epoch,JSON.stringify(p),boxes.master,boxes.mailbox,boxes.rescue,u.id,u.epoch,u.version)
   const ops=[update,env.DB.prepare('UPDATE devices SET active=0,token=NULL,clip=0,expires=0 WHERE uid=? AND epoch=? AND changes()>0').bind(u.id,u.epoch)]
   const result=await env.DB.batch(ops)
   check(result[result.length-2].meta.changes,'session_changed',409)
   await room(env,u.id).disconnect('')
   return response({ok:true})
 }
 check(false,'not_found',404)
}
export async function revoke(env:Env,s:Session,target:string) {
 if(s.d.id!==target)owner(s)
 const [changed]=await env.DB.batch([
   env.DB.prepare('UPDATE devices SET active=0,token=NULL,clip=0,expires=0 WHERE uid=? AND id=? AND epoch=? AND token IS NOT NULL')
     .bind(s.u.id,target,s.u.epoch),
   env.DB.prepare('UPDATE users SET version=version+1 WHERE id=? AND changes()>0').bind(s.u.id)])
 check(changed.meta.changes,'not_found',404)
 await room(env,s.u.id).disconnect(target)
}
