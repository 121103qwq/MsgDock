// Real Web login and encrypted deliveries against the local Worker. All content is fictional.
import {data,sendInbox} from './inbox-fixture.mjs'
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {base,name,password,localDevice} from './local.mjs'

assert.equal(base,'http://127.0.0.1:48783')
const baseline=process.argv.includes('--baseline')
const noGl=process.argv.includes('--no-gl')
const dir='../build/msgsync/ux/'+(baseline?'before':noGl?'nogl':'after')
await mkdir(dir,{recursive:true})
const first=await localDevice('android',true)
const other=await localDevice('windows')
await sendInbox(first,other)
const browser=await chromium.launch({headless:true,channel:'msedge',args:noGl?['--disable-webgl']:[]})
const errors=[],metrics=[]
const p=await browser.newPage({viewport:{width:390,height:844},colorScheme:'light',locale:'zh-CN',deviceScaleFactor:2})
p.on('pageerror',e=>errors.push(e.message))
p.setDefaultTimeout(8500)
const click=name=>p.getByRole('button',{name,exact:true}).first().click()
const tab=name=>p.getByRole('radio',{name,exact:true}).first().click()
const snap=async file=>{
  await p.mouse.move(1,5)
  await p.waitForTimeout(900)
  await p.screenshot({path:dir+'/'+file+'.png'})
}
const measure=async label=>{
 const m=await p.evaluate(()=>{
   const nav=document.querySelector('nav'),box=nav.getBoundingClientRect()
   const floor=getComputedStyle(nav).position==='fixed'?box.top:innerHeight
   const rows=[...document.querySelectorAll('article.row')].map(el=>el.getBoundingClientRect())
   return {width:innerWidth,top:Math.round(rows[0].top),row:Math.round(rows[0].height),visible:rows.filter(x=>x.top>=0&&x.bottom<=floor+.01).length,
     type:parseFloat(getComputedStyle(document.querySelector('.row .preview')).fontSize),
     overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth)}
 })
 metrics.push({label,...m})
 console.log(label,m)
 assert.equal(m.overflow,0)
 return m
}
const rows=p.locator('article.row')
const search=p.getByRole('searchbox')
const count=n=>p.waitForFunction(n=>document.querySelectorAll('article.row').length===n,n)
const checkNav=async fallback=>{
 const state=await p.locator('nav').evaluate(nav=>{
   const rect=nav.getBoundingClientRect()
   const lens=nav.querySelector('.rest-lens')
   const box=lens?.getBoundingClientRect()
   const active=nav.querySelector('[aria-checked=true]').getBoundingClientRect()
   const after=getComputedStyle(document.querySelector('.workspace'),'::after')
   return {ready:nav.hasAttribute('data-glass-ready'),shadow:getComputedStyle(nav,'::before').boxShadow!=='none',
    raised:!!box&&box.height>=30&&box.width>=48&&getComputedStyle(lens).boxShadow!=='none'&&getComputedStyle(lens).opacity!=='0',
    center:box?Math.abs((box.right+box.left-active.left-active.right)/2):null,
    inView:rect.top>=0&&rect.bottom<=innerHeight&&rect.left>0&&rect.right<innerWidth,
    gradient:after.backgroundImage!=='none',y:rect.y}
 })
 assert.ok(state.shadow&&state.raised&&state.inView&&state.center<2,JSON.stringify(state))
 if(fallback)assert.equal(state.ready,false)
 if(await p.evaluate(()=>innerWidth<=680))assert.ok(state.gradient,JSON.stringify(state))
 return state
}
async function interactions(){
 const idle=await checkNav(noGl)
 console.log('Idle nav',idle)
 for(const [label,val] of [['验证码','482619'],['取件码','3-2-4567'],['取餐号','A108']]){
   await click('复制'+label+' '+val)
   await p.waitForFunction(val=>window.lastWrite===val,val)
   assert.equal(await p.locator('.row.open').count(),0)
 }
 await click('筛选')
 for(const [label,n] of [['取件/取餐',3],['验证码',3],['全部',20]]){
   await tab(label)
   await count(n)
   if(label==='取件/取餐')await snap('parcels')
 }
 await click('筛选')
 const alias=await p.locator('.origin').nth(1).textContent()
 await p.keyboard.press('/')
 assert.ok(await search.evaluate(el=>document.activeElement===el))
 await search.fill(alias)
 await count(7)
 assert.ok((await p.locator('.origin').allTextContents()).every(n=>n===alias))
 await p.keyboard.press('Control+k')
 await p.keyboard.type('812463')
 await count(1)
 await click('清除筛选')
 await count(20)
 await rows.nth(2).locator('.message').click()
 await click('加星')
 await click('只看星标')
 await count(1)
 assert.equal(await rows.first().locator('strong').textContent(),'千帆快递')
 await snap('starred')
 await tab('设备')
 await tab('消息')
 await click('只看星标')
 await count(1)
 await rows.first().locator('.message').click()
 await click('取消星标')
 await count(0)
 await click('清除筛选')
 await count(20)
 assert.equal(await p.getByRole('button',{name:'只看星标'}).count(),0)
 await tab('设置')
 await tab('舒展')
 await tab('消息')
 await p.locator('.inbox.spacious').waitFor()
 for(const [width,height] of [[390,844],[1440,900]]){
   await p.setViewportSize({width,height})
   await p.locator('.snack:not(:empty)').waitFor({state:'hidden'})
   await snap(width+'-comfy')
   const m=await measure('spacious')
   assert.ok(m.visible<metrics.find(x=>x.label==='standard'&&x.width===width).visible)
 }
 await tab('设置')
 await tab('紧凑')
 await tab('收件箱')
 await count(20)
 await rows.nth(14).scrollIntoViewIfNeeded()
 await snap('wide-scroll')
 await checkNav(noGl)
 await p.setViewportSize({width:390,height:844})
 await rows.last().scrollIntoViewIfNeeded()
 await snap('scroll')
 assert.equal((await checkNav(noGl)).y,idle.y)
 const last=await rows.last().boundingBox()
 assert.ok(last.y+last.height<=idle.y)
 await p.emulateMedia({reducedMotion:'reduce'})
 await tab('设置')
 await tab('消息')
 await snap('reduced')
 await checkNav(true)
 await rows.first().locator('.message').click()
 await click('加星')
 await p.getByRole('button',{name:'只看星标'}).waitFor()
 console.log('PASS code copy, filters, device search, shortcuts, stars, density, scrolling and reduced motion')
}
try{
 await p.goto(base+'/login')
 await p.getByRole('button',{name:/我的设备/}).click()
 await p.getByLabel('用户名').fill(name)
 await p.getByLabel('密码',{exact:true}).fill(password)
 await click('登录')
 await p.waitForFunction(n=>document.querySelectorAll('article.row').length===n,data.length)
 // Do not touch the host clipboard during automated interaction checks.
 await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.lastWrite=text}}}))
 for(const [width,height] of [[390,844],[768,1024],[1440,900]]){
   await p.setViewportSize({width,height})
   await p.waitForFunction(()=>document.fonts.status==='loaded')
   await snap(width+'-light')
   const m=await measure('standard')
   if(!baseline){
     assert.equal(m.type,15)
     assert.ok(m.visible>=({390:9,768:15,1440:13})[width],JSON.stringify(m))
     await checkNav(noGl)
     if(width===1440)for(const selector of ['.preview','.origin','time']){
       const left=await p.locator('.row '+selector).evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().left))
       assert.ok(Math.max(...left)-Math.min(...left)<1,selector+' column')
     }
   }
   await p.emulateMedia({colorScheme:'dark'})
   await snap(width+'-dark')
   await p.emulateMedia({colorScheme:'light'})
 }
 await p.setViewportSize({width:390,height:844})
 await click('筛选')
 await snap('filter')
 await click('筛选')
 await p.locator('.message').first().click()
 await snap('detail')
 await tab('设置')
 await snap('settings')
 await tab('消息')
 await snap('rest')
 if(!baseline)await interactions()
 await click('退出')
 await p.locator('.choices').waitFor()
 if(!baseline){
   await p.getByRole('button',{name:/我的设备/}).click()
   await p.getByLabel('用户名').fill(name)
   await p.getByLabel('密码',{exact:true}).fill(password)
   await click('登录')
   await count(20)
   assert.equal(await p.getByRole('button',{name:'只看星标'}).count(),0)
   assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0)
   await click('退出')
   await p.locator('.choices').waitFor()
 }
 assert.deepEqual(errors,[])
 await writeFile(dir+'/metrics.json',JSON.stringify(metrics,null,2))
}finally{await browser.close()}
