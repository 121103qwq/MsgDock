// Prepare the public site before verified binaries are available. Keep native assets unchanged.
import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises'
const path='build/preview/'
await mkdir(path,{recursive:true})
for(const file of ['_headers','app.css','app.js','entry.js','home.css','home.js','icon.svg','licenses.txt']){
  await copyFile('dist/'+file,path+file)
}
const html=(await readFile('dist/index.html','utf8'))
  .replace(/<div class="download-links">[\s\S]*?<\/div>/,
    '<div class="download-links"><p>客户端安装包正在核验，完成后将在这里提供下载。</p><a class="button subtle" href="/inbox">先用网页版</a></div>')
  .replaceAll('/tree/codex/msgsync-2/v2','').replaceAll('/tree/codex/msgsync-2','')
if(html.includes('releases/download/v2.0.0')||!html.includes('客户端安装包正在核验'))throw Error('Unexpected download markup')
await writeFile(path+'index.html',html)
