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
try {
 const [a,b]=await Promise.all(['Pixel 7','iPad Mini'].map(async device=>{
  const context=await browser.newContext(devices[device]);
  await context.addInitScript(()=>{
   const Native=RTCPeerConnection;window.iceErrors=[];
   window.RTCPeerConnection=new Proxy(Native,{construct(target,args){
    const pc=new target({...args[0],iceTransportPolicy:'relay'});
    pc.addEventListener('icecandidateerror',e=>window.iceErrors.push([e.url,e.errorCode]));return pc;
   }});
  });
  const page=await context.newPage();await page.goto(root+'sync/?diagnostics=2',{waitUntil:'domcontentloaded',timeout:35000});
  await page.evaluate(()=>localStorage.setItem('math-book','g3-up'));return page;
 }));
 await a.getByRole('button',{name:'生成 6 位配对码',exact:true}).click();await b.locator('#code').fill(await a.locator('#pair-code').inputValue());await b.getByRole('button',{name:'连接设备',exact:true}).click();
 for(const page of [a,b]){
  await page.locator('#status').getByText(/没能建立连接|没找到这组配对码/).waitFor({timeout:29000});
  await page.getByRole('button',{name:'连接设备',exact:true}).waitFor({state:'visible'});
  const value=await page.evaluate(()=>[localStorage.getItem('math-book'),localStorage.getItem('learning-hub:device-pair:v1')]);
  assert.deepEqual(value,['g3-up',null]);
  console.log(await page.locator('#status').textContent());
 }
 await b.getByRole('button',{name:'连接设备',exact:true}).click();
 await b.getByRole('button',{name:'取消连接',exact:true}).click();
 await b.getByText('已取消配对，没有更改学习记录。').waitFor();
 console.log('Relay-only error, unchanged data, retry and cancel verified');
}finally{await browser.close();if(!live){server.close();server.closeAllConnections();}}
