import * as c from '../client/crypto.mjs'
import {capture,emptyLedger} from '../client/ledger.mjs'
export const base='http://127.0.0.1:48783'
export const name='qa-'+c.uuid().slice(0,8)
export const password=c.token()
export async function api(path,b,token,method=b?'POST':'GET') {
 return call(base,path,b,token,method)
}
export async function call(origin,path,b,token,method=b?'POST':'GET') {
 const r=await fetch(origin+'/api/v2/'+path,{redirect:'error',signal:AbortSignal.timeout(20000),method,headers:{'Content-Type':'application/json','X-MsgSync-Client':'native',...(token?{Authorization:'Bearer '+token}:{})},body:b?JSON.stringify(b):undefined})
 const data=await r.json()
 if(!r.ok)throw Error(path+' '+data.error+' '+r.status)
 return data
}
export async function localDevice(platform='android',register=false,credentials={name,password},api=localApi){
 const d=await c.device(platform)
 const keys=await c.passwordKeys(credentials.name,credentials.password)
 const packs=register?await c.protect(credentials.name,keys,await c.identity()):null
 const {code,...args}=packs||{proof:keys.proof,recovery:credentials.recovery}
 const res=await api(register?'auth/register':'auth/login',{name:credentials.name,...args,device:d.info})
 if(!res.boxes)throw Error('Unexpected verification '+res.step)
 const v=await c.unlock(res.boxes,keys)
 const p=res.user.profile
 d.info=await c.certify(v,d.info)
 await api('auth/activate',{cert:d.info.cert},res.token)
 const settings={sms:true,notices:true,apps:['example.app'],targets:[]}
 const ledger=emptyLedger()
 return {d,v,p,token:res.token,async send(title,body,minutes=0,kind='sms',targets=[],data={}){
  const event=capture(ledger,{kind,title,body,app:kind==='sms'?'短信':'example.app',key:c.uuid(),at:Date.now()-minutes*60000,...data},settings)
  const packet=await c.pack(p,d,event,targets,!targets.length)
  await api('events',{packet},res.token)
  return event
 }}
}
const localApi=api
