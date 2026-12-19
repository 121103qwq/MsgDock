import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {name,password,base,localDevice,api} from './local.mjs'
import {token,uuid} from '../client/crypto.mjs'
const browser=await chromium.launch({headless:true,channel:'msedge'})
const context=await browser.newContext({locale:'zh-CN'})
context.setDefaultTimeout(9000)
const p=await context.newPage()
const q=await context.newPage()
const other={name:'second-'+uuid().slice(0,9),password:token()}
const newPassword=token()
const click=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
const choose=page=>page.getByText('我的设备',{exact:false}).first().click()
const fill=(p,label,value)=>p.getByLabel(label,{exact:true}).fill(value)
async function save(page) {
 const res=await page.locator('dialog .secret code').innerText()
 if(res.length!==43)throw Error('code length')
 await page.locator('dialog input').check()
 await click(page,'继续')
 return res
}
async function register(page,name,password){
 await page.goto(base+'/register')
 await fill(page,'用户名',name);await fill(page,'密码',password)
 await click(page,'创建账号')
 return await save(page)
}
let stage='register'
try{
 const code=await register(p,name,password)
 await register(q,other.name,other.password)
 const a=await localDevice()
 const b=await localDevice('windows',false,other)
 stage='dual'
 await a.send('青禾','甲的预约已确认')
 await b.send('云笺','乙的订单已送达')
 await p.getByText('甲的预约已确认').waitFor()
 await q.getByText('乙的订单已送达').waitFor()
 assert.ok(!await q.getByText('甲的预约已确认').count())
 assert.ok(!await p.getByText('乙的订单已送达').count())
 assert.equal((await context.cookies()).filter(c=>c.name.startsWith('__Host-msgsync-')&&c.httpOnly).length,2)
 await click(p,'退出')
 await p.locator('.choices').waitFor()
 await b.send('知行','乙的设备继续接收')
 await q.getByText('乙的设备继续接收').waitFor()
 console.log('PASS two user profiles in one browser, independent logout and uninterrupted delivery')
 stage='recovery'
 await choose(p);await click(p,'忘记密码？')
 await fill(p,'用户名',name);await fill(p,'恢复密钥',code);await fill(p,'新密码',newPassword)
 await click(p,'设置新密码')
 const rescue=await save(p)
 if(code===rescue)throw Error('reused key')
 await assert.rejects(api('me',null,a.token))
 stage='restored'
 if(await p.locator('.choices').count())await choose(p)
 await fill(p,'用户名',name);await fill(p,'密码',newPassword);await click(p,'登录')
 await p.getByText('甲的预约已确认').waitFor()
 const renewed=await localDevice('android',false,{name,password:newPassword})
 await renewed.send('知行','更换密钥后发送的短信')
 await p.getByText('更换密钥后发送的短信').waitFor()
 assert.equal(await p.locator('.row').count(),2)
 console.log('PASS recovery via rendered UI, previous devices signed out, previous and current generation messages')
 await click(q,'退出');await click(p,'退出')
 await api('auth/logout',{},b.token);await api('auth/logout',{},renewed.token)
} catch(e) {
 console.log('failed',stage,e.name,await p.locator('h1,h2,.danger,.snack').allTextContents(),e.stack?.split('\n').filter(x=>x.includes('accounts.mjs')).slice(-1))
 process.exitCode=1
} finally {await browser.close()}
