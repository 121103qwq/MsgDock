// Functional test against the local Worker only. No host notifications, clipboard, credentials or external accounts.
import assert from 'node:assert/strict'
import {globSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {once} from 'node:events'
import * as c from '../client/crypto.mjs'
import {capture} from '../client/ledger.mjs'

// Exercise the native side of the shared client without launching either OS shell.
globalThis.MsgSyncHost={}
const {begin,changePassword,request}=await import('../client/account.mjs')
const base='http://127.0.0.1:48783'
const realFetch=globalThis.fetch
const samples=[],paths=new Set()
globalThis.fetch=async (path,init)=>{
  assert.ok(/^\/api\/v2\//.test(path)&&init.redirect==='error')
  const endpoint=new URL(path,base)
  assert.equal(endpoint.origin,base)
  paths.add(path)
  samples.push(JSON.stringify([path,init.headers,init.body]))
  const r=await realFetch(endpoint,init)
  samples.push(await r.clone().text())
  return r
}

const name='check-'+c.uuid().slice(0,12)
const password=c.token(),replacement=c.token()
const inputs={sms:'测试短信 '+c.token(),notice:'取书提醒 '+c.token(),clip:'复制一段话 '+c.token()}
const title='示例标题 '+c.token(),app='example.'+c.uuid()
const secrets=[password,replacement,...Object.values(inputs),title,app]
const rows=[]
const verificationMaterials=[]
const protectors=async(pass,code)=>{
  const keys=await c.passwordKeys(name,pass),recovery=await c.rescueKeys(name,code)
  secrets.push(c.b64(keys.master),c.b64(keys.mailbox),c.b64(recovery.key))
  verificationMaterials.push(keys.proof,recovery.proof)
}
function snapshot(uid,expected){
  // Only read this run's account. No database writes, state copies or network fallback.
  for(const path of globSync('.wrangler/state/v3/d1/*/*.sqlite')){
    if(path.endsWith('metadata.sqlite'))continue
    const db=new DatabaseSync(path,{readOnly:true})
    try{
      if(!db.prepare('SELECT 1 FROM sqlite_schema WHERE name=?').get('users'))continue
      const user=db.prepare('SELECT * FROM users WHERE id=? AND name=?').get(uid,name)
      if(!user)continue
      const messages=db.prepare('SELECT * FROM events WHERE uid=? ORDER BY seq').all(uid)
      const devices=db.prepare('SELECT * FROM devices WHERE uid=?').all(uid)
      const logins=db.prepare('SELECT * FROM logins WHERE uid=?').all(uid)
      assert.deepEqual(messages.map(m=>m.kind),expected)
      assert.ok(messages.every(m=>m.payload&&JSON.parse(m.payload).cipher))
      assert.ok(devices.length&&logins.length)
      rows.push(JSON.stringify([user,devices,messages,logins]))
      return
    }finally{db.close()}
  }
  throw Error('Run from v2/ with the local Wrangler database and Worker on port 48783.')
}
async function message(socket,type){
  const signal=AbortSignal.timeout(12000)
  for(;;){
    const [frame]=await once(socket,'message',{signal})
    samples.push(frame.data)
    const data=JSON.parse(frame.data)
    if(data.type===type)return data
  }
}
async function checkHistory(s){
  const {rows}=await request('events?after=0',null,s.token)
  assert.deepEqual(rows.map(x=>x.packet.kind),['sms','notice'])
  for(const {packet,source} of rows){
    const e=await c.unpack(s.user.profile,s.local,s.vault,packet,source)
    assert.ok(e.body===inputs[e.kind]&&e.title===title&&e.app===app)
  }
}
const sessions=[]
async function login(pass,signUp=false){
  const {session,savedCode}=await begin(name,pass,'other',signUp)
  assert.ok(session,'Expected the local test account to pass login')
  sessions.push(session)
  const {vault,local}=session
  secrets.push(vault.owner.priv,vault.notice.priv,vault.sms.priv,local.key.priv,local.signer.priv)
  if(signUp){
    assert.equal(savedCode.length,43)
    secrets.push(savedCode)
  }
  return {session,savedCode}
}

try{
  const {session:a,savedCode}=await login(password,true)
  await protectors(password,savedCode)
  const p=a.user.profile
  snapshot(p.uid,[])
  const {session:b}=await login(password)
  Object.assign(a.settings,{sms:true,notices:true,apps:[app],clip:true})
  for(const s of [a,b]){
    await request('devices',{clip:true},s.token,'PATCH')
    s.local.info.clip=true
  }
  for(const kind of ['sms','notice']){
    const e=capture(a.ledger,{kind,app,title,body:inputs[kind],key:c.uuid()},a.settings)
    await request('events',{packet:await c.pack(p,a.local,e,[],true)},a.token)
  }
  await checkHistory(b)
  const {ticket}=await request('socket',{},b.token)
  const ws=new WebSocket('ws://127.0.0.1:48783/ws',['msgsync-v2','t.'+ticket])
  try{
    await message(ws,'ready')
    const clip=capture(a.ledger,{kind:'clip',body:inputs.clip},a.settings)
    const packet=await c.pack(p,a.local,clip,[b.local.info])
    const [{online},frame]=await Promise.all([request('events',{packet,live:true},a.token),message(ws,'live')])
    assert.equal(online,1)
    const incoming=JSON.parse(frame.payload)
    const plain=await c.unpack(p,b.local,null,incoming.packet,incoming.source)
    assert.ok(plain.body===inputs.clip)
  }finally{ws.close()}
  snapshot(p.uid,['sms','notice'])
  const next=await changePassword({name,password:replacement,rescueCode:savedCode})
  assert.ok(next.length===43&&next!==savedCode)
  secrets.push(next)
  await protectors(replacement,next)
  await assert.rejects(request('me',null,b.token),{status:401})
  sessions.length=0
  const {session:renewed}=await login(replacement)
  await checkHistory(renewed)
  snapshot(p.uid,['sms','notice'])
  await request('auth/logout',{},renewed.token)
  sessions.length=0
  for(const path of ['auth/register','auth/login','auth/recover','auth/finish','events','socket']){
    assert.ok(paths.has('/api/v2/'+path))
  }
  const network=samples.join('\n'),database=rows.join('\n')
  assert.ok(network.includes(name)&&database.includes(name)&&database.includes(a.local.info.id))
  for(const value of verificationMaterials){
    assert.ok(network.includes(value),'Missing expected verification material')
    assert.ok(!database.includes(value),'Raw verification material in selected D1 rows')
  }
  for(const marker of secrets){
    assert.ok(marker&&!network.includes(marker),'Unexpected plaintext in local API or WebSocket samples')
    assert.ok(!database.includes(marker),'Unexpected plaintext in selected D1 rows')
  }
  console.log('PASS registration, login, password recovery and rotation, old session invalidation')
  console.log('PASS SMS, notification and live clipboard decrypted at receiver, only SMS/notification in history')
  console.log('PASS local API, WS and '+rows.length+' D1 snapshots: tested plaintext markers absent, account and routing metadata visible')
}finally{
  await Promise.allSettled(sessions.map(s=>request('auth/logout',{},s.token)))
  globalThis.fetch=realFetch
  delete globalThis.MsgSyncHost
}
