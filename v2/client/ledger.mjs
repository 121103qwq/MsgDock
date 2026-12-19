import {uuid} from './crypto.mjs'

export function emptyLedger() {
  return {after:0,seen:{},versions:{},items:[],pending:{},outbox:[],instances:{},sent:[],gap:false}
}
export function codeOf(text) {
  const clue = '(?:验证码|校验码|动态码|动态密码|安全码|登录码|一次性密码|verification\\s+code|one[- ]time\\s+(?:code|password)|\\bOTP\\b|security code|login code)'
  const after = text.match(new RegExp(clue+'[^\\d\\n]{0,18}(\\d{4,8})(?!\\d)','i'))
  const before = text.match(new RegExp('(?:^|\\D)(\\d{4,8})[^\\d\\n]{0,18}'+clue,'i'))
  return after?.[1] || before?.[1] || ''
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
  state.items=state.items.filter(x=>x.item!==e.item || x.from!==e.from)
  delete state.pending[key]
  if(e.op==='upsert') {
    state.items.unshift(e)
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
export function filtered(items,query,codesOnly) {
  const q=query.trim().toLocaleLowerCase()
  return items.filter(e=>(!codesOnly || codeOf(e.body)) && (!q || [e.title,e.body,e.app,e.appLabel].join(' ').toLocaleLowerCase().includes(q)))
}
