import {type Env,type Data,type User,consume,day,externalIP,mac,ticket,binary,equal} from './shared'

const vendors=['华为','小米','OPPO','vivo','荣耀','三星','Google','其他']
function vendor(v:string) {
 const patterns=[/huawei/i,/xiaomi|redmi|poco/i,/oppo|realme|oneplus/i,/vivo|iqoo/i,/honor/i,/samsung/i,/google/i]
 return vendors[patterns.findIndex(x=>x.test(v))]||'其他'
}
function random(n:number) {return crypto.getRandomValues(new Uint32Array(1))[0]%n}
function choice(question:string,correct:string,alternatives:string[]) {
 const wrong=[...new Set(alternatives)].filter(s=>s!==correct)
 if(!wrong.length)return null
 const choices:string[]=[]
 while(wrong.length&&choices.length<3)choices.push(wrong.splice(random(wrong.length),1)[0])
 const index=random(choices.length+1)
 choices.splice(index,0,correct)
 return {question,choices,correct:String(index)}
}
interface Visit {network:string;at:number;region:string|null;platform:string;vendor:string}
export function near(ip:string) {
 if(ip.includes(':')){
   const [head,tail]=ip.split('::')
   const a=head?head.split(':'):[],b=tail?tail.split(':'):[]
   return [...a,...Array(Math.max(0,8-a.length-b.length)).fill('0'),...b].slice(0,4).join(':')
 }
 return ip.split('.').slice(0,3).join('.')
}
export function timeLabel(at:number,offset:number) {
 const d=new Date(at-offset*60000),h=Math.floor(d.getUTCHours()/2)*2
 const z=(i:number)=>String(i).padStart(2,'0')
 return (d.getUTCMonth()+1)+' 月 '+d.getUTCDate()+' 日（星期'+'日一二三四五六'[d.getUTCDay()]+'）'+z(h)+':00–'+z(h+2)+':00'
}
export function question(visits:Visit[],offset:number,geo:boolean) {
 const questions=[]
 const lastPhone=visits.find(v=>v.platform==='android')
 if(lastPhone)questions.push(choice('最近一次登录的手机来自哪家厂商？',lastPhone.vendor,vendors))
 const windows=visits.some(v=>v.platform==='windows')
 questions.push(choice('过去 7 天，你在 Windows 客户端登录过吗？',windows?'登录过':'没有',['登录过','没有']))
 const labels=new Set(visits.map(v=>timeLabel(v.at,offset)))
 const times=Array.from({length:80},(_,i)=>timeLabel(Date.now()-(i+1)*7200000,offset)).filter(x=>!labels.has(x))
 if(times.length>=3)questions.push(choice('过去 7 天，你在哪个时间登录过？',timeLabel(visits[random(visits.length)].at,offset),times))
 const place=geo&&visits.find(v=>v.region)?.region
 if(place)questions.push(choice('最近一次记录的登录地区是哪里？',place,['Shanghai','Beijing','Hangzhou','Chengdu','Shenzhen','Tokyo']))
 return questions[random(questions.length)]!
}
export async function visit(r:Request,env:Env,u:User,b:Data) {
 return env.DB.prepare('INSERT INTO logins(uid,network,platform,vendor,region,at) VALUES (?,?,?,?,?,?)')
 .bind(u.id,await mac(env,'network/'+u.id,near(externalIP(r))),b.device.platform,
  b.device.platform==='android'?vendor(String(b.vendor||'').slice(0,48)):'',u.geo?(r.cf?.city||r.cf?.region||null):null,Date.now())
}
export async function verifyRisk(r:Request,env:Env,u:User,b:Data) {
 const now=Date.now()
 const visits=(await env.DB.prepare('SELECT network,at,platform,vendor,region FROM logins WHERE uid=? AND at>? ORDER BY at DESC LIMIT 60').bind(u.id,now-7*day).all<Visit>()).results
 const net=await mac(env,'network/'+u.id,near(externalIP(r)))
 const frequent=visits.filter(v=>v.at>now-600000).length
 const high=frequent>=8
 const medium=frequent>=4 || (u.geo && !!r.cf?.city && visits.some(v=>v.region)&& !visits.some(v=>v.region===r.cf?.city))
 const familiar=visits.some(v=>v.network===net)
 if(!high && !medium && (familiar || (u.risk==='easy'&&visits.length)))return null
 if(binary(b.recovery,43) && equal(await mac(env,'rescue/'+u.id,b.recovery),u.recovery))return null
 const strong=high || (medium && u.risk==='strict')
 const ask=visits.length && !strong && ((!medium && u.risk==='balanced')||(medium&&u.risk==='easy'))
 const subject=[u.id,u.epoch,net,b.device.id].join('/')
 if(ask) {
   const miss=await mac(env,'quiz-miss',u.id+'/'+u.epoch+'/'+net)
   const stronger=await env.DB.prepare('SELECT 1 FROM challenges WHERE id=? AND expires>?').bind(miss,now).first()
   if(stronger)b.fallback=true
   else if(b.challenge && b.answer!==undefined){
     try {await consume(env,b.challenge,'quiz',subject,String(b.answer));return null}
     catch {
       b.fallback=true
       await env.DB.prepare("INSERT OR REPLACE INTO challenges(id,purpose,subject,answer,expires) VALUES (?,'quiz-miss','','',?)")
        .bind(miss,now+600000).run()
     }
   }
 }
 if(ask && !b.fallback) {
   const q=question(visits,Math.min(840,Math.max(-840,Number(b.offset)||0)),!!u.geo)
   return {step:'question',question:q.question,choices:q.choices,challenge:await ticket(env,'quiz',subject,q.correct)}
 }
 return {step:'strong'}
}
