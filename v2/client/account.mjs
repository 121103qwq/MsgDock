import * as c from './crypto.mjs'
import {platform,native} from './bridge.mjs'
import {emptyLedger} from './ledger.mjs'

export async function request(path,data,token,method=data?'POST':'GET',keepalive=false){
  const headers={'Content-Type':'application/json'}
  if(native)headers['X-MsgSync-Client']='native'
  if(token&&native)headers.Authorization='Bearer '+token
  if(token&&!native)headers['X-MsgSync-Device']=token
  const control=new AbortController()
  const timer=setTimeout(()=>control.abort(),16000)
  try {
    const r=await fetch('/api/v2/'+path,{method,headers,body:data?JSON.stringify(data):undefined,
      credentials:native?'omit':'same-origin',redirect:'error',cache:'no-store',signal:control.signal,keepalive})
    const result=await r.json()
    if(!r.ok)throw Object.assign(Error(result.error||'network_error'),{status:r.status})
    return result
  }finally{clearTimeout(timer)}
}

function active(res,local,vault) {
  const {token,device:info,user,expires}=res
  if(local.info.id!==info.id || local.info.key!==info.key || local.info.sign!==info.sign ||
      local.info.role!==info.role || local.info.scope!==info.scope)throw Error('invalid_identity')
  return {token:native?token:info.id,expires,local:{...local,info},user,vault,ledger:emptyLedger(),devices:[],
    settings:{sms:false,notices:false,apps:[],targets:[],clip:false,ultra:false,
      notify:true,otp:false,preview:'sender',lan:false,lanOnly:false,autoStart:false}}
}
export async function begin(name,password,vendor,register=false) {
  name=c.nameOf(name)
  if(!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(name))throw Error('invalid_name')
  const local=await c.device(platform,native?'owner':'web',native?'both':'sms')
  const keys=await c.passwordKeys(name,password)
  const args={name,device:local.info,vendor,offset:new Date().getTimezoneOffset(),proof:keys.proof}
  let savedCode
  if(register){
    const {code,...data}=await c.protect(name,keys,await c.identity())
    savedCode=code
    Object.assign(args,data)
  }
  async function finish(more={}) {
    if(more.rescueCode)more={recovery:(await c.rescueKeys(name,more.rescueCode)).proof}
    const r=await request(register?'auth/register':'auth/login',{...args,...more})
    if(r.step)return {extra:r,finish}
    const vault=await c.unlock(r.boxes,keys,native?'master':'mailbox')
    if(c.profileText(r.boxes.profile)!==c.profileText(r.user.profile))throw Error('invalid_identity')
    if(native) {
      r.device=await c.certify(vault,local.info)
      await request('auth/activate',{cert:r.device.cert},r.token)
    }
    return {session:active(r,local,vault),savedCode}
  }
  return finish()
}
export async function changePassword({name,password,rescueCode,trusted}) {
  name=c.nameOf(name)
  const rescue=rescueCode?await c.rescueKeys(name,rescueCode):null
  const r=await request('auth/recover',{name,recovery:rescue?.proof,trusted:!!trusted},trusted?.token)
  const vault=trusted?trusted.vault:await c.unlock(r.boxes,rescue,'rescue')
  const keys=await c.passwordKeys(name,password)
  const {code:newCode,...next}=await c.protect(name,keys,await c.rotate(vault))
  const signature=await c.sign(vault.owner.priv,c.changeText(r.ticket,next))
  await request('auth/finish',{name,...next,signature,ticket:r.ticket},trusted?.token)
  return newCode
}

const fingerprint=d=>c.digest(JSON.stringify([d.id,d.platform,d.role,d.scope,d.key,d.sign]))
export async function newLink(guest,scope) {
  const local=await c.device(platform,guest?'guest':'linked',scope)
  const r=await request('link/create',{device:local.info})
  const payload=['msgsync','2',r.challenge,r.scan,await fingerprint(local.info)].join(':')
  return {payload,expires:r.expires,async poll(){
    const result=await request('link/poll',{challenge:r.challenge,poll:r.poll})
    if(result.pending)return null
    const p=await c.acceptGrant(local,result.grant,r.challenge)
    if(c.profileText(p)!==c.profileText(result.user.profile)||!await c.approved(p,result.device))throw Error('invalid_grant')
    return active(result,local,null)
  }}
}
export async function inspectLink(session,payload) {
  if(!/^msgsync:2:[\da-f-]{36}:[\w-]{43}:[\w-]{43}$/.test(payload))throw Error('invalid_link')
  const [,,challenge,scan,hash]=payload.split(':')
  const {device,expires}=await request('link/inspect',{challenge,scan},session.token)
  if(await fingerprint(device)!==hash)throw Error('invalid_link')
  return {device,expires,async approve(){
    const {cert}=await c.certify(session.vault,device)
    const grant=await c.grant(session.vault.owner.priv,device,session.user.profile,challenge)
    await request('link/approve',{challenge,scan,cert,grant},session.token)
  }}
}
