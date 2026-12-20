import {useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {MessageSquareText,PanelsTopLeft,UserRound,Settings2,QrCode,LogOut} from 'lucide-react'
import {runtime as rt,personal,isGuest} from './runtime.mjs'
import {native,host} from './bridge.mjs'
import {useRuntime,Brand,Button,Navigation,RecoveryKey,useMedia} from './ui.jsx'
import {Inbox,Status} from './inbox.jsx'
import {Settings,Devices,Account,Apps,Outbox} from './panels.jsx'
import {Auth} from './auth.jsx'
import {Guide} from './guide.jsx'

const titles={inbox:'收件箱',devices:'设备',account:'账号',settings:'设置',apps:'选择应用',outbox:'发件箱',guide:'使用指南',privacy:'隐私说明'}
const path=()=>location.pathname.split('/')[1]||'inbox'
const base=page=>({outbox:'settings',apps:'settings',privacy:'settings',guide:'settings'})[page]||page
function Shell({s,page,go,scan,setScan}) {
 const small=useMedia('(max-width:680px)')
 const items=[['inbox',small?'消息':'收件箱',<MessageSquareText/>],['devices','设备',<PanelsTopLeft/>],
   ['account','账号',<UserRound/>],['settings','设置',<Settings2/>]]
 return <div className="workspace" data-power={s.settings.ultra?'saving':'normal'}>
   <header className="bar">
    <div className="identity"><Brand/>{small&&page==='inbox'&&<Status s={s} compact/>}</div>
    {!isGuest(s)&&<Navigation saving={s.settings.ultra} value={base(page)}
      items={items.map(([id,label,icon])=>[id,<span className="nav-label">{icon}<span>{label}</span></span>])} onChange={go}/>}
    <div className="corner">{personal(s)?
      <Button icon={<QrCode/>} aria-label="扫码授权" onClick={()=>{go('devices');setScan(true)}} className={small?'w-10 !px-0':''}>{small?null:'扫码'}</Button>:
      <Button icon={<LogOut/>} onClick={()=>rt.logout()}>{isGuest(s)?'结束临时使用':'退出'}</Button>}</div>
   </header>
   <div key={page} className="view">
    {page==='inbox'&&<Inbox s={s}/>}
    {page==='devices'&&<Devices s={s} scan={scan} setScan={setScan}/>}
    {page==='account'&&<Account s={s}/>}
    {page==='settings'&&<Settings s={s}/>}
    {page==='apps'&&<Apps s={s}/>}
    {page==='outbox'&&<Outbox s={s}/>}
   </div>
 </div>
}
function App(){
 useRuntime()
 const s=rt.session
 const [route,page]=useState(path)
 const [scan,setScan]=useState(false)
 const reading=route==='guide'||route==='privacy'
 const current=!s?reading?route:'login':(isGuest(s)||!titles[route]||(!native&&['apps','outbox'].includes(route)))?'inbox':route
 function go(next,replace=false) {
   if(!titles[next]&&next!=='login')return
   setScan(false)
   if(next!==path())history[replace?'replaceState':'pushState'](null,'','/'+next)
   page(next)
   window.scrollTo(0,0)
 }
 rt.route=go
 useEffect(()=>{
   if(!rt.ready)return
   if(s && !reading && (path()==='login'||path()==='register'||isGuest(s)))go('inbox',true)
   else if(!s && !reading && path()!=='register')go('login',true)
 },[s?.local.info.id,rt.ready])
 useEffect(()=>{
   document.title=(titles[current]||'登录')+' · MsgSync'
 },[current])
 useEffect(()=>{
   const pop=()=>{setScan(false);page(path())}
   const back=e=>{
     if(e.detail.event!=='back')return
     if(document.querySelector('dialog[open]'))document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}))
     else if(reading||current!=='inbox'&&s)go(s?'inbox':'login',true)
     else if(document.querySelector('.auth .back'))document.querySelector('.auth .back').click()
     else host('minimize')
   }
   window.addEventListener('popstate',pop)
   window.addEventListener('host',back)
   return()=>{window.removeEventListener('popstate',pop);window.removeEventListener('host',back)}
 },[current,s])
 return <>
   {rt.bootError?<main className="welcome"><section className="auth stack"><Brand/><h1>无法读取本机存储</h1><p>已暂停同步，原有数据保持不变。请检查磁盘空间与系统登录状态。</p><Button onClick={()=>location.reload()}>重新打开</Button></section></main>:
    !rt.ready?<div className="loading"><Brand/></div>:
     reading?<Guide privacy={route==='privacy'} close={()=>go(s?'settings':'login')}/>:
     s?<Shell s={s} page={current} go={go} scan={scan} setScan={setScan}/>:<Auth/>}
   {rt.savedCode&&<RecoveryKey code={rt.savedCode} close={()=>{rt.savedCode='';rt.changed()}}/>}
   <div className="snack" aria-live="polite">{rt.toast}</div>
 </>
}
createRoot(document.getElementById('app')).render(<App/>)
rt.boot().catch(()=>{rt.bootError=true;rt.changed()})
