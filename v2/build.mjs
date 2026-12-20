import {build} from 'esbuild'
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import path from 'node:path'
import {Resvg} from '@resvg/resvg-js'
import pngToIco from 'png-to-ico'
// Public source archives and Windows checkouts must produce the same packaged text.
const normalize=s=>s.replace(/\r\n/g,'\n')
const read=async name=>normalize(await readFile('client/'+name,'utf8'))
const put=(name,s)=>writeFile('dist/'+name,s)
await mkdir('dist',{recursive:true})
const brand='build/brand'
await mkdir(brand,{recursive:true})
const vector=await read('icon.svg')
const iconPaths=[]
for(const width of [16,24,32,48,64,128,256]){
  const file=brand+'/icon-'+width+'.png'
  await writeFile(file,new Resvg(vector,{fitTo:{mode:'width',value:width}}).render().asPng())
  iconPaths.push(file)
}
await writeFile(brand+'/MsgSync.ico',await pngToIco(iconPaths))
const result=spawnSync(process.execPath,['node_modules/@tailwindcss/cli/dist/index.mjs','-i','client/tailwind.css','-o','dist/app.css','--minify'],{stdio:'inherit'})
if(result.status)throw Error('tailwind failed')
await put('app.css',(await readFile('dist/app.css','utf8'))+'\n'+await read('app.css'))
const csp="default-src 'none'; base-uri 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' wss://msgsync.top ws://localhost:* ws://127.0.0.1:*; form-action 'none'; object-src 'none'; frame-src 'none'"
await put('index.html','<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="light dark"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>MsgSync · 几台手机，一个收件箱</title><meta name="description" content="把几台安卓手机的新短信和应用通知，同步到手边的安卓手机或 Windows 电脑。网页版可查看共享短信。"><link rel="icon" href="/icon.svg"><link rel="stylesheet" id="cover-style" href="/home.css"></head><body>'+await read('home.html')+'<div id="app" hidden></div>'+await read('downloads.html')+'<script src="/entry.js"></script></body></html>')
await put('_headers','/*\n  Strict-Transport-Security: max-age=31536000\n  Content-Security-Policy: '+csp+"; frame-ancestors 'none'\n  X-Content-Type-Options: nosniff\n  Cache-Control: no-cache\n  Referrer-Policy: no-referrer\n  Permissions-Policy: microphone=(), geolocation=(), camera=(self)\n")
await Promise.all(['entry.js','home.css','icon.svg'].map(async f=>put(f,await read(f))))
const config={bundle:true,minify:true,jsx:'automatic',
  target:['chrome105','firefox115','safari16.4'],outdir:'dist',logLevel:'info',
  alias:{'@':path.resolve('.')},define:{'process.env.NODE_ENV':'"production"'}}
const {metafile}=await build({...config,metafile:true,entryPoints:{app:'client/app.jsx',home:'client/home.mjs'}})
const modules=new Set(['tailwindcss'])
for(const output of Object.values(metafile.outputs)){
  for(const input of Object.keys(output.inputs)){
    const name=/^node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(input)?.[1]
    if(name)modules.add(name)
  }
}
const license=async path=>normalize(await readFile(path,'utf8')).trim()
const notices=['MsgSync 2.0.1 · Third-party notices','Liquid Glass UI\nhttps://github.com/bilalgursen/liquid-glass\n\n'+await license('components/LIQUID-GLASS-LICENSE')]
for(const name of [...modules].sort()){
  const dir='node_modules/'+name
  const pkg=JSON.parse(await readFile(dir+'/package.json','utf8'))
  const file=(await readdir(dir)).find(n=>/^licen[cs]e(?:\.(?:txt|md))?$/i.test(n))
  if(!file)throw Error('Review license for '+name)
  notices.push(name+' '+pkg.version+' ('+pkg.license+')\n\n'+await license(dir+'/'+file))
}
await put('licenses.txt',notices.join('\n\n--------------------\n\n')+'\n')
await build({...config,outdir:'build',entryPoints:{'desktop-test':'test/desktop.jsx'}})
