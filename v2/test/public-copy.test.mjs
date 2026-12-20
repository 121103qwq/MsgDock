import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {transform} from 'esbuild'
const read=path=>readFile(new URL(path,import.meta.url),'utf8')

// Check raw source as well as visible text: a collapsed FAQ and its hidden
// routes once gave people a second, incompatible answer on the same page.
test('public surfaces describe only the current MsgSync service',async()=>{
 const {version}=JSON.parse(await read('../package.json'))
 const files=['home.html','home.mjs','downloads.html','guide.jsx','auth.jsx','panels.jsx','inbox.jsx','ui.jsx']
 for(const file of ['guide.md','privacy.md','product.md','verify.md','release-'+version+'.md']){
   files.push('../../docs/msgsync/'+file)
 }
 for(const name of files){
  const body=await read('../client/'+name)
  const copy=body.replaceAll('https://github.com/121103qwq/MsgDock/','')
     .replaceAll('https://api.github.com/repos/121103qwq/MsgDock/','')
  assert.doesNotMatch(copy,/MsgDock|旧站|旧版|msgdock\.dpdns|云配对|账号同步不提供|可读正文|云端可读|传输未加密|三种同步方式|v0\.7\.\d|agent-prompt|account-path|pair-path|lan-path/i,name)
 }
})
test('public and app styles compile without a discarded selector or declaration',async()=>{
 for(const name of ['home.css','app.css']){
  const {warnings}=await transform(await read('../client/'+name),{loader:'css',logLevel:'silent'})
  assert.deepEqual(warnings.map(w=>w.text),[],name)
 }
})
test('one audit prompt and all downloads point at the same published source version',async()=>{
 const page=await read('../client/home.html')
 const downloads=await read('../client/downloads.html')
 const guide=await read('../client/guide.jsx')
 const {version}=JSON.parse(await read('../package.json'))
 for(const surface of [page,downloads,guide]){
   const paths=[...surface.matchAll(/github\.com\/121103qwq\/MsgDock\/tree\/([^"\s]+)/g)]
   assert.ok(paths.length)
   for(const [,path] of paths)assert.equal(path,'v'+version+'/v2')
 }
 const prompt=page.match(/<p id="plan-prompt">(.+?)<\/p>/)?.[1]
 const verifier=await read('../../docs/msgsync/verify.md')
 assert.ok(prompt&&verifier.includes('> '+prompt))
 assert.equal(page.match(/class="verify"/g)?.length,1)
 assert.equal(page.match(/data-clip="plan-prompt"/g)?.length,1)
 assert.ok(page.includes('/tree/v'+version+'/v2'))
 assert.ok(page.includes('云端存密文')&&page.includes('后台仍能看到'))
 assert.ok(page.includes('无法验证')&&page.includes('不要索取'))
 const releases=[...downloads.matchAll(/releases\/download\/v([^/]+)\/([^"]+)"/g)]
 assert.equal(releases.length,3)
 for(const [,tag,file] of releases){
   assert.equal(tag,version)
   assert.ok(file.includes('v'+version+'.'))
 }
})
