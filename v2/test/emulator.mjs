// Exercises ONLY the fresh, named MsgSync test AVD. No device selection by "first connected".
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import {execFileSync,spawn} from 'node:child_process'
import {createWriteStream} from 'node:fs'
import {finished} from 'node:stream/promises'
import jsQR from 'jsqr'
import assert from 'node:assert/strict'
import {base,name,password,localDevice,api} from './local.mjs'
import {desktop} from './windows.mjs'
import {rescueKeys} from '../client/crypto.mjs'
import {data,sendInbox} from './inbox-fixture.mjs'
const inbox=process.argv.includes('--inbox')
const cross=process.argv.includes('--cross')
const story=process.argv.includes('--film')
const power=process.argv.includes('--power')
const signals=process.argv.includes('--signals')
const lan=process.argv.includes('--lan')
const dir='../build/msgsync/device', pkg='com.msgsync.client.debug'
await mkdir(dir,{recursive:true})
const exec=(...args)=>execFileSync('adb',['-s','emulator-5578',...args],{timeout:15000,maxBuffer:16777216})
const adb=(...args)=>exec(...args).toString().trim()
const shell=(...args)=>adb('shell',...args)
assert.equal(shell('getprop','ro.boot.qemu.avd_name'),'MsgSyncTest34')
assert.equal(adb('emu','avd','name').split(/\n/)[0].trim(),'MsgSyncTest34')
const wait=n=>new Promise(r=>setTimeout(r,n))
const click=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
const tab=(p,title)=>p.locator('nav').getByText(title,{exact:true}).click()
const toggle=(p,title)=>p.locator('.setting').filter({has:p.getByText(title,{exact:true})}).locator('.switch').click()
const snap=async n=>{await wait(450);await writeFile(dir+'/'+n+'.png',exec('exec-out','screencap','-p'))}
let device,port,a,web,w,win
const errors=[]
async function detach() {
 if(device)await device.close().catch(()=>{})
 if(port){
   try{adb('forward','--remove','tcp:'+port)}
   catch(err){if(!/offline|not found/.test(err.message))throw err}
 }
 port=null;device=null
}
async function attach() {
 await detach()
 shell('am','start','-W','-n',pkg+'/com.msgsync.client.Home')
 await wait(1200)
 const pid=shell('pidof',pkg)
 assert.match(pid,/^\d+$/)
 port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid)
 const url='http://127.0.0.1:'+port
 const meta=await(await fetch(url+'/json/version')).json()
 assert.equal(meta['Android-Package'],pkg)
 device=await chromium.connectOverCDP(url,{timeout:12000,noDefaults:true})
 a=device.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith(base+'/'))
 assert.ok(a)
 a.setDefaultTimeout(8500)
 a.on('pageerror',e=>{errors.push(e.name);console.log('page error',e.name,e.message.slice(0,100))})
 await a.locator('.navigation,.auth').first().waitFor()
}
function backgroundService() {
 const report=shell('dumpsys','activity','services',pkg)
 return report.includes('KeepAlive')&&report.includes('isForeground=true')
}
async function logout() {
 if(await a.locator('dialog[open] button[aria-label="关闭"]').count())await click(a,'关闭')
 if(!(await a.locator('nav').count()))return
 await tab(a,'账号')
 await click(a,'退出登录')
 await click(a,'退出')
 await a.locator('.auth').waitFor()
}
async function webLogin(){
 web=await chromium.launch({channel:'msedge',headless:true})
 w=await web.newPage({locale:'zh-CN'})
 w.setDefaultTimeout(15000)
 await w.goto(base+'/login')
 await w.getByText('我的设备',{exact:false}).first().click()
 await w.getByLabel('用户名').fill(name)
 await w.getByLabel('密码',{exact:true}).fill(password)
 await click(w,'登录')
 await w.getByText('同步正常',{exact:false}).first().waitFor()
}
async function message(otp) {
 adb('emu','sms','send','15500001111','Verification code '+otp+' for your demo.')
 await w.getByRole('button',{name:'复制验证码 '+otp,exact:true}).waitFor({timeout:26000})
 assert.equal(await w.getByRole('button',{name:'复制验证码 '+otp,exact:true}).count(),1)
}
function record(name,seconds) {
 const dest=createWriteStream(dir+'/'+name+'.h264')
 const child=spawn('adb',['-s','emulator-5578','exec-out','screenrecord','--output-format=h264','--bit-rate','12000000','--time-limit',String(seconds),'-'],{windowsHide:true})
 child.stdout.pipe(dest)
 return finished(dest)
}
async function phoneStory(phone){
 await tab(a,'设置')
 await toggle(a,'系统提醒')
 await tab(a,'消息')
 for(const [title,body,m] of [
   ['南风剧场','周六的演出将在晚上七点半开场。',32],
   ['图书馆','你预约的《银河漫游指南》可以取了。',18],
   ['校历','下午四点半，在东门集合。',12],
   ['读书会','明天的读书会改到二楼，别跑空啦。',5],
 ]){
   await phone.send(title,body,m,'notice',[],{appLabel:title})
 }
 await a.getByText('明天的读书会改到二楼，别跑空啦。',{exact:true}).waitFor()
 await wait(5800)
 await snap('film-inbox')
 const guest=await web.newPage({viewport:{width:1440,height:900},locale:'zh-CN'})
 guest.setDefaultTimeout(13000)
 await guest.goto(base+'/login')
 await guest.getByText('临时使用',{exact:false}).first().click()
 const pic=guest.locator('img.qr')
 await pic.waitFor()
 const raw=await pic.evaluate(async img=>{
   await img.decode()
   const c=document.createElement('canvas')
   c.width=img.naturalWidth;c.height=img.naturalHeight
   const ctx=c.getContext('2d');ctx.drawImage(img,0,0)
   return {data:Array.from(ctx.getImageData(0,0,c.width,c.height).data),w:c.width,h:c.height}
 })
 const code=jsQR(Uint8ClampedArray.from(raw.data),raw.w,raw.h)?.data
 assert.ok(code?.startsWith('msgsync:2:'))
 await guest.screenshot({path:dir+'/film-qr.png'})
 await click(a,'扫码授权')
 await a.locator('dialog summary').click()
 await a.getByLabel('二维码内容').fill(code)
 await click(a,'核对设备')
 await a.getByText('允许此设备登录？',{exact:true}).waitFor()
 await snap('film-scan')
 await click(a,'允许登录')
 await guest.locator('.inbox').waitFor()
 await wait(3400)
 assert.equal(await guest.locator('.row').count(),0)
 await snap('film-devices')
 adb('emu','sms','send','106555','【云笺】登录验证码为 735180，5 分钟内有效。')
 await w.getByText(/735180/).first().waitFor({timeout:20000})
 await guest.getByText(/735180/).first().waitFor()
 assert.equal(await guest.locator('.row').count(),1)
 await guest.screenshot({path:dir+'/film-guest.png'})
 await click(guest,'结束临时使用')
 await guest.locator('.choices').waitFor()
 await guest.close()
 console.log('PASS real Android approval of locally decoded QR, temporary Edge receives new SMS only and exits')
 await tab(a,'消息')
 await a.getByText('发出消息',{exact:true}).click()
 await a.getByText(/735180/).first().waitFor()
 await snap('film-sent')
 await tab(a,'设置')
 await toggle(a,'双向剪贴板')
 await a.getByText('发送文字',{exact:true}).click()
 await a.locator('textarea').fill('明天下午四点半，在图书馆门口集合。')
 await snap('film-share')
 await click(a,'关闭')
 await wait(450)
 await a.evaluate(()=>scrollTo(0,0))
 await snap('film-power')
 const movie=record('film-saving',9)
 await wait(1800)
 await toggle(a,'超级省电')
 await snap('film-ask')
 await wait(2200)
 await click(a,'开启超级省电')
 await wait(1500)
 await snap('film-on')
 await movie
 assert.ok(!backgroundService())
 await detach()
 shell('input','keyevent','KEYCODE_SLEEP')
 try {
   await wait(5500)
   assert.match(shell('dumpsys','power'),/mWakefulness=Asleep|mWakefulness=Dozing/)
   await message('792634')
   await wait(5000)
   assert.ok(!backgroundService())
   console.log('PASS AVD screen off, ultra background SMS and no foreground service')
 } finally {
   shell('input','keyevent','KEYCODE_WAKEUP')
   shell('wm','dismiss-keyguard')
 }
 await attach()
 await a.context().setOffline(true)
 try {
   await wait(1400)
   adb('emu','sms','send','106555','【云笺】网络恢复测试，验证码 280935。')
   await a.getByText(/消息等待发送/).first().waitFor({timeout:9000})
   assert.equal(await w.getByText(/280935/).count(),0)
 } finally {await a.context().setOffline(false)}
 await w.getByText(/280935/).first().waitFor({timeout:20000})
 assert.equal(await w.getByRole('button',{name:'复制验证码 280935',exact:true}).count(),1)
 console.log('PASS Android WebView offline queue and one delivery on network recovery')
 await logout()
 await click(w,'退出')
 console.log('PASS capture Android live interactions')
}
// Observe idle work on this AVD only. CPU ticks and socket state are not battery percentages.
async function powerStudy() {
 const peer=await localDevice('windows')
 const report=[]
 const online=async()=>!!(await api('devices',null,peer.token)).devices.find(d=>d.platform==='android')?.online
 function measure(){
   const pid=shell('pidof',pkg)
   if(!pid)return {pid:null,service:backgroundService(),ticks:null,pssKiB:0}
   assert.match(pid,/^\d+$/)
   const stat=shell('cat','/proc/'+pid+'/stat').split(' ')
   const pss=shell('dumpsys','meminfo',pkg).match(/TOTAL PSS:\s+(\d+)/)
   return {pid,service:backgroundService(),ticks:Number(stat[13])+Number(stat[14]),pssKiB:pss?Number(pss[1]):null}
 }
 for(const ultra of [false,true]){
   if(ultra){
     await tab(a,'设置')
     await toggle(a,'超级省电')
     await click(a,'开启超级省电')
     await wait(950)
   }
   await detach()
   shell('input','keyevent','KEYCODE_SLEEP')
   try{
     await wait(8000)
     assert.match(shell('dumpsys','power'),/mWakefulness=Asleep|mWakefulness=Dozing/)
     const before={...measure(),online:await online()}
     const start=Date.now()
     await wait(90000)
     const elapsedMs=Date.now()-start
     const after={...measure(),online:await online()}
     assert.match(shell('dumpsys','power'),/mWakefulness=Asleep|mWakefulness=Dozing/)
     const delta=before.pid&&before.pid===after.pid?after.ticks-before.ticks:null
     const item={ultra,elapsedMs,before,after,mainProcessCpuTicks:delta}
     console.log('Screen-off AVD',JSON.stringify(item))
     report.push(item)
     for(const sample of [before,after]){
       assert.equal(sample.service,!ultra)
       assert.equal(sample.online,!ultra)
     }
     await message(ultra?'712531':'803196')
     console.log('PASS screen-off forwarding',ultra?'saving':'regular')
     await wait(5500)
   } finally {
     shell('input','keyevent','KEYCODE_WAKEUP')
     shell('wm','dismiss-keyguard')
   }
   await attach()
 }
 await writeFile(dir+'/power.json',JSON.stringify(report,null,2))
 await logout()
 await click(w,'退出')
 console.log('PASS simulated idle comparison, no physical battery measurement')
}
async function localDelivery() {
 assert.equal(shell('getprop','ro.product.name'),'sdk_gphone64_x86_64')
 win=await desktop('lan')
 await win.until('lan-ready')
 await toggle(a,'加密局域网直连')
 await toggle(a,'只通过局域网发送')
 await a.locator('.setting strong').filter({hasText:'双向剪贴板'}).waitFor({state:'detached'})
 await wait(1200)
 adb('emu','sms','send','15500001111','Verification code 530809 in private mode.')
 await win.until('lan-private',42000)
 await a.getByText('没有待发送的消息',{exact:true}).waitFor()
 assert.equal(await w.locator('.row').count(),0)
 console.log('PASS AVD host-alias UDP discovery, TCP, Windows receipt after save, no cloud item')
 await toggle(a,'只通过局域网发送')
 await click(a,'恢复云端发送')
 await a.locator('.setting strong').filter({hasText:'双向剪贴板'}).waitFor()
 await message('387925')
 await win.until('lan-dual',42000)
 await win.until('pass')
 assert.equal(await w.locator('.row').count(),1)
 assert.equal(await w.getByText(/530809/).count(),0)
 await logout()
 await click(w,'退出')
 console.log('PASS LAN and cloud, same event received once and one private-only event absent from Web')
}
async function notificationStudy() {
 const testApp=pkg+'.test'
 const listener=pkg+'/com.msgsync.client.Listener'
 const alreadyGranted=shell('settings','get','secure','enabled_notification_listeners').includes(listener)
 const permission='android.permission.POST_NOTIFICATIONS'
 const couldNotify=shell('dumpsys','package',testApp).includes(permission+': granted=true')
 const post=task=>shell('am','start','-W','-n',testApp+'/com.msgsync.client.Fixture','--es','fixture',task)
 try {
   if(!couldNotify)shell('pm','grant',testApp,permission)
   if(!alreadyGranted)shell('cmd','notification','allow_listener',listener)
   await detach()
   shell('input','keyevent','3')
   await wait(1000)
   await attach()
   await tab(a,'设置')
   await toggle(a,'应用通知')
   const source=a.getByRole('checkbox').filter({hasText:testApp})
   await source.waitFor()
   win=await desktop('signals')
   await win.until('desktop')
   post('post')
   await wait(1200)
   post('remove')
   await source.click()
   await wait(850)
   assert.equal(await source.getAttribute('aria-checked'),'true')
   post('private')
   await wait(1000)
   post('remove')
   await wait(900)
   post('post')
   await win.until('notice-post')
   post('update')
   await win.until('notice-update')
   post('remove')
   await win.until('notice-remove')
   await win.until('pass')
   assert.equal(await w.locator('.row').count(),0)
   await logout()
   await click(w,'退出')
   console.log('PASS AVD NotificationListenerService → Windows, allowlist, secret exclusion, revision, removal, no Web notice')
 } finally {
   post('remove')
   if(!alreadyGranted)shell('cmd','notification','disallow_listener',listener)
   if(!couldNotify)shell('pm','revoke',testApp,permission)
 }
}
async function navBounds(label){
 const info=await a.locator('.navigation').evaluate(el=>{
   const b=el.getBoundingClientRect(),visual=window.visualViewport
   const toPair=r=>[r.x,r.y,r.width,r.height].map(Math.round)
   return {page:[innerWidth,innerHeight,scrollX,scrollY,document.documentElement.scrollWidth],
    visual:[visual.width,visual.height,visual.offsetTop,visual.scale],rail:toPair(b),
    bar:toPair(document.querySelector('.bar').getBoundingClientRect()),
    bottom:getComputedStyle(el).bottom,root:toPair(document.body.getBoundingClientRect()),ratio:devicePixelRatio,
    transform:getComputedStyle(el).transform,shift:getComputedStyle(el).translate,
    raised:getComputedStyle(el.querySelector('.rest-lens')).opacity}
 })
 const [width,height]=info.visual,[x,y,w,h]=info.rail
 console.log('AVD layout',label,info.rail,'viewport',Math.round(width),Math.round(height))
 assert.ok(Math.abs(info.page[0]-width)<1&&Math.abs(info.page[1]-height)<1,JSON.stringify(info))
 assert.ok(Math.abs(width-w-2*x)<2&&height-y-h>=12&&height-y-h<=16,JSON.stringify(info))
 assert.equal(info.raised,'1')
 return info
}
async function inboxStudy(recovery){
 const count=(p,n)=>p.waitForFunction(n=>document.querySelectorAll('article.row').length===n,n,{timeout:26000})
 const check=(p,selector)=>p.locator(selector).first().waitFor()
 const reminder=a.locator('.setting').filter({has:a.getByText('系统提醒',{exact:true})}).locator('[aria-checked]')
 if(await reminder.getAttribute('aria-checked')==='true')await toggle(a,'系统提醒')
 await tab(a,'消息')
 win=await desktop('inbox')
 await win.until('inbox-ready')
 // New devices on this test account may require the extra proof from signup.
 const first=await localDevice('android',false,{name,password,recovery})
 const other=await localDevice('windows',false,{name,password,recovery})
 await sendInbox(first,other)
 await count(w,data.length)
 await count(a,data.length)
 await wait(1300)
 await snap('inbox-dense')
 await navBounds('dense')
 assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 const parcel=a.locator('.row').filter({hasText:'千帆快递'})
 await parcel.locator('.message').click()
 await click(a,'加星')
 await click(a,'只看星标')
 await count(a,1)
 await check(a,'.row .pickup')
 await snap('inbox-star')
 await tab(a,'设置')
 await a.getByRole('radio',{name:'舒展',exact:true}).click()
 await check(a,'[aria-checked=true]:has-text("舒展")')
 await tab(a,'消息')
 await check(a,'.inbox.spacious')
 await wait(1000)
 await snap('inbox-roomy')
 await navBounds('spacious')
 await win.until('pass',55000)
 assert.equal(await w.getByRole('button',{name:'只看星标'}).count(),0)
 console.log('PASS 20 encrypted messages on Android, isolated Windows and Web, isolated Windows copy, separate local stars')
 await detach()
 shell('am','force-stop',pkg)
 await attach()
 await check(a,'.inbox.spacious')
 await click(a,'只看星标')
 await count(a,1)
 await check(a,'.row .pickup')
 await a.locator('.row .message').click()
 await click(a,'取消星标')
 await count(a,0)
 await click(a,'清除筛选')
 await count(a,data.length)
 await logout()
 await click(w,'退出')
 assert.deepEqual(errors,[])
 console.log('PASS Android Keystore restore of density and star after force-stop, unstar and clear filter')
}
async function scenario(){
 await attach()
 await logout()
 await snap('login')
 await click(a,'创建账号')
 await a.getByLabel('用户名').fill(name)
 await a.getByLabel('密码',{exact:true}).fill(password)
 await click(a,'创建账号')
 await a.locator('dialog input').check({timeout:18000})
 const recovery=inbox?(await rescueKeys(name,await a.locator('dialog .secret code').textContent())).proof:null
 await click(a,'继续')
 await a.getByText('同步正常',{exact:false}).first().waitFor()
 await snap('empty')
 if(inbox)await navBounds('empty')
 await tab(a,'设置')
 await wait(900)
 await snap('settings')
 if(inbox)await navBounds('settings')
 await toggle(a,'短信')
 await wait(750)
 console.log('Settings controls',await a.locator('.switch').evaluateAll(n=>n.map(x=>x.querySelector('[aria-checked]')?.getAttribute('aria-checked'))))
 assert.ok(backgroundService(),'regular service did not start')
 await webLogin()
 if(inbox)return inboxStudy(recovery)
 if(lan)return localDelivery()
 if(signals)return notificationStudy()
 if(power)return powerStudy()
 if(story)return phoneStory(await localDevice('windows'))
 let peer
 if(cross) {
  await toggle(a,'双向剪贴板')
  await wait(500)
  win=await desktop()
  await win.until('sent')
 }else {
  peer=await localDevice('windows')
  await peer.send('青禾书店','《海边的房间》已经为你留好。',0,'notice')
 }
 await tab(a,'消息')
 await a.getByText('《海边的房间》已经为你留好。',{exact:true}).waitFor()
 await snap('incoming')
 console.log('PASS Android packaged UI, signup, notification from',cross?'Windows Debug':'protocol client')
 await message('482619')
 console.log('PASS SMS broadcast to web once')
 await a.getByText('发出消息',{exact:true}).click()
 await a.locator('.otp').first().waitFor()
 await snap('outgoing')
 await tab(a,'设置')
 if(cross){
   await win.until('received')
   await a.getByText('发送文字',{exact:true}).click()
   await a.locator('textarea').fill('来自手机的一段文字')
   await click(a,'发送一次')
   await a.locator('dialog[open]').waitFor({state:'detached'})
   await win.until('clipboard')
   await tab(a,'消息')
   await a.getByText('预约取书时间已改到周五。',{exact:true}).waitFor()
   assert.equal(await a.getByText('预约取书时间已改到周五。',{exact:true}).count(),1)
   assert.equal(await a.getByText('《海边的房间》已经为你留好。',{exact:true}).count(),0)
   await win.until('removed')
   await a.getByText('预约取书时间已改到周五。',{exact:true}).waitFor({state:'detached'})
   await tab(a,'设置')
   console.log('PASS native device message revision and withdrawal, Windows isolated clipboard')
   await a.getByText('发送文字',{exact:true}).click()
   await a.locator('textarea').click()
   await wait(400)
   shell('input','keyevent','279')
   await wait(800)
   assert.ok(await a.locator('textarea').inputValue()==='来自电脑的一段文字','Android paste mismatch')
   await click(a,'关闭')
   console.log('PASS Windows test copy → Android system clipboard → foreground paste')
   await toggle(a,'加密局域网直连')
   await toggle(a,'只通过局域网发送')
   await a.locator('.setting strong').filter({hasText:'双向剪贴板'}).waitFor({state:'detached'})
   await toggle(a,'超级省电')
   await a.getByText('请先关闭「只通过局域网发送」',{exact:true}).waitFor()
   assert.equal(await a.locator('dialog[open]').count(),0)
   await toggle(a,'只通过局域网发送')
   await click(a,'取消')
   await a.locator('dialog[open]').waitFor({state:'detached'})
   const selected=title=>a.locator('.setting').filter({has:a.getByText(title,{exact:true})}).locator('[aria-checked]').getAttribute('aria-checked')
   assert.equal(await selected('只通过局域网发送'),'true')
   assert.equal(await selected('超级省电'),'false')
   assert.equal(await a.locator('.setting strong').filter({hasText:'双向剪贴板'}).count(),0)
   await toggle(a,'只通过局域网发送')
   await click(a,'恢复云端发送')
   await a.locator('.setting strong').filter({hasText:'双向剪贴板'}).waitFor()
   assert.equal(await a.getByText('发送文字',{exact:true}).count(),0)
   await toggle(a,'加密局域网直连')
   console.log('PASS LAN-only blocks clipboard and requires confirmation before resuming cloud')
 }
 await toggle(a,'超级省电')
 await click(a,'开启超级省电')
 await wait(600)
 await snap('ultra')
 assert.ok(!backgroundService(),'foreground service still running')
 await detach()
 shell('input','keyevent','3')
 await wait(4400)
 await message('657310')
 console.log('PASS ultra background SMS to web with no ongoing foreground service')
 await wait(3800)
 assert.ok(!backgroundService())
 if(cross)await win.until('pass')
 else await peer.send('山野行','省电后台暂停，回到前台补齐。',0,'notice')
 await attach()
 await a.getByText('省电后台暂停，回到前台补齐。',{exact:true}).waitFor()
 assert.equal(await a.getByText('省电后台暂停，回到前台补齐。',{exact:true}).count(),1)
 await snap('restored')
 console.log('PASS resume, Android Keystore restore, backfill')
 await logout()
 await click(w,'退出')
 assert.deepEqual(errors,[])
 console.log('PASS mobile QA')
}
try {await scenario()} catch(err){
 if(a&&!a.isClosed()) {
  console.log('App',await a.locator('h1,.danger,.status,.snack').allTextContents().catch(()=>[]))
  if(!(await a.locator('dialog').count().catch(()=>1)))await snap('failed')
 }
 if(w)console.log('Web',await w.locator('h1,.danger,.status,.snack').allTextContents().catch(()=>[]))
 console.log(err.name,err.message.replaceAll(password,'[test credential]').slice(0,440),err.stack?.split('\n').filter(x=>x.includes('emulator.mjs')).at(-1))
 process.exitCode=1
} finally {await detach();await web?.close();await win?.finish()}
