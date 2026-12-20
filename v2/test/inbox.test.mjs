import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyLedger,codeOf,pickupOf,receive,filtered} from '../client/ledger.mjs'
import {runtime} from '../client/runtime.mjs'

const sms={from:'phone',kind:'sms',item:'parcel',id:'msg-1',revision:1,op:'upsert',title:'千帆',body:'取件码 3-2-4567',app:'短信',at:Date.now()}

test('parcel and meal codes are explicit, preserve separators and never enter automatic OTP copy',()=>{
 const good=[
  ['快递取件码：3-2-4567，东门自提柜。','取件码','3-2-4567'],
  ['取件码为【001923】。','取件码','001923'],
  ['凭 2-9-3046 取件，位置在北门。','取件码','2-9-3046'],
  ['您的取餐号 A108，饮品已做好。','取餐号','A108'],
  ['取餐码 09，请到前台领取。','取餐码','09'],
  ['取货码是 AB209，5 号窗口。','取货码','AB209'],
  ['凭「2－6－5078」取货。','取货码','2－6－5078'],
  ['取件码 7341，取件码 7341。','取件码','7341']
 ]
 for(const [body,label,value] of good){
  assert.deepEqual(pickupOf(body),{label,value},body)
  assert.equal(codeOf(body),'',body)
 }
 for(const body of ['快递已送到，订单号 482619','电话 15500001111','取件码 15500001111','取件码 485819012Z',
   '末尾 2234 取件','您好，快递已放在大门 3 号柜。','取餐号已过期，请拨打 123456','取货码：AABBCC',
   '取件码 1111，取件码 2222','取件码 123456、234567','取餐号 A105 或 A106','取货码【3781】和【9013】','订单 123456，取餐号 A108，取件码 1111','11-03-2026 发货','取件码 86','取件码 7864-abc']){
   assert.equal(pickupOf(body),null,body)
 }
 for(const body of ['登录验证码 184200，取件码 866900','请勿告诉他人验证码。取件码 628715','取餐号 3312，验证码请保密']){
  assert.equal(pickupOf(body),null)
  assert.equal(codeOf(body),'')
 }
 assert.equal(codeOf('订单号 123456，验证码 070284，有效期 5 分钟。'),'070284')
 assert.equal(codeOf('Your verification code is 075320.'),'075320')
 assert.equal(codeOf('932021 is your OTP.'),'932021')
})

test('local stars follow the same notification, never an incoming flag, withdrawal, other source or eviction',()=>{
 const l=emptyLedger()
 const one={...sms,kind:'notice',starred:true}
 receive(l,one,1,'reader')
 assert.equal(l.items[0].starred,false)
 l.items[0].starred=true
 receive(l,{...one,from:'another'},2,'reader')
 assert.equal(l.items[0].starred,false)
 const update={...one,id:'msg-2',revision:2,starred:false,body:'移至南门'}
 receive(l,update,3,'reader')
 assert.equal(l.items.length,2)
 assert.equal(l.items[0].starred,true)
 assert.equal(update.starred,false)
 assert.equal(l.pending['phone:parcel'].starred,false)
 assert.equal(receive(l,one,4,'reader'),false)
 receive(l,{...one,op:'remove',id:'msg-3',revision:3},5,'reader')
 assert.equal(l.items.length,1)
 receive(l,{...one,id:'msg-4',revision:4},6,'reader')
 assert.ok(!l.items.some(e=>e.starred))
 l.items[0].starred=true
 for(let i=0;i<1000;i++)receive(l,{...sms,item:'m'+i,id:'n'+i},i+7,'reader',{silent:true})
 assert.equal(l.items.length,1000)
 assert.ok(!l.items.some(e=>e.starred))
})
test('stars are scoped to an authenticated session, durable before display and separate from queued payloads',async()=>{
 const session=()=>({local:{info:{role:'owner'}},expires:Date.now()+30000,ledger:{...emptyLedger(),items:[sms],sent:[sms],outbox:[{event:sms}]}})
 const s=session()
 const rt=new runtime.constructor()
 rt.session=s
 let writes=0
 rt.save=async next=>{writes++;assert.equal(next.ledger.items[0].starred,true);throw Error('storage_failure')}
 await assert.rejects(rt.star(s,sms,true),/storage_failure/)
 assert.ok(!s.ledger.items[0].starred)
 rt.save=async()=>{writes++}
 await rt.star(s,sms,true)
 assert.equal(s.ledger.items[0].starred,true)
 assert.equal(s.ledger.outbox[0].event.starred,undefined)
 assert.equal(s.ledger.sent[0].starred,undefined)
 const guest=session()
 guest.local.info.role='guest'
 rt.session=guest
 await rt.star(guest,sms,true)
 assert.equal(guest.ledger.items[0].starred,undefined)
 await assert.rejects(rt.star(s,sms,false),/obsolete/)
 assert.equal(writes,2)
 rt.session=s
 await rt.clearHistory()
 await rt.star(s,sms,true)
 assert.deepEqual(s.ledger.items,[])
 assert.equal(writes,3)
})
test('density changes apply after a successful save and cannot carry into a new session',async()=>{
 const rt=new runtime.constructor()
 const s={local:{info:{role:'owner'}},settings:{sms:true},expires:Date.now()+60000}
 rt.session=s
 rt.save=async next=>{assert.equal(next.settings.spacious,true);throw Error('storage')}
 await assert.rejects(rt.settings({spacious:true}),/storage/)
 assert.deepEqual(s.settings,{sms:true})
 rt.save=async()=>{}
 await rt.settings({spacious:true})
 assert.deepEqual(s.settings,{sms:true,spacious:true})
 const pending=rt.settings({spacious:false})
 rt.session=null
 await assert.rejects(pending,/obsolete/)
 assert.equal(s.settings.spacious,true)
})

test('search includes the visible device alias and preserves the code and source filters',()=>{
 const a={...sms,from:'desk',body:'明天下午 2 点到店'}
 const b={...sms,body:'验证码为 008005'}
 const items=[a,b],source=e=>e.from==='desk'?'书桌上的电脑':'Android 手机 · 34FA'
 assert.deepEqual(filtered(items,' 电脑 ',false,source),[a])
 assert.deepEqual(filtered(items,'ANDroId',true,source),[b])
 assert.deepEqual(filtered(items,'34fa',false,source),[b])
 assert.deepEqual(filtered(items,'电脑',true,source),[])
 assert.deepEqual(filtered(items,'千帆',false,source),items)
})
