// Shared, locally bundled in the Android and Windows clients. No key material is logged.
const sub = crypto.subtle
const enc = new TextEncoder()
const dec = new TextDecoder('utf-8', {fatal:true})
const utf = value => enc.encode(value)
const json = JSON.stringify
export const random = n => crypto.getRandomValues(new Uint8Array(n))
export const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
export const bytes = s => Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0))
export const token = () => b64(random(32))
export const uuid = () => crypto.randomUUID()
export const nameOf = name => name.trim().toLowerCase()
export async function digest(s) { return b64(await sub.digest('SHA-256',utf(s))) }
async function expand(raw, usage, salt = 'MsgSync/2') {
  const k = await sub.importKey('raw', raw, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await sub.deriveBits({name:'HKDF', hash:'SHA-256', salt:utf(salt), info:utf(usage)}, k, 256))
}

export async function passwordKeys(name, password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 256) throw Error('password_length')
  const key = await sub.importKey('raw',utf(password),'PBKDF2',false,['deriveBits'])
  const base = await sub.deriveBits({name:'PBKDF2',iterations:600000,hash:'SHA-256',salt:utf('MsgSync/2/password/'+nameOf(name))},key,256)
  const [proof,master,mailbox] = await Promise.all(['login','vault','web-sms'].map(use=>expand(base,use)))
  return {proof:b64(proof),master,mailbox}
}
export async function rescueKeys(name, code) {
  const normalized = code.replace(/\s/g,'')
  if (!/^[a-zA-Z0-9_-]{43}$/.test(normalized) || b64(bytes(normalized)) !== normalized) throw Error('invalid_rescue')
  const salt = 'MsgSync/2/rescue/'+nameOf(name)
  return {proof:b64(await expand(bytes(normalized),'auth',salt)),key:await expand(bytes(normalized),'unlock',salt)}
}

async function seal(raw, plain, aad) {
  const iv = random(12)
  const key = await sub.importKey('raw',raw,'AES-GCM',false,['encrypt'])
  const cipher = await sub.encrypt({name:'AES-GCM',iv,additionalData:utf(aad)},key,plain)
  return b64(iv)+'.'+b64(cipher)
}
async function unseal(raw, text, aad) {
  const [iv,cipher,extra] = text.split('.')
  if (extra !== undefined || iv.length!==16) throw Error('bad_box')
  const key = await sub.importKey('raw',raw,'AES-GCM',false,['decrypt'])
  return new Uint8Array(await sub.decrypt({name:'AES-GCM',iv:bytes(iv),additionalData:utf(aad)},key,bytes(cipher)))
}
const p256 = (sign=false) => ({name:sign?'ECDSA':'ECDH',namedCurve:'P-256'})
async function pair(sign=false) {
  const p = await sub.generateKey(p256(sign),true,sign?['sign','verify']:['deriveBits'])
  return {pub:b64(await sub.exportKey('raw',p.publicKey)),priv:b64(await sub.exportKey('pkcs8',p.privateKey))}
}
async function agree(priv,pub,aad) {
  const secret = await sub.importKey('pkcs8',bytes(priv),p256(),false,['deriveBits'])
  const other = await sub.importKey('raw',bytes(pub),p256(),false,[])
  const raw = await sub.deriveBits({name:'ECDH',public:other},secret,256)
  return expand(raw,'wrap/'+aad)
}
const ecdsa = {name:'ECDSA',hash:'SHA-256'}
export async function sign(priv, message) {
  const k = await sub.importKey('pkcs8',bytes(priv),p256(true),false,['sign'])
  return b64(await sub.sign(ecdsa,k,utf(message)))
}
export async function verify(pub, signature, message) {
  try {
    const k = await sub.importKey('raw',bytes(pub),p256(true),false,['verify'])
    return await sub.verify(ecdsa,k,bytes(signature),utf(message))
  } catch { return false }
}
export function profileOf(vault) {
  return {uid:vault.uid, epoch:vault.epoch, root:vault.owner.pub, sms:vault.sms.pub, notice:vault.notice.pub}
}
export const profileText = p => json(['MsgSync/2/profile',p.uid,p.epoch,p.root,p.sms,p.notice])
export async function identity(uid=uuid()) {
  const [owner,sms,notice]=await Promise.all([pair(true),pair(),pair()])
  return {uid,epoch:uuid(),owner,sms,notice}
}
export async function rotate(vault,now=Date.now()) {
  const next=await identity(vault.uid)
  const past=(vault.previous||[]).filter(p=>p.until>now)
  // Retain only the old decryption keys and public verification key. Never retain signing authority.
  const current={root:vault.owner.pub,sms:vault.sms.priv,notice:vault.notice.priv,until:now+31*86400000}
  return {...next,epoch:vault.epoch,previous:[current,...past]}
}
export const changeText=(ticket,next)=>json(['MsgSync/2/change',ticket,next.proof,next.recovery,
  profileText(next.boxes.profile),next.boxes.master,next.boxes.mailbox,next.boxes.rescue])
export async function protect(name, keys, vault, code=token()) {
  const profile=profileOf(vault)
  const aad=profileText(profile)
  const recovery=await rescueKeys(name,code)
  const full=utf(json(vault))
  const previous=(vault.previous||[]).map(({root,sms,until})=>({root,sms,until}))
  const mailbox=utf(json({uid:vault.uid,epoch:vault.epoch,root:vault.owner.pub,sms:vault.sms,previous}))
  const boxes = {
    profile, master:await seal(keys.master,full,'owner/'+aad),
    mailbox:await seal(keys.mailbox,mailbox,'web/'+aad),
    rescue:await seal(recovery.key,full,'rescue/'+aad)
  }
  if(boxes.master.length>20000||boxes.mailbox.length>14000)throw Error('rotation_limit')
  return {code, boxes, proof:keys.proof, recovery:recovery.proof}
}
export async function unlock(boxes,keys,scope='master') {
  const aad=profileText(boxes.profile)
  const [key,label] = scope==='rescue'?[keys.key,'rescue']:scope==='mailbox'?[keys.mailbox,'web']:[keys.master,'owner']
  const v=JSON.parse(dec.decode(await unseal(key,boxes[scope],label+'/'+aad)))
  if(v.uid!==boxes.profile.uid || v.epoch!==boxes.profile.epoch ||
      (v.owner?.pub||v.root)!==boxes.profile.root || v.sms.pub!==boxes.profile.sms) throw Error('invalid_identity')
  return v
}
export async function device(platform,role='owner',scope='both') {
  const [key,signer] = await Promise.all([pair(),pair(true)])
  return {key,signer,info:{id:uuid(),platform,role,scope,key:key.pub,sign:signer.pub}}
}
export const certificateText = (p,d) => json(['MsgSync/2/device',p.uid,p.epoch,d.id,d.platform,d.role,d.scope,d.key,d.sign,d.until||0])
export async function certify(vault,info) {
  return {...info,cert:await sign(vault.owner.priv,certificateText(vault,info))}
}
export const approved = (profile,d) => verify(profile.root,d.cert,certificateText(profile,d))
export async function lanSecret(profile,local,other) {
  if(!['owner','linked'].includes(other.role) || other.platform==='web' || other.id===local.info.id ||
      !await approved(profile,other))throw Error('untrusted_target')
  const pair=[local.info.id,other.id].sort()
  return b64(await agree(local.key.priv,other.key,json(['MsgSync/2/lan',profile.uid,profile.epoch,...pair])))
}
export function permits(d,kind) {
  if (kind==='clip') return d.role!=='guest' && d.role!=='web' && d.clip===true
  return d.scope==='both'||d.scope===kind
}
export const packetText = p => json(['MsgSync/2/sign',p.uid,p.epoch,p.kid,p.id,p.from,p.kind,p.at,p.epk,p.cipher,
  Object.keys(p.boxes).sort().map(id=>[id,p.boxes[id]])])
function associated(p) { return json(['MsgSync/2/event',p.uid,p.epoch,p.kid,p.id,p.from,p.kind,p.at,p.epk]) }

// Each event gets a new content key, even across revisions of one notification.
export async function pack(profile,local,event,recipients,archive=false) {
  if (!['sms','notice','clip'].includes(event.kind) || !event.id || !Number.isSafeInteger(event.at)) throw Error('bad_event')
  const ephemeral=await pair()
  const p={uid:profile.uid,epoch:profile.epoch,kid:profile.root,id:event.id,from:local.info.id,kind:event.kind,
    at:event.at,epk:ephemeral.pub,boxes:{},cipher:'',signature:''}
  const aad=associated(p)
  const cek=random(32)
  p.cipher=await seal(cek,utf(json(event)),aad)
  const targets=[]
  for (const d of recipients) {
    if (!permits(d,p.kind) || !(await approved(profile,d))) throw Error('untrusted_target')
    targets.push([d.id,d.key])
  }
  if (archive && p.kind!=='clip') targets.push([p.kind,profile[p.kind]])
  if (!targets.length) throw Error('no_target')
  await Promise.all(targets.map(async ([id,pub])=>{
    const label=aad+'/'+id
    p.boxes[id]=await seal(await agree(ephemeral.priv,pub,label),cek,label)
  }))
  p.signature=await sign(local.signer.priv,packetText(p))
  return p
}
export async function unpack(profile,local,vault,packet,source) {
  const p=packet
  const past=p.kid===profile.root?null:vault?.previous?.find(k=>k.root===p.kid&&k.until>Date.now())
  if(p.kid!==profile.root&&(!past || p.kind==='clip' || !p.boxes[p.kind]))throw Error('no_access')
  const signer=past?{...profile,root:past.root}:profile
  if (p.uid!==profile.uid || p.epoch!==profile.epoch || p.from!==source.id ||
      !['owner','linked'].includes(source.role) || source.platform==='web' ||
      (p.kind!=='clip'&&!permits(source,p.kind)) || !(await approved(signer,source)) ||
      !await verify(source.sign,p.signature,packetText(p))) throw Error('bad_signature')
  const aad=associated(p)
  const direct = !past&&!!p.boxes[local.info.id]
  const id=direct?local.info.id:p.kind
  const privateKey=direct?local.key.priv:past?past[p.kind]:vault?.[p.kind]?.priv
  if(!permits(local.info,p.kind) || !privateKey || !p.boxes[id] || (!direct && p.kind==='clip')) throw Error('no_access')
  const label=aad+'/'+id
  const cek=await unseal(await agree(privateKey,p.epk,label),p.boxes[id],label)
  const e=JSON.parse(dec.decode(await unseal(cek,p.cipher,aad)))
  if(e.id!==p.id || e.kind!==p.kind || e.at!==p.at) throw Error('bad_payload')
  return {...e,from:p.from}
}

// QR approval sends only an authenticated directory anchor to the one-time key.
export async function grant(localKey,info,profile,challenge) {
  const ep=await pair()
  const label=json(['MsgSync/2/qr',challenge,info.id,info.key,info.role,info.scope])
  const box=await seal(await agree(ep.priv,info.key,label),utf(json(profile)),label)
  return {epk:ep.pub,box,proof:await sign(localKey, json([label,ep.pub,box]))}
}
export async function acceptGrant(local,g,challenge) {
  const d=local.info
  const label=json(['MsgSync/2/qr',challenge,d.id,d.key,d.role,d.scope])
  const p=JSON.parse(dec.decode(await unseal(await agree(local.key.priv,g.epk,label),g.box,label)))
  if(!await verify(p.root,g.proof,json([label,g.epk,g.box]))) throw Error('invalid_grant')
  return p
}
