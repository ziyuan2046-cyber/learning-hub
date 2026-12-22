import http from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { ownerA, ownerB, testDb } from './test-db.mjs';
const live=process.argv.includes('--live');
let networkBroken=false;
const sent = new Set();
const {db,rpc} = live ? {} : await testDb();
const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const token = owner => `${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:owner,exp:Math.floor(Date.now()/1000)+3600})}.dGVzdA`;
const users = new Map([['phone@example.test',ownerA],['tablet@example.test',ownerB]]);
const headers = {json:'application/json',html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8'};
const body = async req => {let s='';for await (const bit of req) s+=bit;return JSON.parse(s||'{}');};
const staticFiles = new Map([['/learning-hub/','index.html'],['/learning-hub/sync/','sync/index.html'],['/learning-hub/sync/v1.js','sync/v1.js'],['/learning-hub/sync/v1.css','sync/v1.css'],['/learning-hub/sw.js','sw.js']]);
const server=http.createServer(async (req,res)=>{
  const reply=(status,value)=>{res.writeHead(status,{'content-type':headers.json,'cache-control':'no-store'});res.end(JSON.stringify(value));};
  const url=new URL(req.url,'http://127.0.0.1');
  try {
    if (url.pathname==='/learning-hub/sync/config.json') return reply(200,{enabled:true,url:`http://127.0.0.1:${server.address().port}`,publishableKey:'sb_publishable_TEST_ONLY'});
    if (url.pathname==='/auth/v1/otp') {
      const {email,create_user} = await body(req);
      if(!users.has(email)||create_user!==false)return reply(422,{message:'invalid test login'});
      sent.add(email);return reply(200,{});
    }
    if (url.pathname==='/auth/v1/verify') {
      const {email,token:otp,type} = await body(req);
      if(!sent.delete(email)||otp!=='123456'||type!=='email')return reply(422,{message:'invalid test code'});
      const owner=users.get(email);
      return reply(200,{access_token:token(owner),refresh_token:'test-only-'+owner,expires_in:3600,token_type:'bearer',user:{id:owner,email,aud:'authenticated'}});
    }
    if (url.pathname==='/auth/v1/logout') {res.writeHead(204);return res.end();}
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      if(networkBroken) return reply(503,{message:'test offline'});
      let caller;
      try {caller=JSON.parse(Buffer.from(req.headers.authorization.split('.')[1],'base64url')).sub;}catch{}
      const {owner,expected,incoming}=await body(req);
      try {return reply(200,await rpc(caller,owner,expected,incoming));}
      catch(e){return reply(403,{code:e.code,message:e.message});}
    }
    const path=staticFiles.get(url.pathname);
    if(!path)return reply(404,{});
    const data=await readFile(new URL(`./release/site/${path}`,import.meta.url));
    res.writeHead(200,{'content-type':headers[path.split('.').at(-1)]??'application/octet-stream'});
    res.end(data);
  } catch(e) {console.error(e);reply(500,{message:'test server failed'});}
});
if(!live)await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=live?'https://ziyuan2046-cyber.github.io':`http://127.0.0.1:${server.address().port}`;
const home=origin+'/learning-hub/';
const sample = {
  'hanzi-error-book-v1':'[{"char":"学"}]','guoxue-favorites-v5':'["poem-one"]',
  'waiyan-review-v1':'{"unit-1":{}}','xiaoyuan:progress:book-1':'[1,2]','math-book':'g4-up',
};
const settings = [
  ['iPhone Safari 模拟',webkit,'iPhone 13','Android phone 模拟',chromium,'Pixel 7','phone@example.test'],
  ['iPad Safari 模拟',webkit,'iPad Mini','Android tablet 模拟',chromium,{...devices['Pixel 7'],viewport:{width:800,height:1150}},'tablet@example.test'],
];
const options = engine => engine===chromium ? {channel:'chrome'} : {};
async function open(browser,device,fromHome=true) {
  const ctx=await browser.newContext(typeof device==='string'?devices[device]:device);
  const page=await ctx.newPage();page.setDefaultTimeout(12000);
  if (fromHome) {
    await page.goto(home+(live?'?v=20261222-study-sync-v1':''),{waitUntil:'domcontentloaded',timeout:45000});
    await page.getByRole('link',{name:'同步学习数据'}).click({timeout:15000});
  } else await page.goto(home+'sync/',{waitUntil:'domcontentloaded',timeout:45000});
  await page.getByRole('heading',{name:'同步学习数据'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  return page;
}
async function login(page,email) {
  await page.locator('#email').fill(email);
  await page.getByRole('button',{name:'发送验证码'}).click();
  await page.locator('#code').fill('123456');
  await page.getByRole('button',{name:'登录',exact:true}).click();
  await page.getByText('已登录：'+email).waitFor();
}
const action = page=>page.getByRole('button',{name:'同步学习数据',exact:true}).click();
const success = page=>page.getByText('同步完成。重新打开课程即可继续学习。').waitFor();
try {
  for (const [ios,os,apple,android,adt,device,email] of settings) {
    const b1 = await os.launch(options(os)), b2=await adt.launch(options(adt));
    try {
      const p1=await open(b1,apple),p2=await open(b2,device);
      if(live) {
        for(const p of [p1,p2]) {await p.getByText('云同步尚未开通。现有课程和本机学习记录不受影响。').waitFor();assert.equal(await p.locator('#login').isVisible(),false);}
        console.log(ios,android,'线上入口和未配置状态通过');continue;
      }
      await p1.evaluate(records=>{for(const [k,v] of Object.entries(records))localStorage.setItem(k,v);localStorage.setItem('guoxue-personal-text-v1:test','"notes"');},sample);
      await login(p1,email);await action(p1);await p1.getByRole('heading',{name:'首次同步'}).waitFor();
      await p1.getByRole('button',{name:'确认同步'}).click();await success(p1);
      await login(p2,email);await action(p2);await success(p2);
      const read=(p,k)=>p.evaluate(key=>localStorage.getItem(key),k);
      for(const [key,val] of Object.entries(sample)) assert.equal(await read(p2,key),val,key);
      assert.equal(await read(p2,'guoxue-personal-text-v1:test'),null);
      await p2.evaluate(()=>localStorage.setItem('math-book','g5-up'));
      await p1.evaluate(()=>localStorage.setItem('math-book','g5-down'));
      await action(p2);await success(p2);
      await action(p1);await p1.getByRole('heading',{name:'选择保留哪份记录'}).waitFor();
      assert.equal(await read(p1,'math-book'),'g5-down');
      await p1.getByRole('radio',{name:'云端（5 年级上册）'}).check();
      await p1.getByRole('button',{name:'确认同步'}).click();await success(p1);
      assert.equal(await read(p1,'math-book'),'g5-up');
      networkBroken=true;await action(p2);await p2.getByText('无法读取云端记录', {exact:false}).waitFor();
      assert.equal(await read(p2,'math-book'),'g5-up');
      networkBroken=false;
      await p2.getByRole('button',{name:'退出账号'}).click();await p2.getByText('已退出账号，本机已有的学习记录仍保留。').waitFor();
      assert.equal(await read(p2,'math-book'),'g5-up');
      console.log(ios,android,'五科直接拉取、冲突处理、网络失败、退出保留数据通过');
    }finally{await b1.close();await b2.close();}
  }
}finally {if(!live){server.close();await db.close();}}
