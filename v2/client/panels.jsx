import {useEffect,useRef,useState} from 'react'
import {ChevronRight,Trash2,ShieldCheck,Check,ScanLine,Send} from 'lucide-react'
import jsQR from 'jsqr'
import {host,platform,native} from './bridge.mjs'
import {inspectLink} from './account.mjs'
import {Button,Action,Back,Field,Modal,Tabs,Toggle,guard,explain} from './ui.jsx'
import {deviceTitle,DeviceGlyph} from './inbox.jsx'
import {Recover} from './auth.jsx'
import {runtime as rt,personal,deviceName} from './runtime.mjs'
import {canDeliver} from './ledger.mjs'


const info=d=>(d.role==='guest'?'临时使用':d.role==='linked'?'扫码授权':d.role==='web'?'浏览器':'个人设备')+' · '+(d.scope==='both'?'短信和通知':d.scope==='sms'?'仅短信':'仅通知')
const patch=s=>rt.settings(s)
export function Line({title,caption,onClick,end,danger=false}){
 const Tag=onClick?'button':'div'
 return <Tag className={'setting'+(danger?' danger':'')} onClick={onClick?guard(onClick):undefined}>
   <div><strong>{title}</strong>{caption&&<p>{caption}</p>}</div>{end||(onClick?<ChevronRight size={18}/>:null)}
 </Tag>
}
function Confirm({title,text,action='确认',run,close}){
 return <Modal title={title} onClose={close}><p>{text}</p>
  <div className="actions"><Button autoFocus onClick={close}>取消</Button><Button primary onClick={async()=>{await run();close()}}>{action}</Button></div>
 </Modal>
}

function Scan({s,close}) {
 const ref=useRef()
 const [error,fail]=useState(''),[link,setLink]=useState(null)
 const [payload,set]=useState('')
 async function inspect(raw) {
   try {setLink(await inspectLink(s,raw));fail('')}catch(e){fail(explain(e))}
 }
 useEffect(()=>{
   if(link)return
   let stop=false,stream,timer
   async function scan(){
     if(platform==='android')await host('permission','camera')
     stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:820}},audio:false})
     if(stop){stream.getTracks().forEach(t=>t.stop());return}
     const v=ref.current
     v.srcObject=stream
     await v.play()
     const canvas=document.createElement('canvas')
     const ctx=canvas.getContext('2d',{willReadFrequently:true})
     async function check(){
       if(stop)return
       if(v.videoWidth){
         canvas.width=Math.min(720,v.videoWidth);canvas.height=Math.round(canvas.width*v.videoHeight/v.videoWidth)
         ctx.drawImage(v,0,0,canvas.width,canvas.height)
         const {data,width,height}=ctx.getImageData(0,0,canvas.width,canvas.height)
         const result=jsQR(data,width,height,{inversionAttempts:'dontInvert'})
         if(result?.data?.startsWith('msgsync:2:')){await inspect(result.data);return}
       }
       timer=setTimeout(check,170)
     }
     check()
   }
   scan().catch(()=>fail('无法使用摄像头。请检查权限，也可粘贴本机扫码得到的内容。'))
   return()=>{stop=true;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop())}
 },[link])
 return <Modal title={link?'允许此设备登录？':'扫一扫'} onClose={close}>
  {link?<div className="stack">
    <div className="confirm-device"><DeviceGlyph type={link.device.platform} size={36}/><div><h3>{deviceName(link.device)}</h3><p>{info(link.device)}</p></div></div>
    <p>{link.device.role==='guest'?'只接收新的消息，30 分钟后自动退出。':'在你移除设备或会话过期之前，允许它接收所选范围内的新消息。'}</p>
    <p>仅批准你本人正在操作的设备。不要确认他人发来的二维码。</p>
    <div className="actions"><Button onClick={close}>取消</Button><Action run={async()=>{await link.approve();close();rt.show('已授权，等待设备连接')}}>允许登录</Action></div>
   </div>:<>
    <video className="scanner" muted playsInline ref={ref}/>
    <p>对准 MsgSync 登录页上的二维码。扫码后还需你确认。</p>
    {error&&<p className="danger" role="alert">{error}</p>}
    <details><summary>使用扫码结果</summary><Field label="二维码内容" type="password" value={payload} onChange={e=>set(e.target.value)}/>
      <Button onClick={()=>inspect(payload.trim())}>核对设备</Button></details>
   </>}
 </Modal>
}
export function Devices({s,scan,setScan}) {
 const [active,select]=useState(null),[alias,name]=useState('')
 const [remove,ask]=useState(null)
 const devices=s.devices.slice().sort((a,b)=>Number(b.id===s.local.info.id)-Number(a.id===s.local.info.id)||b.created-a.created)
 return <main className="page slim">
  <div className="heading"><div><h1>设备</h1><p>管理连接和接收范围</p></div>
   {personal(s)&&<Button icon={<ScanLine/>} onClick={()=>setScan(true)}>扫一扫</Button>}</div>
  <section className="list">
  {devices.map(d=><button key={d.id} className="device" onClick={()=>{select(d);name(s.settings.names?.[d.id]||'')}}>
    <span className="glyph"><DeviceGlyph type={d.platform} size={23}/></span>
    <span><b>{deviceTitle(s,d)}{d.id===s.local.info.id?'（本机）':''}</b><small>{info(d)}</small></span>
    <span className="status"><i data-state={d.online?'online':'offline'}/>{d.online?'在线':'离线'}</span><ChevronRight size={16}/>
  </button>)}
  {!devices.length&&<p className="notice">设备列表暂时不可用，请联网后刷新。</p>}</section>
  <p className="footnote">在另一台设备登录同一账号即可同步。临时使用结束后，请退出登录。</p>
  {active&&<Modal title={deviceTitle(s,active)} onClose={()=>select(null)}>
    <div className="stack">
     <p>{info(active)}<br/>授权至 {new Date(active.expires).toLocaleString('zh-CN')}</p>
     {native&&<><Field label="本机备注名" maxLength={22} value={alias} onChange={e=>name(e.target.value)}/>
      <div className="between"><Button onClick={async()=>{await patch({names:{...s.settings.names,[active.id]:alias.trim()}});select(null)}}>保存备注</Button></div></>}
     {personal(s)&&active.id!==s.local.info.id&&<button className="danger link" onClick={()=>{ask(active);select(null)}}><Trash2 size={16}/>移除设备</button>}
    </div>
  </Modal>}
  {remove&&<Confirm title={'移除 '+deviceTitle(s,remove)+'？'} text={'立即停止云端访问，无法收回已复制的消息。'+(remove.role==='owner'||remove.role==='web'?'若设备遗失，请随后到「账号」更换密码与密钥。':'')+(s.settings.lan?'离线直连授权最多延续 15 分钟。':'')} action="移除" close={()=>ask(null)}
   run={async()=>{await rt.api(s,'devices',{id:remove.id},'DELETE');await rt.directory(s)}}/>}
  {scan&&<Scan s={s} close={()=>setScan(false)}/>}
 </main>
}
export function Apps({s}){
 const [apps,setApps]=useState([]),[q,search]=useState(''),[error,fail]=useState('')
 useEffect(()=>{host('apps').then(a=>setApps(a||[])).catch(e=>fail(explain(e)))},[])
 const selected=s.settings.apps
 const all=[...apps,...selected.filter(v=>!apps.some(a=>a.id===v)).map(id=>({id,name:id}))]
 const toggle=id=>patch({apps:selected.includes(id)?selected.filter(v=>v!==id):[...selected,id]})
 return <main className="page slim"><Back onClick={()=>rt.route('settings')}/>
   <h1>选择应用</h1><p>只同步勾选的应用。Windows 只列出系统已提供通知的应用。</p>
   <div className="stack"><Field label="搜索应用" type="search" value={q} onChange={e=>search(e.target.value)}/></div>
   {error&&<p className="danger">{error}</p>}
   <section className="list">
     {all.filter(a=>(a.name+' '+a.id).toLowerCase().includes(q.toLowerCase())).map(a=>
      <button key={a.id} className="setting" role="checkbox" aria-checked={selected.includes(a.id)} onClick={guard(()=>toggle(a.id))}>
       <div><strong>{a.name}</strong><p>{a.id}</p></div><span className="tick">{selected.includes(a.id)&&<Check size={16}/>}</span>
      </button>)}
     {!all.length&&<p className="notice">暂无可选应用。请允许通知使用权，再接收一条应用通知后返回。</p>}
   </section>
 </main>
}
export function Outbox({s}) {
 return <main className="page slim"><Back onClick={()=>rt.route('settings')}/><h1>发件箱</h1>
 <p>设备授权变化时，定向消息会暂停。重试仍只发往原设备。</p>
 <section className="list">{s.ledger.outbox.map(x=><Line key={x.event.id} title={x.event.title||'消息'} caption={x.error?explain(x.error):canDeliver(x,s.settings)?'等待连接':x.lanOnly?'请开启局域网直连':'已暂停云端发送'} end={
   <Button onClick={async()=>{x.error=null;await rt.save(s);await rt.flush(s)}}>重试</Button>}/>)}
   {!s.ledger.outbox.length&&<p className="notice">所有消息均已发送。</p>}</section></main>
}
function Targets({s,close}) {
 const candidates=s.devices.filter(d=>d.id!==s.local.info.id&&['owner','linked'].includes(d.role))
 const [all,setAll]=useState(!s.settings.targets.length)
 const [targets,set]=useState(s.settings.targets)
 return <Modal title="发给哪些设备" onClose={close}><p>指定设备时不写入共享历史。仅选全部设备时，密码登录的浏览器才能读取短信历史。</p>
   <Toggle title="全部已授权设备" checked={all} onChange={setAll}/>
   {!all&&candidates.map(d=><Toggle key={d.id} title={deviceTitle(s,d)} checked={targets.includes(d.id)} onChange={on=>set(on?[...targets,d.id]:targets.filter(t=>t!==d.id))}/>)}
   {!all&&!candidates.length&&<p>请先在接收设备上登录。</p>}
   <div className="actions"><Button primary disabled={!all&&!targets.some(id=>candidates.some(d=>d.id===id))} onClick={async()=>{
    await patch({targets:all?[]:targets.filter(id=>candidates.some(d=>d.id===id))});close()
   }}>保存</Button></div>
 </Modal>
}
export function Settings({s}) {
 const x=s.settings,c=rt.caps
 const [popup,set]=useState(''),[clip,input]=useState('')
 const close=()=>set('')
 async function switchPermission(key,enabled) {
   if(enabled&&!c[key]) {
    const ok=await host('permission',key)
    rt.caps=await host('caps');rt.changed()
    if(!ok||!rt.caps[key]){rt.show('请先完成系统授权，再回来开启');return}
   }
   await patch({[key]:enabled})
   if(enabled&&key==='notices'&&!x.apps.length)rt.route('apps')
 }
 return <main className="page slim"><h1>设置</h1>
  <section className="list">
   <div className="setting wrap"><strong>消息密度</strong><Tabs label="消息密度" items={[['compact','紧凑'],['spacious','舒展']]}
     value={x.spacious?'spacious':'compact'} onChange={guard(v=>patch({spacious:v==='spacious'}))}/></div>
  </section>
  {native&&<>
   {platform==='android'&&<section className="list">
    <Toggle title="超级省电" detail={x.lanOnly?'需先关闭「只通过局域网发送」，切换后将通过云端发送新消息。':'适合手机长期待机。仍会转发已选消息，后台不接收。剪贴板与局域网同步将关闭。'} checked={x.ultra} onChange={v=>x.lanOnly?rt.show('请先关闭「只通过局域网发送」'):v?set('ultra'):patch({ultra:false})}/>
   </section>}
   <h3 className="group">从这台设备发出</h3>
   <section className="list">
    {platform==='android'&&<Toggle title="短信" detail={x.sms&&!c.sms?'短信权限已关闭，请重新授权。':'只转发之后收到的普通短信。'} checked={!!c.sms&&x.sms} onChange={v=>switchPermission('sms',v)}/>}
    <Toggle title="应用通知" detail={c.notices?'排除本应用和重复的短信通知。':c.listenerHint||'需要系统的通知使用权。'} checked={!!c.notices&&x.notices} onChange={v=>switchPermission('notices',v)}/>
    {x.notices&&<Line title="选择应用" caption={'已选 '+x.apps.length+' 个应用'} onClick={()=>rt.route('apps')}/>}
    <Line title="接收范围" caption={x.targets.length?x.targets.length+' 台指定设备':'全部已授权设备'} onClick={()=>set('targets')}/>
    <Line title="发件箱" caption={s.ledger.outbox.length?s.ledger.outbox.length+' 条待发送':'没有待发送的消息'} onClick={()=>rt.route('outbox')}/>
   </section>
   <h3 className="group">在这台设备接收</h3>
   <section className="list">
    <Toggle title="系统提醒" checked={!!c.notify&&x.notify} detail={c.notify?'历史补齐时不打扰。':'请允许 MsgSync 发送通知。'} onChange={v=>switchPermission('notify',v)}/>
    {x.notify&&<div className="setting wrap"><strong>通知内容</strong><Tabs size="sm" label="通知内容" items={[['hidden','隐藏'],['sender','仅来源'],['full','全文']]} value={x.preview} onChange={v=>patch({preview:v})}/></div>}
    {platform==='windows'&&<Toggle title="自动复制验证码" detail="只复制两分钟内的新验证码，会覆盖当前剪贴板。" checked={x.otp} onChange={v=>patch({otp:v})}/>}
    {!x.ultra&&!x.lanOnly&&<Toggle title="双向剪贴板" detail="双方都开启且在线时传递纯文本，不保存历史。手机可手动发送。" checked={x.clip} onChange={v=>patch({clip:v})}/>}
    {x.clip&&!x.ultra&&!x.lanOnly&&<Line title="发送文字" onClick={()=>set('clip')}/>}
   </section>
   <h3 className="group">连接</h3>
   <section className="list">
    {platform==='windows'&&<Toggle title="开机启动" checked={x.autoStart} onChange={async v=>{await host('autorun',v);await patch({autoStart:v})}}/>}
    {platform==='android'&&<Line title="后台运行" caption={c.unrestricted?'系统电池优化已放行':'查看自启动与电池设置'} onClick={()=>set('power')}/>}
    {!x.ultra&&<Toggle title="加密局域网直连" detail={x.lanOnly?'需有已授权的原生接收设备在线。':'仅在可信局域网启用。与云端同时发送，按消息去重。'} checked={x.lan} onChange={v=>x.lanOnly?rt.show('请先关闭「只通过局域网发送」'):patch({lan:v})}/>}
    {x.lan&&<Toggle title="只通过局域网发送" checked={x.lanOnly} detail="新消息不上云，暂停云端发件并关闭剪贴板。账号授权仍需联网。" onChange={v=>v?patch({lanOnly:true}):set('resume')}/>}
   </section>
  </>}
  <h3 className="group">数据和隐私</h3>
  <section className="list">
   {!native&&<Line title="浏览器收件" caption="本页只在内存保存解密后的消息。刷新或关闭后需要重新登录。"/>}
   <Line title="清除本机记录" caption="不删除云端历史和其他设备的记录。" onClick={()=>set('clear')}/>
   <Line title="使用指南" onClick={()=>rt.route('guide')}/>
   <Line title="隐私说明" onClick={()=>rt.route('privacy')}/>
  </section>
  <p className="footnote">MsgSync 2.0.1</p>
  {popup==='targets'&&<Targets s={s} close={close}/>}
  {popup==='resume'&&<Confirm title="恢复云端发送？" text="新消息和之前暂停的云端发件将通过加密同步发送。只通过局域网发送的消息仍保留在本地通路。" action="恢复云端发送" close={close} run={()=>patch({lanOnly:false})}/>}
  {popup==='ultra'&&<Confirm title="让手机专心转发" text="开启后，退到后台将不再接收其他设备的消息，也不会保持长连接。剪贴板与局域网直连会关闭。外发仍需要短信或通知权限和可用网络。" action="开启超级省电" close={close} run={()=>patch({ultra:true})}/>}
  {popup==='power'&&<Modal title="保持后台转发" onClose={close}>
    <p>允许自启动，检查系统电池限制。部分机型还需要在最近任务中锁定 MsgSync。强行停止应用后请手动打开一次。</p>
    <div className="actions"><Button onClick={()=>host('permission','power')}>电池设置</Button><Button onClick={()=>host('permission','app')}>应用信息</Button></div>
  </Modal>}
  {popup==='clear'&&<Confirm title="清除这台设备的记录？" text="本机收件和发出记录将被清除。重新登录时，云端保留期内的消息仍可补齐。" action="清除" close={close} run={()=>rt.clearHistory()}/>}
  {popup==='clip'&&<Modal title="发送文字" onClose={close}>
    <p>请勿发送密码、密钥或验证码。</p><textarea maxLength={4096} placeholder="在这里粘贴文字或链接" value={clip} onChange={e=>input(e.target.value)}/>
    <div className="actions"><Button primary disabled={!clip} icon={<Send/>} onClick={async()=>{
     const count=await rt.clip(clip);rt.show(count?'已转发到 '+count+' 台在线设备':'没有在线且开启剪贴板的设备')
     if(count){input('');close()}
    }}>发送一次</Button></div>
  </Modal>}
 </main>
}

export function Account({s}){
 const [mode,set]=useState('')
 const close=()=>set('')
 const save=guard(async v=>{
   await rt.api(s,'auth/settings',{risk:s.user.risk,geo:s.user.geo,...v});Object.assign(s.user,v);await rt.save(s);rt.changed()
 })
 if(mode==='password')return <main className="page slim account-form"><Recover trusted={s} onBack={close}/></main>
 return <main className="page slim">
  <h1>账号</h1>
  <section className="list">
   <Line title={s.user.name} caption={info(s.local.info)} end={<ShieldCheck size={23}/>}/>
   {personal(s)&&<>
    <Line title="更换密码与密钥" onClick={()=>set('password')}/>
   </>}
  </section>
  {personal(s)?<>
  <h3 className="group">登录保护</h3>
  <section className="list">
   <div className="setting wrap"><strong>保护等级</strong><Tabs label="保护等级" size="sm" items={[['easy','便捷'],['balanced','平衡'],['strict','严格']]} value={s.user.risk} onChange={risk=>save({risk})}/></div>
   <p className="footnote">{{easy:'陌生网络低风险时仅需密码。',balanced:'在不熟悉的网络登录，可能需要回答近期登录问题。',strict:'陌生网络需使用恢复密钥验证。'}[s.user.risk]}</p>
   <Toggle title="使用 IP 粗略位置" detail="仅记录近期登录的城市或地区，关闭即清除位置。常用网段以不可逆的校验值记录，最多保留 7 天。" checked={!!s.user.geo} onChange={geo=>save({geo})}/>
   <Line title="清除近期登录记录" onClick={()=>set('clear')}/>
  </section>
  </>:<p className="footnote">在用密码登录的手机或 Windows 电脑上管理恢复密钥与登录保护。</p>}
  <div className="more"><Button onClick={()=>set('logout')}>退出登录</Button></div>
  {mode==='logout'&&<Confirm title="退出当前账号？" text="本机同步随即停止。其他设备不受影响。" close={close} action="退出" run={()=>rt.logout()}/>}
  {mode==='clear'&&<Confirm title="清除近期登录记录？" text="下次登录可能需要额外验证。" action="清除" close={close} run={()=>rt.api(s,'auth/clear-logins',{})}/>}
 </main>
}
