// Finite local benchmark. A SQLite page is measured, Cloudflare billing is not inferred from file bytes.
import {DatabaseSync} from 'node:sqlite'
import {readFile} from 'node:fs/promises'
import * as c from '../client/crypto.mjs'
import {performance} from 'node:perf_hooks'
const schema=await readFile('migrations/0001_sync.sql','utf8')
const getSize=db=>db.prepare('PRAGMA page_count').get().page_count*db.prepare('PRAGMA page_size').get().page_size
const vault=await c.identity(),profile=c.profileOf(vault)
const trusted=async type=>{const d=await c.device(type);d.info=await c.certify(vault,d.info);return d}
const phone=await trusted('android')
const pcs=await Promise.all(['windows','android','windows'].map(trusted))
const count=320
for (const [kind,targets] of [['sms',1],['notice',1],['sms',3],['notice',3]]) {
 const db=new DatabaseSync(':memory:')
 db.exec(schema)
 const now=Date.now(),capacity=getSize(db),times=[],decryption=[]
 const plan=db.prepare('INSERT INTO events(uid,epoch,src,eid,kind,archive,targets,payload,fingerprint,expires) VALUES(?,?,?,?,?,1,?,?,?,?)')
 let length=0
 for(let i=0;i<count;i++) {
   const id=c.uuid(),event={id,item:id,kind,at:now+i,revision:1,op:'upsert',app:kind==='sms'?'短信':'org.example.library',appLabel:kind==='sms'?'短信':'青禾书店',
     title:kind==='sms'?'云笺':'青禾书店',body:kind==='sms'?'登录验证码 482619，五分钟内有效。请勿向他人转发。':'你预约的《海边的房间》已经到达分馆，请于本周五前带好读者证到一楼借阅服务台领取。'}
   const to=pcs.slice(0,targets).map(d=>d.info)
   const t=performance.now()
   const p=await c.pack(profile,phone,event,to,true)
   const m=performance.now()
   await c.unpack(profile,pcs[0],vault,p,phone.info)
   decryption.push(performance.now()-m)
   times.push(m-t)
   const payload=JSON.stringify(p)
   length+=Buffer.byteLength(payload)
   plan.run(profile.uid,profile.epoch,phone.info.id,id,kind,JSON.stringify(to.map(d=>d.id)),payload,await c.digest(c.packetText(p)),now+86400000)
 }
 const p95=arr=>+arr.sort((a,b)=>a-b)[Math.floor(arr.length*.95)].toFixed(2)
 const bytes=(getSize(db)-capacity)/count
 console.log(JSON.stringify({kind,targets,count,avgPayload:Math.round(length/count),bytesPerRowWithIndexes:Math.round(bytes),p95EncryptMs:p95(times),p95DecryptMs:p95(decryption),projectedMBFor10kEventsPerDay:Math.round(10000*bytes*(kind==='sms'?30:7)/1e6)}))
 db.close()
}
