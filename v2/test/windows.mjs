import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {readFile,copyFile,mkdir,readdir} from 'node:fs/promises'
import {realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {name,password} from './local.mjs'
const wait=n=>new Promise(r=>setTimeout(r,n))
const exe=resolve('windows/bin/Debug/net8.0-windows10.0.19041.0/win-x64/MsgSync.exe')

export async function desktop(mode='cross') {
 const id=randomUUID(),folder=join(tmpdir(),'MsgSync-qa',id)
 const out=resolve('../build/msgsync/win')
 await mkdir(out,{recursive:true})
 const child=spawn(exe,['--isolated'],{windowsHide:true,env:{...process.env,
   MSGSYNC_QA_ID:id,MSGSYNC_QA_NAME:name,MSGSYNC_QA_SECRET:password,MSGSYNC_QA_MODE:mode}})
 const closed=new Promise(r=>child.once('exit',r))
 async function files(){
  for(const n of await readdir(folder).catch(()=>[]))if(n.endsWith('.png'))await copyFile(join(folder,n),join(out,n)).catch(()=>{})
 }
 async function until(stage,timeout=28000){
  let marks=[]
  const end=Date.now()+timeout
  while(Date.now()<end) {
    marks=(await readFile(join(folder,'run.txt'),'utf8').catch(()=>'')).split(/\r?\n/).filter(Boolean)
    if(marks.includes(stage)){console.log('Windows',stage);await files();return}
    if(marks.some(x=>x.startsWith('fail-'))||child.exitCode!==null)break
    await wait(200)
  }
  const issue=await readFile(join(folder,'startup.error'),'utf8').catch(()=>'')
  await files()
  throw Error('Windows '+stage+' unavailable ('+marks.join(',')+') '+issue)
 }
 async function finish(){
  if(child.exitCode===null)await Promise.race([closed,wait(1500)])
  if(child.exitCode===null)child.kill()
  await files()
 }
 return {until,finish}
}
if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
 const w=await desktop('solo')
 try {await w.until('pass',45000)}
 finally {await w.finish()}
}
