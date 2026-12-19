import {auth} from './auth'
import {link} from './link'
import {devices,publish,feed} from './events'
import {type Env,type Data,Failure,check,day,session,publicUser,room,response,ticket,consume} from './shared'
export { Room } from './room'

async function body(r:Request):Promise<Data> {
 check(r.headers.get('content-type')?.split(';')[0].trim()==='application/json','json_required',415)
 check(Number(r.headers.get('content-length'))<=65536,'too_large',413)
 const reader=r.body?.getReader()
 check(reader)
 const chunks:Uint8Array[]=[]
 let size=0
 while(true){
   const {done,value}=await reader.read()
   if(done)break
   size+=value.length
   check(size<=65536,'too_large',413)
   chunks.push(value)
 }
 try{
   const obj=JSON.parse(await new Blob(chunks).text())
   check(obj && typeof obj==='object' && !Array.isArray(obj))
   return obj
 }catch{throw new Failure(400,'invalid_json')}
}
async function socket(r:Request,env:Env) {
 check(r.method==='GET'&&r.headers.get('Upgrade')?.toLowerCase()==='websocket','upgrade_required',426)
 const protocols=r.headers.get('Sec-WebSocket-Protocol')?.split(',').map(x=>x.trim())||[]
 const secret=protocols.find(p=>p.startsWith('t.'))?.slice(2)
 check(secret&&protocols.includes('msgsync-v2'),'unauthorized',401)
 const data=JSON.parse(await consume(env,secret,'ws','v2','connect'))
 const d=await env.DB.prepare('SELECT uid,epoch,expires,info FROM devices WHERE id=? AND token=? AND active=1 AND expires>?')
   .bind(data.id,data.hash,Date.now()).first<{uid:string;epoch:string;expires:number;info:string}>()
 check(d,'unauthorized',401)
 const bind={device:data.id,expires:d.expires,epoch:d.epoch,guest:JSON.parse(d.info).role==='guest'}
 const res=await room(env,d.uid).fetch('https://room/ws',{headers:{Upgrade:'websocket','X-Binding':JSON.stringify(bind)}})
 if(!res.webSocket)return res
 return new Response(null,{status:101,webSocket:res.webSocket,headers:{'Sec-WebSocket-Protocol':'msgsync-v2'}})
}
async function dispatch(r:Request,env:Env,ctx:ExecutionContext) {
 const url=new URL(r.url),path=url.pathname,method=r.method
 const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
 if(url.protocol!=='https:'&&!local) {
   check(method==='GET','https_required',400)
   url.protocol='https:'
   return Response.redirect(url.href,308)
 }
 const origin=r.headers.get('Origin')
 check(!origin||origin===url.origin,'bad_origin',403)
 check(!r.headers.get('Sec-Fetch-Site')||['none','same-origin'].includes(r.headers.get('Sec-Fetch-Site')!),'bad_origin',403)
 if(path==='/health')return response({name:'MsgSync',version:'2.0.0',ready:!!env.PEPPER})
 if(path==='/ws')return socket(r,env)
 if(!path.startsWith('/api/'))return env.ASSETS.fetch(r)
 check(path.startsWith('/api/v2/'),'not_found',404)
 const route=path.slice(8)
 const b=method==='GET'?{}:await body(r)
 if(route.startsWith('auth/')&&method==='POST')return auth(r,env,route.slice(5),b)
 if(route.startsWith('link/')&&method==='POST')return link(r,env,route.slice(5),b)
 const s=await session(r,env)
 if(route==='me'&&method==='GET')return response({user:publicUser(s.u),device:s.d,expires:s.expires})
 if(route==='devices')return devices(env,s,method,b)
 if(route==='socket'&&method==='POST')return response({ticket:await ticket(env,'ws','v2','connect',JSON.stringify({id:s.d.id,hash:s.hash}),30000)})
 if(route==='events'){
   if(method==='GET')return feed(env,s,url)
   if(method==='POST')return publish(env,s,b,ctx)
 }
 check(false,'not_found',404)
}
export async function expire(env:Env,now=Date.now()) {
 const db=env.DB
 await db.batch([
   db.prepare('DELETE FROM events WHERE seq IN (SELECT seq FROM events WHERE expires<=? ORDER BY expires LIMIT 650)').bind(now),
   db.prepare('DELETE FROM challenges WHERE id IN (SELECT id FROM challenges WHERE expires<=? LIMIT 1500)').bind(now),
   db.prepare('DELETE FROM links WHERE id IN (SELECT id FROM links WHERE expires<=? LIMIT 500)').bind(now),
   db.prepare('DELETE FROM logins WHERE rowid IN (SELECT rowid FROM logins WHERE at<=? LIMIT 1000)').bind(now-7*day),
   db.prepare('UPDATE devices SET active=0,token=NULL,clip=0 WHERE expires<=? AND token IS NOT NULL').bind(now),
   db.prepare('DELETE FROM devices WHERE expires<=? AND NOT EXISTS(SELECT 1 FROM events WHERE uid=devices.uid AND src=devices.id)').bind(now)
 ])
}
export default {
 async fetch(r:Request,env:Env,ctx:ExecutionContext) {
   try{return await dispatch(r,env,ctx)}catch(e){
     if(e instanceof Failure)return response({error:e.message},e.status)
     return response({error:'temporarily_unavailable'},503)
   }
 },
 async scheduled(_event:ScheduledController,env:Env){await expire(env)}
} satisfies ExportedHandler<Env>
