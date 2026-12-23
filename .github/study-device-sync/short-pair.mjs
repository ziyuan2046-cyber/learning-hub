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
 let connection,deadline, opening, retry, expiry, closing=false, generation=0, found=false;
 const network='已找到设备，但网络未能建立直连。请把两台设备连到同一个普通 Wi-Fi，再在输入配对码的设备上重试。';
 const noReply='暂未收到另一台设备的回应。请确认两台设备都停在同步页、配对码未过期，再重试。';
 const opened=()=>status(role==='host'?'配对码已生成，3 分钟内有效。':'正在查找配对码对应的设备…');
 const stop=()=>{
  if(closing)return;closing=true;clearTimeout(deadline);clearTimeout(opening);clearTimeout(retry);clearTimeout(expiry);peer.destroy();
 };
 function error(message){if(closing)return;stop();failed(message);}
 function dropConnection(){
  generation++;
  const c=connection;connection=undefined;clearTimeout(deadline);c?.close();
 }
 function connectionFailed(message){
  if(closing)return;
  // Keep an advertised host code usable until its original expiry. A guest can
  // retry the same code without making the host generate and share a new one.
  if(role==='host'&&peer.open){dropConnection();failed(message+' 配对码仍可用，过期后需重新生成。',{keepCode:true});}
  else error(message);
 }
 function unavailable(){
  if(closing||role!=='guest'||found)return;
  dropConnection();
  if(!retry)retry=setTimeout(()=>{retry=undefined;if(!closing&&!connection&&peer.open)dial();},1300);
 }
 function dial(){
  const conn=peer.connect(room,{reliable:true});if(!conn){error('未能发起连接，请重试。');return;}bind(conn);
 }
 function bind(conn){
  if(closing||connection){conn.close();return;}
  const current=++generation;connection=conn;
  let local=false,remote=false,credential,gotVerification=false,finishing=false,channelOpen=false,seenRemote=false;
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
  const rtc=conn.peerConnection;
  function foundRemote(){
   if(!valid()||seenRemote)return;
   seenRemote=true;found=true;
   if(role==='guest')clearTimeout(expiry);
   clearTimeout(deadline);
   deadline=setTimeout(()=>connectionFailed(network),16000);
   status('已找到设备，正在建立网络连接…');
  }
  const checkRemote=()=>{if(rtc?.remoteDescription)foundRemote();};
  rtc?.addEventListener('signalingstatechange',checkRemote);
  rtc?.addEventListener('iceconnectionstatechange',checkRemote);
  if(role==='host')foundRemote();else checkRemote();
  const connectionProblem=()=>{
   if(!valid()||finishing)return;
   checkRemote();
   connectionFailed(channelOpen?'设备连接中断，请保持两台设备停留在同步页后重试。':found?network:noReply);
  };
  conn.on('close',connectionProblem);
  conn.on('error',connectionProblem);
  conn.on('open',async()=>{
   if(!valid())return;foundRemote();channelOpen=true;clearTimeout(deadline);
   if(role==='guest')expiry=setTimeout(()=>error('核对超时，请重新配对。'),PIN_LIFETIME);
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
 if(role==='host')expiry=setTimeout(()=>error('配对码已过期，请重新生成。'),PIN_LIFETIME);
 peer.on('open',()=>{if(closing)return;clearTimeout(opening);opened();if(role==='guest'){expiry=setTimeout(()=>error(noReply),17000);dial();}});
 peer.on('connection',conn=>{if(role==='host'&&conn.peer.startsWith('study-join-v3-')){bind(conn);}else conn.close();});
 peer.on('error',e=>{
  if(closing)return;
  if(e.type==='peer-unavailable'){if(!found){status('暂未收到设备回应，正在重试…');unavailable();}return;}
  if(e.type==='unavailable-id'&&role==='host')return error('这个配对码已被占用，请再生成一次。');
  error('配对服务连接失败，请检查网络后重试。');
 });
 peer.on('disconnected',()=>error('配对服务已断开，请重试。'));
 return stop;
}
