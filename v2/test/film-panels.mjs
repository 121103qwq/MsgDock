import {chromium} from 'playwright-core'
import {base} from './local.mjs'
import {mkdir} from 'node:fs/promises'
const dir='../build/msgsync/film/'
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({headless:true,channel:'msedge'})
try {
 const p=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN',deviceScaleFactor:2})
 p.setDefaultTimeout(8000)
 const shot=async(locator,file)=>{
   await p.waitForTimeout(670)
   const bbox=await locator.boundingBox()
   console.log(file,Math.round(bbox.width),Math.round(bbox.height))
   await locator.screenshot({path:dir+file+'.png'})
 }
 await p.goto(base+'/login')
 await p.locator('.choices').waitFor()
 await shot(p.locator('.auth'),'login')
 await p.getByText('我的设备',{exact:false}).first().click()
 await p.getByRole('button',{name:'忘记密码？'}).click()
 await shot(p.locator('.auth'),'recover')
 await p.goto(base+'/register')
 await p.getByLabel('用户名').waitFor()
 await shot(p.locator('.auth'),'new')
 await p.goto(base)
 await p.locator('.journey').scrollIntoViewIfNeeded()
 await shot(p.locator('.journey'),'privacy')
 await p.locator('#privacy').scrollIntoViewIfNeeded()
 await p.waitForTimeout(750)
 await p.screenshot({path:dir+'private.png'})
}finally{await browser.close()}
