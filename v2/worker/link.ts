import {approved,token,uuid} from '../client/crypto.mjs'
import {type Data,type Env,type User,owner,session,deviceInfo,check,mac,limited,id,externalIP,binary,box,response} from './shared'
import {issue} from './auth'

interface Link {id:string;info:string;expires:number;uid:string;epoch:string;approved:string;author:string;version:number}
export async function link(r:Request,env:Env,action:string,b:Data) {
 await limited(action==='poll'?env.SEND_LIMIT:env.AUTH_LIMIT,externalIP(r))
 const now=Date.now()
 if(action==='create') {
   const info=deviceInfo(b.device)
   check(['guest','linked'].includes(info.role)&&!info.cert&&!info.until)
   const scan=token(),poll=token(),challenge=uuid(),expires=now+120000
   await env.DB.prepare('INSERT INTO links(id,scan,poll,info,expires) VALUES (?,?,?,?,?)')
    .bind(challenge,await mac(env,'scan',scan),await mac(env,'poll',poll),JSON.stringify(info),expires).run()
   return response({challenge,scan,poll,expires})
 }
 check(id(b.challenge))
 if(action==='poll'){
   check(binary(b.poll,43))
   const hash=await mac(env,'poll',b.poll)
   const row=await env.DB.prepare('SELECT approved FROM links WHERE id=? AND poll=? AND expires>?').bind(b.challenge,hash,now).first<Link>()
   check(row,'invalid_link',410)
   if(!row.approved)return response({pending:true})
   const qr=await env.DB.prepare('DELETE FROM links WHERE id=? AND poll=? AND expires>? AND approved IS NOT NULL RETURNING *').bind(b.challenge,hash,now).first<Link>()
   check(qr,'invalid_link',410)
   const u=await env.DB.prepare('SELECT u.* FROM users u JOIN devices d ON d.uid=u.id AND d.epoch=u.epoch WHERE u.id=? AND u.epoch=? AND u.version=? AND d.id=? AND d.active=1 AND d.expires>?')
     .bind(qr.uid,qr.epoch,qr.version,qr.author,now).first<User>()
   check(u,'invalid_link',410)
   return issue(r,env,u,{device:JSON.parse(qr.info)},JSON.parse(qr.approved))
 }
 const s=await session(r,env)
 owner(s)
 check(binary(b.scan,43))
 const scan=await mac(env,'scan',b.scan)
 const row=await env.DB.prepare('SELECT * FROM links WHERE id=? AND scan=? AND expires>? AND approved IS NULL').bind(b.challenge,scan,now).first<Link>()
 check(row,'invalid_link',410)
 const info=deviceInfo(JSON.parse(row.info))
 if(info.role==='guest')info.until=row.expires-120000+1800000
 if(action==='inspect')return response({device:info,expires:row.expires})
 check(action==='approve'&&binary(b.cert,86)&&binary(b.grant?.epk,87)&&box(b.grant?.box,2048)&&binary(b.grant?.proof,86))
 info.cert=b.cert
 check(await approved(JSON.parse(s.u.profile),info),'bad_certificate',403)
 const {epk,box:sealed,proof}=b.grant
 const result=await env.DB.prepare('UPDATE links SET uid=?,epoch=?,approved=?,author=?,version=?,info=? WHERE id=? AND scan=? AND expires>? AND approved IS NULL')
   .bind(s.u.id,s.u.epoch,JSON.stringify({epk,box:sealed,proof}),s.d.id,s.u.version,JSON.stringify(info),b.challenge,scan,Date.now()).run()
 check(result.meta.changes,'invalid_link',410)
 return response({ok:true})
}
