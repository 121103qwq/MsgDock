import {env,SELF} from 'cloudflare:test'
import {it,expect} from 'vitest'
import type {Env,Data} from '../worker/shared'
import * as c from '../client/crypto.mjs'
import {timeLabel,near} from '../worker/risk'
import {expire} from '../worker/index'

const e=env as unknown as Env
const origin='https://msgsync.test'
let n=0
async function api(path:string,body?:Data,auth='',headers:Record<string,string>={},method=body?'POST':'GET'){
  const r=await SELF.fetch(origin+'/api/v2/'+path,{method,headers:{'Content-Type':'application/json','CF-Connecting-IP':'198.51.100.'+(++n),
    'X-MsgSync-Client':'native',...(auth?{Authorization:'Bearer '+auth}:{}),...headers},body:body?JSON.stringify(body):undefined})
  const v=await r.json<Data>()
  return {...v,status:r.status,cookie:r.headers.get('Set-Cookie')} as Data
}
async function create(){
  const name='demo-'+c.uuid().slice(0,7)
  const v=await c.identity()
  // Workerd deliberately limits server-side PBKDF2. This suite inputs already-derived client keys.
  const keys={proof:c.token(),master:c.random(32),mailbox:c.random(32)}
  const packs=await c.protect(name,keys,v)
  const phone=await c.device('android')
  const {code,...values}=packs
  const result=await api('auth/register',{name,...values,device:phone.info})
  expect(result).toMatchObject({status:200,user:{name}})
  const signed=await c.certify(v,phone.info)
  const before=await api('events',undefined,result.token)
  expect(before.status).toBe(401)
  expect((await api('auth/activate',{cert:signed.cert},result.token)).status).toBe(200)
  return {name,v,keys,packs,phone:{...phone,info:signed},token:result.token as string,p:c.profileOf(v)}
}
const web={'X-MsgSync-Client':'','Origin':origin}
function sms(){return {id:c.uuid(),kind:'sms',at:Date.now(),body:'虚构消息 758324'}}
it('protects HTTPS, host, cookie and browser scope, hides native keys',async()=>{
  const a=await create()
  const d=await c.device('web','web','sms')
  const login={name:a.name,proof:a.keys.proof,device:d.info}
  expect((await api('auth/login',login,'',{...web,Origin:'https://evil.test'})).status).toBe(403)
  const res=await api('auth/login',login,'',web)
  expect(res.status).toBe(200)
  expect(res.token).toBeUndefined()
  expect(res.cookie).toContain('HttpOnly')
  expect(res.cookie).toContain('Secure')
  expect(res.cookie).toContain('SameSite=Strict')
  expect(res.boxes.master).toBeUndefined()
  const webVault=await c.unlock(res.boxes,a.keys,'mailbox')
  const h={...web,Cookie:res.cookie.split(';')[0],'X-MsgSync-Device':d.info.id}
  expect((await api('events',undefined,'',{...h,'X-MsgSync-Device':c.uuid()})).status).toBe(401)
  expect((await api('events',{packet:{}},'',h)).status).toBe(403)
  for(const kind of ['notice','sms']){
    const packet=await c.pack(a.p,a.phone,{...sms(),kind},[],true)
    expect((await api('events',{packet},a.token)).status).toBe(200)
  }
  const result=await api('events',undefined,'',h)
  expect(result.rows.length).toBe(1)
  const [item]=result.rows
  expect((await c.unpack(a.p,d,webVault,item.packet,item.source)).body).toContain('758324')
  expect((await api('auth/logout',{},'',h)).status).toBe(200)
  expect((await api('me',undefined,'',h)).status).toBe(401)
})
it('persists only ciphertext, enforces isolation and idempotency even under races, exposes gaps',async()=>{
 const a=await create(),b=await create()
 const event=sms(),packet=await c.pack(a.p,a.phone,event,[],true)
 const pair=await Promise.all([api('events',{packet},a.token),api('events',{packet},a.token)])
 expect(pair.map(i=>i.status)).toEqual([200,200])
 expect(pair[0].seq).toBe(pair[1].seq)
 expect((await api('events',{packet},b.token)).status).toBe(403)
 expect((await api('events',{packet:{...packet,cipher:packet.cipher+'a'}},a.token)).status).toBe(403)
 const bad=await c.pack(a.p,a.phone,{...event,body:'other'},[],true)
 expect((await api('events',{packet:bad},a.token)).status).toBe(409)
 expect((await api('events',undefined,b.token)).rows).toHaveLength(0)
 const db=await e.DB.prepare('SELECT * FROM events WHERE uid=?').bind(a.p.uid).all()
 expect(db.results).toHaveLength(1)
 expect(JSON.stringify(db)).not.toContain('758324')
 expect(JSON.stringify(await e.DB.prepare('SELECT * FROM users WHERE id=?').bind(a.p.uid).first())).not.toContain(a.keys.proof)
 const next=await c.pack(a.p,a.phone,sms(),[],true)
 await api('events',{packet:next},a.token)
 await e.DB.prepare('UPDATE events SET expires=0 WHERE uid=?').bind(a.p.uid).run()
 await expire(e)
 expect((await api('events?after='+pair[0].seq,undefined,a.token)).gap).toBe(true)
})
it('QR requires both separate secrets and signed grant, guest never reads stored history',async()=>{
 const a=await create(),g=await c.device('web','guest','both')
 const l=await api('link/create',{device:g.info},'',web)
 const scan={challenge:l.challenge,scan:l.scan},poll={challenge:l.challenge,poll:l.poll}
 expect((await api('link/poll',{...poll,poll:l.scan},'',web)).status).toBe(410)
 const {device}=await api('link/inspect',scan,a.token)
 const cert=await c.certify(a.v,device)
 const grant=await c.grant(a.v.owner.priv,device,a.p,l.challenge)
 expect((await api('link/approve',{...scan,cert:cert.cert,grant},a.token)).status).toBe(200)
 const received=await api('link/poll',poll,'',web)
 expect(received.status).toBe(200)
 expect(received.boxes).toBeUndefined()
 expect(await c.acceptGrant(g,received.grant,l.challenge)).toEqual(a.p)
 const h={...web,Cookie:received.cookie.split(';')[0],'X-MsgSync-Device':g.info.id}
 expect((await api('events',undefined,'',h)).status).toBe(403)
 expect((await api('link/poll',poll,'',web)).status).toBe(410)
 const packet=await c.pack(a.p,a.phone,sms(),[cert])
 expect((await api('events',{packet},a.token)).status).toBe(409)
 expect((await api('events',{packet,live:true},a.token)).online).toBe(0)
 expect((await api('devices',{id:g.info.id},a.token,{},'DELETE')).status).toBe(200)
 expect((await api('me',undefined,'',h)).status).toBe(401)
 expect((await api('events',{packet,live:true},a.token)).status).toBe(409)
})
it('recovery is one-use, signed by owner and invalidates former sessions',async()=>{
 const a=await create()
 const name=a.name
 const bad=await api('auth/recover',{name,recovery:c.token()})
 expect(bad.status).toBe(401)
 const {ticket,boxes}=await api('auth/recover',{name,recovery:a.packs.recovery})
 const vault=await c.unlock(boxes,await c.rescueKeys(name,a.packs.code),'rescue')
 const changed=await c.protect(name,{proof:c.token(),master:c.random(32),mailbox:c.random(32)},await c.rotate(vault))
 const {code,...next}=changed
 const signature=await c.sign(vault.owner.priv,c.changeText(ticket,next))
 const req={name,ticket,...next,signature}
 expect((await api('auth/finish',req)).status).toBe(200)
 expect((await api('auth/finish',req)).status).toBe(403)
 expect((await api('me',undefined,a.token)).status).toBe(401)
 expect((await api('auth/login',{name,proof:a.keys.proof,device:a.phone.info})).status).toBe(401)
 expect((await api('auth/recover',{name,recovery:a.packs.recovery})).status).toBe(401)
})
it('same local network bypasses quiz, new network challenges, incorrect answer does not lock account',async()=>{
 const a=await create(),d=await c.device('windows')
 const b={name:a.name,device:d.info,proof:a.keys.proof}
 const remote={'CF-Connecting-IP':'203.0.113.10'}
 const q=await api('auth/login',b,'',remote)
 expect(q.step).toBe('question')
 const x=await api('auth/login',{...b,challenge:q.challenge,answer:-1},'',remote)
 expect(x.step).toBe('strong')
 expect((await api('auth/login',b,'',remote)).step).toBe('strong')
 expect((await api('auth/login',b)).status).toBe(200)
 expect(near('2001:db8::1')).toBe(near('2001:db8:0:0:abcd::2'))
 expect(timeLabel(Date.UTC(2026,11,14,0),-480)).toContain('12 月 14 日（星期一）08:00')
})
it('only the trusted account owner can change the password without a recovery key',async()=>{
 const a=await create(),b=await create()
 const name=a.name
 expect((await api('auth/code',{name})).status).toBe(404)
 expect((await api('auth/bind',{name},a.token)).status).toBe(404)
 expect((await api('auth/recover',{name,trusted:true},b.token)).status).toBe(403)
 expect((await api('auth/recover',{name,trusted:true})).status).toBe(401)
 const recover=()=>api('auth/recover',{name,trusted:true},a.token)
 const rotate=await c.protect(name,{proof:c.token(),master:c.random(32),mailbox:c.random(32)},await c.rotate(a.v))
 const {code,...next}=rotate
 const wrong=await recover()
 const invalid={name,ticket:wrong.ticket,...next,signature:await c.sign(b.v.owner.priv,c.changeText(wrong.ticket,next))}
 expect((await api('auth/finish',invalid,a.token)).status).toBe(403)
 const {ticket}=await recover()
 const req={name,ticket,...next,signature:await c.sign(a.v.owner.priv,c.changeText(ticket,next))}
 expect((await api('auth/finish',req,a.token)).status).toBe(200)
 expect((await api('me',undefined,a.token)).status).toBe(401)
 expect((await api('me',undefined,b.token)).status).toBe(200)
})
it('strict protection requires a recovery key outside recent networks, without collecting extra contacts',async()=>{
 const a=await create(),d=await c.device('windows')
 expect((await api('auth/settings',{risk:'strict',geo:false},a.token)).status).toBe(200)
 const login={name:a.name,device:d.info,proof:a.keys.proof}
 const remote={'CF-Connecting-IP':'203.0.113.49'}
 expect((await api('auth/login',login,'',remote)).step).toBe('strong')
 expect((await api('auth/login',{...login,recovery:c.token()},'',remote)).step).toBe('strong')
 expect((await api('auth/login',{...login,recovery:a.packs.recovery},'',remote)).boxes.master).toBe(a.packs.boxes.master)
 expect(await e.DB.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name='email'").first()).toBeNull()
})

it('parallel account setup, disconnected delivery and one-use socket tickets stay scoped in local workerd',async()=>{
 const clients=await Promise.all(Array.from({length:12},()=>create()))
 const sockets:WebSocket[]=[]
 try {
   const connect=async(ticket:string)=>SELF.fetch(origin+'/ws',{headers:{
     Origin:origin,Upgrade:'websocket','Sec-WebSocket-Protocol':'msgsync-v2, t.'+ticket}})
   const ids=await Promise.all(clients.map(async a=>{
     const packet=await c.pack(a.p,a.phone,sms(),[],true)
     expect((await api('events',{packet},a.token)).status).toBe(200)
     return packet.id
   }))
   for(let round=0;round<2;round++){
     await Promise.all(clients.map(async(a,i)=>{
       const {ticket}=await api('socket',{},a.token)
       const r=await connect(ticket)
       expect(r.status).toBe(101)
       const ws=r.webSocket!
       ws.accept()
       sockets.push(ws)
       expect((await connect(ticket)).status).toBe(403)
       const result=await api('events?after=0',undefined,a.token)
       expect(result.rows).toHaveLength(1)
       expect(result.rows[0].packet.id).toBe(ids[i])
       expect((await api('events?after='+result.after,undefined,a.token)).rows).toHaveLength(0)
     }))
     for(const s of sockets.splice(0))s.close(1000)
   }
 } finally {
   for(const s of sockets)if(s.readyState===1)s.close(1000)
 }
})
it('expired QR, guest and device sessions cannot be resumed',async()=>{
 const a=await create(),g=await c.device('web','guest','sms')
 const login=await api('link/create',{device:g.info},'',web)
 await e.DB.prepare('UPDATE links SET expires=0 WHERE id=?').bind(login.challenge).run()
 expect((await api('link/inspect',{challenge:login.challenge,scan:login.scan},a.token)).status).toBe(410)
 const current=await api('link/create',{device:g.info},'',web)
 const check={challenge:current.challenge,scan:current.scan}
 const {device}=await api('link/inspect',check,a.token)
 expect(device.until).toBe(current.expires-120000+1800000)
 const cert=await c.certify(a.v,device)
 const grant=await c.grant(a.v.owner.priv,device,a.p,current.challenge)
 expect((await api('link/approve',{...check,cert:cert.cert,grant},a.token)).status).toBe(200)
 const result=await api('link/poll',{challenge:current.challenge,poll:current.poll},'',web)
 const h={...web,Cookie:result.cookie.split(';')[0],'X-MsgSync-Device':g.info.id}
 expect((await api('me',undefined,'',h)).status).toBe(200)
 await e.DB.prepare('UPDATE devices SET expires=0 WHERE uid=?').bind(a.p.uid).run()
 expect((await api('socket',{},'',h)).status).toBe(401)
 expect((await api('me',undefined,a.token)).status).toBe(401)
 await expire(e)
 expect(await e.DB.prepare('SELECT 1 FROM devices WHERE uid=?').bind(a.p.uid).first()).toBeNull()
})
