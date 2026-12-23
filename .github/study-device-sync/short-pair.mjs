import {openPeer, random} from './peer-link.mjs';
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const text=new TextEncoder();
export const PIN_LIFETIME=180000;
export function pinFromText(value){const input=value.trim().replace(/[０-９]/g,c=>String(c.charCodeAt(0)-65296));return /^[0-9]{6}$/.test(input)?input:null;}
export function createPin(){
 const n=new Uint32Array(1);
 do{crypto.getRandomValues(n);}while(n[0]>=4294000000);
 return String(n[0]%1000000).padStart(6,'0');
}
function fingerprint(description){
 const hashes=[...new Set([...String(description?.sdp).matchAll(/^a=fingerprint:(sha-256 [A-F0-9:]+)\s*$/gim)].map(m=>m[1].toLowerCase()))];
 if(hashes.length!==1)throw new Error('无法核验设备，需要重新配对。');
 return hashes[0];
}
export function beginShortPair(role,pin,{status,verify,success,failed}){
 const room=`study-pin-v3-${pin}`, peer=openPeer(role==='host'?room:`study-join-v3-${random(16)}`);
 let connection,deadline, opening, retry, expiry, closing=false, generation=0;
 const network='找到配对设备，但没能建立连接。请把两台设备连到同一个普通 Wi-Fi 后重试。';
 const opened=()=>status(role==='host'?'配对码已生成，3 分钟内有效。':'正在查找配对码对应的设备…');
 const stop=()=>{
  if(closing)return;closing=true;clearTimeout(deadline);clearTimeout(opening);clearTimeout(retry);clearTimeout(expiry);peer.destroy();
 };
 function error(message){if(closing)return;stop();failed(message);}
 function unavailable(){
  if(closing||role!=='guest')return;
  if(connection){generation++;const c=connection;connection=undefined;clearTimeout(deadline);c.close();}
  if(!retry)retry=setTimeout(()=>{retry=undefined;if(!closing&&!connection&&peer.open)dial();},1300);
 }
 function dial(){
  const conn=peer.connect(room,{reliable:true});if(!conn){error('未能发起连接，请重试。');return;}bind(conn);
 }
 function bind(conn){
  if(closing||connection){conn.close();return;}
  const current=++generation;connection=conn;
  let local=false,remote=false,credential,gotVerification=false,finishing=false;
  const valid=()=>!closing&&current===generation;
  const finish=(secret)=>{
   finishing=true;
   // Give the reliable channel time to deliver its final control message.
   setTimeout(()=>{if(!valid())return;stop();success({role,code:secret});},350);
  };
  function agree(){
   if(!valid()||!local||!remote||role!=='host'||credential)return;
   credential=random();conn.send({type:'device-credential',value:credential});
  }
  deadline=setTimeout(()=>error(network),16000);
  conn.on('close',()=>{if(valid()&&!finishing)error('设备连接中断，请保持两台设备停留在同步页后重试。');});
  conn.on('error',()=>{if(valid())error(network);});
  conn.on('open',async()=>{
   if(!valid())return;clearTimeout(deadline);
   if(role==='guest'){clearTimeout(expiry);expiry=setTimeout(()=>error('核对超时，请重新配对。'),PIN_LIFETIME);}
   try{
    const localFp=fingerprint(conn.peerConnection?.localDescription),remoteFp=fingerprint(conn.peerConnection?.remoteDescription);
    const ordered=role==='host'?[localFp,remoteFp]:[remoteFp,localFp];
    const mark=hex(await crypto.subtle.digest('SHA-256',text.encode(`learning-hub:pair-verification:v3:${ordered.join(':')}`))).slice(0,24).toUpperCase();
    if(!valid())return;gotVerification=true;
    verify(mark,()=>{
     if(!valid()||local)return;local=true;conn.send({type:'user-confirmed'});agree();
    });
   }catch{error('无法核验设备，请重新配对。');}
  });
  conn.on('data',data=>{
   if(!valid()||!data)return;
   if(data.type==='user-confirmed'&&!remote){remote=true;agree();}
   if(data.type==='device-credential'&&role==='guest'&&gotVerification&&local&&remote&&!credential&&typeof data.value==='string'&&/^[a-f0-9]{24}$/.test(data.value)){
    credential=data.value;conn.send({type:'credential-received'});
   }
   if(data.type==='credential-received'&&role==='host'&&local&&remote&&credential&&!finishing){conn.send({type:'pair-finished'});finish(credential);}
   if(data.type==='pair-finished'&&role==='guest'&&local&&remote&&credential&&!finishing)finish(credential);
  });
 }
 opening=setTimeout(()=>error('配对服务没有响应，请检查网络后重试。'),12000);
 expiry=setTimeout(()=>error(role==='host'?'配对码已过期，请重新生成。':'没找到这组配对码。请确认两台设备都在同步页，检查数字后再点「连接设备」。'),role==='host'?PIN_LIFETIME:17000);
 peer.on('open',()=>{if(closing)return;clearTimeout(opening);opened();if(role==='guest')dial();});
 peer.on('connection',conn=>{if(role==='host'&&conn.peer.startsWith('study-join-v3-')){status('找到设备，正在建立连接…');bind(conn);}else conn.close();});
 peer.on('error',e=>{
  if(closing)return;
  if(e.type==='peer-unavailable'){status('还没找到配对码，正在重试…');unavailable();return;}
  if(e.type==='unavailable-id'&&role==='host')return error('这个配对码已被占用，请再生成一次。');
  error('配对服务连接失败，请检查网络后重试。');
 });
 peer.on('disconnected',()=>error('配对服务已断开，请重试。'));
 return stop;
}
