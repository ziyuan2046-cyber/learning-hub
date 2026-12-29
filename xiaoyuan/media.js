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
    sound: '<path d="M11 5 6 9H3v6h3l5 4V5zm4 4a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    expand: '<path d="M13 5h6v6M19 5l-7 7M11 19H5v-6m0 6 7-7"/>',
    fullscreen: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    minimize: '<path d="M3 8h5V3m8 0v5h5M8 21v-5H3m18 0h-5v5"/>'
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${icons[name]}</svg>`;
  const hasPractice = c => Boolean(c?.practiceAudio);
  let current = null;
  let drillContext=null, drillSource=null, drillCue=null, drillToken=0, drillBuffer=null, drillLoad=null, drillAbort=null;
  let video = null;
  let hls = null;
  let hlsWaiting = false, hlsLibrary = null;
  function loadHls() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (hlsLibrary) return hlsLibrary;
    hlsLibrary = new Promise((resolve,reject) => {
      const script=document.createElement('script');script.src='./assets/vendor/hls.light.min.js';script.async=true;
      const timer=setTimeout(() => {script.remove();reject(Error('timeout'));},30000);
      script.onload=()=>{clearTimeout(timer);window.Hls?resolve(window.Hls):reject(Error('missing HLS'));};
      script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('load error'));};document.head.append(script);
    }).catch(error => {hlsLibrary=null;throw error;});
    return hlsLibrary;
  }
  let startupTimer = null;
  let hlsPlayPending = false;
  let pendingSeek = null;
  let repeat = false;
  let autoNext = false;
  let showZh = true;
  let rowLimit = null;
  let saveAt = 0;
  let selectedLine = -1;
  let theatre = false;
  let wordFocus = null;
  let swipeStart = null;
  try { showZh = localStorage.getItem("xiaoyuan:media-show-chinese") !== "false"; } catch {}

  function catalog() {
    for (const group of Object.keys(names)) {
      const grid = $m(`#${group}Grid`);
      if (!grid) { continue; }
      grid.innerHTML = courses.filter((c) => c.group === group).sort((a,b)=>a.number-b.number).map((c) => `<button class="media-card" type="button" data-media-id="${esc(c.id)}" aria-label="打开第 ${c.number} 节 ${esc(c.title)}"><span class="media-card-index">${String(c.number).padStart(2,"0")}</span><span class="media-card-copy"><strong>${esc(c.title)}</strong>${c.titleCn && c.titleCn !== c.title ? `<span>${esc(c.titleCn)}</span>` : ""}<small>${hasPractice(c) ? `${fmt(c.duration)} · ${group === "review" ? c.words.length+" 词 · " : ""}${c.sentences.length} 句` : c.mp4 ? "在线播放" : `${fmt(c.duration)} · ${group === "rosie" ? "片尾总结" : c.sentences.length + " 段绘本句子"}`}</small></span><span class="media-card-play" aria-hidden="true">▶</span></button>`).join("");
    }
  }

  function open(id, options = {}) {
    const next = courses.find((c) => c.id === id);
    if (!next) { return; }
    stopAllMedia();
    current = next;
    const isExternal = Boolean(current.mp4);
    const practice = hasPractice(current);
    selectedLine = -1;
    rowLimit = null;
    pendingSeek = options.start ?? null;
    catalogTrack = current.group;
    updateCatalogTrack();
    showView("media");
    const siblings = courses.filter((c) => c.group === current.group).sort((a,b)=>a.number-b.number);
    const index = siblings.findIndex((c) => c.id === current.id);
    $m("#mediaView").innerHTML = `
      <div class="content-wrap media-detail${practice ? ' media-practice-detail' : ''}">
        <button class="back-link" type="button" data-media-back>← 返回${names[current.group]}</button>
        <header class="media-heading"><p class="eyebrow">${names[current.group]} · 第 ${current.number} 节</p><h1 id="mediaTitle">${esc(current.title)}</h1>${current.titleCn && current.titleCn !== current.title ? `<p>${esc(current.titleCn)}</p>` : ""}</header>
        ${practice ? '<div class="practice-layout"><div class="practice-video">' : ''}
        <div class="media-player-shell" id="mediaPlayerShell" role="region" aria-label="视频播放器">
          <div class="media-stage"><video id="lessonMediaVideo" ${current.poster ? `poster="${esc(current.poster)}"` : ""} preload="${isExternal ? "none" : "metadata"}" playsinline aria-label="${esc(current.title)}"></video>
          <button class="media-screen-toggle" type="button" data-media-toggle data-paused="true" aria-label="播放视频"><span>${svg("play")}</span></button>
          <span class="media-busy" id="mediaBusy" aria-hidden="true" hidden></span></div>
          <div class="media-player-controls" aria-label="播放控制">
            <button class="media-play-toggle" type="button" data-media-toggle aria-label="播放视频">${svg("play")}</button>
            <input id="mediaSeek" ${isExternal ? "disabled" : ""} type="range" min="0" max="1000" value="0" step="1" aria-label="视频进度" aria-valuetext="0:00">
            <span class="media-clock media-time"><span id="mediaCurrentTime">0:00</span> / <span id="mediaDuration">${isExternal ? "–:––" : fmt(current.duration)}</span></span>
            <button type="button" data-media-fullscreen aria-label="全屏播放">${svg("fullscreen")}</button>
            <button type="button" data-media-options-toggle aria-controls="mediaOptions" aria-expanded="false" aria-label="更多播放选项">${svg("more")}</button>
          </div>
          <div class="media-options" id="mediaOptions" hidden>
          <button type="button" data-media-restart>重新播放</button>
          <button type="button" data-media-repeat aria-pressed="${repeat}">重复播放</button>
          <button type="button" data-media-autonext aria-pressed="${autoNext}">自动下一节</button>
          <label>倍速<select id="mediaPlaybackRate" aria-label="播放速度"><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label>
          ${isExternal ? `<a class="media-source-link" href="${esc(current.sourceUrl)}" target="_blank" rel="noopener noreferrer">打开猿辅导原链接</a>` : ""}
          </div>
          <button type="button" class="media-retry" data-media-retry hidden>重试视频</button>
          <p id="mediaPlayerError" class="media-error" role="status" hidden></p>
          <p id="mediaPlaybackStatus" class="study-visually-hidden" role="status"></p>
        </div>
        ${practice ? `</div>${practiceMarkup(current)}</div>` : ""}
        ${current.group === "rosie" ? summaryMarkup() : ""}
        ${!practice && current.sentences?.length ? `<section class="media-text-section" aria-labelledby="mediaTextTitle">
          <div class="media-text-heading"><h2 id="mediaTextTitle">${current.group === "rosie" ? "总结例句" : "绘本全文"}</h2><button type="button" id="mediaTranslationToggle" aria-controls="mediaSentenceList" aria-pressed="${showZh}" aria-label="显示中文翻译">${showZh ? "隐藏中文" : "显示中文"}</button></div>
          <ol id="mediaSentenceList" class="media-sentence-list">${current.sentences.map((line, i) => `<li class="media-sentence" data-media-line="${i}"><div class="media-sentence-copy"><p class="media-sentence-en" lang="en">${esc(line.text)}</p><p class="media-sentence-cn" data-media-cn ${showZh ? "" : "hidden"}>${esc(line.cn)}</p></div><button type="button" data-media-seek-line="${i}" aria-label="回看：${esc(line.text)}">▶<small>${fmt(line.time)}</small></button></li>`).join("")}</ol>
        </section>` : ""}
        <nav class="media-lesson-nav" aria-label="课程翻页"><button type="button" data-media-open="${esc(siblings[index-1]?.id || "")}" ${index === 0 ? "disabled" : ""}>← 上一节</button><span>${index+1} / ${siblings.length}</span><button type="button" data-media-open="${esc(siblings[index+1]?.id || "")}" ${index === siblings.length-1 ? "disabled" : ""}>下一节 →</button></nav>
      </div>`;
    const player = $m("#lessonMediaVideo");
    video = player;
    const active = (fn) => () => { if (video === player) fn(); };
    player.addEventListener("play", active(() => { stopDrill(); audio?.pause(); window.speechSynthesis?.cancel(); updatePlayback(); }));
    player.addEventListener("pause", active(() => { savePosition(); updatePlayback(); }));
    player.addEventListener("timeupdate", active(timeUpdate));
    player.addEventListener("loadedmetadata", active(() => {
      if (!Number.isFinite(player.duration)) return;
      $m("#mediaDuration").textContent = fmt(player.duration);
      $m("#mediaSeek").disabled = false;
      let start = pendingSeek;
      pendingSeek = null;
      if (start === null) {
        try {
          const saved = Number(localStorage.getItem(positionKey()));
          if (saved > 3 && saved < player.duration - 4) start = saved;
        } catch {}
      }
      if (start !== null) seek(start);
    }));
    player.addEventListener("ended", active(onEnded));
    player.addEventListener("error", active(() => {
      hlsWaiting = hlsPlayPending = false;
      showPlayerError();
      updatePlayback();
    }));
    player.addEventListener("playing", active(() => {
      clearStartupTimer();
      $m("#mediaPlayerError").hidden = true;
      $m("[data-media-retry]").hidden = true;
      setPlaybackStatus("正在播放");
    }));
    player.addEventListener("waiting", active(() => {
      if (!player.paused && $m("#mediaPlayerError").hidden) {
        setPlaybackStatus("正在缓冲…");
        watchStartup(player);
      }
    }));
    player.addEventListener("webkitbeginfullscreen", active(syncFullscreen));
    player.addEventListener("webkitendfullscreen", active(syncFullscreen));
    player.addEventListener("ratechange", active(updatePlayback));
    if (isExternal) {
      player.src = current.mp4;
    } else if (player.canPlayType("application/vnd.apple.mpegurl")) {
      player.src = current.stream;
    } else {
      attachHls(player, current.stream);
    }
    document.title = current.title + " · 小猿英语";
    if (options.play) { play(); }
    window.scrollTo({top:0,behavior:"instant"});
  }

  function toggleMediaOptions(open, restore = false) {
    const options = $m("#mediaOptions");
    const toggle = $m("[data-media-options-toggle]");
    if (!options || !toggle) return;
    options.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (restore) toggle.focus();
  }

  function practiceMarkup(c) {
    const review = c.group === "review";
    const word = (item, i) => `<li class="practice-item" data-practice-row="${esc(item.key)}">
      <button class="practice-word-open" type="button" data-word-focus="review" data-word-index="${i}" aria-label="放大单词 ${esc(item.text)}"><span lang="en">${esc(item.text)}</span>${svg("expand")}</button>
      <button class="practice-say" type="button" data-practice-say="${esc(item.key)}" aria-pressed="false" aria-label="朗读：${esc(item.text)}">${svg("sound")}</button></li>`;
    const line = (item, i) => `<li class="practice-item" data-practice-row="${esc(item.key)}">
      <span class="practice-number" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span><div class="practice-copy"><p lang="en">${esc(item.text)}</p>${item.cn ? `<p class="practice-translation">${esc(item.cn)}</p>` : ""}</div>
      <div class="practice-actions"><button class="practice-say" type="button" data-practice-say="${esc(item.key)}" aria-pressed="false" aria-label="朗读：${esc(item.text)}">${svg("sound")}<span>朗读</span></button>${item.clip || item.scene != null ? `<button type="button" data-practice-source="${esc(item.key)}" aria-label="${item.clip ? '播放原声' : '查看原画面'}：${esc(item.text)}">${item.clip ? "原声" : "画面"}</button>` : ""}</div></li>`;
    return `<div class="practice-panel">
      ${review && c.words.length ? `<section class="practice-section" aria-labelledby="practiceWordTitle"><header><h2 id="practiceWordTitle">重点单词 <small>${c.words.length} 词</small></h2><button class="study-quiet-button" type="button" data-word-focus="review" data-word-index="0">${svg("expand")} 单词卡</button></header><ul class="practice-words">${c.words.map(word).join("")}</ul></section>` : ""}
      <section class="practice-section" aria-labelledby="practiceSentenceTitle"><header><h2 id="practiceSentenceTitle">${review ? "句子练习" : "绘本全文"} <small>${c.sentences.length} 句</small></h2><button class="study-quiet-button" type="button" data-practice-all aria-pressed="false">${svg("sound")}<span>顺序朗读</span></button></header><ol class="practice-lines">${c.sentences.map(line).join("")}</ol></section>
      <p id="practiceStatus" class="study-visually-hidden" role="status"></p><p id="practiceError" class="practice-error" hidden></p></div>`;
  }

  function drillRow(key) { return current?.words?.find(x => x.key === key) || current?.sentences?.find(x => x.key === key); }
  function setDrillStatus(text) {
    const error = /失败|重试|不支持|无法|暂不可/.test(text);
    for (const scope of ["practice", "word"]) {
      const status = $m(`#${scope}Status`);
      const notice = $m(`#${scope}Error`);
      if (status) status.textContent = text;
      if (notice) { notice.hidden = !error; notice.textContent = error ? text : ""; }
    }
  }
  function syncDrillControls() {
    const key = drillCue?.row.key;
    document.querySelectorAll("[data-practice-row]").forEach(el => el.classList.toggle("is-speaking", el.dataset.practiceRow === key));
    document.querySelectorAll("[data-practice-say]").forEach(btn => {
      const row = drillRow(btn.dataset.practiceSay);
      const active = Boolean(row && row.key === key);
      btn.setAttribute("aria-pressed", String(active));
      if (row) btn.setAttribute("aria-label", `${active ? "停止朗读" : "朗读"}：${row.text}`);
      btn.querySelector("svg")?.remove();
      btn.insertAdjacentHTML("afterbegin", svg(active ? "pause" : "sound"));
      const label = btn.querySelector("span");
      if (label) label.textContent = active ? "停止" : "朗读";
    });
    const all = $m("[data-practice-all]");
    if (all) {
      const active = drillCue?.queueIndex >= 0;
      all.setAttribute("aria-pressed", String(active));
      all.querySelector("span").textContent = active ? "停止朗读" : "顺序朗读";
    }
  }
  function stopDrill(release = false) {
    drillToken++;
    if (drillSource) { drillSource.onended = null; try { drillSource.stop(); } catch {} drillSource.disconnect(); drillSource = null; }
    if (drillCue) { drillCue = null; syncDrillControls(); }
    if (release) { drillAbort?.abort(); drillAbort = null; drillBuffer = null; drillLoad = null; }
  }

  function renderWord() {
    const { items, index, mode } = wordFocus;
    const item = items[index];
    const title = item.text || item.en || "";
    $m("#wordFocusTitle").textContent = title;
    $m("#wordFocusCount").textContent = `${index + 1} / ${items.length}`;
    for (const [selector, text] of [["#wordPhonetic", item.phonetic], ["#wordMeaning", item.cn]]) {
      const note = $m(selector); note.hidden = !text; note.textContent = text || "";
    }
    const play = $m("#wordFocusPlay");
    play.innerHTML = `${svg("sound")}<span>朗读</span>`;
    play.classList.remove("is-playing");
    play.setAttribute("aria-label", "朗读：" + title);
    for (const attr of ["data-audio", "data-key", "data-title", "data-eyebrow", "data-practice-say", "aria-pressed"]) play.removeAttribute(attr);
    if (mode === "review") {
      play.dataset.practiceSay = item.key;
      syncDrillControls();
    } else {
      const key = `word-${slug(item.id || item.en)}`;
      Object.assign(play.dataset, {audio: item.audio || "", key, title, eyebrow: "CORE WORD"});
    }
    for (const [direction, edge] of [[-1, 0], [1, items.length - 1]]) {
      $m(`[data-word-move="${direction}"]`).setAttribute("aria-disabled", String(index === edge));
    }
    $m("#wordError").hidden = true;
    $m("#wordStatus").textContent = "";
  }
  function openWords(trigger) {
    const dialog = $m("#wordFocusDialog");
    const mode = trigger.dataset.wordFocus;
    const items = mode === "core" ? COURSE?.coreWords : current?.words;
    if (!dialog || dialog.open || !items?.length) return;
    if (mode === "core") stopLessonAudio();
    else stopDrill();
    wordFocus = {items, mode, trigger, index: Math.max(0, Math.min(items.length - 1, Number(trigger.dataset.wordIndex) || 0))};
    renderWord();
    dialog.showModal();
    document.body.classList.add("word-focus-open");
    $m("#wordFocusTitle").focus();
  }
  function moveWord(direction) {
    if (!wordFocus || !$m("#wordFocusDialog").open) return;
    const index = wordFocus.index + direction;
    if (index < 0 || index >= wordFocus.items.length) return;
    if (wordFocus.mode === "review") stopDrill();
    else stopLessonAudio();
    wordFocus.index = index;
    renderWord();
  }
  function bindWordDialog() {
    const dialog = $m("#wordFocusDialog");
    dialog.addEventListener("close", () => {
      if (dialog.open) return;
      const previous = wordFocus;
      wordFocus = swipeStart = null;
      document.body.classList.remove("word-focus-open");
      const play = $m("#wordFocusPlay");
      if (previous?.mode === "review") { play.removeAttribute("data-practice-say"); stopDrill(); }
      else if (previous?.mode === "core") stopLessonAudio();
      if (previous?.trigger?.getClientRects().length) previous.trigger.focus({preventScroll:true});
    });
    const stage = $m("#wordFocusStage");
    stage.addEventListener("touchstart", event => {
      const touch = event.touches[0];
      swipeStart = event.touches.length === 1 && !event.target.closest("button") ? [touch.clientX,touch.clientY] : null;
    }, {passive:true});
    stage.addEventListener("touchend", event => {
      if (!swipeStart || event.touches.length) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - swipeStart[0], dy = touch.clientY - swipeStart[1];
      swipeStart = null;
      if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.4) moveWord(dx < 0 ? 1 : -1);
    }, {passive:true});
    stage.addEventListener("touchcancel", () => { swipeStart = null; });
  }

  function loadDrill(lesson,ctx){
    if(drillBuffer)return Promise.resolve(drillBuffer);
    if(drillLoad)return drillLoad;
    const ctrl=new AbortController();drillAbort=ctrl;
    const timer=setTimeout(()=>ctrl.abort(),24000);
    const pending=fetch(lesson.practiceAudio,{signal:ctrl.signal}).then(response=>{
      if(!response.ok)throw new Error('Speech audio HTTP '+response.status);
      return response.arrayBuffer();
    }).then(bytes=>ctx.decodeAudioData(bytes)).then(buffer=>{
      if(current===lesson&&drillAbort===ctrl)drillBuffer=buffer;return buffer;
    }).finally(()=>{clearTimeout(timer);if(drillAbort===ctrl){drillAbort=null;drillLoad=null;}});
    drillLoad=pending;return pending;
  }
  function speakRow(row,queueIndex=-1){
    if(!hasPractice(current)||!row?.speech)return;
    stopDrill();hlsPlayPending=false;clearStartupTimer();rowLimit=null;video?.pause();setPlaybackStatus("");updatePlayback();audio?.pause();window.speechSynthesis?.cancel();
    const id=++drillToken;const lesson=current;drillCue={row,queueIndex};syncDrillControls();
    const active=()=>drillToken===id&&current===lesson;
    const fail=()=>{if(active()){stopDrill(true);setDrillStatus('朗读未加载，请重试');}};
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context){fail();return;}
    try{
      drillContext ||= new Context();const ctx=drillContext;
      // Resume within the click gesture; fetch the short MP3 whole to avoid fragile remote range seeking.
      const resume=ctx.resume();setDrillStatus('正在加载朗读…');
      Promise.all([resume,loadDrill(lesson,ctx)]).then(([,buffer])=>{
        if(!active())return;
        const start=row.speech[0],end=Math.min(row.speech[1],buffer.duration);
        if(end<=start)throw new Error('Invalid speech range');
        const source=ctx.createBufferSource();source.buffer=buffer;source.connect(ctx.destination);drillSource=source;
        source.onended=()=>{if(!active())return;stopDrill();const next=queueIndex>=0&&lesson.sentences[queueIndex+1];if(next)speakRow(next,queueIndex+1);else setDrillStatus('朗读结束');};
        source.start(0,start,end-start);setDrillStatus('正在朗读：'+row.text);
      }).catch(fail);
    }catch{fail();}
  }

  function summaryMarkup() {
    const s = current.summary;
    return `<section class="media-summary" aria-labelledby="mediaSummaryTitle"><div class="media-text-heading"><h2 id="mediaSummaryTitle">片尾总结</h2><button type="button" data-media-summary>回看总结 ${fmt(current.summaryTime)}</button></div><h3>${esc(s.heading)}</h3><ul>${s.points.map(point=>`<li>${esc(point)}</li>`).join("")}</ul><p class="media-memory"><strong>记一记</strong> ${esc(s.memory)}</p><details class="media-summary-original"><summary>查看片尾原图</summary><img src="${esc(current.summaryImage)}" alt="第 ${current.number} 集最后完整显示的总结画面" loading="lazy" decoding="async"></details></section>`;
  }

  function attachHls(player, stream) {
    // Keep the first play click queued until the newly attached HLS stream is ready.
    hlsWaiting = true;
    const failed = (message) => {
      if (video !== player) return;
      hlsWaiting = hlsPlayPending = false;
      player.pause();
      showPlayerError(message);
      updatePlayback();
    };
    loadHls().then((Hls) => {
      if (video !== player) return;
      if (!Hls.isSupported()) {
        failed("当前浏览器不支持此视频格式；请改用 Safari、Chrome 或 Edge。下方文字仍可阅读。");
        return;
      }
      const streamPlayer = new Hls({ enableWorker: true, lowLatencyMode: false, maxBufferLength: 14, maxMaxBufferLength: 28, maxBufferSize: 18 * 1024 * 1024, startLevel: 0 });
      hls = streamPlayer;
      const active = () => video === player && hls === streamPlayer;
      streamPlayer.on(Hls.Events.MEDIA_ATTACHED, () => { if (active()) streamPlayer.loadSource(stream); });
      streamPlayer.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!active()) return;
        const shouldPlay = hlsPlayPending;
        hlsWaiting = hlsPlayPending = false;
        if (shouldPlay) play();
      });
      let recoveryAttempts = 0;
      streamPlayer.on(Hls.Events.ERROR, (_event, data) => {
        if (!active() || !data.fatal) return;
        if ((data.response?.code ?? data.details?.response?.code) === 404) {
          failed("本节视频资源暂不可用，请重试；下方文字仍可阅读。");
        } else if (data.type === Hls.ErrorTypes.NETWORK_ERROR && recoveryAttempts++ < 2) {
          streamPlayer.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && recoveryAttempts++ < 2) {
          streamPlayer.recoverMediaError();
        } else {
          failed();
        }
      });
      streamPlayer.attachMedia(player);
    }).catch(() => failed("播放器暂未连接，请重试；下方文字仍可阅读。"));
  }
  function setPlaybackStatus(text) {
    $m("#mediaPlaybackStatus").textContent = text;
    const busy = $m("#mediaBusy");
    busy.hidden = text !== "正在加载视频…" && text !== "正在缓冲…";
    busy.textContent = busy.hidden ? "" : text;
  }
  function clearStartupTimer() {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  function showPlayerError(text = current?.mp4
    ? "视频暂未加载，请检查网络后重试，或打开猿辅导原链接。"
    : "视频暂未加载，请检查网络后重试；下方文字仍可阅读。") {
    clearStartupTimer();
    const message = $m("#mediaPlayerError");
    message.textContent = text;
    message.hidden = false;
    $m("[data-media-retry]").hidden = false;
    setPlaybackStatus("视频加载遇到问题");
  }
  function watchStartup(player) {
    if (startupTimer !== null) return;
    startupTimer = setTimeout(() => {
      startupTimer = null;
      if (video === player && (hlsPlayPending || (!player.paused && player.readyState < 3))) showPlayerError();
    }, hasPractice(current) ? 80000 : 18000);
  }
  function play() {
    const player = video;
    if (!player) return;
    setPlaybackStatus("正在加载视频…");
    watchStartup(player);
    if (hlsWaiting) {
      hlsPlayPending = true;
      updatePlayback();
      return;
    }
    player.play().catch((error) => {
      if (video !== player || player.error || error.name === "AbortError") return;
      clearStartupTimer();
      if (error.name === "NotSupportedError") { showPlayerError(); return; }
      setPlaybackStatus("请点击播放按钮开始播放");
      updatePlayback();
    });
  }
  function togglePlayback() {
    if (!video) return;
    if (hlsPlayPending || !video.paused) {
      hlsPlayPending = false;
      clearStartupTimer();
      video.pause();
      setPlaybackStatus("已暂停");
      updatePlayback();
    } else if (video.error || (!hlsWaiting && !$m("#mediaPlayerError").hidden)) {
      retryPlayback();
    } else {
      play();
    }
  }
  function retryPlayback() {
    if (current) open(current.id, {play: true, start: pendingSeek ?? (video?.readyState ? video.currentTime : null)});
  }
  function stop() {
    if ($m("#wordFocusDialog")?.open) $m("#wordFocusDialog").close();
    stopDrill(true);
    clearStartupTimer();
    savePosition();
    const oldVideo = video;
    video = null;
    oldVideo?.pause();
    const oldHls = hls;
    hls = null;
    oldHls?.destroy();
    if (oldVideo && !oldHls && oldVideo.hasAttribute("src")) {
      oldVideo.removeAttribute("src");
      oldVideo.load();
    }
    hlsWaiting = hlsPlayPending = false;
    pendingSeek = rowLimit = null;
    if (theatre) { exitTheatre(); }
    if (document.fullscreenElement && document.fullscreenElement === $m("#mediaPlayerShell")) { document.exitFullscreen?.().catch(()=>{}); }
  }
  function positionKey(){return "xiaoyuan:video-position:"+current.id+(current.videoVersion ? ":"+current.videoVersion : "");}
  function savePosition() {
    if (!video || !current || video.readyState === 0 || !Number.isFinite(video.currentTime)) { return; }
    try { localStorage.setItem(positionKey(),String(video.currentTime)); } catch {}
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
    const paused = video.paused && !hlsPlayPending;
    document.querySelectorAll("[data-media-toggle]").forEach((button) => {
      if (button.classList.contains("media-screen-toggle")) button.dataset.paused = String(paused);
      else button.innerHTML = svg(paused ? "play" : "pause");
      button.setAttribute("aria-label", paused ? "播放视频" : "暂停视频");
    });
  }
  function onEnded() {
    savePosition();
    if (repeat) { video.currentTime=0; play(); return; }
    if (autoNext && current) {
      const next = courses.find(c=>c.group===current.group && c.number===current.number+1);
      if (next) { open(next.id,{play:true,start:0}); return; }
    }
    clearStartupTimer();
    setPlaybackStatus("播放结束");
    updatePlayback();
  }
  async function fullscreen() {
    const shell=$m("#mediaPlayerShell"), doc=document;
    if (!shell || !video) { return; }
    if (theatre) { exitTheatre(); return; }
    if (video.webkitDisplayingFullscreen) { video.webkitExitFullscreen?.(); return; }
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
  function seek(time, shouldPlay = false) {
    if (!video || !Number.isFinite(time)) return;
    if (!video.readyState || !Number.isFinite(video.duration)) {
      pendingSeek = time;
    } else {
      video.currentTime = Math.max(0, Math.min(time, video.duration - .05));
    }
    if (shouldPlay) play();
  }
  document.addEventListener("click",event=>{
    const target=event.target;
    const modes = $m("#mediaOptions");
    const more = target.closest("[data-media-options-toggle]");
    if (more) { toggleMediaOptions(modes.hidden); return; }
    if (modes && !modes.hidden && !modes.contains(target)) toggleMediaOptions(false);
    const card=target.closest("[data-media-id]");if(card){const c=courses.find(x=>x.id===card.dataset.mediaId);open(card.dataset.mediaId,{play:!hasPractice(c)});return;}
    const focus = target.closest("[data-word-focus]");
    if (focus) { openWords(focus); return; }
    const pager = target.closest("[data-word-move]");
    if (pager) { moveWord(Number(pager.dataset.wordMove)); return; }
    if (target.closest("[data-word-close]")) { $m("#wordFocusDialog").close(); return; }
    if (target === $m("#wordFocusDialog")) {
      const bounds = target.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) target.close();
      return;
    }
    const say=target.closest('[data-practice-say]');if(say){const row=drillRow(say.dataset.practiceSay);if(row){if(drillCue?.row===row){stopDrill();setDrillStatus('已停止朗读');}else speakRow(row);}return;}
    const all=target.closest('[data-practice-all]');if(all){if(drillCue?.queueIndex>=0){stopDrill();setDrillStatus('已停止朗读');}else if(current?.sentences?.length)speakRow(current.sentences[0],0);return;}
    const source=target.closest('[data-practice-source]');if(source){const row=drillRow(source.dataset.practiceSource);if(row&&video){stopDrill();rowLimit=row.clip?.[1]??null;seek(row.clip?.[0]??row.scene,true);$m('#mediaPlayerShell')?.scrollIntoView({block:'nearest',behavior:'auto'});}return;}
    const next=target.closest("[data-media-open]");if(next&&!next.disabled){open(next.dataset.mediaOpen);return;}
    if (target.closest("[data-media-back]")) {
      const id = current?.id;
      showView("catalog");
      const lesson = Array.from(document.querySelectorAll("[data-media-id]")).find(btn => btn.dataset.mediaId === id);
      lesson?.focus();
      if (lesson) lesson.scrollIntoView({block:"nearest", behavior:"instant"});
      return;
    }
    if(target.closest("[data-media-toggle]")){togglePlayback();return;}
    if(target.closest("[data-media-fullscreen]")){fullscreen();return;}
    if(target.closest("[data-media-retry]")){retryPlayback();return;}
    if (target.closest("[data-media-restart]")) {
      toggleMediaOptions(false, true);
      rowLimit = null;
      if (video?.error || !$m("#mediaPlayerError").hidden) open(current.id, {play:true, start:0});
      else seek(0, true);
      return;
    }
    const loop=target.closest("[data-media-repeat]");if(loop){repeat=!repeat;loop.setAttribute("aria-pressed",String(repeat));return;}
    const auto=target.closest("[data-media-autonext]");if(auto){autoNext=!autoNext;auto.setAttribute("aria-pressed",String(autoNext));return;}
    if(target.closest("#mediaTranslationToggle")){showZh=!showZh;try{localStorage.setItem("xiaoyuan:media-show-chinese",String(showZh));}catch{}document.querySelectorAll("[data-media-cn]").forEach(el=>el.hidden=!showZh);const toggle=$m("#mediaTranslationToggle");toggle.textContent=showZh?"隐藏中文":"显示中文";toggle.setAttribute("aria-pressed",String(showZh));return;}
    if(target.closest("[data-media-summary]")){rowLimit=null;seek(current.summaryTime,true);$m("#mediaPlayerShell")?.scrollIntoView({behavior:"smooth",block:"center"});return;}
    const line=target.closest("[data-media-seek-line]");if(line){const i=Number(line.dataset.mediaSeekLine);rowLimit=current.group==='cambridge'?current.sentences[i].end:null;seek(current.sentences[i].time,true);return;}
  });
  document.addEventListener("input",event=>{if(event.target.id==="mediaSeek"){rowLimit=null;seek(Number(event.target.value)/1000*(video?.duration||current?.duration||0));}});
  document.addEventListener("change",event=>{if(event.target.id==="mediaPlaybackRate"&&video)video.playbackRate=Number(event.target.value);});
  document.addEventListener("keydown",event=>{
    if ($m("#wordFocusDialog")?.open) {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault(); moveWord(event.key === "ArrowLeft" ? -1 : 1);
      }
      return;
    }
    if (event.key === "Escape" && $m("#mediaOptions")?.hidden === false) { toggleMediaOptions(false, true); return; }
    if (event.key === "Escape" && theatre) { exitTheatre(); return; }
    if (currentView !== "media" || /INPUT|SELECT|TEXTAREA|BUTTON/.test(event.target.tagName)) { return; }
    if (event.code === "Space") { event.preventDefault(); togglePlayback(); }
    if (event.key === "ArrowRight") { event.preventDefault();rowLimit=null;seek((video?.currentTime||0)+5); }
    if (event.key === "ArrowLeft") { event.preventDefault();rowLimit=null;seek((video?.currentTime||0)-5); }
  });
  bindWordDialog();
  document.addEventListener("fullscreenchange",syncFullscreen);
  document.addEventListener("webkitfullscreenchange",syncFullscreen);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)savePosition();});
  window.addEventListener("pagehide",()=>{savePosition();});
  window.XIAOYUAN_MEDIA_PLAYER={stop,open,getCurrent:()=>current};
  if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",catalog,{once:true});}else{catalog();}
})();
