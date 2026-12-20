import {host,native,platform} from './bridge.mjs'
import {request} from './account.mjs'
import {capture,codeOf,fresh,receive,prune,validClip,canDeliver} from './ledger.mjs'
import {pack,unpack,permits,profileText,lanSecret} from './crypto.mjs'

const labels={android:'Android 手机',windows:'Windows 电脑',web:'浏览器'}
export const deviceName=d=>d?.label||labels[d?.platform]||'其他设备'
export const isGuest=s=>s?.local.info.role==='guest'
export const personal=s=>s?.local.info.role==='owner'
export const canSend=s=>native&&!!s&&!isGuest(s)
export const onlineMode=s=>s && !(s.settings.ultra && runtime.asleep)
const isTemporary=err=>!err.status||[408,429,503,500,502,504].includes(err.status)

class Runtime {
  session=null
  status='offline'
  caps={}
  ready=false
  asleep=false
  listeners=new Set()
  count=0
  changed=()=>{this.count++;for(const fn of this.listeners)fn()}
  subscribe=fn=>{this.listeners.add(fn);return ()=>this.listeners.delete(fn)}
  snapshot=()=>this.count
  serial=Promise.resolve()
  retry=2000
  liveIds=new Map()
  show(text) {
    this.toast=text
    clearTimeout(this.toastTimer)
    this.toastTimer=setTimeout(()=>{this.toast='';this.changed()},3100)
    this.changed()
  }
  async boot(){
    window.addEventListener('host',e=>this.onHost(e.detail).catch(()=>this.show('本机操作失败，请检查权限和存储空间')))
    window.addEventListener('online',()=>this.refresh(true))
    window.addEventListener('offline',()=>{this.disconnect();this.status='offline';this.changed()})
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden && this.session && !this.asleep)this.refresh()
    })
    window.addEventListener('pagehide',()=>{
      if(!native&&this.session) {
        request('auth/logout',{},this.session.token,'POST',true).catch(()=>{})
        this.clear()
      }
    })
    const data=await host('init')
    this.caps=data?.caps||{}
    this.asleep=!!data?.asleep
    this.ready=true
    if(data?.session && !isGuest(data.session)&&data.session.expires>Date.now()) {
      await this.start(data.session,true)
    }else{
      if(data?.session)await host('clear')
      this.changed()
    }
  }
  async start(s,restored=false) {
    this.disconnect()
    this.session=s
    if(s.settings.lanOnly||s.settings.ultra)s.settings.clip=false
    s.local.info.clip=!!s.settings.clip
    this.liveIds.clear()
    this.status='connecting'
    this.retry=2000
    if(!restored&&native&&!isGuest(s)) {
      const history=await host('history',s.user.profile.uid+'/'+s.user.profile.epoch)
      if(history?.items) {
        s.ledger.items=history.items
        s.ledger.sent=history.sent||[]
      }
    }
    this.assert(s)
    await this.save(s)
    this.changed()
    clearTimeout(this.expiry)
    const expire=()=>{
      if(this.session!==s)return
      const remaining=s.expires-Date.now()
      if(remaining<=0){this.logout();return}
      this.expiry=setTimeout(expire,Math.min(remaining,2147483647))
    }
    expire()
    if(native&&!isGuest(s)) {
      if(s.settings.lan)await this.lanConfig(s)
      await this.drain(s)
    }
    this.refresh(true)
  }
  assert(s) {
    if(s!==this.session||!s||s.expires<=Date.now())throw Error('obsolete')
  }
  async api(s,path,data,method) {
    this.assert(s)
    try{
      const res=await request(path,data,s.token,method)
      this.assert(s)
      return res
    }catch(err){
      if(err.status===401&&this.session===s){await this.clear();this.show('授权已失效，请重新登录')}
      throw err
    }
  }
  async save(s,owner=s) {
    this.assert(owner)
    if(native&&!isGuest(s))await host('save',s)
    this.assert(owner)
  }
  async clear(){
    const s=this.session
    this.session=null
    clearTimeout(this.lanTimer)
    this.disconnect()
    this.serial=Promise.resolve()
    clearTimeout(this.expiry)
    this.liveIds.clear()
    this.changed()
    if(native && s)await host('clear')
  }
  async logout(){
    const s=this.session
    const sent=s&&request('auth/logout',{},s.token,'POST',true).catch(()=>null)
    await this.clear()
    if(sent && !await sent)this.show('本机已退出。离线时请在其他设备移除此会话。')
  }
  disconnect(){
    clearTimeout(this.timer)
    clearTimeout(this.handshake)
    this.connecting=null
    if(this.ws){this.ws.onclose=null;this.ws.close();this.ws=null}
  }
  fail(s,err) {
    if(this.session!==s||!s||err.message==='obsolete')return
    this.status=isTemporary(err)?'offline':'error'
    this.lastError=err.message
    this.changed()
    if(!onlineMode(s) || !isTemporary(err))return
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>this.refresh(),this.retry*(0.8+Math.random()*0.4))
    this.retry=Math.min(this.retry*2,s.settings.ultra?900000:300000)
  }
  async onHost({event,value}){
    if(event==='storage'){this.show('设备存储失败，请检查剩余空间');return}
    if(event==='caps'){this.caps=value;this.changed();return}
    const s=this.session
    if(!s)return
    if(event==='sleep') {
      this.asleep=true
      if(isGuest(s))return this.logout()
      if(s.settings.ultra){this.disconnect();this.status='paused';this.changed()}
    }
    if(event==='wake') {
      this.asleep=false
      this.caps=await host('caps')
      await this.drain(s)
      this.refresh(true)
    }
    if(event==='queued')await this.drain(s)
    if(event==='clip' && s.settings.clip&&!s.settings.ultra&&!s.settings.lanOnly)await this.clip(value)
    if(event==='lan'&&s.settings.lan&&!s.settings.ultra)await this.acceptLan(s,value)
    if(event==='network')this.refresh(true)
  }
  // Mutations are ordered per session. A logout invalidates all pending work before touching another profile.
  run(s,fn) {
    const p=this.serial.then(()=>{this.assert(s);return fn()})
    this.serial=p.catch(()=>{})
    return p
  }
  async drain(s) {
    if(!canSend(s))return
    const taken=await this.run(s,async()=>{
      const list=await host('pending')
      this.assert(s)
      if(!list?.length)return false
      const l=structuredClone(s.ledger)
      for(const msg of list) {
        if(msg.account!==s.user.profile.uid||msg.device!==s.local.info.id||l.sent.some(e=>e.id===msg.id))continue
        capture(l,msg,s.settings)
      }
      await this.save({...s,ledger:l},s)
      s.ledger=l
      await host('ack',list.map(m=>m.id))
      this.changed()
      return true
    })
    if(taken||s.ledger.outbox.length)this.flush(s).catch(e=>this.fail(s,e))
    else if(this.asleep && s.settings.ultra)await host('idle',0)
  }
  async lanConfig(s) {
    this.assert(s)
    clearTimeout(this.lanTimer)
    const keys={}
    const now=Date.now()
    const until=Math.min(s.expires,(s.directoryAt||0)+15*60000)
    const enabled=s.settings.lan&&!s.settings.ultra
    let expires=until
    if(enabled&&until>now) {
      for(const d of s.devices) {
        if(d.platform==='web'||d.role==='guest'||d.id===s.local.info.id||d.expires<=now)continue
        keys[d.id]=await lanSecret(s.user.profile,s.local,d)
        expires=Math.min(expires,d.expires)
      }
    }
    this.assert(s)
    if(enabled!==!!(s.settings.lan&&!s.settings.ultra))return
    if(!await host('lanConfig',{keys,expires}))this.show('局域网监听不可用，请检查网络及端口')
    if(enabled && s===this.session) {
      this.lanTimer=setTimeout(()=>this.directory(s).catch(e=>this.fail(s,e)),Math.max(60000,expires-Date.now()-60000))
    }
  }
  async directory(s) {
    if(isGuest(s))return
    if(this.discover?.s===s)return this.discover.task
    const task=this.fetchDirectory(s)
    this.discover={s,task}
    try{await task}finally{if(this.discover?.task===task)this.discover=null}
  }
  async fetchDirectory(s) {
    const res=await this.api(s,'devices')
    if(profileText(res.user.profile)!==profileText(s.user.profile))throw Error('invalid_identity')
    if(res.user.version<s.user.version)return
    s.user=res.user
    s.devices=res.devices
    s.directoryAt=Date.now()
    if(native&&s.settings.lan)await this.lanConfig(s)
    this.changed()
  }
  async refresh(force=false){
    const s=this.session
    if(!s)return
    if(!onlineMode(s)){
      if(s.ledger.outbox.length) this.flush(s).catch(err=>this.fail(s,err))
      return
    }
    if(navigator.onLine===false){
      this.status='offline';this.changed()
      if(s.settings.lan)this.flush(s).catch(err=>this.fail(s,err))
      return
    }
    if(force)this.retry=2000
    clearTimeout(this.timer)
    try{
      if(!this.ws && !this.connecting) {
        const pending=this.api(s,'socket',{})
        this.connecting=pending
        let ticket
        try{({ticket}=await pending)}finally{if(this.connecting===pending)this.connecting=null;else return}
        this.assert(s)
        const ws=new WebSocket(location.origin.replace(/^http/,'ws')+'/ws',['msgsync-v2','t.'+ticket])
        this.ws=ws
        let ready=false
        this.handshake=setTimeout(()=>{if(this.ws===ws&&!ready)ws.close()},12000)
        ws.onmessage=ev=>{
          if(this.ws!==ws||this.session!==s)return
          const msg=JSON.parse(ev.data)
          if(msg.type==='ready'){
            clearTimeout(this.handshake)
            ready=true
            this.status='online'
            this.retry=2000
            this.changed()
            this.sync(s,true).catch(err=>this.fail(s,err))
          }else if(msg.type==='presence'&&!isGuest(s)){
            const peer=s.devices.find(d=>d.id===msg.device)
            if(peer){peer.online=msg.online;this.changed()}
            else if(msg.online)this.directory(s).catch(e=>this.fail(s,e))
          }else if(msg.type==='sync')this.sync(s,false).catch(err=>this.fail(s,err))
          else if(msg.type==='devices')this.directory(s).catch(e=>this.fail(s,e))
          else if(msg.type==='live')this.live(s,JSON.parse(msg.payload)).catch(()=>{})
        }
        ws.onclose=ev=>{
          if(this.ws!==ws)return
          clearTimeout(this.handshake)
          this.ws=null
          if(ev.code===4001){this.clear();this.show('本设备的访问已结束');return}
          if(ev.code===4002){this.clear();return}
          if(!ready&&!isGuest(s))this.sync(s,true).catch(e=>this.fail(s,e))
          this.fail(s,Error('disconnected'))
        }
        return
      }
      if(this.connecting||this.ws?.readyState!==1)return
      if(force||this.status!=='online')await this.sync(s,true)
      else await this.sync(s,false)
    }catch(err){this.fail(s,err)}
  }
  async sync(s,full) {
    if(isGuest(s))return
    if(full)await this.directory(s)
    await Promise.all([this.pull(s,full),this.flush(s)])
    if(this.ws?.readyState===1){this.status='online';this.retry=2000;this.changed()}
  }
  async pull(s,catchingUp=false) {
    if(this.pulling===s){this.again=s;return}
    this.pulling=s
    try {
      let more=true
      while(more && onlineMode(s)){
        this.again=null
        const page=await this.api(s,'events?after='+s.ledger.after)
        await this.run(s,async()=>{
          const l=structuredClone(s.ledger)
          for(const row of page.rows) {
            try{
              const e=await unpack(s.user.profile,s.local,s.vault,row.packet,row.source)
              e.device=deviceName(row.source)
              receive(l,e,row.seq,s.local.info.id,{silent:catchingUp||!native})
            }catch(err){
              if(!['bad_signature','bad_event','bad_box','bad_payload','no_access'].includes(err.message)&&
                !['OperationError','DataError','InvalidCharacterError'].includes(err.name))throw err
              l.invalid=(l.invalid||0)+1
              l.after=Math.max(l.after,row.seq)
            }
          }
          if(page.gap)l.gap=true
          prune(l)
          if(page.rows.length||page.gap) {
            await this.save({...s,ledger:l},s)
            s.ledger=l
            this.changed()
          }
          if(native)await this.remind(s)
        })
        more=page.more||this.again===s
      }
    }finally{if(this.pulling===s)this.pulling=null}
  }
  async remind(s) {
    for (const [key,e] of Object.entries(s.ledger.pending)) {
      this.assert(s)
      if(e.op==='remove'||(s.settings.notify && fresh(e.at))) {
        const otp=codeOf(e.body)
        await host('notify',{...e,otp,auto:!!(otp&&s.settings.otp),preview:s.settings.preview})
      }
      delete s.ledger.pending[key]
      await this.save(s)
    }
  }
  async flush(s) {
    const eligible=row=>canDeliver(row,s.settings)
    if(!canSend(s) || this.sending===s || !s.ledger.outbox.some(eligible))return
    this.sending=s
    try {
      let cloudError
      try{
        if(navigator.onLine===false)throw Error('offline')
        if(!s.directoryAt||Date.now()-s.directoryAt>2000||s.settings.lan)await this.directory(s)
      }catch(err){
        if(!s.settings.lan || !isTemporary(err) || !s.directoryAt ||
           Date.now()-s.directoryAt>15*60000 || s.directoryAt>Date.now())throw err
        cloudError=err
      }
      while(s.ledger.outbox.some(eligible)) {
        this.assert(s)
        const out=s.ledger.outbox.find(eligible)
        const e=out.event
        const select=d=>d.id!==s.local.info.id && d.role!=='web'&& d.expires>Date.now() && permits(d,e.kind)&&
          (!out.lanOnly||d.platform!=='web')&&
          (!out.targets.length||out.targets.includes(d.id))
        const targets=s.devices.filter(d=>select(d)&&d.role!=='guest')
        const guests=s.devices.filter(d=>select(d)&&d.role==='guest')
        const broadcast=!out.targets.length&&!out.lanOnly
        try{
          if(out.targets.some(x=>!targets.some(d=>d.id===x)) || (out.lanOnly&&!targets.length))throw Object.assign(Error('targets_changed'),{status:409})
          if(!out.packet){
            const packet=await pack(s.user.profile,s.local,e,targets,broadcast)
            await this.run(s,async()=>{
              const row=s.ledger.outbox.find(x=>x.event.id===e.id)
              if(!row)return
              row.packet=packet
              out.packet=packet
              await this.save(s)
            })
          }
          if(!eligible(out))continue
          if(guests.length&&fresh(e.at)&&Date.now()-e.at<=15000&&!out.liveSent&&!out.lanOnly) {
            out.liveSent=true
            this.sendLive(s,e,guests).catch(()=>{})
          }
          const peers=targets.filter(d=>d.platform!=='web')
          const permitted=Object.keys(out.packet.boxes).every(id=>id===e.kind||targets.some(d=>d.id===id))
          const lan=s.settings.lan&&!s.settings.ultra&&peers.length&&permitted&&
            Date.now()-s.directoryAt<900000?host('lan',{packet:out.packet,source:s.local.info,targets:peers.map(d=>d.id)}):null
          if(out.lanOnly){
            if(!lan || !await lan)throw Error('lan_offline')
          }else{
            lan?.catch(()=>{})
            if(cloudError)throw cloudError
            await this.api(s,'events',{packet:out.packet})
          }
          await this.run(s,async()=>{
            s.ledger.outbox=s.ledger.outbox.filter(x=>x.event.id!==e.id)
            await this.save(s)
            this.changed()
          })
        }catch(err){
          if(isTemporary(err))throw err
          await this.run(s,async()=>{
            const row=s.ledger.outbox.find(x=>x.event.id===e.id)
            if(!row)return
            if(err.message==='targets_changed' && broadcast && !row.rebuilt){
              row.packet=null
              row.rebuilt=true
              await this.directory(s)
            }else row.error=err.message
            await this.save(s)
            this.changed()
          })
        }
      }
    } finally {
      if(this.sending===s)this.sending=null
      if(native)host('idle',s.ledger.outbox.length).catch(()=>{})
    }
  }
  async acceptLan(s,{packet,source,receipt}){
    const trusted=s.devices.find(d=>d.id===source.id&&d.expires>Date.now() && d.cert===source.cert)
    if(!trusted||!s.directoryAt||Date.now()-s.directoryAt>900000||packet.kind==='clip'||!packet.boxes[s.local.info.id]||
        packet.at>Date.now()+30000||Date.now()-packet.at>(packet.kind==='sms'?30:7)*86400000)return
    const e=await unpack(s.user.profile,s.local,null,packet,source)
    await this.run(s,async()=>{
      const l=structuredClone(s.ledger)
      receive(l,{...e,device:deviceName(source)},0,s.local.info.id)
      await this.save({...s,ledger:l},s)
      s.ledger=l
      this.changed()
      await host('lanAck',receipt)
      await this.remind(s)
    })
  }
  async sendLive(s,e,devices) {
    const packet=await pack(s.user.profile,s.local,e,devices,false)
    if(s.settings.lanOnly||(e.kind==='clip'&&!validClip(e,s.settings)))return 0
    const {online}=await this.api(s,'events',{packet,live:true})
    return online
  }
  async clip(body) {
    const s=this.session
    if(!canSend(s)||!s.settings.clip||s.settings.ultra||s.settings.lanOnly)return 0
    const e=capture(s.ledger,{kind:'clip',body},s.settings)
    if(!e)return 0
    await this.directory(s)
    const ds=s.devices.filter(d=>d.id!==s.local.info.id&&d.online&&permits(d,'clip')&&
      (!s.settings.targets.length||s.settings.targets.includes(d.id)))
    if(!ds.length)return 0
    return this.sendLive(s,e,ds)
  }
  async live(s,{packet,source}) {
    if(this.liveIds.has(packet.id))return
    const e=await unpack(s.user.profile,s.local,null,packet,source)
    this.assert(s)
    if(this.liveIds.has(e.id))return
    this.liveIds.set(e.id,Date.now())
    for(const [id,at] of this.liveIds)if(at<Date.now()-60000)this.liveIds.delete(id)
    if(isGuest(s)&&e.kind!=='clip'&&Math.abs(Date.now()-e.at)<18000){
      receive(s.ledger,{...e,device:deviceName(source)},0,s.local.info.id,{silent:true})
      this.changed()
    }
    if(native&&validClip(e,s.settings)&&!s.settings.ultra)await host('clip',e.body)
  }
  async settings(patch){
    const s=this.session
    if(!s||isGuest(s))return
    if(typeof patch.spacious==='boolean'&&Object.keys(patch).length===1){
      return this.run(s,async()=>{
        const settings={...s.settings,spacious:patch.spacious}
        await this.save({...s,settings},s)
        s.settings=settings
        this.changed()
      })
    }
    if((s.settings.lanOnly&&(patch.ultra||patch.lan===false)) ||
       (patch.lanOnly&&(!s.settings.lan||s.settings.ultra)))return this.show('请先单独调整局域网发送范围')
    if(patch.lanOnly||(patch.clip&&(s.settings.lanOnly||s.settings.ultra)))patch.clip=false
    if(patch.ultra)Object.assign(patch,{clip:false,lan:false,lanOnly:false})
    if(patch.clip!==undefined) {
      if(patch.clip)await this.api(s,'devices',{clip:true},'PATCH')
      else this.api(s,'devices',{clip:false},'PATCH').catch(()=>{})
    }
    await this.run(s,async()=>{
      if(patch.clip&&(s.settings.lanOnly||s.settings.ultra))patch.clip=false
      Object.assign(s.settings,patch)
      s.local.info.clip=!!s.settings.clip
      if(patch.notices===false)s.ledger.instances={}
      await this.save(s)
      this.changed()
    })
    if(patch.lan!==undefined){
      if(patch.lan)await this.directory(s)
      else await this.lanConfig(s)
    }
    if(patch.ultra!==undefined)this.refresh(true)
    if(patch.lanOnly!==undefined||patch.lan!==undefined)this.flush(s).catch(e=>this.fail(s,e))
  }
  async star(s,event,starred){
    if(isGuest(s))return false
    return this.run(s,async()=>{
      const items=[...s.ledger.items]
      const i=items.findIndex(x=>x.item===event.item&&x.from===event.from)
      if(i<0)return false
      items[i]={...items[i],starred}
      const ledger={...s.ledger,items}
      await this.save({...s,ledger},s)
      s.ledger=ledger
      this.changed()
      return true
    })
  }
  async clearHistory(){
    const s=this.session
    await this.run(s,async()=>{
      s.ledger.items=[]
      s.ledger.sent=[]
      s.ledger.pending={}
      s.ledger.invalid=0
      s.ledger.gap=false
      await this.save(s)
      this.changed()
    })
  }
}
export const runtime=new Runtime()
