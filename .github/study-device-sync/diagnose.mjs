import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import express from 'express';
import {once} from 'node:events';
import {resolve} from 'node:path';
const live=process.argv.includes('--live'),app=express();
app.use('/learning-hub',express.static(resolve('release/site')));
const server=createServer(app);
if(!live){server.listen(0,'127.0.0.1');await once(server,'listening');}
const root=live?'https://ziyuan2046-cyber.github.io/learning-hub/':`http://localhost:${server.address().port}/learning-hub/`;
const browser=await chromium.launch({channel:'chrome'});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const status=(page,msg,ms=30000)=>page.locator('#status').getByText(msg,{exact:false}).waitFor({timeout:ms});
try {
 const [a,b]=await Promise.all(['Pixel 7','iPad Mini'].map(async device=>{
  const context=await browser.newContext(devices[device]);
  await context.addInitScript(()=>{
   const Native=RTCPeerConnection;window.forceRelay=true;
   window.RTCPeerConnection=new Proxy(Native,{construct(target,args){
    return new target({...args[0],...(window.forceRelay?{iceTransportPolicy:'relay'}:{})});
   }});
  });
  const page=await context.newPage();await page.goto(root+'sync/?diagnostics=4',{waitUntil:'domcontentloaded',timeout:35000});
  await page.evaluate(()=>localStorage.setItem('math-book','g3-up'));return page;
 }));
 await button(a,'生成 6 位配对码').click();await status(a,'配对码已生成');
 const pin=await a.locator('#pair-code').inputValue();
 await b.locator('#code').fill(pin);await button(b,'连接设备').click();
 // Both must show the same root cause, not the prior misleading "PIN not found".
 await Promise.all([a,b].map(page=>status(page,'已找到设备，但网络未能建立直连')));
 for(const page of [a,b]){
  const value=await page.evaluate(()=>[localStorage.getItem('math-book'),localStorage.getItem('learning-hub:device-pair:v1')]);
  assert.deepEqual(value,['g3-up',null]);
  console.log(await page.locator('#status').textContent());
 }
 assert.equal(await a.locator('#pair-code').inputValue(),pin);
 assert.equal(await b.locator('#code').inputValue(),pin);
 await button(b,'连接设备').click();await button(b,'取消连接').click();
 await status(b,'已取消配对，没有更改学习记录');
 assert.equal(await b.locator('#code').inputValue(),pin);
 // Restore direct connectivity, without refreshing either page or generating a new PIN.
 await Promise.all([a,b].map(page=>page.evaluate(()=>window.forceRelay=false)));
 await button(b,'连接设备').click();
 await Promise.all([a,b].map(page=>page.locator('#verify').waitFor({timeout:30000})));
 assert.equal(await a.locator('#verification-code').textContent(),await b.locator('#verification-code').textContent());
 await Promise.all([a,b].map(page=>button(page,'一致，确认配对').click()));
 await Promise.all([a,b].map(page=>status(page,'另一台设备已连接')));
 for(const page of [a,b])assert.equal(await page.evaluate(()=>localStorage.getItem('math-book')),'g3-up');
 console.log('PASS: both ends distinguish confirmed peer from failed direct channel; same code works after retry; cancel and failed attempts preserve study records');
}finally{await browser.close();if(!live){server.close();server.closeAllConnections();}}
