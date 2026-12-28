"use strict";
(() => {
  const courses = Array.isArray(window.XIAOYUAN_MEDIA) ? window.XIAOYUAN_MEDIA : [];
  const names = { rosie: "罗西历险记动画", cambridge: "外教口语剑桥绘本", review: "复习视频", readaloud: "绘本带读" };
  const $m = (selector) => document.querySelector(selector);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const fmt = (seconds) => { const s = Math.max(0, Number.isFinite(seconds) ? Math.floor(seconds) : 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const icons = {
    play: '<path d="m8 5 11 7-11 7z" fill="currentColor"/>',
    pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/>',
    fullscreen: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    minimize: '<path d="M3 8h5V3m8 0v5h5M8 21v-5H3m18 0h-5v5"/>'
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${icons[name]}</svg>`;
  let current = null;
  let video = null;
  let hls = null;
  let hlsLoading = false, hlsLibrary = null;
  function loadHls() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (hlsLibrary) return hlsLibrary;
    hlsLibrary = new Promise((resolve,reject) => {
      const script=document.createElement('script');script.src='./assets/vendor/hls.light.min.js';script.async=true;
      const timer=setTimeout(() => {script.remove();reject(Error('timeout'));},12000);
      script.onload=()=>{clearTimeout(timer);window.Hls?resolve(window.Hls):reject(Error('missing HLS'));};
      script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('load error'));};document.head.append(script);
    }).catch(error => {hlsLibrary=null;throw error;});
    return hlsLibrary;
  }
  let startupTimer = null;
  let hlsReady = false;
  let hlsPlayPending = false;
  let repeat = false;
  let autoNext = false;
  let showZh = true;
  let rowLimit = null;
  let saveAt = 0;
  let selectedLine = -1;
  let theatre = false;
  try { showZh = localStorage.getItem("xiaoyuan:media-show-chinese") !== "false"; } catch {}

  function catalog() {
    for (const group of Object.keys(names)) {
      const grid = $m(`#${group}Grid`);
      if (!grid) { continue; }
      grid.innerHTML = courses.filter((c) => c.group === group).sort((a,b)=>a.number-b.number).map((c) => `<button class="media-card" type="button" data-media-id="${esc(c.id)}" aria-label="打开第 ${c.number} 节 ${esc(c.title)}"><span class="media-card-index">${String(c.number).padStart(2,"0")}</span><span class="media-card-copy"><strong>${esc(c.title)}</strong>${c.titleCn && c.titleCn !== c.title ? `<span>${esc(c.titleCn)}</span>` : ""}<small>${c.mp4 ? "在线播放" : `${fmt(c.duration)} · ${group === "rosie" ? "片尾总结" : c.sentences.length + " 段绘本句子"}`}</small></span><span class="media-card-play" aria-hidden="true">▶</span></button>`).join("");
    }
  }

  function open(id, options = {}) {
    const next = courses.find((c) => c.id === id);
    if (!next) { return; }
    stopAllMedia();
    current = next;
    const isExternal = Boolean(current.mp4);
    selectedLine = -1;
    rowLimit = null;
    catalogTrack = current.group;
    updateCatalogTrack();
    showView("media");
    const siblings = courses.filter((c) => c.group === current.group).sort((a,b)=>a.number-b.number);
    const index = siblings.findIndex((c) => c.id === current.id);
    $m("#mediaView").innerHTML = `
      <div class="content-wrap media-detail">
        <button class="back-link" type="button" data-media-back>← 返回${names[current.group]}</button>
        <header class="media-heading"><p class="eyebrow">${names[current.group]} · 第 ${current.number} 节</p><h1 id="mediaTitle">${esc(current.title)}</h1>${current.titleCn && current.titleCn !== current.title ? `<p>${esc(current.titleCn)}</p>` : ""}</header>
        <div class="media-player-shell" id="mediaPlayerShell" role="region" aria-label="视频播放器">
          <video id="lessonMediaVideo" ${current.poster ? `poster="${esc(current.poster)}"` : ""} preload="${isExternal ? "none" : "metadata"}" playsinline controls aria-label="${esc(current.title)}"></video>
          <button class="media-screen-toggle" type="button" data-media-toggle data-paused="true" aria-label="播放视频"><span>${svg("play")}</span></button>
          <button class="media-maximize" type="button" data-media-fullscreen aria-label="全屏播放">${svg("fullscreen")}</button>
          <div class="media-player-controls" aria-label="播放控制">
            <button class="media-play-toggle" type="button" data-media-toggle aria-label="播放视频">${svg("play")}</button>
            <span id="mediaCurrentTime" class="media-clock">0:00</span>
            <input id="mediaSeek" ${isExternal ? "disabled" : ""} type="range" min="0" max="1000" value="0" step="1" aria-label="视频进度" aria-valuetext="0:00">
            <span id="mediaDuration" class="media-clock">${isExternal ? "–:––" : fmt(current.duration)}</span>
            <button type="button" data-media-fullscreen aria-label="全屏播放">${svg("fullscreen")}</button>
          </div>
          <button type="button" class="media-retry" data-media-retry hidden>重试视频</button>
          <p id="mediaPlayerError" class="media-error" role="status" hidden></p>
        </div>
        <div class="media-options">
          <button type="button" data-media-restart>重新播放</button>
          <button type="button" data-media-repeat aria-pressed="${repeat}">重复播放</button>
          <button type="button" data-media-autonext aria-pressed="${autoNext}">自动下一节</button>
          <label>倍速<select id="mediaPlaybackRate" aria-label="播放速度"><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label>
          ${isExternal ? `<a class="media-source-link" href="${esc(current.sourceUrl)}" target="_blank" rel="noopener noreferrer">打开猿辅导原链接</a>` : ""}
        </div>
        <p id="mediaPlaybackStatus" class="media-playback-status" role="status">${isExternal ? "猿辅导原站视频 · 需联网播放" : `${fmt(current.duration)} · ${current.group === "rosie" ? "动画与片尾总结" : "视频与绘本句子"}`}</p>
        ${current.group === "rosie" ? summaryMarkup() : ""}
        ${current.sentences?.length ? `<section class="media-text-section" aria-labelledby="mediaTextTitle">
          <div class="media-text-heading"><h2 id="mediaTextTitle">${current.group === "rosie" ? "总结例句" : "绘本全文"}</h2><button type="button" id="mediaTranslationToggle" aria-controls="mediaSentenceList" aria-pressed="${showZh}" aria-label="显示中文翻译">${showZh ? "隐藏中文" : "显示中文"}</button></div>
          <p class="media-source-note">${current.group === "rosie" ? "例句据片尾整理；点击可回看总结。" : "据视频画面整理，点击句子可定位回看；中文为学习译文。"}</p>
          <ol id="mediaSentenceList" class="media-sentence-list">${current.sentences.map((line, i) => `<li class="media-sentence" data-media-line="${i}"><div class="media-sentence-copy"><p class="media-sentence-en" lang="en">${esc(line.text)}</p><p class="media-sentence-cn" data-media-cn ${showZh ? "" : "hidden"}>${esc(line.cn)}</p></div><button type="button" data-media-seek-line="${i}" aria-label="回看：${esc(line.text)}">▶<small>${fmt(line.time)}</small></button></li>`).join("")}</ol>
        </section>` : ""}
        <nav class="media-lesson-nav" aria-label="课程翻页"><button type="button" data-media-open="${esc(siblings[index-1]?.id || "")}" ${index === 0 ? "disabled" : ""}>← 上一节</button><span>${index+1} / ${siblings.length}</span><button type="button" data-media-open="${esc(siblings[index+1]?.id || "")}" ${index === siblings.length-1 ? "disabled" : ""}>下一节 →</button></nav>
      </div>`;
    video = $m("#lessonMediaVideo");
    video.controls = Boolean(video.canPlayType("application/vnd.apple.mpegurl"));
    if (isExternal) {
      video.src = current.mp4;
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = current.stream;
    } else {
      const player = video, stream = current.stream;
      hlsReady = false; hlsPlayPending = false; hlsLoading = true;
      loadHls().then(Hls => {
      if (video !== player) return;
      hlsLoading = false;
      if (!Hls.isSupported()) throw Error("no MSE");
      hls = new window.Hls({ enableWorker: true, lowLatencyMode: false, maxBufferLength: 14, maxMaxBufferLength: 28, maxBufferSize: 18 * 1024 * 1024, startLevel: 0 });
      hls.attachMedia(video);
      hls.on(window.Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(stream));
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => { hlsReady = true; if (hlsPlayPending) { hlsPlayPending = false; play(); } });
      let recoveryAttempts = 0;
      hls.on(window.Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) { return; } if (data.details?.response?.code === 404 || data.response?.code === 404) { const message = $m("#mediaPlayerError"); if (message) { message.hidden=false; $m("[data-media-retry]").hidden=false; message.textContent="本节视频资源暂不可用，请重试；下方文字仍可阅读。"; } hlsPlayPending=false; video.pause(); return; }
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && recoveryAttempts++ < 2) { hls.startLoad(); return; }
        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && recoveryAttempts++ < 2) { hls.recoverMediaError(); return; }
        const message = $m("#mediaPlayerError"); if (message) { message.hidden = false; $m("[data-media-retry]").hidden=false; message.textContent = "视频暂未加载，请检查网络后重试；下方文字仍可阅读。"; }
      });
      }).catch(() => {
       if (video !== player) return;
       hlsLoading = false; hlsPlayPending = false;
       const message = $m("#mediaPlayerError"); if (message) { message.hidden = false; $m("[data-media-retry]").hidden = false; message.textContent = "视频暂未连接，请重试；下方文字仍可阅读。"; }
      });
    }
    video.addEventListener("play", () => { audio?.pause(); window.speechSynthesis?.cancel(); updatePlayback(); });
    video.addEventListener("pause", () => { savePosition(); updatePlayback(); });
    video.addEventListener("timeupdate", timeUpdate);
    const activeVideo = video;
    const playbackError = isExternal ? "视频暂未加载，请检查网络后重试，或打开猿辅导原链接。" : "视频暂未加载，请检查网络后重试；下方文字仍可阅读。";
    video.addEventListener("loadedmetadata", () => {
      if (video !== activeVideo || !Number.isFinite(video.duration)) return;
      $m("#mediaDuration").textContent = fmt(video.duration);
      $m("#mediaSeek").disabled = false;
      if (options.start != null) { video.currentTime = Math.min(video.duration-.05, Math.max(0, options.start)); }
      else {
        try {
          const saved = Number(localStorage.getItem("xiaoyuan:video-position:" + current.id));
          if (saved > 3 && saved < video.duration-4) { video.currentTime = saved; $m("#mediaPlaybackStatus").textContent = "已恢复到 " + fmt(saved); }
        } catch {}
      }
    });
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", () => {
      if (video === activeVideo) showPlayerError(playbackError);
    });
    if (isExternal) {
      video.addEventListener("playing", () => {
        if (video !== activeVideo) return;
        clearTimeout(startupTimer);
        startupTimer = null;
        $m("#mediaPlayerError").hidden = true;
        $m("[data-media-retry]").hidden = true;
      });
    }
    video.addEventListener("webkitbeginfullscreen", syncFullscreen);
    video.addEventListener("webkitendfullscreen", syncFullscreen);
    video.addEventListener("ratechange", updatePlayback);
    document.title = current.title + " · 小猿英语";
    if (options.play) { play(); }
    window.scrollTo({top:0,behavior:"instant"});
  }

  function summaryMarkup() {
    const s = current.summary;
    return `<section class="media-summary" aria-labelledby="mediaSummaryTitle"><div class="media-text-heading"><h2 id="mediaSummaryTitle">片尾总结</h2><button type="button" data-media-summary>回看总结 ${fmt(current.summaryTime)}</button></div><h3>${esc(s.heading)}</h3><ul>${s.points.map(point=>`<li>${esc(point)}</li>`).join("")}</ul><p class="media-memory"><strong>记一记</strong> ${esc(s.memory)}</p><details class="media-summary-original"><summary>查看片尾原图</summary><img src="${esc(current.summaryImage)}" alt="第 ${current.number} 集最后完整显示的总结画面" loading="lazy" decoding="async"></details></section>`;
  }

  function showPlayerError(text) {
    const message = $m("#mediaPlayerError");
    if (!message) return;
    clearTimeout(startupTimer);
    startupTimer = null;
    message.textContent = text;
    message.hidden = false;
    $m("[data-media-retry]").hidden = false;
  }
  function play() {
    if (!video) { return; }
    const activeVideo = video;
    const sourceError = "视频暂未加载，请检查网络后重试，或打开猿辅导原链接。";
    if (current.mp4 && video.readyState < 2 && startupTimer === null) {
      startupTimer = setTimeout(() => {
        startupTimer = null;
        if (video === activeVideo && video.readyState < 2) showPlayerError(sourceError);
      }, 12000);
    }
    video.play().catch((error) => {
      if (activeVideo !== video || video.error) return;
      if (current.mp4 && error.name === "NotSupportedError") { showPlayerError(sourceError); return; }
      const status = $m("#mediaPlaybackStatus");
      if (status && error.name !== "AbortError") status.textContent = "点击播放器开始播放";
    });
  }
  function stop() {
    clearTimeout(startupTimer);
    startupTimer = null;
    savePosition();
    const oldVideo = video;
    video = null;
    oldVideo?.pause();
    if (current?.mp4 && oldVideo) {
      oldVideo.removeAttribute("src");
      oldVideo.load();
    }
    hls?.destroy(); hls = null; hlsLoading = false; hlsReady = false; hlsPlayPending = false;
    rowLimit = null;
    if (theatre) { exitTheatre(); }
    if (document.fullscreenElement && document.fullscreenElement === $m("#mediaPlayerShell")) { document.exitFullscreen?.().catch(()=>{}); }
  }
  function savePosition() {
    if (!video || !current || video.readyState === 0 || !Number.isFinite(video.currentTime)) { return; }
    try { localStorage.setItem("xiaoyuan:video-position:"+current.id,String(video.currentTime)); } catch {}
  }
  function timeUpdate() {
    if (!video || !current) { return; }
    const cur = video.currentTime, dur = video.duration || current.duration;
    const time = $m("#mediaCurrentTime"), seek = $m("#mediaSeek");
    if (time) { time.textContent = fmt(cur); }
    if (seek && !seek.matches(":active")) { seek.value = String(dur ? Math.round(cur/dur*1000) : 0); seek.setAttribute("aria-valuetext",`${fmt(cur)} / ${fmt(dur)}`); }
    if (rowLimit != null && cur >= rowLimit) { video.pause(); rowLimit = null; }
    if (Date.now()-saveAt > 2500) { savePosition(); saveAt = Date.now(); }
    if (current.group === "cambridge") {
      const index = current.sentences.findIndex((line,i)=>cur>=line.time && cur<(current.sentences[i+1]?.time ?? dur));
      if (index !== selectedLine) { selectedLine = index; document.querySelectorAll("[data-media-line]").forEach(row=>row.classList.toggle("is-active", Number(row.dataset.mediaLine)===index)); }
    }
  }
  function updatePlayback() {
    if (!video) { return; }
    document.querySelectorAll("[data-media-toggle]").forEach(button=>{if(button.classList.contains("media-screen-toggle")){button.dataset.paused=String(video.paused);}else{button.innerHTML=svg(video.paused?"play":"pause");}button.setAttribute("aria-label",video.paused?"播放视频":"暂停视频");});
  }
  function onEnded() {
    savePosition();
    if (repeat) { video.currentTime=0; play(); return; }
    if (autoNext && current) {
      const next = courses.find(c=>c.group===current.group && c.number===current.number+1);
      if (next) { open(next.id,{play:true,start:0}); return; }
    }
    updatePlayback();
  }
  async function fullscreen() {
    const shell=$m("#mediaPlayerShell"), doc=document;
    if (!shell || !video) { return; }
    if (theatre) { exitTheatre(); return; }
    if (doc.fullscreenElement || doc.webkitFullscreenElement) { if (doc.exitFullscreen) { await doc.exitFullscreen().catch(()=>{}); } else { doc.webkitExitFullscreen?.(); } return; }
    try {
      if (shell.requestFullscreen) {
        let timer;
        const request = shell.requestFullscreen();
        await Promise.race([request, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Fullscreen request timed out")), 1400); })]).finally(() => clearTimeout(timer));
        screen.orientation?.lock?.("landscape").catch(()=>{});
      }
      else if (shell.webkitRequestFullscreen) { shell.webkitRequestFullscreen(); }
      else if (video.webkitEnterFullscreen) { video.webkitEnterFullscreen(); }
      else { enterTheatre(); }
    } catch { enterTheatre(); }
    syncFullscreen();
  }
  function enterTheatre() { theatre=true; $m("#mediaPlayerShell")?.classList.add("is-theatre");document.body.classList.add("media-theatre-open");syncFullscreen(); }
  function exitTheatre() { theatre=false;$m("#mediaPlayerShell")?.classList.remove("is-theatre");document.body.classList.remove("media-theatre-open");syncFullscreen(); }
  function syncFullscreen() { if (theatre && document.fullscreenElement) { theatre=false; $m("#mediaPlayerShell")?.classList.remove("is-theatre"); document.body.classList.remove("media-theatre-open"); } const active=theatre||Boolean(document.fullscreenElement||document.webkitFullscreenElement||video?.webkitDisplayingFullscreen);document.querySelectorAll("[data-media-fullscreen]").forEach(button=>{button.setAttribute("aria-label",active?"退出全屏":"全屏播放");button.innerHTML=svg(active?"minimize":"fullscreen");}); }
  function seek(time, shouldPlay=false) {
    if (!video || !current) { return; }
    if (!current.mp4) {
      const next = Math.max(0, Math.min(time, (video.duration || current.duration) - .05));
      if (video.readyState) { video.currentTime = next; if (shouldPlay) play(); }
      else { video.addEventListener("loadedmetadata", () => { video.currentTime = next; if (shouldPlay) play(); }, {once:true}); video.load(); }
      return;
    }
    const activeVideo = video;
    const applySeek = () => {
      if (video !== activeVideo) return;
      const duration = Number.isFinite(video.duration) ? video.duration : current.duration;
      const target = Number.isFinite(duration) ? Math.min(time, duration - .05) : time;
      video.currentTime = Math.max(0, target);
    };
    if (video.readyState) applySeek();
    else video.addEventListener("loadedmetadata", applySeek, {once:true});
    if (shouldPlay) play();
  }
  document.addEventListener("click",event=>{
    const target=event.target;
    const card=target.closest("[data-media-id]");if(card){open(card.dataset.mediaId);return;}
    const next=target.closest("[data-media-open]");if(next&&!next.disabled){open(next.dataset.mediaOpen);return;}
    if(target.closest("[data-media-back]")){stop();showView("catalog");return;}
    if(target.closest("[data-media-toggle]")){if(video?.paused)play();else{hlsPlayPending=false;video?.pause();}return;}
    if(target.closest("[data-media-fullscreen]")){fullscreen();return;}
    if(target.closest("[data-media-retry]")){if(current) open(current.id,{play:true,start:Number.isFinite(video?.currentTime)?video.currentTime:0});return;}
    if(target.closest("[data-media-restart]")){rowLimit=null;seek(0,true);return;}
    const loop=target.closest("[data-media-repeat]");if(loop){repeat=!repeat;loop.setAttribute("aria-pressed",String(repeat));return;}
    const auto=target.closest("[data-media-autonext]");if(auto){autoNext=!autoNext;auto.setAttribute("aria-pressed",String(autoNext));return;}
    if(target.closest("#mediaTranslationToggle")){showZh=!showZh;try{localStorage.setItem("xiaoyuan:media-show-chinese",String(showZh));}catch{}document.querySelectorAll("[data-media-cn]").forEach(el=>el.hidden=!showZh);const toggle=$m("#mediaTranslationToggle");toggle.textContent=showZh?"隐藏中文":"显示中文";toggle.setAttribute("aria-pressed",String(showZh));return;}
    if(target.closest("[data-media-summary]")){rowLimit=null;seek(current.summaryTime,true);$m("#mediaPlayerShell")?.scrollIntoView({behavior:"smooth",block:"center"});return;}
    const line=target.closest("[data-media-seek-line]");if(line){const i=Number(line.dataset.mediaSeekLine);rowLimit=current.group==='cambridge'?current.sentences[i].end:null;seek(current.sentences[i].time,true);return;}
  });
  document.addEventListener("input",event=>{if(event.target.id==="mediaSeek"){rowLimit=null;seek(Number(event.target.value)/1000*(video?.duration||current?.duration||0));}});
  document.addEventListener("change",event=>{if(event.target.id==="mediaPlaybackRate"&&video)video.playbackRate=Number(event.target.value);});
  document.addEventListener("keydown",event=>{
    if (event.key === "Escape" && theatre) { exitTheatre(); return; }
    if (currentView !== "media" || /INPUT|SELECT|TEXTAREA|BUTTON/.test(event.target.tagName)) { return; }
    if (event.code === "Space") { event.preventDefault();if(video?.paused)play();else video?.pause(); }
    if (event.key === "ArrowRight") { event.preventDefault();rowLimit=null;seek((video?.currentTime||0)+5); }
    if (event.key === "ArrowLeft") { event.preventDefault();rowLimit=null;seek((video?.currentTime||0)-5); }
  });
  document.addEventListener("fullscreenchange",syncFullscreen);
  document.addEventListener("webkitfullscreenchange",syncFullscreen);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)savePosition();});
  window.addEventListener("pagehide",()=>{savePosition();});
  window.XIAOYUAN_MEDIA_PLAYER={stop,open,getCurrent:()=>current};
  if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",catalog,{once:true});}else{catalog();}
})();
