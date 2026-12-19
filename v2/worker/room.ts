import { DurableObject } from 'cloudflare:workers'
import type {Env} from './shared'

interface Binding {device:string;expires:number;guest:boolean;epoch:string}

// Only the authenticated Worker can invoke this object. No user payload is stored here.
export class Room extends DurableObject<Env> {
 async fetch(req:Request){
   const auth:Binding=JSON.parse(req.headers.get('X-Binding')!)
   if (auth.expires<=Date.now())return new Response(null,{status:401})
   for(const old of this.ctx.getWebSockets(auth.device))old.close(4002,'replaced')
   const sockets=new WebSocketPair()
   this.ctx.acceptWebSocket(sockets[1],[auth.device])
   sockets[1].serializeAttachment(auth)
   sockets[1].send('{"type":"ready"}')
   this.presence(auth,true)
   return new Response(null,{status:101,webSocket:sockets[0]})
 }
 private presence(a:Binding,online:boolean){
   for(const ws of this.ctx.getWebSockets()){
     const peer=ws.deserializeAttachment() as Binding
     if(peer.device===a.device||peer.epoch!==a.epoch||peer.guest||peer.expires<=Date.now()||ws.readyState!==1)continue
     try{ws.send(JSON.stringify({type:'presence',device:a.device,online}))}catch{ws.close(1011,'reconnect')}
   }
 }
 async push(type:string,targets?:string[],payload?:string,epoch?:string,skip?:string) {
   let n=0
   for(const ws of this.ctx.getWebSockets()){
     try {
       const a=ws.deserializeAttachment() as Binding
       if(a.expires<=Date.now()){ws.close(4001,'expired');continue}
       if(skip===a.device)continue
       if(epoch && epoch!==a.epoch)continue
       if(targets&&!targets.includes(a.device))continue
       if(a.guest && type!=='live')continue
       if(ws.readyState!==1)continue
       ws.send(payload?JSON.stringify({type,payload}):JSON.stringify({type}))
       n++
     }catch{ws.close(1011,'reconnect')}
   }
   return n
 }
 async disconnect(device:string) {
   for(const ws of this.ctx.getWebSockets(device||undefined))ws.close(4001,'revoked')
   if(device)await this.push('devices')
 }
 async online(){
   return [...new Set(this.ctx.getWebSockets().filter(ws=>ws.readyState===1&&ws.deserializeAttachment().expires>Date.now())
    .map(ws=>String(ws.deserializeAttachment().device)))]
 }
 webSocketMessage(socket:WebSocket){socket.close(1008,'read only')}
 webSocketClose(socket:WebSocket,code:number){
   const a=socket.deserializeAttachment() as Binding
   socket.close(code===1000?1000:1001)
   if(!this.ctx.getWebSockets(a.device).some(w=>w!==socket&&w.readyState===1))this.presence(a,false)
 }
 webSocketError(socket:WebSocket){this.webSocketClose(socket,1011)}
}
