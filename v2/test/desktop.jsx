// Included only as an embedded resource in the isolated Windows Debug test program.
import '../client/app.jsx'
import {runtime as rt} from '../client/runtime.mjs'
import {begin} from '../client/account.mjs'
import {host} from '../client/bridge.mjs'

const qa=(op,value={})=>host('qa',{op,...value})
const wait=t=>new Promise(r=>setTimeout(r,t))
let stage='startup'
async function mark(name,capture=false) {
 if(capture)await wait(400)
 await qa('mark',{name,capture})
}
async function until(name,fn,ms=20000) {
 stage=name
 const end=Date.now()+ms
 while(Date.now()<end) {
   if(await fn())return
   await wait(170)
 }
 throw Error('timeout')
}
async function test() {
 await until('boot',()=>rt.ready&&document.querySelector('.choices'))
 await mark('start',true)
 const {name,password,mode}=await qa('account')
 stage='login'
 const {session}=await begin(name,password,'',mode==='solo')
 await rt.start(session)
 await until('connect',()=>rt.status==='online')
 await mark('desktop',true)
 if(mode==='inbox'){
   const visible=()=>Array.from(document.querySelectorAll('.row'))
   const parcel=()=>visible().find(el=>el.querySelector('[aria-label="复制取件码 3-2-4567"]'))
   await rt.settings({notify:false})
   await mark('inbox-ready')
   await until('inbox-delivery',()=>visible().length===20&&parcel(),60000)
   await wait(900)
   await mark('inbox-dense',true)
   parcel().querySelector('.pickup').click()
   await until('manual-copy',async()=> (await qa('status')).clip==='3-2-4567')
   stage='open-item'
   parcel().querySelector('.message').click()
   await until('expand',()=>parcel().querySelector('.row-actions button[aria-pressed=false]'))
   parcel().querySelector('.row-actions button[aria-pressed=false]').click()
   await until('star',()=>session.ledger.items.filter(e=>e.starred).length===1&&document.querySelector('[aria-label="只看星标"]'))
   document.querySelector('[aria-label="只看星标"]').click()
   await until('star-filter',()=>visible().length===1&&parcel())
   await mark('inbox-star',true)
   rt.route('settings')
   const roomy=()=>Array.from(document.querySelectorAll('main [role=radio]')).find(el=>el.textContent==='舒展')
   await until('settings',roomy)
   roomy().click()
   await until('spacious',()=>session.settings.spacious)
   rt.route('inbox')
   await until('list',()=>document.querySelector('.inbox.spacious')&&visible().length===20)
   const saved=(await host('init')).session
   if(!saved.settings.spacious||!saved.ledger.items.find(e=>e.starred)?.body.includes('3-2-4567'))throw Error('not persisted')
   await mark('inbox-roomy',true)
   await rt.logout()
   const archived=await host('history',session.user.profile.uid+'/'+session.user.profile.epoch)
   if(archived.items.filter(e=>e.starred).length!==1)throw Error('star missing from history')
   await mark('pass')
   return
 }
 if(mode==='lan'){
   const received=new Set()
   const accept=rt.acceptLan.bind(rt)
   rt.acceptLan=async(s,data)=>{
    await accept(s,data)
    if(s.ledger.items.some(e=>e.id===data.packet.id))received.add(data.packet.id)
   }
   await rt.settings({lan:true})
   await mark('lan-ready')
   await until('private',()=>session.ledger.items.some(e=>e.body.includes('530809'))&&received.size===1,50000)
   if(session.ledger.after!==0)throw Error('private cloud cursor')
   await mark('lan-private')
   await until('dual',()=>session.ledger.items.some(e=>e.body.includes('387925'))&&session.ledger.after>0&&received.size===2,50000)
   await wait(2000)
   if(session.ledger.items.length!==2||(await qa('status')).alerts!==2)throw Error('overlap')
   await mark('lan-dual',true)
   await rt.logout()
   await mark('pass')
   return
 }
 if(mode==='signals'){
   const notices=()=>session.ledger.items.filter(e=>e.kind==='notice')
   const posted=()=>notices().find(e=>e.body==='图书馆已保留你的预约。')
   await until('notification',()=>posted(),65000)
   if(notices().length!==1)throw Error('unexpected notification')
   const item=posted().item
   await mark('notice-post')
   await until('replace',()=>notices().length===1&&notices()[0].item===item&&
     notices()[0].body==='预约取书时间改到周六。'&&notices()[0].revision===2)
   await mark('notice-update')
   await until('withdrawal',()=>notices().length===0)
   await mark('notice-remove')
   await rt.logout()
   await mark('pass')
   return
 }
 if(mode==='film'){
   await until('film-sync',()=>session.ledger.items.some(e=>e.body.includes('482619')),60000)
   const names={}
   let n=0
   for(const d of session.devices)names[d.id]=d.platform==='android'?(++n===1?'我的手机':'备用手机'):d.platform==='web'?'图书馆的浏览器':'书桌上的电脑'
   await rt.settings({names,clip:true})
   await mark('film-inbox',true)
   document.querySelector('.otp').click()
   await mark('film-copy',true)
   await wait(1350)
   document.querySelector('[aria-label="筛选"]').click()
   await wait(350)
   Array.from(document.querySelectorAll('.filters *')).find(e=>e.textContent==='验证码').click()
   await mark('film-filter',true)
   rt.route('devices')
   await mark('film-devices',true)
   rt.route('settings')
   await mark('film-settings',true)
   Array.from(document.querySelectorAll('.setting strong')).find(e=>e.textContent==='发送文字').click()
   await mark('film-clipboard',true)
   rt.route('account')
   await mark('film-account',true)
   await rt.logout()
   await mark('pass')
   return
 }
 stage='preferences'
 await rt.settings({notices:true,apps:['demo.school'],clip:true,notify:true,preview:'sender'})
 rt.route('settings')
 await mark('preferences',true)
 rt.route('inbox')
 await wait(400)
 stage='outgoing'
 if(!await qa('incoming',{key:'book',title:'青禾书店',body:'《海边的房间》已经为你留好。'}))throw Error('enqueue')
 await until('sync',async()=>session.ledger.sent.length===1&&!session.ledger.outbox.length&&(await qa('status')).queue===0)
 await mark('sent',true)
 if(mode==='cross'){
  await until('sms',()=>session.ledger.items.some(x=>x.body.includes('482619')),50000)
  await until('toast',async()=>{const s=await qa('status');return s.alerts>0&&!s.preview.includes('482619')&&s.preview.includes('复制验证码')})
  await mark('received',true)
  await until('clipboard',async()=>(await qa('status')).clip==='来自手机的一段文字',40000)
  await mark('clipboard')
  await qa('copy',{body:'来自电脑的一段文字'})
  await qa('incoming',{key:'book',title:'青禾书店',body:'预约取书时间已改到周五。'})
  await until('update',()=>session.ledger.sent[0].revision===2&&!session.ledger.outbox.length)
  await wait(3800)
  await qa('incoming',{key:'book',remove:true})
  await until('remove',()=>session.ledger.sent[0].revision===3&&!session.ledger.outbox.length)
  await mark('removed')
  await until('ultra',()=>session.ledger.items.some(x=>x.body.includes('657310')),60000)
  await mark('ultra',true)
  await qa('incoming',{key:'walk',title:'山野行',body:'省电后台暂停，回到前台补齐。'})
  await until('final',()=>session.ledger.sent.length===2&&!session.ledger.outbox.length)
 }
 stage='logout'
 await rt.logout()
 await until('cleared',async()=>!(await qa('status')).saved)
 await mark('pass')
}
test().catch(async e=>{
  const label=['unauthorized','unavailable','invalid_identity','forbidden','storage_failure','network_error'].includes(e.message)?'-'+e.message:''
  await mark('fail-'+stage+label,true).catch(()=>{})
}).finally(async()=>{await wait(250);await qa('quit')})
