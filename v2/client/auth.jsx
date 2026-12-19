import {useEffect,useState,useRef} from 'react'
import QRCode from 'qrcode'
import {ChevronRight,Monitor,Clock3,QrCode,ShieldCheck} from 'lucide-react'
import {runtime as rt} from './runtime.mjs'
import {native,platform} from './bridge.mjs'
import {begin,newLink,changePassword,request} from './account.mjs'
import {Action,Back,Brand,Button,Field,explain,guard,Tabs} from './ui.jsx'

export function Recover({onBack,trusted}){
 const [name,setName]=useState(trusted?.user.name||'')
 const [password,setPassword]=useState('')
 const [rescue,setRescue]=useState('')
 const [error,setError]=useState('')
 async function run(){
   rt.savedCode=await changePassword({name,password,rescueCode:trusted?null:rescue.trim(),trusted})
   if(trusted)await rt.clear()
   onBack()
   rt.changed()
 }
 return <div className="stack">
   <h2>{trusted?'修改密码':'找回账号'}</h2>
   {trusted?<p>更新密码和加密密钥，保留已授权历史。所有设备将退出登录，请保存新的恢复密钥。</p>:<>
    <p>输入注册或上次改密时保存的恢复密钥。还在个人设备上登录着？可以在那里打开「账号」修改密码。</p>
    <Field label="用户名" value={name} autoComplete="username" onChange={e=>setName(e.target.value)}/>
    <Field label="恢复密钥" type="password" value={rescue} autoComplete="off" onChange={e=>setRescue(e.target.value)}/>
   </>}
   <Field type="password" label="新密码" placeholder="至少 10 个字符" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/>
   {error&&<p className="danger" role="alert">{error}</p>}
   <div className="actions"><Button onClick={onBack}>取消</Button><Action run={run} fail={setError}
     disabled={!password||(!trusted&&(!name.trim()||!rescue.trim()))}>设置新密码</Action></div>
 </div>
}

function QRLogin({guest,onBack}) {
 const [image,setImage]=useState('')
 const [error,setError]=useState('')
 const [scope,setScope]=useState(guest?'sms':'both')
 const [version,retry]=useState(0)
 useEffect(()=>{
   let alive=true,timer
   setImage('');setError('')
   async function start(){
    const link=await newLink(guest,scope)
    const img=await QRCode.toDataURL(link.payload,{margin:3,width:480,errorCorrectionLevel:'M'})
    if(!alive)return
    setImage(img)
    async function poll(){
      if(!alive)return
      if(Date.now()>=link.expires){setError('二维码已过期');setImage('');return}
      if(!document.hidden){
        try{
          const session=await link.poll()
          if(session){
           if(alive)await rt.start(session)
           else await request('auth/logout',{},session.token)
           return
          }
        }catch(e){if(e.status===410||e.status===403){setError(explain(e));setImage('');return}}
      }
      timer=setTimeout(poll,2400)
    }
    timer=setTimeout(poll,2400)
   }
   start().catch(e=>alive&&setError(explain(e)))
   return()=>{alive=false;clearTimeout(timer)}
 },[scope,guest,version])
 return <section className="stack center">
   <h1>{guest?'临时使用':'扫码登录'}</h1>
   <p>打开手机上的 MsgSync，选择「设备 → 扫一扫」。</p>
   <Tabs items={[['sms','仅短信'],['both','短信和通知']]} value={scope} onChange={setScope} label="接收范围"/>
   {image?<img className="qr" width="218" height="218" src={image} alt="用可信手机扫码确认登录"/>:
     error?<Button onClick={()=>retry(version+1)}>重新生成</Button>:<div className="qr pending">正在生成…</div>}
   {error&&<p role="alert" className="danger">{error}</p>}
   <p className="small">{guest?'30 分钟后自动退出。只看授权后的新消息，不留本机记录，不同步剪贴板。':'接收授权后的消息。需要查看加密历史时，请使用密码登录。'} 二维码 2 分钟有效。</p>
   <Back onClick={onBack}/>
 </section>
}

function More({state,set,complete,back}) {
 const [value,update]=useState(''),[error,fail]=useState('')
 const {extra:q,finish}=state
 async function run(arg){
   const result=await finish(arg)
   update('')
   if(result.extra)set(result)
   else await complete(result)
 }
 return <section className="stack"><ShieldCheck size={32}/><h1>确认是你本人</h1>
  {q.step==='question'?<>
   <p>{q.question}</p>
   {q.choices.map((v,i)=><Button key={v} onClick={()=>run({answer:i,challenge:q.challenge})}>{v}</Button>)}
   <button onClick={guard(()=>run({fallback:true}))} className="link">记不清，换一种方式</button>
  </>:<>
   <p>请使用恢复密钥继续，或返回并用已登录的手机扫码。</p>
   <Field label="恢复密钥" type="password" value={value} autoComplete="off" onChange={e=>update(e.target.value)}/>
   <Action fail={fail} run={()=>run({rescueCode:value.trim()})}>确认登录</Action>
  </>}
  {error&&<p className="danger" role="alert">{error}</p>}
  <Back onClick={back}/>
 </section>
}
const first=()=>platform==='android'?'login':'choose'
export function Auth() {
 const [mode,setMode]=useState(location.pathname==='/register'?'register':first())
 const [name,setName]=useState(''),[password,setPassword]=useState('')
 const [more,setMore]=useState(null),[error,setError]=useState('')
 const [busy,wait]=useState(false)
 const form=useRef()
 const register=mode==='register'
 function go(next){
   setMode(next);setMore(null);setError('');setPassword('')
   if(!native)history.replaceState(null,'',next==='register'?'/register':'/login')
 }
 async function complete({session,savedCode}){
   setPassword('')
   if(savedCode)rt.savedCode=savedCode
   await rt.start(session)
 }
 async function submit(){
   if(busy)return
   wait(true);setError('')
   try {
     const res=await begin(name,password,rt.caps.vendor||'',register)
     setPassword('')
     if(res.extra)setMore(res)
     else await complete(res)
   }finally{wait(false)}
 }
 const back=()=>go(first())
 return <main className="welcome">
   <section className="auth">
    <Brand/>
    {mode==='choose'?<div className="stack">
      <h1>登录 MsgSync</h1><p>这是谁的设备？</p>
      <div className="choices">
       <button onClick={()=>go('login')}><Monitor/><span>我的设备<small>登录并查看授权历史</small></span><ChevronRight/></button>
       <button onClick={()=>go('guest')}><Clock3/><span>临时使用<small>扫码接收新消息，30 分钟后退出</small></span><ChevronRight/></button>
      </div>
      <p className="fine">第一次使用？ <button className="link" onClick={()=>go('register')}>创建账号</button></p>
    </div>:mode==='recover'?<Recover onBack={()=>go('login')}/>:mode==='qr'||mode==='guest'?<QRLogin guest={mode==='guest'} onBack={back}/>:more?
     <More state={more} set={setMore} complete={complete} back={back}/>:<>
     <form className="stack" ref={form} onSubmit={e=>{e.preventDefault();if(!busy)submit().catch(err=>setError(explain(err)))}}>
      <h1>{register?'创建账号':'欢迎回来'}</h1>
      <p>{register?'创建后会显示一次恢复密钥，请单独保存。':native?'用密码解锁这台设备的消息。':'密码登录可查看短信历史。扫码还可接收新通知。'}</p>
      <Field label="用户名" value={name} autoComplete="username" placeholder={register?'3 至 32 位，以字母或数字开头':'输入用户名'} onChange={e=>setName(e.target.value)}/>
      <Field label="密码" type="password" value={password} placeholder="至少 10 个字符" autoComplete={register?'new-password':'current-password'} onChange={e=>setPassword(e.target.value)}/>
      {error&&<p role="alert" className="danger">{error}</p>}
      <div className="action-wrap"><Action disabled={busy} run={submit} fail={setError} pending={register?'正在创建':'正在解锁'} success="已完成">
       {register?'创建账号':'登录'}
      </Action></div>
      <button hidden type="submit">提交</button>
      {!register&&
       <div className="between"><button type="button" className="link" onClick={()=>go('qr')}><QrCode size={17}/>扫码登录</button><button type="button" className="link" onClick={()=>go('recover')}>忘记密码？</button></div>}
     </form>
     <div className="auth-foot">{register?<Back onClick={()=>go('login')}>已有账号，去登录</Back>:<>
       {platform!=='android'&&<Back onClick={back}>更换方式</Back>}
       <button className="link" onClick={()=>go('register')}>创建账号</button>
      </>}</div></>}
   </section>
   <div className="static-links">{native?<button onClick={()=>rt.route('guide')}>使用与隐私</button>:<><a href="/">产品首页</a><a href="/guide">使用指南</a><a href="/privacy">隐私</a></>}</div>
 </main>
}
