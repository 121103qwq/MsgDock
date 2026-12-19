import test from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../client/crypto.mjs'
import {emptyLedger,capture,receive,validClip,codeOf,canDeliver} from '../client/ledger.mjs'
const v=await c.identity(), p=c.profileOf(v)
const [phone,pc,guest]=await Promise.all([c.device('android'),c.device('windows'),c.device('web','guest','sms')])
for(const d of [phone,pc,guest]) d.info=await c.certify(v,d.info)
const opts={sms:true,notices:true,apps:['org.example'],targets:[]}
const sms={kind:'sms',title:'云笺',body:'订单 123456，验证码 908172'}
const e=capture(emptyLedger(),sms,opts)
test('credential and recovery separation, change password, browser is SMS only',async()=>{
  const keys=await c.passwordKeys('alice','fictional passphrase')
  const t=await c.protect('alice',keys,v)
  const r=await c.rescueKeys('alice',t.code)
  assert.notEqual(c.b64(keys.master),keys.proof)
  assert.notEqual(c.b64(r.key),r.proof)
  assert.deepEqual(await c.unlock(t.boxes,r,'rescue'),v)
  assert.deepEqual(await c.unlock(t.boxes,keys),v)
  const browser=await c.unlock(t.boxes,keys,'mailbox')
  assert.ok(!browser.notice && !browser.owner)
  const newer=await c.passwordKeys('alice','different passphrase')
  await assert.rejects(c.unlock(t.boxes,newer))
  const changed=await c.protect('alice',newer,v)
  assert.deepEqual(await c.unlock(changed.boxes,newer),v)
  await assert.rejects(c.unlock(changed.boxes,keys))
  const wire=JSON.stringify(t.boxes)
  for(const x of [t.code,v.owner.priv,v.sms.priv,keys.proof,r.proof]) assert.equal(wire.includes(x),false)
})
test('Android ↔ Windows, private targets, signed device binding, corrupt records rejected',async()=>{
  for(const [a,b] of [[phone,pc],[pc,phone]]) {
    const packet=await c.pack(p,a,e,[b.info])
    assert.equal(JSON.stringify(packet).includes('908172'),false)
    assert.equal((await c.unpack(p,b,null,packet,a.info)).body,e.body)
    await assert.rejects(c.unpack(p,guest,v,packet,a.info))
    await assert.rejects(c.unpack(p,b,null,{...packet,cipher:packet.cipher+'x'},a.info))
    await assert.rejects(c.pack(p,a,e,[{...b.info,key:guest.info.key}]))
    await assert.rejects(c.unpack({...p,uid:c.uuid()},b,v,packet,a.info))
  }
})
test('rotated owner can read prior shared messages and the old device has no new archive key',async()=>{
 const oldSms=await c.pack(p,phone,e,[],true)
 const oldNotice=await c.pack(p,phone,{...e,kind:'notice'},[],true)
 const current=await c.rotate(v)
 const profile=c.profileOf(current)
 const renewed=await c.device('windows')
 renewed.info=await c.certify(current,renewed.info)
 assert.notEqual(profile.root,p.root)
 assert.equal(JSON.stringify(current).includes(v.owner.priv),false)
 assert.equal((await c.unpack(profile,renewed,current,oldNotice,phone.info)).body,e.body)
 const keys=await c.passwordKeys('rotating','fictional new password')
 const protectedRing=await c.protect('rotating',keys,current)
 const mailbox=await c.unlock(protectedRing.boxes,keys,'mailbox')
 const web=await c.device('web','web','sms')
 assert.equal((await c.unpack(profile,web,mailbox,oldSms,phone.info)).body,e.body)
 assert.equal(JSON.stringify(mailbox).includes(v.notice.priv),false)
 await assert.rejects(c.unpack(profile,web,mailbox,oldNotice,phone.info))
 const next=await c.pack(profile,renewed,e,[],true)
 await assert.rejects(c.unpack(profile,phone,v,next,renewed.info))
 await assert.rejects(c.pack(profile,renewed,e,[phone.info]))
 const later=await c.rotate(current,Date.now()+32*86400000)
 assert.equal(later.previous.length,1)
})
test('LAN keys are pair-specific, symmetric and require a valid native device',async()=>{
 const outbound=await c.lanSecret(p,phone,pc.info)
 assert.equal(outbound,await c.lanSecret(p,pc,phone.info))
 await assert.rejects(c.lanSecret(p,pc,guest.info))
 await assert.rejects(c.lanSecret(p,phone,{...pc.info,scope:'sms'}))
})
test('own broadcast advances the cursor without duplicating the sent item or alerting',()=>{
 const l=emptyLedger()
 const e={from:'pc',id:'same',item:'same',kind:'notice',revision:1,op:'upsert',at:Date.now(),app:'demo',title:'书店',body:'可取书'}
 assert.equal(receive(l,e,7,'pc'),false)
 assert.equal(l.after,7)
 assert.equal(l.items.length,0)
 assert.deepEqual(l.pending,{})
})

test('password history unlocks broadcast only, QR session bound to receiving key',async()=>{
  const d=await c.device('web','web','sms')
  const packet=await c.pack(p,phone,e,[],true)
  assert.equal((await c.unpack(p,d,{sms:v.sms},packet,phone.info)).id,e.id)
  await assert.rejects(c.pack(p,phone,{...e,kind:'notice'},[guest.info]))
  const id=c.uuid(),g=await c.grant(v.owner.priv,guest.info,p,id)
  assert.deepEqual(await c.acceptGrant(guest,g,id),p)
  await assert.rejects(c.acceptGrant(pc,g,id))
  await assert.rejects(c.acceptGrant(guest,g,c.uuid()))
})
test('LAN / cloud reorder and replay, durable cursor, pending reminder once',()=>{
  for(const order of [[0,11,11],[11,0,11]]) {
    const s=emptyLedger()
    for(const n of order)receive(s,{...e,from:phone.info.id},n,pc.info.id)
    assert.equal(s.after,11)
    assert.equal(s.items.length,1)
    assert.equal(Object.keys(s.pending).length,1)
  }
  assert.equal(codeOf(sms.body),'908172')
  assert.equal(codeOf('订单号 123456'),'')
})
test('notification revision 1,3,2 survives restart, reuse starts new item, no echo',()=>{
  const input={kind:'notice',key:'a',app:'org.example',title:'预约'}
  let src=emptyLedger(), dst=emptyLedger()
  const one=capture(src,input,opts)
  src=structuredClone(src)
  assert.equal(capture(src,input,opts),undefined)
  const two=capture(src,{...input,body:'更新'},opts), three=capture(src,{...input,op:'remove'},opts)
  for (const event of [one,three,two])receive(dst,{...event,from:'pc'},1,'phone')
  assert.equal(dst.items.length,0)
  assert.equal(Object.values(dst.pending)[0].op,'remove')
  assert.notEqual(capture(src,input,opts).item,one.item)
  for(const key of ['mirror','smsApp','sensitive'])assert.equal(capture(src,{...input,[key]:true,body:'x'},opts),undefined)
})
test('clipboard default off, sensitive, guest, stale and mirror refused, never queued',()=>{
  const s=emptyLedger(),e={kind:'clip',body:'demo',at:Date.now()}
  assert.equal(!!validClip(e,opts),false)
  const on={...opts,clip:true}
  assert.ok(capture(s,e,on))
  for(const tag of ['sensitive','mirror']) assert.ok(!capture(s,{...e,[tag]:true},on))
  assert.ok(!validClip(e,{...on,guest:true}))
  assert.ok(!validClip(e,{...on,lanOnly:true}))
  assert.ok(!validClip(e,{...on,ultra:true}))
  assert.ok(!validClip(e,on,e.at+16000))
  assert.equal(s.outbox.length,0)
})
test('a local-only route survives a restart and a subsequent change of delivery settings',()=>{
  const s=emptyLedger()
  capture(s,{...sms,targets:['pc'],lanOnly:true},{...opts,targets:['tablet']})
  capture(s,{...sms,lanOnly:false},{...opts,lanOnly:true})
  capture(s,sms,opts)
  const [pending,local,cloud]=s.outbox
  assert.deepEqual(pending.targets,['pc'])
  for(const row of [pending,local]){
    assert.ok(!canDeliver(row,{lan:false,lanOnly:false}))
    assert.ok(!canDeliver(row,{lan:true,ultra:true}))
    assert.ok(canDeliver(row,{lan:true}))
    assert.ok(row.lanOnly)
  }
  assert.ok(!canDeliver(cloud,{lanOnly:true,lan:true}))
  assert.ok(canDeliver(cloud,{lanOnly:false}))
})
