import {uuid} from './crypto.mjs'

export function emptyLedger() {
  return {after:0,seen:{},versions:{},items:[],pending:{},outbox:[],instances:{},sent:[],gap:false}
}
const otpHint = /(?:验证码|校验码|动态码|动态密码|安全码|登录码|一次性密码|verification\s+code|one[- ]time\s+(?:code|password)|\bOTP\b|security code|login code)/i
const otpAfter = new RegExp(otpHint.source+'[^\\d\\n]{0,18}(\\d{4,8})(?!\\d)','i')
const otpBefore = new RegExp('(?:^|\\D)(\\d{4,8})[^\\d\\n]{0,18}'+otpHint.source,'i')
const pickupHint=/(?:取件码|取货码|提货码|取餐码|取餐号|凭[^\n，。]{1,18}取(?:件|货|餐))/
export function codeOf(text) {
  // This path is also used by automatic clipboard and system notifications.
  // A mixed-purpose message is safer to leave to a manual copy.
  if(pickupHint.test(text))return ''
  return otpAfter.exec(text)?.[1] || otpBefore.exec(text)?.[1] || ''
}
const pickupValue=/(?:[A-Za-z]{0,2}\d{2,8}|[A-Za-z]?\d{1,3}(?:[-－]\d{1,5}){1,2})/
const pickupAfter=new RegExp('(取件码|取货码|提货码|取餐码|取餐号)\\s*(?:是|为)?[：:\\s【\\[「“]*('+pickupValue.source+')(?![A-Za-z0-9－-])','g')
const pickupBefore=new RegExp('凭\\s*[【\\[「“]?('+pickupValue.source+')[】\\]」”]?\\s*取(件|货|餐)','g')
export function pickupOf(text) {
  if(!pickupHint.test(text)||otpHint.test(text))return null
  const found=new Map()
  for(const match of text.matchAll(pickupAfter)){
    // Unlabelled alternatives after a code make a single copy target ambiguous.
    const tail=text.slice(match.index+match[0].length,match.index+match[0].length+24)
    if(/^[】\]」”]?\s*(?:[、/，,;；+]|或|和|以及|及|与|还有)\s*[【\[「“]?[A-Za-z]{0,2}\d{2}/.test(tail))return null
    found.set(match[2],match[1])
  }
  for(const [,value,kind] of text.matchAll(pickupBefore))found.set(value,'取'+kind+'码')
  if(found.size!==1)return null
  const [[value,label]]=found
  if(value.length>10 || (value.length<3&&!label.includes('餐')))return null
  return {label,value}
}
export function fresh(at,now=Date.now()) { return at >= now-120000 && at <= now+30000 }
export function validClip(e,settings,now=Date.now()) {
  return settings.clip && !settings.guest && !settings.lanOnly && !settings.ultra &&
    !e.sensitive && !e.mirror && e.kind==='clip' &&
    typeof e.body==='string' && e.body.length>0 && e.body.length<=4096 && e.at>=now-15000 && e.at<=now+3000
}
// Keep the native source key private. Reused keys start a new instance after removal.
export function capture(state,input,settings) {
  const {kind,app='',title='',body='',key,op='upsert',at=Date.now(),id=uuid()}=input
  if (input.mirror || input.sensitive || !['sms','notice','clip'].includes(kind)) return
  if(kind==='sms' && !settings.sms) return
  if(kind==='clip') return validClip({...input,at},settings)?{id,kind,body,at}:undefined
  if(kind==='notice' && (!key || !settings.notices || (settings.sms && input.smsApp) ||
      (!settings.apps.includes(app) && !state.instances['k:'+key]))) return
  const previous = kind==='notice'?state.instances['k:'+key]:null
  if (op==='remove' && !previous) return
  if (previous && op!=='remove' && previous.title===title && previous.body===body) return
  const e={id,kind,app,appLabel:input.appLabel||app,title,body,op,at,item:previous?.item||id,revision:(previous?.revision||0)+1}
  if (kind==='notice') {
    if (op==='remove') delete state.instances['k:'+key]
    else {
      if (!settings.apps.includes(app)) return
      state.instances['k:'+key]=e
    }
  }
  // Keep the route captured by the native queue, including after offline restarts.
  const targets=input.targets?.length ? input.targets : settings.targets
  state.outbox.push({event:e,targets:[...targets],lanOnly:!!(input.lanOnly||settings.lanOnly)})
  state.sent=[e,...state.sent.filter(x=>x.item!==e.item)].slice(0,500)
  return e
}
export function canDeliver(row,settings) {
  return !row.error && (row.lanOnly ? settings.lan&&!settings.ultra : !settings.lanOnly)
}
export function receive(state,e,seq,self,{silent=false,now=Date.now()}={}) {
  if (e.kind==='clip' || !['sms','notice'].includes(e.kind) || !['upsert','remove'].includes(e.op) ||
      !Number.isSafeInteger(e.revision) || e.revision<1 || !Number.isSafeInteger(e.at) ||
      ![e.title,e.body,e.app,e.appLabel??'',e.item,e.from,e.id].every(v=>typeof v==='string'&&v.length<=16384)) throw Error('bad_event')
  const key=e.from+':'+e.item
  const mark=e.from+':'+e.id
  if (seq>state.after) state.after=seq
  // An outgoing event already has an entry in the sent ledger.
  if (self===e.from) return false
  if (state.seen[mark] || state.versions[key]?.revision>=e.revision) return false
  state.seen[mark]=now
  state.versions[key]={revision:e.revision,at:now}
  const previous=state.items.find(x=>x.item===e.item&&x.from===e.from)
  state.items=state.items.filter(x=>x!==previous)
  delete state.pending[key]
  if(e.op==='upsert') {
    // A star is part of local history only. Never take it from a sender.
    state.items.unshift({...e,starred:previous?.starred===true})
    if(state.items.length>1000) state.items.length=1000
  }
  if (e.op==='remove' || (!silent && fresh(e.at,now))) state.pending[key]=e
  return true
}
export function prune(s,now=Date.now()) {
  const threshold=now-32*86400000
  for(const [key,at] of Object.entries(s.seen)) if(at<threshold) delete s.seen[key]
  for(const [key,v] of Object.entries(s.versions)) if(v.at<threshold) delete s.versions[key]
}
export function filtered(items,query,codesOnly,sourceName) {
  const q=query.trim().toLocaleLowerCase()
  return items.filter(e=>(!codesOnly || codeOf(e.body)) && (!q || [e.title,e.body,e.app,e.appLabel,sourceName?.(e)].join(' ').toLocaleLowerCase().includes(q)))
}
