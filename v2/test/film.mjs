// Record a real, local, disposable account. No camera, microphone, host clipboard or system notifications.
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import {base,api,localDevice,name,password} from './local.mjs'
import {desktop} from './windows.mjs'
import assert from 'node:assert/strict'

const dir='../build/msgsync/film'
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({headless:true,channel:'msedge'})
const viewport={width:1440,height:900}
const p=await browser.newPage({viewport,locale:'zh-CN',recordVideo:{dir,size:viewport}})
const track=p.video()
let w,a,b
const t0=Date.now()
const timing={}
const note=n=>{timing[n]=(Date.now()-t0)/1000}
const wait=n=>p.waitForTimeout(n)
const snap=async n=>{note(n);await p.screenshot({path:dir+'/'+n+'.png'})}
const click=n=>p.getByRole('button',{name:n,exact:true}).first().click()
p.setDefaultTimeout(10500)
try{
 a=await localDevice('android',true)
 b=await localDevice('android')
 await p.goto(base)
 await p.locator('.open-inbox').waitFor()
 await wait(1300)
 await snap('cover-web')
 await wait(4500)
 await p.goto(base+'/login')
 await p.getByText('我的设备',{exact:false}).first().waitFor()
 await wait(650)
 await snap('choose')
 await p.getByText('我的设备',{exact:false}).first().click()
 await p.getByLabel('用户名').fill(name)
 await p.getByLabel('密码',{exact:true}).fill(password)
 await click('登录')
 await p.getByText('同步正常',{exact:false}).first().waitFor()
 await snap('before')
 w=await desktop('film')
 await w.until('desktop',30000)
 await wait(1200)
 note('incoming')
 for(const [phone,title,body,m,kind,app] of [
   [a,'南风剧场','周六的演出将在晚上七点半开场。',33],
   [b,'晨光校园','借阅验证码 731506，请在馆内自助机上输入。',22],
   [b,'阅览室','你预约的窗边座位，已为你保留到下午四点。',19,'notice','校园服务'],
   [a,'千帆快递','包裹放在东门 3 号柜，取件码是 12-36。',13],
   [b,'青禾书店','《海边的房间》已到店，周五前都能来取。',8],
   [a,'读书会','明天的读书会改到二楼，别跑空啦。',5,'notice','校历'],
   [a,'云笺','登录验证码为 482619，5 分钟内有效。请勿转发。',0]
 ]){
   await phone.send(title,body,m,kind,[],app?{appLabel:app}:{})
   note(title);await wait(720)
 }
 await p.getByRole('button',{name:'复制验证码 482619'}).waitFor()
 await wait(1000)
 await snap('board')
 await wait(400)
 await click('筛选');await wait(850)
 await p.getByText('验证码',{exact:true}).first().click()
 await wait(1000);await snap('codes')
 await wait(400)
 await click('清除筛选')
 await wait(600);await click('筛选');await wait(600)
 await p.getByLabel('搜索消息').fill('青禾')
 await wait(720);await p.locator('button.message').first().click()
 await wait(900);await snap('search')
 await wait(740);await click('清除筛选')
 await wait(500);await p.emulateMedia({colorScheme:'dark'})
 await wait(650);await snap('black')
 await wait(500);await p.emulateMedia({colorScheme:'light'})
 await wait(700)
 await p.context().setOffline(true)
 await p.getByText('离线',{exact:false}).first().waitFor()
 await snap('offline')
 await a.send('图书馆','你预约的《银河漫游指南》可以取了。')
 await wait(2000);await p.context().setOffline(false)
 await p.getByText('你预约的《银河漫游指南》可以取了。').waitFor()
 await wait(500);await snap('back')
 await wait(1500)
 assert.equal(await p.locator('.row').count(),6)
 await w.until('pass')
 await click('退出')
 await p.locator('.choices').waitFor()
 await wait(600)
 note('logout')
 await writeFile(dir+'/timing.json',JSON.stringify(timing,null,2))
 console.log('PASS native Windows UI and Edge on a shared demo account',timing)
}finally{
 await w?.finish()
 await p.close()
 await track.saveAs(dir+'/web.webm')
 await browser.close()
 for(const x of [a,b])if(x)await api('auth/logout',{},x.token).catch(()=>{})
}
