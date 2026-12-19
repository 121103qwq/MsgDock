import {chromium} from 'playwright-core'
import jsQR from 'jsqr'
import assert from 'node:assert/strict'
import * as c from '../client/crypto.mjs'
import {base,localDevice,api} from './local.mjs'

const owner=await localDevice('android',true)
await owner.send('青禾书店','此前的共享短信，不应出现在扫码会话中。')
const browser=await chromium.launch({channel:'msedge',headless:true})
try {
 for(const guest of [true,false]){
   const p=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN'})
   p.setDefaultTimeout(12000)
   await p.goto(base+'/login')
   await p.getByText(guest?'临时使用':'我的设备',{exact:false}).first().click()
   if(!guest)await p.getByRole('button',{name:'扫码登录'}).click()
   const pic=p.locator('img.qr')
   await pic.waitFor()
   const read=async()=>pic.evaluate(async img=>{
      await img.decode()
      const c=document.createElement('canvas')
      c.width=img.naturalWidth;c.height=img.naturalHeight
      const ctx=c.getContext('2d')
      ctx.drawImage(img,0,0)
      return {data:Array.from(ctx.getImageData(0,0,c.width,c.height).data),width:c.width,height:c.height}
   })
   const raw=await read()
   const decoded=jsQR(Uint8ClampedArray.from(raw.data),raw.width,raw.height)?.data
   assert.ok(decoded?.startsWith('msgsync:2:'))
   const [,,challenge,scan,fp]=decoded.split(':')
   const probe={challenge,scan}
   const {device:d}=await api('link/inspect',probe,owner.token)
   assert.equal(d.role,guest?'guest':'linked')
   assert.equal(await c.digest(JSON.stringify([d.id,d.platform,d.role,d.scope,d.key,d.sign])),fp)
   const device=await c.certify(owner.v,d)
   const grant=await c.grant(owner.v.owner.priv,d,owner.p,challenge)
   await api('link/approve',{...probe,cert:device.cert,grant},owner.token)
   await assert.rejects(api('link/inspect',probe,owner.token))
   await p.locator('.inbox').waitFor()
   for(let n=0;n<30;n++) {
     const directory=await api('devices',null,owner.token)
     if(directory.devices.some(x=>x.id===device.id&&x.online))break
     await p.waitForTimeout(190)
   }
   assert.equal(await p.locator('.row').count(),0)
   const body=guest?'临时验证码 740562':'已收到扫码后的新消息。'
   const ev={id:c.uuid(),item:c.uuid(),revision:1,at:Date.now(),op:'upsert',kind:'sms',title:'社团报名',body,app:'短信'}
   const packet=await c.pack(owner.p,owner.d,ev,[device])
   const res=await api('events',{packet,live:guest},owner.token)
   if(guest)assert.equal(res.online,1)
   await p.getByText(body,{exact:true}).waitFor()
   assert.equal(await p.locator('.row').count(),1)
   if(!guest) {
    for(const [app,appLabel] of [['book','图书馆'],['walk','山野行']]) {
      const notice={...ev,id:c.uuid(),item:c.uuid(),kind:'notice',app,appLabel,title:appLabel,body:appLabel+'预约确认'}
      await api('events',{packet:await c.pack(owner.p,owner.d,notice,[device])},owner.token)
    }
    await p.getByText('山野行预约确认',{exact:true}).waitFor()
    await p.getByRole('button',{name:'筛选',exact:true}).click()
    await p.getByText('通知',{exact:true}).first().click()
    await p.getByLabel('来源应用').selectOption('book')
    await p.getByText('图书馆预约确认',{exact:true}).waitFor()
    assert.equal(await p.locator('.row').count(),1)
    await p.getByRole('button',{name:'清除筛选',exact:true}).click()
    assert.equal(await p.locator('.row').count(),3)
    console.log('PASS source app filtering in scoped notification inbox')
   }
   assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0)
   if(guest){
    assert.equal(await p.locator('nav').count(),0)
    await api('devices',{id:d.id},owner.token,'DELETE')
   }else await p.getByRole('button',{name:'退出',exact:true}).click()
   await p.locator('.choices').waitFor()
   assert.equal(await p.locator('.row').count(),0)
   console.log('PASS rendered QR pixel decode, limited session, live delivery, cleanup',d.role)
   await p.close()
 }
}finally {await browser.close();await api('auth/logout',{},owner.token)}
