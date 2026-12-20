import {useState,useLayoutEffect,useRef,useEffect,useMemo,memo} from 'react'
import {Smartphone,Monitor,Globe,ChevronDown,Copy as CopyIcon,Search,RotateCw,Check,Star,
  SlidersHorizontal,X,ArrowUpRight,ArrowDownLeft,Inbox as InboxIcon,ArrowUp,ShieldCheck} from 'lucide-react'
import {GlassButtonGroup,GlassButtonGroupItem,GlassButtonGroupSeparator} from '@/components/liquid-glass'
import {Button,Tabs,Copy,guard,explain,useMedia,opal} from './ui.jsx'
import {runtime as rt,isGuest,deviceName} from './runtime.mjs'
import {native,copy} from './bridge.mjs'
import {filtered,codeOf,pickupOf} from './ledger.mjs'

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
function QuickCopy({value,label}){
 const [done,setDone]=useState(false)
 const timer=useRef()
 useEffect(()=>()=>clearTimeout(timer.current),[])
 return <button className={'otp'+(label==='验证码'?'':' pickup')} aria-label={'复制'+label+' '+value} title={'复制'+label}
   onClick={guard(async()=>{
      await copy(value)
      setDone(true)
      clearTimeout(timer.current)
      timer.current=setTimeout(()=>setDone(false),1500)
   })}>
   {done?<Check size={15}/>:<CopyIcon size={15}/>}
   <span>{value}</span>{done&&<span className="sr-only" role="status">已复制</span>}
 </button>
}
const Row=memo(function Row({e,source,expanded,toggle,self,canStar}){
 const otp=codeOf(e.body)
 const quick=e.op==='remove'?null:otp?{value:otp,label:'验证码'}:pickupOf(e.body)
 const id=rowId(e)
 const label=e.title||e.app||'通知'
 const text=e.op==='remove'?'已撤下通知':e.body
 const starred=canStar&&e.starred
 return <article className={'row'+(expanded?' open':'')} data-row={id}>
   <button className="message" onClick={()=>toggle(id)} aria-expanded={expanded} aria-label={(starred?'已加星，':'')+label+'，'+source+'，'+(expanded?'收起':'展开')+'消息'}>
    <span className="glyph"><IdentityIcon type={e.kind}/></span>
    <span className="sender"><strong>{starred&&<Star size={14} fill="currentColor" aria-hidden/>}<span>{label}</span></strong><span className="origin">{source}</span></span>
    <span dir="auto" className="preview">{text||'查看详情'}</span>
   </button>
   {quick&&<QuickCopy key={quick.value} {...quick}/>}
   <time dateTime={new Date(e.at).toISOString()}>{clock.format(e.at)}</time>
   <ChevronDown size={16} className="expand" aria-hidden/>
   {expanded&&<div className="expanded"><div className="meta"><span>{source} · {e.kind==='sms'?'短信':e.appLabel||e.app||'应用通知'}</span><span>{full.format(e.at)}</span>
     {self&&<span>从本机发出</span>}</div>
     <div className="row-actions">
      {canStar&&<Button size="sm" aria-pressed={!!starred} title={native?'星标仅保存在本机':'星标仅在本次浏览有效'}
       icon={<Star fill={starred?'currentColor':'none'}/>} onClick={async()=>{
        if(await rt.star(rt.session,e,!starred))rt.show(starred?'已取消星标':native?'已加星，仅保存在本机':'已加星，关闭网页后清除')
       }}>{starred?'取消星标':'加星'}</Button>}
      {!!text&&<Copy value={text}/>}
     </div>
   </div>}
 </article>
})
export function Status({s,compact=false}) {
 const n=s.ledger.outbox.length
 const count=s.devices.filter(d=>d.online).length
 const line=s.ledger.outbox.some(x=>x.error)?'有消息需要处理':n?n+' 条待发送':s.settings.ultra?'超级省电':
    isGuest(s)?'临时使用 · '+clock.format(s.expires)+' 到期':rt.status==='error'?explain(rt.lastError):
    rt.status==='online'?'同步正常':rt.status==='connecting'?'正在连接':'离线 · 联网后自动补齐'
 const online=line==='同步正常'&&!isGuest(s)&&count>1
 return <p className="status" role="status"><i data-state={rt.status}/><span className={online&&compact?'sr-only':''}>{line}</span>
   {online&&<span>{compact?'':' · '}{count} 台设备在线</span>}</p>
}
export function Inbox({s}){
 const narrow=useMedia('(max-width: 680px)')
 const [direction,setDirection]=useState('in')
 const [q,search]=useState(''),[source,choose]=useState(''),[type,filter]=useState('')
 const [app,chooseApp]=useState('')
 const [limit,grow]=useState(50)
 const [opened,open]=useState([])
 const [filtering,show]=useState(false)
 const [starredOnly,stars]=useState(false)
 const [refreshing,spin]=useState(false)
 const [unseen,setUnseen]=useState(0)
 const [atTop,setTop]=useState(true)
 const index=useRef()
 const anchor=useRef(null)
 const last=useRef()
 const searchBox=useRef()
 const tabKey=JSON.stringify([direction,source,app,type,q,starredOnly])
 const list=direction==='in'?s.ledger.items:s.ledger.sent
 const canStar=direction==='in'&&!isGuest(s)
 const hasStar=canStar&&(starredOnly||list.some(e=>e.starred))
 const known=Object.fromEntries(s.devices.map(d=>[d.id,deviceTitle(s,d)]))
 const title=e=>known[e.from]||(e.from?(e.device||'其他设备')+' · '+e.from.slice(0,4).toUpperCase():'本机')
 const sources=[...new Map(list.filter(x=>x.from).map(e=>[e.from,title(e)])).entries()]
 const apps=new Map(list.filter(e=>e.kind==='notice'&&e.app).map(e=>[e.app,e.appLabel||e.app]))
 const selected=filtered(list,q,type==='otp',title).filter(e=>(!source||source===e.from)&&
   (!starredOnly||e.starred)&&(!app||app===e.app)&&
   (!type||type==='otp'||type===e.kind||type==='pickup'&&e.op!=='remove'&&pickupOf(e.body))).sort((a,b)=>b.at-a.at)
 const rows=selected.slice(0,limit)
 useEffect(()=>{
   const focus=e=>{
     if(e.defaultPrevented||e.isComposing||e.altKey||e.shiftKey||document.querySelector('dialog[open]'))return
     const key=e.key.toLowerCase()
     if((e.ctrlKey||e.metaKey)?key!=='k':key!=='/'||e.target.matches('input,textarea,select,[contenteditable]'))return
     e.preventDefault()
     searchBox.current.focus()
     searchBox.current.select()
   }
   window.addEventListener('keydown',focus)
   return()=>window.removeEventListener('keydown',focus)
 },[])
 function remember(){
   const near=scrollY<90
   setTop(near)
   if(near){anchor.current=null;setUnseen(0);return}
   const edge=document.querySelector('.navigation')&&innerWidth>680?document.querySelector('.bar').getBoundingClientRect().bottom:8
   const el=Array.from(index.current?.querySelectorAll('[data-row]')||[]).find(x=>x.getBoundingClientRect().bottom>edge)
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
 const active=source||type||q||app||starredOnly
 const reset=()=>{filter('');choose('');chooseApp('');search('');stars(false)}
 const demo=s.ledger.items.length===0&&s.ledger.sent.length===0
 const send=native&&!isGuest(s)
 return <main className={'page inbox'+(s.settings.spacious?' spacious':'')}>
  <div className="heading">
    <div className="lead"><h1>收件箱</h1>{!narrow&&<Status s={s}/>}</div>
    {send&&<div className="direction"><Tabs label="消息方向" value={direction} onChange={v=>{setDirection(v);choose('');chooseApp('');stars(false)}} size="md"
     items={[['in','接收消息',<ArrowDownLeft/>],['out','发出消息',<ArrowUpRight/>]]}/></div>}
    <div className="tools">
      <label className="search"><Search size={18}/><input ref={searchBox} placeholder="搜索消息或设备" value={q} onChange={e=>search(e.target.value)} aria-label="搜索消息" aria-keyshortcuts="Control+k Meta+k /" type="search"/>
        {!q&&<kbd>/</kbd>}
      </label>
      <GlassButtonGroup size={narrow?'lg':'md'} className={'tool-group '+opal} aria-label="收件箱操作" tempo="quick">
        {hasStar&&<GlassButtonGroupItem aria-label="只看星标" title="只看星标" aria-pressed={starredOnly} onClick={()=>stars(!starredOnly)}><Star fill={starredOnly?'currentColor':'none'}/></GlassButtonGroupItem>}
        <GlassButtonGroupItem aria-label="筛选" title="筛选" aria-expanded={filtering} data-active={!!(source||type||app)} onClick={()=>show(!filtering)}><SlidersHorizontal/></GlassButtonGroupItem>
        {!isGuest(s)&&<GlassButtonGroupSeparator/>}
        {!isGuest(s)&&<GlassButtonGroupItem aria-label="刷新" title="刷新" disabled={refreshing} onClick={guard(async()=>{spin(true);try{await rt.refresh(true)}finally{spin(false)}})}><RotateCw className={refreshing?'rotating':''}/></GlassButtonGroupItem>}
      </GlassButtonGroup>
    </div>
  </div>
  {filtering&&<div className="filters">
    {direction==='in'&&<select aria-label="来源设备" value={source} onChange={e=>choose(e.target.value)}><option value="">全部设备</option>
      {sources.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>}
    <Tabs label="消息类别" size="md" value={type||'all'} onChange={v=>{filter(v==='all'?'':v);if(v!=='notice')chooseApp('')}}
     items={[['all','全部'],['sms','短信'],['notice','通知'],['otp','验证码'],['pickup','取件/取餐']]}/>
    {type==='notice'&&!!(apps.size||app)&&<select aria-label="来源应用" value={app} onChange={e=>chooseApp(e.target.value)}>
      <option value="">全部应用</option>
      {app&&!apps.has(app)&&<option value={app}>已选应用</option>}
      {[...apps].map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select>}
  </div>}
  {active&&<div className="results"><span>{starredOnly?'星标 · ':''}{source?(known[source]||'这台设备')+' · ':''}{app?(apps.get(app)||'已选应用')+' · ':''}{({otp:'验证码',sms:'短信',notice:'通知',pickup:'取件与取餐'})[type]}{type?' · ':''}找到 {selected.length} 条</span><button className="link" onClick={reset}>清除筛选<X size={14}/></button></div>}
  {s.ledger.gap&&<p className="notice">部分离线期间的消息已超过云端保留时间。仍可查看本机记录。</p>}
  {!!s.ledger.invalid&&<p className="notice">有 {s.ledger.invalid} 条消息未通过解密或身份校验，已跳过。请检查授权设备。</p>}
  {!!s.ledger.outbox.length&&<button className="notice" onClick={()=>rt.route('outbox')}>有 {s.ledger.outbox.length} 条消息等待发送，查看详情</button>}
  <div ref={index} className="timeline">
    {rows.map((e,i)=><section key={rowId(e)}>
     {(!i||dateName(rows[i-1].at)!==dateName(e.at))&&<h3>{dateName(e.at)}</h3>}
     <Row e={e} source={title(e)} expanded={opened.includes(rowId(e))} toggle={toggle} self={!e.from||e.from===s.local.info.id} canStar={canStar}/>
    </section>)}
    {selected.length>limit&&<div className="more"><Button onClick={()=>grow(limit+50)}>更早的消息</Button></div>}
    {!rows.length&&<div className="empty">
      <div className="empty-icon"><InboxIcon size={34} strokeWidth={1.5}/></div>
      <h2>{active?'没有找到匹配的消息':direction==='out'?'还没有发出的消息':'等一条新消息'}</h2>
      <p>{active?'换个关键词或清除筛选再试。':isGuest(s)?'临时使用期间，新消息会显示在这里。':send?
        direction==='out'?'选择要从这台设备同步的内容。':'在另一台设备上登录，选择要同步的内容。':'用手机登录同一账号，开启短信同步。'}</p>
      {active?<Button onClick={reset}>清除筛选</Button>:!isGuest(s)&&<Button onClick={()=>rt.route(direction==='out'?'settings':'devices')}>{direction==='out'?'选择同步内容':'查看设备'}</Button>}
    </div>}
  </div>
  {!atTop&&unseen>0&&<button className="jump" onClick={()=>scrollTo({top:0,behavior:'smooth'})}><ArrowUp size={15}/>{unseen} 条新消息</button>}
  {demo&&!isGuest(s)&&<div className="assurance"><ShieldCheck size={15}/>仅在授权设备上解密</div>}
 </main>
}
