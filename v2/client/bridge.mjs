// Native hosts intercept only packaged resources and forbid navigation, popups and iframes.
const win=globalThis.chrome?.webview
const android=globalThis.MsgSyncHost
export const platform=android?'android':win?'windows':'web'
export const native=platform!=='web'
const pending=new Map()
let seq=0
const handle=({id,value,error,event})=>{
  if(event){window.dispatchEvent(new CustomEvent('host',{detail:{event,value}}));return}
  const request=pending.get(id)
  if(!request)return
  clearTimeout(request.timer)
  pending.delete(id)
  if(error)request.reject(Error(error))
  else request.resolve(value)
}
win?.addEventListener('message',e=>handle(e.data))
if(android)android.onmessage=e=>handle(JSON.parse(e.data))
export function host(action,data=null) {
  if(!native)return Promise.resolve(null)
  const id=++seq
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('host_timeout'))},action==='permission'?90000:15000)
    pending.set(id,{resolve,reject,timer})
    const msg={id,action,data}
    if(android)android.postMessage(JSON.stringify(msg))
    else win.postMessage(msg)
  })
}
export function copy(text) {
  if(native)return host('copy',text)
  return navigator.clipboard.writeText(text)
}
