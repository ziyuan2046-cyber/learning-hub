import express from 'express';
import http from 'node:http';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve as absolute } from 'node:path';
import { ExpressPeerServer } from 'peer';
import { chromium, webkit, devices } from 'playwright';
const live=process.argv.includes('--live'), cloud=process.argv.includes('--cloud');
const app=express(),server=http.createServer(app);
if(!live){
 app.use('/peers',ExpressPeerServer(server,{path:'/',allow_discovery:false}));
 app.use('/learning-hub',express.static(absolute('release/site')));
 server.listen(0,'127.0.0.1');await once(server,'listening');
}
const root=live?'https://ziyuan2046-cyber.github.io/learning-hub/':`http://${cloud?'localhost':'127.0.0.1'}:${server.address().port}/learning-hub/`;
const testCases=[['iPhone 13','Pixel 7'],['iPad Mini',{...devices['Pixel 7'],viewport:{width:800,height:1150}}]];
const fav='guoxue-favorites-v5', math='math-book', read='xiaoyuan:progress:lesson', word='waiyan-book', wrong='hanzi-error-book-v1';
const aData={[fav]:'["poem-a"]',[math]:'g1-up',[word]:'g1-down','guoxue-personal-text-v1:one':'"private notes"'};
const bData={[fav]:'["poem-b"]',[math]:'g2-up',[read]:'["line-1"]',[wrong]:'[{"source":"write","book":"b0","pinyin":"xué","char":"学","grade":1,"term":"上册","types":["write"]}]'};
const open=async(b,c)=>{const ctx=await b.newContext(typeof c==='string'?devices[c]:c);const p=await ctx.newPage();p.setDefaultTimeout(live?30000:18000);p.on('pageerror',e=>console.log('page error:',e.message));p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource'))console.log('console:',m.text());});await p.goto(root+(live?'?v=20261222-device-sync-v4':''),{waitUntil:'domcontentloaded',timeout:45000});await p.getByRole('link',{name:'双向同步'}).click();await p.getByRole('heading',{name:'双向同步'}).waitFor();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);return p;};
const get=(p,k)=>p.evaluate(key=>localStorage.getItem(key),k);
const seed=(p,values)=>p.evaluate(v=>Object.entries(v).forEach(([k,value])=>localStorage.setItem(k,value)),values);
const status=(p,s)=>p.locator('#status').getByText(s,{exact:false}).waitFor();
const button=(p,name)=>p.getByRole('button',{name,exact:true});
async function start(a,b){await button(a,'开始双向同步').click();await button(b,'同意同步').click();await a.locator('#review:not([hidden])').waitFor();}
async function finish(a,b){await button(a,'确认同步').click();await status(a,'双向同步完成');await status(b,'本机已更新');}
try{
 for(const [apple,android] of testCases){
  const wk=await webkit.launch(), c=await chromium.launch({channel:'chrome'});
  const probe=await open(wk,apple);
  const features=await probe.evaluate(()=>({rtc:typeof RTCPeerConnection,subtle:!!crypto.subtle}));
  let s=wk;
  if(features.rtc==='undefined'||!features.subtle){
   await status(probe,'此环境不支持设备连接');
   console.log(apple,'WebKit UI and fallback verified',features,'; running WebRTC with Chromium touch profile');
   s=c;
  }
  let a,b;
  try{
   [a,b]=await Promise.all([open(s,apple),open(c,android)]);await seed(a,aData);await seed(b,bData);
   await button(b,'连接设备').click();await status(b,'请输入或粘贴 6 位数字');
   assert.equal(await b.locator('#code').getAttribute('aria-invalid'),'true');
   await button(a,'生成 6 位配对码').click();await status(a,'配对码已生成');
   const pin=await a.locator('#pair-code').inputValue();assert.match(pin,/^[0-9]{6}$/);
   await b.locator('#code').evaluate((el,pin)=>{const clip=new DataTransfer();clip.setData('text/plain',pin);el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:clip}));},pin);
   assert.equal(await b.locator('#code').inputValue(),pin);await status(b,'配对码已粘贴');
   // Use Chromium's real clipboard integration as well as the native paste event.
   await b.context().grantPermissions(['clipboard-read','clipboard-write']);await b.bringToFront();
   await b.evaluate(async value=>navigator.clipboard.writeText(value),pin);await b.locator('#code').fill('');
   await button(b,'粘贴').click();await status(b,'配对码已粘贴');assert.equal(await b.locator('#code').inputValue(),pin);
   await button(b,'连接设备').click();assert.equal(await button(b,'正在连接…').isDisabled(),true);
   await Promise.all([a.locator('#verify').waitFor(),b.locator('#verify').waitFor()]);
   assert.equal(await a.locator('#verification-code').textContent(),await b.locator('#verification-code').textContent());
   await button(b,'一致，确认配对').click();await status(b,'本机已确认');
   assert.equal(await get(b,'learning-hub:device-pair:v1'),null);assert.equal(await get(b,word),null);
   await button(a,'一致，确认配对').click();
   await Promise.all([status(a,'另一台设备已连接'),status(b,'另一台设备已连接')]);
   await button(a,'开始双向同步').click();await button(b,'拒绝').click();await status(a,'对方已取消');assert.equal(await get(a,read),null);
   // Ensure the guest can start and the first conflict can be skipped.
   await start(b,a);await finish(b,a);
   for(const p of [a,b]){assert.deepEqual(JSON.parse(await get(p,fav)).sort(),['poem-a','poem-b']);assert.equal(await get(p,read),bData[read]);assert.equal(await get(p,wrong),bData[wrong]);assert.equal(await get(p,word),aData[word]);}
   assert.equal(await get(b,'guoxue-personal-text-v1:one'),null);assert.equal(JSON.parse(await get(b,'learning-hub:device-pair:v1')).code.length,24);assert.equal(await get(a,math),'g1-up');assert.equal(await get(b,math),'g2-up');
   await b.reload();await Promise.all([status(a,'另一台设备已连接'),status(b,'另一台设备已连接')]);
   await seed(a,{[fav]:'["poem-b"]'});await start(a,b);
   await a.getByRole('group',{name:/国学.*poem-a/}).getByRole('radio',{name:/保留本机/}).check();
   await a.getByRole('group',{name:/数学/}).getByRole('radio',{name:/保留对方设备/}).check();
   await finish(a,b);
   for(const p of [a,b]){assert.equal(await get(p,fav),'["poem-b"]');assert.equal(await get(p,math),'g2-up');}
   console.log(apple, typeof android==='string'?android:'Android tablet', 'paired, exchanged records, rejected request, skipped/confirmed conflicts, reconnected, deleted');
  }catch(e){for(const p of [a,b])if(p)console.log('STATUS',await p.locator('#status').textContent().catch(()=>null));throw e;}
  finally{await wk.close();await c.close();}
 }
}finally{if(!live){server.close();server.closeAllConnections();}}



