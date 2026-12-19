import {useState,useLayoutEffect,useRef,useEffect,useMemo,memo} from 'react'
import {Smartphone,Monitor,Globe,ChevronDown,Copy as CopyIcon,Search,RotateCw,Check,
  SlidersHorizontal,X,ArrowUpRight,ArrowDownLeft,Inbox as InboxIcon,ArrowUp,ShieldCheck} from 'lucide-react'
import {Button,Tabs,Copy,guard,explain,useMedia} from './ui.jsx'
import {runtime as rt,isGuest,deviceName} from './runtime.mjs'
import {native,copy} from './bridge.mjs'
import {filtered,codeOf} from './ledger.mjs'

const clock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const month=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric'})
const full=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'})
function dateName(at){
 const d=new Date(at),now=new Date()
 if(d.toDateString()===now.toDateString())return '今天'
 now.setDate(now.getDate()-1)
 if(d.toDateString()===now.toDateString())return '昨天'
 return d.getFullYear()===now.getFullYear()?month.format(d):d.toLocaleDateString('zh-CN')
}
export const DeviceGlyph=({type,size=18})=>type==='windows'?<Monitor size={size}/>:type==='android'?<Smartphone size={size}/>:<Globe size={size}/>
export const deviceTitle=(s,d)=>s.settings.names?.[d.id]||deviceName(d)+' · '+d.id.slice(0,4).toUpperCase()
const rowId=e=>(e.from||'local')+':'+e.item
function IdentityIcon({type}){
 return <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
   <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
    {type==='sms'?<path d="M9 8h18q4 0 4 4v11q0 4-4 4H16l-7 4v-4q-4 0-4-4V12q0-4 4-4ZM11 15h14M11 20h8"/>:<path d="M18 5v3m-8 9a8 9 0 0 1 16 0c0 4 3 5 3 8H7c0-3 3-4 3-8Zm5 12q3 3 6 0"/>}
   </g>
 </svg>
}
const Row=memo(function Row({e,source,expanded,toggle,self}){
 const [done,setDone]=useState(false)
 const code=codeOf(e.body)
 const id=rowId(e)
 const label=e.title||e.app||'通知'
 const text=e.op==='remove'?'已撤下通知':e.body
 return <article className={'row'+(expanded?' open':'')} data-row={id}>
   <span className="glyph"><IdentityIcon type={e.kind}/></span>
   <button className="message" onClick={()=>toggle(id)} aria-expanded={expanded} aria-label={label+'，'+(expanded?'收起':'展开')+'消息'}>
    <span className="sender"><strong>{label}</strong><span className="origin">{source}</span></span>
    <span dir="auto" className="preview">{text||'查看详情'}</span>
   </button>
   <time dateTime={new Date(e.at).toISOString()}>{clock.format(e.at)}</time>
   <div className="row-actions">
    {code&&<button className="otp" aria-label={'复制验证码 '+code} onClick={guard(async()=>{
        await copy(code);setDone(true);setTimeout(()=>setDone(false),1500)
      })}>{done?<Check size={15}/>:<CopyIcon size={15}/>}{done?'已复制':code}</button>}
    <button className="expand icon" onClick={()=>toggle(id)} aria-label={expanded?'收起消息':'展开消息'} aria-expanded={expanded}><ChevronDown size={17}/></button>
   </div>
   {expanded&&<div className="expanded"><div><span>{source} · {e.kind==='sms'?'短信':e.appLabel||e.app||'应用通知'}</span><span>{full.format(e.at)}</span>
     {self&&<span>从本机发出</span>}</div>{!!text&&<Copy value={text}/>}</div>}
 </article>
})
function Status({s}) {
 const n=s.ledger.outbox.length
 const line=s.ledger.outbox.some(x=>x.error)?'有消息需要处理':n?n+' 条待发送':s.settings.ultra?'超级省电':
    isGuest(s)?'临时使用 · '+clock.format(s.expires)+' 到期':rt.status==='error'?explain(rt.lastError):
    rt.status==='online'?'同步正常':rt.status==='connecting'?'正在连接':'离线 · 联网后自动补齐'
 return <p className="status" role="status"><i data-state={rt.status}/>{line}
   {!isGuest(s)&&s.devices.filter(d=>d.online).length>1&&<span> · {s.devices.filter(d=>d.online).length} 台设备在线</span>}</p>
}
export function Inbox({s}){
 const narrow=useMedia('(max-width: 680px)')
 const [direction,setDirection]=useState('in')
 const [q,search]=useState(''),[source,choose]=useState(''),[type,filter]=useState('')
 const [app,chooseApp]=useState('')
 const [limit,grow]=useState(50)
 const [opened,open]=useState([])
 const [filtering,show]=useState(false)
 const [refreshing,spin]=useState(false)
 const [unseen,setUnseen]=useState(0)
 const [atTop,setTop]=useState(true)
 const index=useRef()
 const anchor=useRef(null)
 const last=useRef()
 const tabKey=JSON.stringify([direction,source,app,type,q])
 const list=direction==='in'?s.ledger.items:s.ledger.sent
 const known=Object.fromEntries(s.devices.map(d=>[d.id,deviceTitle(s,d)]))
 const title=e=>known[e.from]||(e.from?e.device+' · '+e.from.slice(0,4).toUpperCase():'本机')
 const sources=[...new Map(list.filter(x=>x.from).map(e=>[e.from,title(e)])).entries()]
 const apps=new Map(list.filter(e=>e.kind==='notice'&&e.app).map(e=>[e.app,e.appLabel||e.app]))
 const selected=filtered(list,q,type==='otp').filter(e=>(!source||source===e.from)&&
   (!app||app===e.app)&&(!type||type==='otp'||type===e.kind)).sort((a,b)=>b.at-a.at)
 const rows=selected.slice(0,limit)
 function remember(){
   const near=scrollY<90
   setTop(near)
   if(near){anchor.current=null;setUnseen(0);return}
   const el=Array.from(index.current?.querySelectorAll('[data-row]')||[]).find(x=>x.getBoundingClientRect().bottom>8)
   anchor.current=el?{key:el.dataset.row,y:el.getBoundingClientRect().top}:null
 }
 useEffect(()=>{remember();window.addEventListener('scroll',remember,{passive:true});return()=>window.removeEventListener('scroll',remember)},[])
 useLayoutEffect(()=>{
   if(last.current?.key===tabKey){
     const a=anchor.current
     if(a){
       const node=Array.from(index.current.querySelectorAll('[data-row]')).find(x=>x.dataset.row===a.key)
       if(node){
         const diff=node.getBoundingClientRect().top-a.y
         if(Math.abs(diff)>1)scrollBy(0,diff)
       }
       const n=selected.findIndex(x=>rowId(x)===last.current.head)
       if(n>0){setUnseen(u=>u+n);grow(l=>l+n)}
     }
   }else{
     anchor.current=null
     setUnseen(0)
     grow(50)
   }
   last.current={head:rows.length?rowId(rows[0]):null,key:tabKey}
 },[list,tabKey,list[0]?.id,list.length])
 const toggle=useMemo(()=>id=>open(ids=>ids.includes(id)?ids.filter(v=>v!==id):[...ids,id]),[])
 const active=source||type||q||app
 const reset=()=>{filter('');choose('');chooseApp('');search('')}
 const demo=s.ledger.items.length===0&&s.ledger.sent.length===0
 const send=native&&!isGuest(s)
 return <main className="page inbox">
  <div className="heading">
    <div><h1>收件箱</h1><Status s={s}/></div>
    <div className="tools">
      <label className="search"><Search size={17}/><input placeholder="搜索消息" value={q} onChange={e=>search(e.target.value)} aria-label="搜索消息" type="search"/></label>
      <Button size="lg" aria-label="筛选" title="筛选" aria-pressed={filtering} primary={!!(source||type||app)} icon={<SlidersHorizontal/>} onClick={()=>show(!filtering)} className="w-12 !px-0"/>
      {!isGuest(s)&&<Button size="lg" aria-label="刷新" title="刷新" icon={<RotateCw className={refreshing?'rotating':''}/>} onClick={async()=>{spin(true);try{await rt.refresh(true)}finally{spin(false)}}} className="w-12 !px-0"/>}
    </div>
  </div>
  {send&&<div className="direction"><Tabs label="消息方向" value={direction} onChange={v=>{setDirection(v);choose('');chooseApp('')}} size={narrow?'lg':'md'}
    items={[['out','发出消息',<ArrowUpRight/>],['in','接收消息',<ArrowDownLeft/>]]}/></div>}
  {filtering&&<div className="filters">
    {direction==='in'&&<select aria-label="来源设备" value={source} onChange={e=>choose(e.target.value)}><option value="">全部设备</option>
      {sources.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>}
    <Tabs label="消息类别" size={narrow?'sm':'md'} value={type||'all'} onChange={v=>{filter(v==='all'?'':v);if(v!=='notice')chooseApp('')}}
     items={[['all','全部'],['sms','短信'],['notice','通知'],['otp','验证码']]}/>
    {type==='notice'&&!!(apps.size||app)&&<select aria-label="来源应用" value={app} onChange={e=>chooseApp(e.target.value)}>
      <option value="">全部应用</option>
      {app&&!apps.has(app)&&<option value={app}>已选应用</option>}
      {[...apps].map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select>}
  </div>}
  {active&&<div className="results"><span>{source?(known[source]||'这台设备')+' · ':''}{app?(apps.get(app)||'已选应用')+' · ':''}找到 {selected.length} 条</span><button className="link" onClick={reset}>清除筛选<X size={14}/></button></div>}
  {s.ledger.gap&&<p className="notice">部分离线期间的消息已超过云端保留时间。仍可查看本机记录。</p>}
  {!!s.ledger.invalid&&<p className="notice">有 {s.ledger.invalid} 条消息未通过解密或身份校验，已跳过。请检查授权设备。</p>}
  {!!s.ledger.outbox.length&&<button className="notice" onClick={()=>rt.route('outbox')}>有 {s.ledger.outbox.length} 条消息等待发送，查看详情</button>}
  <div ref={index} className="timeline">
    {rows.map((e,i)=><section key={rowId(e)}>
     {(!i||dateName(rows[i-1].at)!==dateName(e.at))&&<h3>{dateName(e.at)}</h3>}
     <Row e={e} source={title(e)} expanded={opened.includes(rowId(e))} toggle={toggle} self={e.from===s.local.info.id}/>
    </section>)}
    {selected.length>limit&&<div className="more"><Button onClick={()=>grow(limit+50)}>更早的消息</Button></div>}
    {!rows.length&&<div className="empty">
      <div className="empty-icon"><InboxIcon size={34} strokeWidth={1.5}/></div>
      <h2>{active?'没有找到匹配的消息':direction==='out'?'还没有发出的消息':'等一条新消息'}</h2>
      <p>{active?'换个关键词或清除筛选再试。':isGuest(s)?'临时使用期间，新消息会显示在这里。':send?
        '在设置中选好要同步的内容，新消息就会出现在这里。':'在手机或电脑上登录同一账号，选择要同步的消息。'}</p>
      {active?<Button onClick={reset}>清除筛选</Button>:!isGuest(s)&&<Button onClick={()=>rt.route(send?'settings':'devices')}>{send?'选择同步内容':'查看设备'}</Button>}
    </div>}
  </div>
  {!atTop&&unseen>0&&<button className="jump" onClick={()=>scrollTo({top:0,behavior:'smooth'})}><ArrowUp size={15}/>{unseen} 条新消息</button>}
  {demo&&!isGuest(s)&&<div className="assurance"><ShieldCheck size={15}/>仅在授权设备上解密</div>}
 </main>
}
