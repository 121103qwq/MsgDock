import {useEffect,useRef,useState,useSyncExternalStore} from 'react'
import {GlassActionButton,GlassButton,GlassLayer,GlassTabs} from '@/components/liquid-glass'
import {Switch} from '@/components/liquid-glass/controls/Switch'
import {ArrowLeft,Check,Copy as CopyIcon,X} from 'lucide-react'
import {copy,native} from './bridge.mjs'
import {runtime as rt} from './runtime.mjs'

const errors={
 rotation_limit:'近期密钥更新次数较多，请先移除遗失的设备，稍后再试。',
 storage_failure:'设备存储失败，请检查可用空间。',permission_denied:'未获得系统权限。',lan_offline:'局域网设备尚未连接，消息保留在发件箱。',
 invalid_name:'用户名用 3 至 32 位英文字母、数字、点、短横线或下划线，首位需为字母或数字。',
 password_length:'密码长度需为 10 至 256 个字符。',
 invalid_credentials:'用户名或凭据有误，请检查后重试。',
 invalid_challenge:'验证未通过或凭据已过期，请重新验证。',
 invalid_rescue:'请检查恢复密钥，保留大小写和符号。',
 invalid_grant:'这次授权与设备不符，请重新扫码。',invalid_link:'二维码无效或已使用，请重新生成。',
 invalid_identity:'设备身份发生变化，已停止同步。',unauthorized:'登录已过期，请重新登录。',
 registration_conflict:'用户名已注册。',device_limit:'已达到设备上限，请先移除不用的设备。',
 slow_down:'请求较多，请稍候再试。',targets_changed:'接收设备已变更，请重新选择。',event_expired:'此消息已超过投递时限。',
 clipboard_disabled:'请先在两台设备上启用剪贴板。',session_changed:'会话已变更，请重新登录。',
 invalid_request:'请检查输入后重试。',permission:'没有获得系统授权。',storage:'本机存储失败，请检查可用空间。',
 no_access:'此设备没有这条消息的解密权限。',bad_signature:'消息签名校验未通过，已暂停接收。',
 unavailable:'此设备暂不支持该功能。',secure_clip:'系统将这段文字标记为敏感，已阻止转发。',
 obsolete:'当前会话已结束。',host_timeout:'设备暂时没有响应，请稍后重试。',bad_box:'密钥或数据不匹配。'
}
export const explain=e=>e?.name==='OperationError'?'无法解锁。请检查密码或恢复密钥。':
  errors[e?.message||e]||'暂时无法连接，请检查网络再试。'
export const guard=fn=>async(...args)=>{try{return await fn(...args)}catch(e){rt.show(explain(e))}}
export function useRuntime(){useSyncExternalStore(rt.subscribe,rt.snapshot);return rt}
export function useMedia(query) {
 const [on,set]=useState(()=>matchMedia(query).matches)
 useEffect(()=>{const m=matchMedia(query),update=()=>set(m.matches);m.addEventListener('change',update);return()=>m.removeEventListener('change',update)},[query])
 return on
}
export function Brand() {
 return <a className="brand" aria-label="MsgSync 首页" href={native?undefined:'/'}>
  <svg width="29" height="29" viewBox="0 0 36 36" aria-hidden><path fill="currentColor" opacity=".6" d="M4 3h28a2 2 0 0 1 1.6 3.2L18 27 2.4 6.2A2 2 0 0 1 4 3"/><path fill="currentColor" d="M2 5a2 2 0 0 1 2.9-1.8L18 12 31.1 3.2A2 2 0 0 1 34 5v18a5 5 0 0 1-5 5H13l-8 6v-6.4A5 5 0 0 1 2 23Z"/><path d="m2 5 16 12L34 5v4L18 21 2 9" fill="var(--paper)"/></svg>MsgSync
 </a>
}
export function Back({onClick,children='返回'}) {
 return <button type="button" className="back" onClick={onClick}><ArrowLeft size={17}/>{children}</button>
}
export const ink='bg-neutral-950 text-white dark:bg-neutral-100 dark:text-black'
export const opal='bg-white text-neutral-900 dark:bg-neutral-800 dark:text-neutral-50'
export function Button({children,onClick,icon,primary=false,className='',...props}) {
 return <GlassButton type="button" icon={icon} material="tinted" pull={false} tempo="quick" className={'control '+(primary?ink:opal)+' '+className}
   onClick={onClick?guard(onClick):undefined} {...props}>{children}</GlassButton>
}
export function Action({children,run,fail,pending='请稍候',success='已完成',...props}) {
 return <GlassActionButton type="button" size="lg" material="tinted" className={ink} pendingLabel={pending} successLabel={success}
   onAction={run} resetAfter={1400} onActionError={e=>fail?fail(explain(e)):rt.show(explain(e))} {...props}>{children}</GlassActionButton>
}
export function Tabs({items,value,onChange,label,size='md',className=''}) {
 return <GlassTabs aria-label={label} size={size} className={'segmented '+className} highlightClassName="rest-lens" options={items.map(([value,label,icon])=>({value,label,icon}))}
   value={value} onValueChange={onChange} />
}
// A stable surface independent of the travelling selection. The kit repaints
// on scroll and content changes, with no continuous animation while idle.
const optics={
 borderColor:'#fff',borderAlpha:.82,borderWidth:1.25,
 bendMode:'bezel',bendDepth:.48,refraction:1.32,dispersion:.07,rimShine:.8,
 light:.76,inner:.58,frostMix:1,frostEdge:.63,shadow:0,cursorLight:false,
 dark:{tint:.84,borderColor:'#fff',borderAlpha:.22}
}
export function Navigation({saving,...tabs}){
 const reduce=useMedia('(prefers-reduced-motion: reduce)')
 return <nav className="navigation" data-glass-host="" aria-label="主导航">
   <GlassLayer tint={.55} blur={9} swell={false} optics={optics} disabled={saving||reduce}/>
   <Tabs {...tabs} label="页面导航" size="lg"/>
 </nav>
}
export function Toggle({title,detail,checked,onChange,disabled=false}) {
 const dark=useMedia('(prefers-color-scheme:dark)')
 const [attempt,settled]=useState(null)
 const [revision,restore]=useState(0)
 // The vendor Switch is optimistic. A pending confirmation or denied permission
 // can leave the prop unchanged, so reset only a rejected visual change.
 useEffect(()=>{
   if(!attempt)return
   if(attempt.value!==!!checked)restore(n=>n+1)
   settled(null)
 },[attempt,checked])
 const change=async value=>{await guard(onChange)(value);settled({value})}
 return <div className="setting" data-disabled={disabled}>
   <div><strong>{title}</strong>{detail&&<p>{detail}</p>}</div>
   <div className="switch"><Switch key={revision} label={title} theme={dark?'dark':'light'} checked={!!checked} disabled={disabled} onChange={change} color={dark?'#389660':'#1b8750'}/></div>
 </div>
}
export function Copy({value,children='复制全文',primary=false}){
 const [done,set]=useState(false)
 return <Button primary={primary} size="sm" icon={done?<Check/>:<CopyIcon/>} onClick={async()=>{
  try {await copy(value);set(true);setTimeout(()=>set(false),1600)}
  catch{rt.show('无法写入剪贴板，请展开后手动复制。')}
 }}>{done?'已复制':children}</Button>
}
export function Field({label,...props}) {
 return <label className="field"><span>{label}</span><input spellCheck={false} autoCapitalize="none" autoComplete="off" {...props}/></label>
}
export function Modal({title,onClose,children,locked=false}) {
 const ref=useRef()
 useEffect(()=>{const dialog=ref.current;dialog.showModal();return()=>dialog.close()},[])
 return <dialog ref={ref} onCancel={e=>{e.preventDefault();if(!locked)onClose()}} aria-label={title}>
   <div className="modal-head"><h2>{title}</h2>{!locked&&<button aria-label="关闭" className="icon" onClick={onClose}><X size={19}/></button>}</div>
   {children}
 </dialog>
}
export function RecoveryKey({code,close}) {
 const [saved,set]=useState(false)
 return <Modal title="保存你的恢复密钥" locked>
  <p>这是找回账号和解密历史的凭据。请把它单独存入密码管理器，不要发给其他人。</p>
  <div className="secret"><code>{code}</code><Copy value={code}>复制密钥</Copy></div>
  <p>若密码、可信设备和恢复密钥全部丢失，账号将无法找回。</p>
  <label className="agree"><input type="checkbox" checked={saved} onChange={e=>set(e.target.checked)}/>我已安全保存</label>
  <div className="actions"><Button primary disabled={!saved} onClick={close}>继续</Button></div>
 </Modal>
}
