import Peer from 'peerjs';
const encoding=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
export const random=(size=12)=>hex(crypto.getRandomValues(new Uint8Array(size)));
export const validPair=pair=>pair&&['host','guest'].includes(pair.role)&&/^[a-f0-9]{24}$/.test(pair.code);
const opposite=role=>role==='host'?'guest':'host';
export async function connect(pair,{status,ready,closed,message}){
 const key=await crypto.subtle.importKey('raw',encoding.encode(pair.code),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const id=async role=>'study-v1-'+hex(await crypto.subtle.digest('SHA-256',encoding.encode(`learning-hub:device-id:${role}:${pair.code}`)));
 const [ours,theirs]=await Promise.all([id(pair.role),id(opposite(pair.role))]);
 const loopback=location.hostname==='127.0.0.1';
 const peer=new Peer(ours,loopback?{host:location.hostname,port:Number(location.port),path:'/peers/',secure:false,config:{iceServers:[]}}:{});
 let current, stopped=false, retry, stateEpoch=0;
 const report=(s)=>{if(!stopped)status(s);};
 const schedule=()=>{
  if (stopped||pair.role!=='guest'||retry)return;
  retry=setTimeout(()=>{retry=null;if(!stopped&&peer.open&&!current){const conn=peer.connect(theirs,{reliable:true});if(conn)bind(conn);}},2700);
 };
 function bind(conn){
  if(stopped||current||conn.peer!==theirs){conn.close();return;}
  const oursNonce=random(16), generation=++stateEpoch;
  let authenticated=false, remoteNonce, proofSent=false, disconnected=false;
  current=conn;
  const close=()=>{
   if(disconnected||generation!==stateEpoch)return;disconnected=true;current=undefined;
   clearTimeout(timer);if(!stopped){closed();report('等待另一台设备打开同步页…');schedule();}
  };
  const timer=setTimeout(()=>{conn.close();close();},13000);
  const challenge=new RegExp('^[a-f0-9]{32}$');
  const proofInput=role=>{
   // Bind the existing WebRTC certificate fingerprints to the paired device proof.
   const fingerprint=desc=>[...new Set([...String(desc?.sdp).matchAll(/^a=fingerprint:(sha-256 [A-F0-9:]+)\s*$/gim)].map(m=>m[1].toLowerCase()))].sort().join(',');
   const local=fingerprint(conn.peerConnection?.localDescription), remote=fingerprint(conn.peerConnection?.remoteDescription);
   if(!local||!remote)throw new Error('无法验证设备连接。');
   return encoding.encode(`learning-hub:peer-proof:v1:${role}:${pair.role==='host'?oursNonce:remoteNonce}:${pair.role==='host'?remoteNonce:oursNonce}:${pair.role==='host'?local:remote}:${pair.role==='host'?remote:local}`);
  };
  conn.on('open',()=>conn.send({type:'hello',nonce:oursNonce}));
  conn.on('close',close);
  conn.on('error',()=>{conn.close();close();});
  // Serialize async proof verification and subsequent messages on this connection.
  let queue=Promise.resolve();
  conn.on('data',data=>{
   queue=queue.then(async()=>{
    if(disconnected||stopped)return;
    if(!authenticated){
     if(data?.type==='hello'&&!remoteNonce&&challenge.test(data.nonce)){
      remoteNonce=data.nonce;
      const proof=hex(await crypto.subtle.sign('HMAC',key,proofInput(pair.role)));
      if(!disconnected){proofSent=true;conn.send({type:'proof',proof});}
      return;
     }
     if(data?.type==='proof'&&proofSent&&/^[a-f0-9]{64}$/.test(data.proof)){
      const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(data.proof.match(/../g),s=>parseInt(s,16)),proofInput(opposite(pair.role)));
      if(!valid)throw new Error('无法确认另一台设备。');
      if(disconnected)return;
      authenticated=true;clearTimeout(timer);
      ready((payload)=>{if(!conn.open||disconnected)throw new Error('设备连接已断开。');conn.send(payload);});
      return;
     }
     throw new Error('配对验证失败。');
    }
    await message(data);
   }).catch(()=>{conn.close();close();});
  });
 }
 peer.on('open',()=>{report('等待另一台设备打开同步页…');schedule();});
 peer.on('connection',conn=>{if(pair.role==='host')bind(conn);else conn.close();});
 peer.on('error',error=>{
  if(stopped)return;
  if(error.type==='peer-unavailable'){
   if(current){const c=current;c.close();}
   report('未找到另一台设备，请让它保持在同步页。');schedule();
  }else if(error.type==='unavailable-id')report('本机的同步连接已在其他页面打开，请只保留一个同步页面。');
  else report('暂时无法连接配对服务，请检查网络或换一个网络再试。');
 });
 peer.on('disconnected',()=>{if(!stopped){report('配对服务连接断开，请刷新同步页重试。');}});
 return ()=>{stopped=true;clearTimeout(retry);current?.close();peer.destroy();};
}

