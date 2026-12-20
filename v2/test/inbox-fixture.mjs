// Fictional inbox shared by the Web and packaged-client acceptance tests.
export const data=[
 ['云笺','登录验证码 482619，5 分钟内有效。'],
 ['青禾书店','你订的《海边的房间》已到店，请在周五前领取。'],
 ['千帆快递','取件码 3-2-4567，包裹在东门自提柜。'],
 ['城南图书馆','《时间简史》还有两天到期。'],
 ['山野行','明天上午 9 点的步道预约已确认。'],
 ['墨谷咖啡','取餐号 A108，饮品已做好。'],
 ['星海影院','电影将于今天 19:30 开场，3 号厅。'],
 ['松林出行','列车将从 4 号站台发车，请提前进站。'],
 ['轻舟课堂','实验室开放预约。名额有限，请准时到场。'],
 ['风铃','安全码 073052，请在本人设备上使用。'],
 ['青石书院','周日读书会改到二楼活动室。'],
 ['城市骑行','上次骑行共 6.7 公里，耗时 26 分钟。'],
 ['小满生活','你的订单 812463 预计明天送达。'],
 ['海棠剧场','本周六晚 7 点，音乐会不见不散。'],
 ['白沙驿站','凭 2-9-3046 取件，位置在北门。'],
 ['微风','登录码 380419，请勿告诉他人。'],
 ['青云工作室','已收到你的作品，感谢参与本次征集。'],
 ['星辰体育','今天的场地已经预订成功。'],
 ['回声电台','新节目已订阅，星期三更新。'],
 ['城西服务中心','您的业务已办结，感谢您的支持。']
]

export async function sendInbox(first,other){
 const start=new Date()
 // A midnight separator changes the first-screen count. Use complete rows from one day.
 if(start.getHours()<4)start.setHours(-1,0,0,0)
 else start.setMinutes(0,0,0)
 for(const [i,[title,body]] of data.entries()){
   const from=i%3===1?other:first
   await from.send(title,body,0,'sms',[],{at:start.valueOf()-i*11*60000})
 }
}
