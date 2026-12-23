import Peer from 'peerjs';
const encoding=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
export const random=(size=12)=>hex(crypto.getRandomValues(new Uint8Array(size)));
export const validPair=pair=>pair&&['host','guest'].includes(pair.role)&&/^[a-f0-9]{24}$/.test(pair.code);
const opposite=role=>role==='host'?'guest':'host';
const waitMessage='等待另一台设备打开同步页…';
const networkMessage='找到了另一台设备，但网络未能建立直连。请把两台设备连到同一个普通 Wi-Fi（不要用访客网络），再点「重新连接」。';

export async function connect(pair,{status,ready,closed,message}){
 const key=await crypto.subtle.importKey('raw',encoding.encode(pair.code),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const id=async role=>'study-v1-'+hex(await crypto.subtle.digest('SHA-256',encoding.encode(`learning-hub:device-id:${role}:${pair.code}`)));
 const [ours,theirs]=await Promise.all([id(pair.role),id(opposite(pair.role))]);
 const loopback=location.hostname==='127.0.0.1';
 // PeerJS 1.5.5's default TURN endpoints no longer resolve in our verification.
 // STUN can help establish direct paths but is not a substitute for a TURN relay.
 const peer=new Peer(ours,loopback?{host:location.hostname,port:Number(location.port),path:'/peers/',secure:false,config:{iceServers:[]}}:{config:{iceServers:[{urls:['stun:stun.cloudflare.com:3478','stun:stun.l.google.com:19302']} ]}});
 let current, stopped=false, retry, attemptsDeadline, opening, attemptsEnded=false;
 const report=(s)=>{if(!stopped)status(s);};
 function halt(reason){attemptsEnded=true;clearTimeout(retry);retry=undefined;clearTimeout(attemptsDeadline);current?.abort(reason,false);report(reason);}
 const schedule=()=>{
  if(stopped||attemptsEnded||pair.role!=='guest'||retry)return;
  retry=setTimeout(()=>{
   retry=undefined;
   if(!stopped&&!attemptsEnded&&peer.open&&!current){
    const conn=peer.connect(theirs,{reliable:true});
    if(conn)bind(conn);else halt('无法开始连接，请点「重新连接」。');
   }
  },1800);
 };
 function armWait(){
  clearTimeout(attemptsDeadline);
  if(pair.role==='guest')attemptsDeadline=setTimeout(()=>halt('暂时没找到另一台设备。请确认它还在同步页、屏幕未锁定，再点「重新连接」。'),26000);
 }
 function bind(conn){
  if(stopped||(attemptsEnded&&pair.role==='guest')||current||conn.peer!==theirs){conn.close();return;}
  attemptsEnded=false;
  const oursNonce=random(16);
  let authenticated=false, remoteNonce, proofSent=false, disconnected=false, deadline;
  const handle={abort:finish};current=handle;
  function finish(reason,retryAllowed=false){
   if(disconnected)return;disconnected=true;clearTimeout(deadline);
   if(current===handle)current=undefined;
   try{conn.close();}catch{}
   if(stopped)return;
   if(authenticated)closed();
   if(retryAllowed){report(reason);schedule();}
   else {attemptsEnded=true;clearTimeout(attemptsDeadline);report(reason);}
  }
  const startDeadline=(reason,ms)=>{clearTimeout(deadline);deadline=setTimeout(()=>finish(reason),ms);};
  // incoming or WebRTC checking means the signaling service did find the other peer.
  function iceState(){
   const state=conn.peerConnection?.iceConnectionState;
   if(state==='checking'&&!authenticated){clearTimeout(attemptsDeadline);report('已找到设备，正在建立网络连接…');}
   if(state==='failed')finish(networkMessage);
  }
  conn.peerConnection?.addEventListener('iceconnectionstatechange',iceState);
  if(pair.role==='host')report('已找到设备，正在建立网络连接…');
  startDeadline(networkMessage,16000);
  const challenge=/^[a-f0-9]{32}$/;
  const proofInput=role=>{
   const fingerprint=desc=>[...new Set([...String(desc?.sdp).matchAll(/^a=fingerprint:(sha-256 [A-F0-9:]+)\s*$/gim)].map(m=>m[1].toLowerCase()))].sort().join(',');
   const local=fingerprint(conn.peerConnection?.localDescription), remote=fingerprint(conn.peerConnection?.remoteDescription);
   if(!local||!remote)throw new Error('无法验证设备连接。');
   return encoding.encode(`learning-hub:peer-proof:v1:${role}:${pair.role==='host'?oursNonce:remoteNonce}:${pair.role==='host'?remoteNonce:oursNonce}:${pair.role==='host'?local:remote}:${pair.role==='host'?remote:local}`);
  };
  conn.on('open',()=>{clearTimeout(attemptsDeadline);startDeadline('设备已连接，但配对验证超时。请在两台设备上点「重新连接」。',8000);conn.send({type:'hello',nonce:oursNonce});});
  conn.on('close',()=>finish('设备连接已断开。请让两台设备停留在同步页，再点「重新连接」。'));
  conn.on('error',()=>finish(networkMessage));
  let queue=Promise.resolve();
  conn.on('data',data=>{
   queue=queue.then(async()=>{
    if(disconnected||stopped)return;
    if(!authenticated){
     if(data?.type==='hello'&&!remoteNonce&&typeof data.nonce==='string'&&challenge.test(data.nonce)){
      remoteNonce=data.nonce;
      const proof=hex(await crypto.subtle.sign('HMAC',key,proofInput(pair.role)));
      if(!disconnected){proofSent=true;conn.send({type:'proof',proof});}
      return;
     }
     if(data?.type==='proof'&&proofSent&&typeof data.proof==='string'&&/^[a-f0-9]{64}$/.test(data.proof)){
      const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(data.proof.match(/../g),s=>parseInt(s,16)),proofInput(opposite(pair.role)));
      if(!valid)throw new Error('无法确认另一台设备。');
      if(disconnected)return;
      authenticated=true;clearTimeout(deadline);clearTimeout(attemptsDeadline);
      ready((payload)=>{if(!conn.open||disconnected)throw new Error('设备连接已断开。');conn.send(payload);});return;
     }
     throw new Error('配对验证失败。');
    }
    await message(data);
   }).catch(()=>finish('设备验证或通信未完成。请在两台设备上点「重新连接」。'));
  });
 }
 opening=setTimeout(()=>halt('无法连接配对服务。请检查网络，再点「重新连接」。'),12000);
 peer.on('open',()=>{clearTimeout(opening);if(attemptsEnded)return;report(waitMessage);armWait();schedule();});
 peer.on('connection',conn=>{if(pair.role==='host')bind(conn);else conn.close();});
 peer.on('error',error=>{
  if(stopped||attemptsEnded)return;
  if(error.type==='peer-unavailable'){
   current?.abort('暂时没找到另一台设备，正重试…',true);
   schedule();
  }else if(error.type==='unavailable-id')halt('设备连接仍在占用。请只保留一个同步页面，稍等再点「重新连接」。');
  else if(!current)halt('无法连接配对服务。请检查网络，再点「重新连接」。');
 });
 peer.on('disconnected',()=>{clearTimeout(opening);if(!stopped)halt('配对服务连接断开，请点「重新连接」。');});
 return ()=>{stopped=true;clearTimeout(opening);clearTimeout(retry);clearTimeout(attemptsDeadline);current?.abort('');peer.destroy();};
}

