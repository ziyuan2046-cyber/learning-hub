(function () {
  "use strict";
  const data = window.SingaporeData;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
  const stages = ["看模型", "拆步骤", "试一题"];
  const quizPrompts = {
    "part-whole":"拿走 3 个红苹果后，还剩几个？",
    rectangle:"哪一组数分别是周长和面积？",
    "add-sub":"用去 2.45 米后，还剩多少米？",
    "p4-operations":"最后每壶有多少升？",
    "scale-decimals":"哪一组换算都正确？",
    "discount-forward":"实付和省下的钱分别是多少？",
    "ratio-shares":"甲拿多少升，占总量的小数是多少？"
  };
  const find = id => data.lessons.find(lesson => lesson.id === id);
  let root, context, controller;
  const ui = {filter:"all", grade:0, id:"", stage:0, shown:0, picked:null, grid:null, place:null};
  const courses = grade => data.lessons.filter(lesson => lesson.grade === grade && (ui.filter === "all" || lesson.band === ui.filter || (ui.filter === "小数" && lesson.band === "准备")));
  const jump = catalog => {
    const target = catalog.querySelector("#sg-lesson-title");
    if (target) target.focus();
  };

  function modelMarkup(model) {
    if (model.kind === "bars") {
      const max = Math.max(...model.rows.map(row => row.blocks.reduce((acc, block) => acc + block.weight, 0)));
      return `<div class="sg-bars" role="img" aria-label="${esc(model.caption)}">${model.rows.map(row => {
        const span = row.blocks.reduce((acc, block) => acc + block.weight, 0);
        return `<div class="sg-bar-row"><span>${esc(row.name)}</span><div class="sg-bar" style="width:${span/max*100}%">${row.blocks.map(block => `<span style="--portion:${block.weight}" class="sg-${block.tone || "mint"}">${esc(block.label)}</span>`).join("")}</div></div>`;
      }).join("")}</div>`;
    }
    if (model.kind === "place") {
      const idx = ui.place ?? (model.decimal ? 1 : model.labels.length-2);
      const power = model.decimal ? -idx : model.labels.length-1-idx;
      const amount = Number(model.digits[idx])*10**power;
      const display = amount.toFixed(Math.max(0,-power));
      return `<div class="sg-place${model.decimal ? " sg-decimal" : ""}" aria-label="位值卡">${model.digits.map((digit, index) => `<button type="button" data-sg-place="${index}" aria-pressed="${index === idx}"><span>${esc(model.labels[index])}</span><strong>${digit}</strong></button>`).join("")}</div>
        <p class="sg-model-value" role="status">${esc(model.labels[idx])}的 ${model.digits[idx]} 表示 ${display}</p>`;
    }
    if (model.kind === "grid") {
      const n = ui.grid ?? model.filled;
      const val = (n/model.size).toFixed(model.scale);
      return `<div class="sg-cells" style="--col:10" role="img" aria-label="${model.size} 个等大的格子，已涂色 ${n} 格">${Array.from({length:model.size},(_,i)=>`<i class="${i<n?"filled":""}"></i>`).join("")}</div>
        <div class="sg-grid-control"><button type="button" data-sg-delta="-1" aria-label="减少一格" ${n===0?"disabled":""}>−</button><output role="status">${n}/${model.size} ＝ ${val}</output><button type="button" data-sg-delta="1" aria-label="增加一格" ${n===model.size?"disabled":""}>＋</button></div>`;
    }
    if (model.kind === "array") return `<div class="sg-array" style="--col:${model.columns}" role="img" aria-label="${model.rows} 行，每行 ${model.columns} 格">${Array.from({length:model.rows*model.columns},()=>"<i></i>").join("")}</div>`;
    if (model.kind === "coins") return `<div class="sg-coins" aria-label="${esc(model.coins.join("、"))}">${model.coins.map(coin=>`<span>${esc(coin)}</span>`).join("")}</div>`;
    if (model.kind === "line") return `<div class="sg-line" role="img" aria-label="从 2.3 到 2.4，2.36 在 2.35 右边"><span class="sg-dot" style="left:${model.dot}%">${esc(model.point)}</span><div class="sg-line-labels">${model.marks.map(m=>`<span>${esc(m)}</span>`).join("")}</div></div>`;
    return `<svg class="sg-semicircle" viewBox="0 0 240 135" role="img" aria-label="上面是半圆弧，底边是直径 8 分米"><path d="M40 92a80 80 0 0 1 160 0Z" class="sg-arc"/><path d="M40 92h160" class="sg-base"/><text x="120" y="119" text-anchor="middle">直径 8 分米</text></svg>`;
  }

  function fullLesson(lesson) {
    return `<article class="sg-lesson" id="sg-lesson" aria-labelledby="sg-lesson-title">
      <div class="sg-lesson-head"><div><p class="sg-standard">${esc(lesson.standard)}</p><h3 id="sg-lesson-title" tabindex="-1">${esc(lesson.title)}</h3></div><span class="sg-words">${esc(lesson.words)}</span></div>
      <p class="sg-problem">${esc(lesson.problem)}</p>
      <div class="sg-steps" role="group" aria-label="学习步骤">${stages.map((label,index)=>`<button type="button" data-sg-stage="${index}" aria-pressed="${ui.stage===index}"><span>${index+1}</span>${label}</button>`).join("")}</div>
      <div class="sg-lab-body" id="sg-stage-body">${stageMarkup(lesson)}</div>
      <aside class="sg-tip"><strong>容易想错的地方</strong><p>${esc(lesson.pitfall)}</p></aside>
    </article>`;
  }

  function stageMarkup(lesson) {
    if (ui.stage === 0) return `<figure class="sg-model">${modelMarkup(lesson.model)}<figcaption>${esc(lesson.model.caption)}</figcaption></figure><button class="sg-next" type="button" data-sg-stage="1">看解题步骤 →</button>`;
    if (ui.stage === 1) return `<ol class="sg-walk">${lesson.steps.slice(0,ui.shown+1).map(step=>`<li>${esc(step)}</li>`).join("")}</ol>
      ${ui.shown < lesson.steps.length-1 ? '<button class="sg-next" type="button" data-sg-next>下一步 →</button>' : '<button class="sg-next" type="button" data-sg-stage="2">试着自己答 →</button>'}`;
    return `<fieldset class="sg-quiz"><legend>${esc(quizPrompts[lesson.id] || "哪一个答案正确？")}</legend><div class="sg-options">${lesson.options.map((option,index)=>`<button type="button" data-sg-answer="${index}" aria-pressed="${ui.picked===index}" class="${ui.picked===index?(index===lesson.answer?"sg-right":"sg-wrong"):""}">${esc(option)}</button>`).join("")}</div>
      <div class="sg-feedback" role="status">${ui.picked===null?"先选一个答案，再看解释。":ui.picked===lesson.answer?`<strong>答对了。</strong> ${esc(lesson.reason)}`:`<strong>再试试。</strong> ${esc(lesson.reason)}`}</div></fieldset>`;
  }

  function resetLesson(id) { Object.assign(ui,{id,stage:0,shown:0,picked:null,grid:null,place:null}); }
  function draw(focusSelector) {
    if (!root) return;
    const {grade,term} = context;
    const summary = data.grades[grade-1];
    const book = `g${grade}-${term}`;
    const list = courses(grade).sort((a,b)=>Number(b.book===book)-Number(a.book===book));
    if (!list.some(lesson => lesson.id === ui.id)) resetLesson(list[0]?.id || "");
    const lesson = find(ui.id);
    const page = lesson?.grade || grade;
    root.innerHTML = `<div class="sg-hero"><p class="sg-kicker">人教版主线 × 新加坡 MOE 课纲</p><h3>P${grade} · ${esc(summary.title)}</h3><p>${esc(summary.bridge)}</p>
      <div class="sg-grade-pair"><span>本站 ${grade} 年级 · ${term === "up" ? "上册" : "下册"}</span><span>参照新加坡 P${grade} 全年</span></div></div>
      <details class="sg-alignment"><summary>本年级两套课纲怎么对照？</summary><dl><dt>人教版路线</dt><dd>${esc(summary.pep)}</dd><dt>新加坡路线</dt><dd>${esc(summary.sg)}</dd><dt>学习顺序的差别</dt><dd>${esc(summary.difference)}</dd></dl></details>
      <div class="sg-content-head"><div><h3>选一节小课</h3><p>每课先看图，再拆算式，最后自己答一次。可动模型用来探索，检测仍按原题。</p></div><span>${list.length} 课</span></div>
      <div class="sg-filters" role="group" aria-label="专题筛选">${[["all","全部"],["小数",grade<3?"小数前置":"小数专题"],["综合","综合模型"]].map(([key,label])=>`<button type="button" data-sg-filter="${key}" aria-pressed="${ui.filter===key}">${label}</button>`).join("")}</div>
      <div class="sg-course-layout"><nav class="sg-course-list" aria-label="本年级小课">${list.map((item,index)=>`<button type="button" data-sg-lesson="${item.id}" aria-current="${item.id===ui.id?"true":"false"}"><span class="sg-index">${String(index+1).padStart(2,"0")}</span><span><strong>${esc(item.title)}</strong><small>${esc(item.band)} · 人教版${window.MATH_DATA.grades[item.book[1]-1].name}${item.book.endsWith("up")?"上":"下"}</small></span></button>`).join("")}</nav>
      ${lesson ? fullLesson(lesson) : '<p class="sg-empty">本筛选没有小课。可以切换到「全部」。</p>'}</div>
      ${lesson ? `<div class="sg-follow"><strong>回到人教版</strong><a href="./books/${lesson.book}.html">打开这节课对应的册页 →</a></div>` : ""}
      <details class="sg-sources"><summary>对照范围、出处与小数路线</summary><p>采用新加坡 MOE 2021 小学数学课纲（2025 年 10 月更新），以主课纲 P1–P6 为参照，不含 P5/P6 Foundation。P 表示小学年级，不是学期。人教版按本站册次与主题组织；课纲对照不等于逐课对译，学校实际教材安排优先。</p>
      <ol class="sg-road"><li>P1：位值和钱币整数计数</li><li>P2：金额用小数记，分币换算</li><li>P3：小数金额加减；人教版三下初步认识小数</li><li>P4：位值、取近似值、加减与受限乘除</li><li>P5：乘除进率、单位换算与百分数应用</li><li>P6：用小数服务于比和百分数问题</li></ol>
      <p><a href="${data.pdf}#page=${data.grades[page-1].page}" target="_blank" rel="noopener noreferrer">MOE 课纲 PDF · P${page} 起始页</a> · <a href="${data.moe}" target="_blank" rel="noopener noreferrer">MOE 官方课纲目录</a> · <a href="${data.pep}" target="_blank" rel="noopener noreferrer">人教社电子教材</a></p></details>`;
    context.select(ui.id);
    if (focusSelector) root.querySelector(focusSelector)?.focus({preventScroll:true});
  }

  function mount(target, settings) {
    stop();
    root=target;
    context=settings;
    if (ui.grade !== settings.grade) { ui.grade=settings.grade; ui.filter="all"; resetLesson(""); }
    const requested=find(settings.lesson);
    if (requested?.grade === settings.grade && requested.id !== ui.id) { ui.filter="all"; resetLesson(requested.id); }
    draw();
    controller = new AbortController();
    target.addEventListener("click",event=>{
      const button=event.target.closest("button");
      if (!button) return;
      const d=button.dataset;
      const current=find(ui.id);
      if (d.sgFilter) { ui.filter=d.sgFilter; draw(`[data-sg-filter="${d.sgFilter}"]`); return; }
      if (d.sgLesson) { if (ui.id!==d.sgLesson) resetLesson(d.sgLesson); draw(); jump(target); return; }
      if (d.sgStage !== undefined) ui.stage=Number(d.sgStage);
      else if (d.sgNext !== undefined) ui.shown=Math.min(current.steps.length-1,ui.shown+1);
      else if (d.sgAnswer !== undefined) ui.picked=Number(d.sgAnswer);
      else if (d.sgPlace !== undefined) ui.place=Number(d.sgPlace);
      else if (d.sgDelta !== undefined) ui.grid=Math.min(current.model.size,Math.max(0,(ui.grid??current.model.filled)+Number(d.sgDelta)));
      else return;
      root.querySelectorAll("[data-sg-stage]").forEach((btn,i)=>btn.setAttribute("aria-pressed",String(i===ui.stage)));
      const body=root.querySelector("#sg-stage-body");
      body.innerHTML=stageMarkup(current);
      if (d.sgPlace !== undefined) body.querySelector(`[data-sg-place="${d.sgPlace}"]`)?.focus({preventScroll:true});
      if (d.sgDelta !== undefined) (body.querySelector(`[data-sg-delta="${d.sgDelta}"]:not([disabled])`) || body.querySelector("[data-sg-delta]:not([disabled])"))?.focus({preventScroll:true});
      if (d.sgNext !== undefined) (body.querySelector("[data-sg-next]") || body.querySelector("[data-sg-stage]"))?.focus({preventScroll:true});
      if (d.sgAnswer !== undefined) body.querySelector(`[data-sg-answer="${d.sgAnswer}"]`)?.focus({preventScroll:true});
      if (!button.isConnected && d.sgStage !== undefined) root.querySelector(`.sg-steps [data-sg-stage="${ui.stage}"]`)?.focus({preventScroll:true});
    },{signal:controller.signal});
  }
  function stop() { controller?.abort(); controller=null; root=null; context=null; }
  window.SingaporeMath = {mount, stop};
})();
