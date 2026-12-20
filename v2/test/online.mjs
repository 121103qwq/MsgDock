// Opt-in test. It only creates a random account and exercises its own records.
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import {randomBytes} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {localDevice,call,name} from './local.mjs'
import assert from 'node:assert/strict'

if(!process.argv.includes('--online'))throw Error('Explicit --online is required')
const avd=process.argv.includes('--release-avd')
const base='https://msgsync.top'
const api=(...args)=>call(base,...args)
const password=randomBytes(28).toString('hex')
const dir='../build/msgsync/online'
await mkdir(dir,{recursive:true})
const wait=t=>new Promise(r=>setTimeout(r,t))
const adb=(...args)=>execFileSync('adb',['-s','emulator-5578',...args],{windowsHide:true,timeout:18000,maxBuffer:16777216,stdio:['ignore','pipe','pipe']})
const shell=(...args)=>adb('shell',...args).toString().trim()
const shot=n=>writeFile(dir+'/release-'+n+'.png',adb('exec-out','screencap','-p'))
function requireAvd(){
 assert.equal(adb('emu','avd','name').toString().trim().split('\n')[0].trim(),'MsgSyncTest34')
 assert.equal(shell('getprop','ro.boot.qemu.avd_name'),'MsgSyncTest34')
 assert.ok(/mCurrentFocus=.*com\.msgsync\.client\/com\.msgsync\.client\.Home/.test(shell('dumpsys','window')))
 assert.equal(shell('wm','size'),'Physical size: 1080x2340')
 assert.equal(shell('wm','density'),'Physical density: 440')
 assert.match(shell('dumpsys','package','com.msgsync.client'),/versionName=2\.0\.1\b/)
}
if(avd)requireAvd()
let stage='start',browser,a
try {
 const health=await fetch(base+'/health')
 assert.equal(health.status,200)
 assert.equal((await health.json()).ready,true)
 assert.equal((await fetch(base+'/api/v2/devices')).status,401)
 stage='register'
 a=await localDevice('windows',true,{name,password},api)
 console.log('QA record',name,a.p.uid)
 await api('auth/settings',{risk:'easy',geo:false},a.token)
 stage='browser-login'
 browser=await chromium.launch({channel:'msedge',headless:true})
 const p=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:900}})
 p.setDefaultTimeout(21000)
 p.on('pageerror',e=>console.log('page exception',e.name))
 const sockets=[]
 p.on('websocket',s=>sockets.push(s.url()))
 await p.goto(base+'/login')
 await p.getByText('我的设备',{exact:false}).first().click()
 await p.getByLabel('用户名').fill(name)
 await p.getByLabel('密码',{exact:true}).fill(password)
 await p.getByRole('button',{name:'登录',exact:true}).click()
 await p.getByText('同步正常',{exact:false}).first().waitFor()
 assert.ok(sockets.includes('wss://msgsync.top/ws'))
 stage='delivery'
 await a.send('青禾书店','取书验证码 726241，有效期五分钟。')
 await p.getByRole('button',{name:'复制验证码 726241'}).waitFor()
 await p.context().setOffline(true)
 await p.getByText('离线',{exact:false}).first().waitFor()
 await a.send('校历','周五的阅读会改到下午三点。')
 await p.context().setOffline(false)
 await p.getByText('周五的阅读会改到下午三点。',{exact:true}).waitFor()
 assert.equal(await p.locator('.row').count(),2)
 await p.screenshot({path:dir+'/browser.png'})
 console.log('PASS production Edge login, WebSocket, live SMS, offline catch-up, no duplicate')
 if(avd) {
  stage='avd'
  requireAvd()
  const input=(...args)=>shell('input',...args)
  input('tap','315','1015');await wait(600)
  requireAvd()
  input('text',name)
  input('keyevent','KEYCODE_TAB')
  await wait(350)
  requireAvd()
  input('text',password)
  input('keyevent','KEYCODE_BACK')
  await wait(620)
  input('tap','440','1470')
  let row
  for(let i=0;i<9;i++) {
   await wait(2400)
   row=(await api('devices',null,a.token)).devices.find(d=>d.platform==='android')
   if(row?.online)break
  }
  await shot('login')
  assert.ok(row&&row.online)
  console.log('PASS signed Android release connected')
  stage='avd-notification'
  await a.send('阅览室','你的座位已预留到下午四点。',0,'notice')
  await wait(8000)
  await shot('inbox')
  assert.equal(await p.locator('.row').count(),2)
  requireAvd()
  input('tap','903','2152')
  await wait(3600)
  await shot('settings')
  requireAvd()
  input('tap','950','1137')
  await wait(2000)
  await shot('switch')
  stage='avd-sms'
  adb('emu','sms','send','15500002222','Verification code 398513 for your demo.')
  await p.getByRole('button',{name:'复制验证码 398513'}).waitFor({timeout:22000})
  assert.equal(await p.locator('.row').count(),3)
  await p.screenshot({path:dir+'/received.png'})
  const events=await api('events',null,a.token)
  assert.equal(events.rows.length,4)
  assert.ok(!JSON.stringify(events.rows).includes('398513'))
  console.log('PASS production AVD broadcast → signed APK → cloud → Edge, notice excluded, ciphertext response')
  await api('devices',{id:row.id},a.token,'DELETE')
  await wait(1500)
  await shot('revoked')
 }
 await p.getByRole('button',{name:'退出',exact:true}).click()
 await p.locator('.choices').waitFor()
 console.log('PASS production logout')
} catch(e){
 console.log('FAILED',stage,e.name,e.status||'',e.stack?.split('\n').find(line=>line.includes('online.mjs')))
 process.exitCode=1
}finally{
 await browser?.close()
 if(a){
   for(const d of (await api('devices',null,a.token)).devices)if(d.id!==a.d.info.id)await api('devices',{id:d.id},a.token,'DELETE').catch(()=>{})
   await api('auth/logout',{},a.token)
 }
}
