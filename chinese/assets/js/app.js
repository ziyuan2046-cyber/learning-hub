/**
 * 网页版应用逻辑（移动优先）
 * 2026 统编版语文写字表 · 田字格笔顺 · 偏旁部首
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    books: [],
    grade: 1,
    bookId: null,
    book: null,
    index: -1,
    current: 0,
    playing: false,
    autoPlay: true,      // 默认开启：打开页面 / 选字后立即播放笔顺
    mode: 'demo',
    allChars: null,
    modalOpen: false,
    gridOpen: false,
    scrollY: null
  };

  var demo, board, modalDemo, modalTrace, modalBoard;
  var seqCanvases = [];   // 笔顺总览的小 canvas

  /* ---------------- 数据读取（兼容 file:// 直开） ----------------
   * 直接双击打开 index.html 时页面协议是 file://，浏览器会拦截 fetch，
   * 表现为「数据加载失败 / Failed to fetch」且整页空白。
   * 因此每份数据都额外提供内容等价的 assets/data/<名字>.js，
   * 把数据注册到 window.__HANZI_DATA__，用 <script> 载入不受该限制影响。
   * 读取顺序：已注册数据 -> 动态加载 .js -> fetch（http 环境兜底）。
   */

  function dataStore() {
    return (typeof window !== 'undefined' && window.__HANZI_DATA__) || {};
  }

  /* 其余册数据以 JSON 字符串内嵌，解析到 LRU 缓存里；
     这样首屏不必解析几百 KB 的对象，切册时才付这笔开销。 */
  var lazyCache = {};
  var lazyRaw = null;

  function lazyGet(key) {
    if (lazyCache[key] !== undefined) return lazyCache[key];
    if (lazyRaw === null) {
      lazyRaw = (typeof window !== 'undefined' && window.__HANZI_LAZY__) || {};
    }
    var raw = lazyRaw[key];
    if (raw === undefined) return undefined;
    var val;
    try {
      val = JSON.parse(raw);
    } catch (e) {
      return undefined;
    }
    lazyCache[key] = val;
    return val;
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('无法加载 ' + src)); };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  function fetchJSON(url) {
    if (!canFetchFiles()) return Promise.reject(new Error('当前环境不允许读取本地文件'));
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  function fetchText(url) {
    if (!canFetchFiles()) return Promise.reject(new Error('当前环境不允许读取本地文件'));
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.text();
    });
  }

  /**
   * 能否用 fetch 读取本地数据文件。
   * 以下情况都不能：file:// 直开、沙箱 iframe（不给 allow-same-origin 时
   * 每个外部资源请求都被拦截）、老 WebView 没有 fetch。
   * 这些场景一律改走已经内联好的 window.__HANZI_DATA__。
   */
  function canFetchFiles() {
    if (typeof fetch !== 'function') return false;
    if (typeof location === 'undefined' || location.protocol === 'file:') return false;
    return true;
  }

  function loadJSON(url, key) {
    var d = dataStore();
    if (key && d[key] !== undefined) return Promise.resolve(d[key]);
    if (key) {
      var lazy = lazyGet(key);
      if (lazy !== undefined) return Promise.resolve(lazy);
    }
    // The published site contains the equivalent .js datasets, not .json.
    // Prefer the shared offline/online format so successful loads do not 404.
    if (!key) return fetchJSON(url);
    return loadScript('assets/data/' + key + '.js?textbook=20261208').then(function () {
      var s = dataStore();
      if (s[key] !== undefined) return s[key];
      var lz = lazyGet(key);
      if (lz !== undefined) return lz;
      throw new Error('无法读取 ' + key);
    }).catch(function (error) {
      if (!canFetchFiles()) throw error;
      return fetchJSON(url);
    });
  }

  /** 笔画名称表：{ 字: ['横','竖',...] }（可选数据，缺失时只是不显示名称） */
  var strokeNames = null;

  function getStrokeNames(ch) {
    if (!strokeNames || !ch) return null;
    var list = strokeNames[ch];
    return (list && list.length) ? list : null;
  }

  function loadStrokeNames() {
    if (typeof window !== 'undefined' && window.__HANZI_STROKE_NAMES__) {
      strokeNames = window.__HANZI_STROKE_NAMES__.names || null;
      if (strokeNames) return Promise.resolve(strokeNames);
    }
    var lazyNames = lazyGet('strokenames');
    if (lazyNames) {
      strokeNames = lazyNames;
      return Promise.resolve(strokeNames);
    }
    var url = 'assets/data/strokenames';
    return loadScript(url + '.js?textbook=20261208').then(function () {
      strokeNames = (window.__HANZI_STROKE_NAMES__ || {}).names || null;
      return strokeNames;
    }).catch(function () {
      if (!canFetchFiles()) return null;
      return fetchJSON(url + '.json').then(function (map) {
        strokeNames = map;
        return map;
      }).catch(function () { return null; });
    });
  }

  /* ---------------- 识字表 / 名称表数据 ---------------- */

  var shiziBooks = null;     // [{id,grade,term,title,chars:[{ch,py,strokes:[],poly}],groups?}]
  var strokeTable = null;    // [[笔画, 名称, 例字正常],[...]]
  var radicalTable = null;   // [[偏旁, 名称, 例字正常],[...]]

  function fromStore(prop) {
    var box = (typeof window !== 'undefined') ? window[prop] : null;
    if (box === undefined || box === null) return null;
    return box.val !== undefined ? box.val : box;
  }

  /**
   * 读取一份数据：优先 .js（仓库里一定有），再退 .json。
   * 之前只读 .json，线上 404 时返回 null，导致识字表/名称表空白。
   */
  function loadData(name, jsonPath) {
    var prop = '__HANZI_' + name.toUpperCase() + '__';
    var cached = fromStore(prop);
    if (cached) return Promise.resolve(cached);

    return loadScript('assets/data/' + name + '.js?textbook=20261208').then(function () {
      var v = fromStore(prop);
      if (v) return v;
      return null;
    }).catch(function () {
      return null;
    }).then(function (v) {
      if (v) return v;
      if (!canFetchFiles() || !jsonPath) return null;
      return fetchJSON(jsonPath).catch(function () { return null; });
    });
  }

  /* 识字表：先读目录（很小），每册按需加载 */
  var shiziIndex = null;
  var shiziBooksCache = {};

  function loadShiziIndex() {
    if (shiziIndex) return Promise.resolve(shiziIndex);
    var inline = typeof window !== 'undefined' && window.__HANZI_SHIZI_INDEX__;
    if (inline) {
      shiziIndex = inline.val !== undefined ? inline.val : inline;
      return Promise.resolve(shiziIndex);
    }
    var lazy = lazyGet('shizi_index');
    if (lazy) { shiziIndex = lazy; return Promise.resolve(lazy); }

    return loadScript('assets/data/shizi_index.js?textbook=20261208').then(function () {
      var b = (typeof window !== 'undefined') && window.__HANZI_SHIZI_INDEX__;
      if (b) shiziIndex = b.val !== undefined ? b.val : b;
      return shiziIndex;
    }).catch(function () {
      return null;
    });
  }

  function loadShiziBook(entry) {
    if (shiziBooksCache[entry.id]) return Promise.resolve(shiziBooksCache[entry.id]);
    var inline = typeof window !== 'undefined' && window['__HANZI_' + entry.key.toUpperCase() + '__'];
    if (inline) {
      var v0 = inline.val !== undefined ? inline.val : inline;
      shiziBooksCache[entry.id] = v0;
      return Promise.resolve(v0);
    }
    return loadScript('assets/data/' + entry.key + '.js?textbook=20261208').then(function () {
      var b = (typeof window !== 'undefined') && window['__HANZI_' + entry.key.toUpperCase() + '__'];
      if (!b) return null;
      var v = b.val !== undefined ? b.val : b;
      shiziBooksCache[entry.id] = v;
      return v;
    }).catch(function () { return null; });
  }

  function loadRefTables() {
    var a = typeof window !== 'undefined' && window.__HANZI_STROKETABLE__;
    var b = typeof window !== 'undefined' && window.__HANZI_RADICALTABLE__;
    if (a && b) {
      return Promise.resolve({
        strokes: a.val !== undefined ? a.val : a,
        radicals: b.val !== undefined ? b.val : b
      });
    }
    return Promise.all([
      loadData('stroketable', 'assets/data/stroketable.json'),
      loadData('radicaltable', 'assets/data/radicaltable.json')
    ]).then(function (r) { return { strokes: r[0], radicals: r[1] }; });
  }

  var parsedBooks = {};
  var pendingBooks = {};

  function loadBookText(id) {
    if (parsedBooks[id]) return Promise.resolve(parsedBooks[id]);
    if (pendingBooks[id]) return pendingBooks[id];
    pendingBooks[id] = fetchBookText(id).then(function (book) {
      parsedBooks[id] = book;
      delete pendingBooks[id];
      return book;
    }).catch(function (error) {
      delete pendingBooks[id];
      throw error;
    });
    return pendingBooks[id];
  }

  function fetchBookText(id) {
    var d = dataStore();
    if (d[id] !== undefined) {
      return Promise.resolve(HanziCodec.parseBook(d[id]));
    }
    var url = 'assets/data/' + id;
    // 1) 内嵌惰性数据（单文件版）
    var lazy = lazyGet(id);
    if (typeof lazy === 'string') {
      return Promise.resolve(HanziCodec.parseBook(lazy));
    }
    // 2) 按需加载该册的 .js（file:// 与 http(s) 都适用，且可被浏览器缓存）
    return loadScript(url + '.js?textbook=20261208').then(function () {
      var s = dataStore();
      if (typeof s[id] === 'string') return HanziCodec.parseBook(s[id]);
      var lz = lazyGet(id);
      if (typeof lz === 'string') return HanziCodec.parseBook(lz);
      return fetchText(url + '.txt').then(HanziCodec.parseBook);
    });
  }

  /* ---------------- 初始化 ---------------- */

  var errorBook;
  var recognition;
  var practiceRequest = 0;

  function syncErrorBook(source) {
    if (errorBook) errorBook.sync(source);
  }

  function currentErrorEntry(source) {
    var writing = source === 'write';
    var course = writing ? state : read;
    var ch = writing ? curChar() : readChar();
    if (!ch || $(writing ? 'expandBtn' : 'readExpandBtn').disabled) return null;
    var meta = writing ? course.book.meta : course.book;
    return {
      source: source, book: course.bookId, grade: meta.grade, term: meta.term,
      char: writing ? meta.chars[course.index] : ch.ch,
      pinyin: String((writing ? ch.pinyin : ch.py) || '').trim().toLowerCase()
    };
  }

  async function reopenStudyEntry(entry, panelId) {
    var request = ++practiceRequest;
    var writing = entry.source === 'write';
    var course = writing ? state : read;
    if (!writing && !read.catalog.length) read.catalog = await loadShiziIndex() || [];
    if (request !== practiceRequest || $(panelId).hidden) return false;
    var book = await (writing ? selectBook(entry.book) : selectReadBook(entry.book));
    if (!book || request !== practiceRequest || $(panelId).hidden || course.bookId !== entry.book) return false;
    var sameChar = function (char, index) { return (writing ? book.meta.chars[index] : char.ch) === entry.char; };
    var index = book.chars.findIndex(function (char, index) {
      return sameChar(char, index) && String((writing ? char.pinyin : char.py) || '').trim().toLowerCase() === entry.pinyin.toLowerCase();
    });
    if (index < 0) index = book.chars.findIndex(sameChar);
    if (index < 0) return false;
    switchView(entry.source);
    chooseListChar(entry.source, index);
    var heading = $(writing ? 'bigChar' : 'rBigChar');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    return true;
  }

  function recognitionEntryFor(tile) {
    var grid = tile.closest('#charGrid, #readGrid, #gridAll');
    if (!grid) return null;
    var source = grid.id === 'gridAll' ? gridView.mode : grid.id === 'readGrid' ? 'read' : 'write';
    var writing = source === 'write';
    var course = writing ? state : read;
    var book = course.book;
    var index = Number(tile.dataset.i);
    if (!book || $(writing ? 'expandBtn' : 'readExpandBtn').disabled || !Number.isInteger(index)) return null;
    var row = book.chars[index];
    if (!row) return null;
    var char = writing ? book.meta.chars[index] : row.ch;
    if (!char || tile.querySelector('.ch')?.textContent !== char) return null;
    var pinyin = String((writing ? row.pinyin : row.py) || '').trim();
    var meta = writing ? book.meta : book;
    return { char: char, pinyin: pinyin, grade: meta.grade, term: meta.term, source: source, book: course.bookId };
  }

  var recognitionCatalogs = new Map();

  function recognitionCatalogFor(grade) {
    if (recognitionCatalogs.has(grade)) return recognitionCatalogs.get(grade);
    var first = (grade - 1) * 2;
    var request = loadShiziIndex().then(function (catalog) {
      return Promise.all(['上册', '下册'].flatMap(function (term, index) {
        var number = first + index;
        var entry = (catalog || []).find(function (row) { return row.id === 'shizi' + number; });
        return [
          loadBookText('b' + number).then(function (book) {
            return { source: 'write', book: 'b' + number, term: term, data: book };
          }),
          (entry ? loadShiziBook(entry) : Promise.resolve(null)).then(function (book) {
            if (!book) throw new Error('Missing reading book');
            return { source: 'read', book: entry.id, term: term, data: book };
          })
        ];
      }));
    }).then(function (books) {
      var matches = new Map();
      books.forEach(function (volume) {
        var writing = volume.source === 'write';
        volume.data.chars.forEach(function (row, index) {
          var char = writing ? volume.data.meta.chars[index] : row.ch;
          var pinyin = String((writing ? row.pinyin : row.py) || '').trim().toLowerCase();
          var key = JSON.stringify([char, pinyin]);
          if (!matches.has(key)) matches.set(key, []);
          matches.get(key).push({ char: char, pinyin: pinyin, grade: grade, term: volume.term, source: volume.source, book: volume.book });
        });
      });
      return matches;
    }).catch(function (error) {
      recognitionCatalogs.delete(grade);
      throw error;
    });
    recognitionCatalogs.set(grade, request);
    return request;
  }

  async function resolveLegacyRecognition(entry) {
    var catalog = await recognitionCatalogFor(entry.grade);
    return catalog.get(JSON.stringify([entry.char, entry.pinyin.trim().toLowerCase()])) || [];
  }

  function init() {
    demo = new StrokeAnimator($('demoCanvas'), {
      strokeColor: '#1f2937',
      tipColor: '#e2703a',
      speed: 1 / 3,
      onFrame: function (done) {
        if (state.modalOpen) return;      // 弹窗打开时以弹窗动画为准，避免两边互相覆盖
        state.current = done;
        updateProgress();
      },
      onEnd: function () {
        if (state.modalOpen) return;      // 弹窗内的结束处理见 modalDemo
        state.playing = false;
        state.current = curChar() ? curChar().count : 0;
        $('playBtn').textContent = '播放笔顺';
        updateProgress();
        drawDemo();
        markSeq();
      }
    });

    board = new TianZiGe.TraceBoard($('traceCanvas'), { color: '#2f6fd0', width: 15 });

    modalDemo = new StrokeAnimator($('modalCanvas'), {
      strokeColor: '#1f2937',
      tipColor: '#e2703a',
      speed: 1 / 3,
      onFrame: function (done) {
        state.current = done;          // 与主页面共用进度，笔顺小格高亮才会同步
        updateModalProgress(done);
        markSeq();
      },
      onEnd: function () {
        state.playing = false;
        state.current = curChar() ? curChar().count : 0;
        $('mPlayBtn').textContent = '播放';
        $('playBtn').textContent = '播放笔顺';
        updateProgress();
        drawModal();
        drawDemo();
        markSeq();
      }
    });

    window.addEventListener('resize', function () {
      demo.resize();
      drawDemo();
      drawTrace();
      drawSeq();
      if (state.modalOpen) { modalDemo.resize(); drawModal(); }
    });

    // 名称表是异步的，好了以后再补画一次（笔顺小格与弹窗同步更新）
    loadStrokeNames().then(function (names) {
      if (!names || !state.book) return;
      drawSeq();
      if (state.modalOpen) renderSeq('mSeqGrid', 'mSeqCv', 52);
      markSeq();
    });

    loadJSON('assets/data/books.json', 'books')
      .then(function (books) {
        state.books = books;
        var total = countBookEntries(books);
        $('totalChars').textContent = total;
        $('tabWriteCount').textContent = total + ' 字';
        renderGradeTabs();
        var first = books.filter(function (b) { return b.grade === 1; })[0];
        return selectBook(first.id);
      })
      .catch(function (e) {
        $('bookTitle').textContent = '数据加载失败';
        $('charGrid').innerHTML = '<div class="empty">' +
          '无法读取 assets/data/ 下的数据文件。<br>' +
          '请确认 app 文件夹完整（含 assets/data 里的 .js 与 .txt）。<br>' +
          '<span style="font-size:11px;color:#b0a48f">' + e.message + '</span>' +
          '</div>';
      });

    errorBook = window.HanziErrorBook(currentErrorEntry, function (entry) { return reopenStudyEntry(entry, 'viewErrors'); });
    recognition = window.HanziRecognition(recognitionEntryFor, resolveLegacyRecognition, function (entry) {
      return reopenStudyEntry(entry, 'viewRecognition');
    });
    bindEvents();
    bindMainTabs();
    bindReadEvents();
    bindElemEvents();
    initElemView();
    bindGlobalSearch();
    bindZoomModal();
    bindRefEvents();
    initReadView();
    bindMistakes();
  }

  function curChar() {
    if (!state.book || state.index < 0) return null;
    return state.book.chars[state.index];
  }

  /* ---------------- 册 / 字表 ---------------- */

  function countBookEntries(books) {
    return books.reduce(function (sum, book) { return sum + (book.count || 0); }, 0);
  }

  function renderGradeTabs() {
    var html = '';
    for (var g = 1; g <= 6; g++) {
      var list = state.books.filter(function (b) { return b.grade === g; });
      if (!list.length) continue;
      var total = list.reduce(function (s, b) { return s + b.count; }, 0);
      html += '<div class="grade-tab' + (g === state.grade ? ' on' : '') +
        '" data-g="' + g + '">' + g + '年级<span class="n">' + total + '</span></div>';
    }
    $('gradeTabs').innerHTML = html;
  }

  function renderTermTabs() {
    var list = state.books.filter(function (b) { return b.grade === state.grade; });
    var html = '';
    list.forEach(function (b) {
      html += '<div class="term-tab' + (b.id === state.bookId ? ' on' : '') +
        '" data-id="' + b.id + '">' + b.title + '<span class="n">' + b.count + '字</span></div>';
    });
    $('termTabs').innerHTML = html;

    // Editorial/import notes are intentionally not shown in the study UI.
    $('revNote').hidden = true;
    $('revNote').textContent = '';
  }

  function selectBook(id) {
    state.bookId = id;
    $('expandBtn').disabled = true;
    syncErrorBook('write');
    $('bookTitle').textContent = '加载中…';
    $('charGrid').innerHTML = '<div class="empty">加载中…</div>';
    return loadBookText(id).then(function (book) {
      if (state.bookId !== id) return null;
      state.book = book;
      state.grade = book.meta.grade;
      $('bookTitle').textContent = book.meta.title;
      $('bookCount').textContent = book.chars.length + ' 字';
      renderGradeTabs();
      renderTermTabs();
      renderGrid();
      $('charGrid').scrollTop = 0;
      $('expandBtn').disabled = !book.chars.length;
      closeModal();
      if (book.chars.length) selectChar(0);
      return book;
    }, function () {
      if (state.bookId !== id) return null;
      $('bookTitle').textContent = '该册数据加载失败';
      $('bookCount').textContent = '';
      $('charGrid').innerHTML = '<div class="empty">未能读取该册，请切换到其他册后重试</div>';
      return null;
    });
  }

  function renderBookCells(book, mode, index) {
    return book.chars.map(function (c, i) {
      var reading = mode === 'read';
      var py = (reading ? c.py : c.pinyin) || '';
      var ch = reading ? c.ch : book.meta.chars[i];
      var meta = reading ? (c.strokes || []).length + '画' : (c.radical || '?') + '部 ' + c.count + '画';
      return '<button type="button" class="cell' + (i === index ? ' on' : '') +
        (reading && c.poly ? ' poly' : '') + '" aria-keyshortcuts="Shift+Enter" data-i="' + i + '" aria-pressed="' + (i === index) + '">' +
        '<span class="py">' + py + '</span><span class="ch">' + ch + '</span>' +
        '<span class="mt">' + meta + '</span></button>';
    }).join('');
  }

  function renderGrid() {
    $('charGrid').innerHTML = renderBookCells(state.book, 'write', state.index);
  }

  function keepSelectedInGrid(grid) {
    var selected = grid.querySelector('.cell.on');
    if (!selected || !grid.getClientRects().length) return;
    var item = selected.getBoundingClientRect();
    var box = grid.getBoundingClientRect();
    if (item.top < box.top + 3) grid.scrollTop -= box.top - item.top + 3;
    else if (item.bottom > box.bottom - 3) grid.scrollTop += item.bottom - box.bottom + 3;
  }

  /* ---------------- 选字 ---------------- */

  function selectChar(i) {
    if (!state.book || i < 0 || i >= state.book.chars.length) return;
    state.index = i;
    syncErrorBook('write');
    state.current = 0;
    state.playing = false;
    demo.stop();
    $('playBtn').textContent = '播放笔顺';
    setMode('demo');
    if (board) board.clear();

    var c = state.book.chars[i];
    $('bigChar').textContent = state.book.meta.chars[i];
    $('py').textContent = c.pinyin;
    $('info').textContent = state.book.meta.title + ' · 第 ' + (i + 1) + ' / ' +
      state.book.chars.length + ' 字';
    $('tagRad').textContent = c.radical || '—';
    $('tagStruct').textContent = c.struct || '—';
    $('tagStroke').textContent = c.count + ' 画';
    updateProgress();
    updateNavBtns();

    var cells = $('charGrid').querySelectorAll('.cell');
    for (var k = 0; k < cells.length; k++) {
      cells[k].classList.toggle('on', k === i);
    }
    keepSelectedInGrid($('charGrid'));

    drawDemo();
    drawSeq();
    // 弹窗内容始终同步（即使当前关闭），打开时即为最新状态
    syncModalInfo();
    renderSeq('mSeqGrid', 'mSeqCv', 52);
    markSeq();
    if (state.modalOpen) { modalDemo.resize(); drawModal(); }

    if (state.autoPlay) playCurrent();
  }

  function revealCard(mode) {
    var card = document.querySelector(mode === 'read' ? '#viewRead > .card' : '#viewWrite > .card');
    var rect = card.getBoundingClientRect();
    if (rect.top >= 0 && rect.top < window.innerHeight - 120) return;
    window.scrollTo({
      top: Math.max(0, window.pageYOffset + rect.top - 16),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
  }

  /** 自动播放：当前字从头播放（弹窗打开时同步播放） */
  function playCurrent() {
    var c = curChar();
    if (!c) return;
    state.current = 0;
    setMode('demo');
    state.playing = true;
    $('playBtn').textContent = '暂停';
    updateProgress();
    demo.play(c, 0);
    if (state.modalOpen) {
      $('mPlayBtn').textContent = '暂停';
      modalDemo.play(c, 0);
    }
  }

  function updateNavBtns() {
    if (!state.book) return;
    $('prevCharBtn').disabled = state.index <= 0;
    $('nextCharBtn').disabled = state.index >= state.book.chars.length - 1;
  }

  /* ---------------- 绘制 ---------------- */

  function drawDemo() {
    var c = curChar();
    if (!c) return;
    demo.resize();
    demo.render(c, state.current, true);
  }

  function drawTrace() {
    if (state.mode !== 'trace') return;
    var c = curChar();
    if (!c) return;
    var cv = $('traceCanvas');
    var rect = cv.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(rect.width * dpr)) {
      cv.width = Math.round(rect.width * dpr);
      cv.height = Math.round(rect.height * dpr);
      board.canvas = cv;
      board.width = Math.max(8, rect.width * 0.045);
    }
    // Keep the pale model on the base canvas. The drawing layer clears itself
    // on every pointer move, undo and clear; it must remain transparent.
    demo.resize();
    demo.render(c, 0, true);
    board._redraw();
  }

  /* ---- 笔顺分解：每笔一个小田字格，主页面与弹窗共用 ---- */

  /**
   * 在指定容器里渲染笔顺分解
   * @param boxId  容器 id
   * @param prefix canvas id 前缀（避免主页面与弹窗 id 冲突）
   * @param size   单格尺寸
   */
  function renderSeq(boxId, prefix, size) {
    var c = curChar();
    var box = $(boxId);
    if (!c || !box) return null;

    var names = getStrokeNames(state.book.meta.chars[state.index]);
    if (names && names.length !== c.count) names = null;   // 数据对不上就不显示，避免错标

    var html = '';
    for (var i = 0; i < c.count; i++) {
      var nm = names ? names[i] : '';
      html += '<div class="seq-item" data-s="' + i + '">' +
        '<canvas id="' + prefix + i + '"></canvas>' +
        '<div class="no">' + (nm ? '<b class="nm">' + nm + '</b>' : '') +
        '第' + (i + 1) + '笔</div></div>';
    }
    box.innerHTML = html;

    var dpr = window.devicePixelRatio || 1;
    var list = [];
    for (var j = 0; j < c.count; j++) {
      var cv = $(prefix + j);
      if (!cv) { list.push(null); continue; }
      cv.width = size * dpr;
      cv.height = size * dpr;
      var ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      TianZiGe.drawGrid(ctx, 0, 0, size, size, { lineWidth: 1, showDiagonal: false });
      // 该笔及之前已完成
      TianZiGe.drawStrokes(ctx, c.strokes.slice(0, j + 1), 0, 0, size, {
        color: '#1f2937', pad: size * 0.06
      });
      list.push(cv);
    }
    return list;
  }

  function drawSeq() {
    seqCanvases = renderSeq('seqScroll', 'seqCv', 62) || [];
    markSeq();
  }

  function markSeq() {
    ['seqScroll', 'mSeqGrid'].forEach(function (id) {
      var box = $(id);
      if (!box) return;
      var items = box.querySelectorAll('.seq-item');
      for (var i = 0; i < items.length; i++) {
        items[i].classList.toggle('on', i === state.current - 1);
      }
    });
  }

  function updateProgress() {
    var c = curChar();
    var total = c ? c.count : 0;
    $('stepText').textContent = '第 ' + state.current + ' / ' + total + ' 笔';
    $('barIn').style.width = (total ? (state.current / total * 100) : 0) + '%';
    markSeq();
  }

  /* ---------------- 模式 ---------------- */

  function setMode(m) {
    state.mode = m;
    var isTrace = m === 'trace';
    if ($('traceTools')) $('traceTools').hidden = !isTrace;
    $('traceCanvas').classList.toggle('hidden', !isTrace);
    $('traceBtn').textContent = isTrace ? '返回笔顺' : '去描红';
    if (isTrace) {
      demo.stop();
      state.playing = false;
      $('playBtn').textContent = '播放笔顺';
      drawTrace();
    } else {
      drawDemo();
    }
  }

  /* ---------------- 弹窗 ---------------- */

  /** 锁定背景滚动（position:fixed 比 overflow:hidden 可靠，iOS 不会穿透） */
  function lockScroll() {
    if (state.scrollY === undefined || state.scrollY === null) {
      state.scrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
    }
    var s = document.body.style;
    s.position = 'fixed';
    s.top = -state.scrollY + 'px';
    s.left = '0';
    s.right = '0';
    s.width = '100%';
  }

  function unlockScroll() {
    var s = document.body.style;
    s.position = '';
    s.top = '';
    s.left = '';
    s.right = '';
    s.width = '';
    s.overflow = '';
    window.scrollTo(0, state.scrollY || 0);
    state.scrollY = null;
  }

  function openModal() {
    var c = curChar();
    if (!c) return;
    state.modalOpen = true;
    lockScroll();

    $('modal').hidden = false;
    syncModalInfo();
    $('mPlayBtn').textContent = '播放';
    renderSeq('mSeqGrid', 'mSeqCv', 52);
    markSeq();
    // 弹窗刚显示时布局还没完成，直接量尺寸会得到 0。
    // 这里全部用定时器（不用 rAF）：部分 WebView / 无头浏览器下 rAF 不回调，
    // 会导致弹窗既不重绘也不播放。
    var redraw = function () {
      if (!state.modalOpen) return;
      modalDemo.resize();
      drawModal();
    };
    setTimeout(redraw, 30);
    setTimeout(redraw, 120);
    // 自动播放开启时，弹窗打开即从头播放笔顺
    if (state.autoPlay) setTimeout(function () { playInModal(true); }, 160);
  }

  /**
   * 在弹窗内播放当前字
   * 只驱动弹窗画布；主画布保持静态到当前笔，避免两个动画互相打断。
   * @param fromStart true 时从头播放，否则从当前笔继续
   */
  function playInModal(fromStart) {
    var c = curChar();
    if (!c || !state.modalOpen) return;
    if (fromStart) state.current = 0;

    state.playing = true;
    $('playBtn').textContent = '暂停';
    $('mPlayBtn').textContent = '暂停';
    updateProgress();

    var from = fromStart ? 0 : (state.current >= c.count ? 0 : state.current);

    // 等弹窗布局完成再播；计时器拿不到有效时间基准时会瞬间跑完，故做一次校验重播
    var start = function (attempt) {
      if (!state.modalOpen) return;
      modalDemo.resize();
      var box = modalDemo.canvas.getBoundingClientRect();
      // 布局还没就绪时最多等 6 次；再拿不到尺寸也照常播放，绝不能让动画不启动
      if (attempt < 6 && (box.width < 40 || box.height < 40)) {
        setTimeout(function () { start(attempt + 1); }, 60);
        return;
      }
      modalDemo.stop();
      modalDemo.play(c, from);
      setTimeout(function () {
        if (state.modalOpen && c.count >= 3 && state.current >= c.count) {
          state.current = 0;
          modalDemo.resize();
          modalDemo.play(c, 0);
        }
      }, 450);
    };
    setTimeout(function () { start(0); }, 60);
  }

  /** 弹窗内字头信息（与主页面一致） */
  function syncModalInfo() {
    var c = curChar();
    if (!c || !state.book) return;
    $('modalTitle').textContent = state.book.meta.title;
    $('mBigChar').textContent = state.book.meta.chars[state.index];
    $('mPy').textContent = c.pinyin;
    $('mInfo').textContent = '第 ' + (state.index + 1) + ' / ' +
      state.book.chars.length + ' 字';
    $('mRad').textContent = c.radical || '—';
    $('mStruct').textContent = c.struct || '—';
    $('mStroke').textContent = c.count + ' 画';
    $('mPrevCharBtn').disabled = state.index <= 0;
    $('mNextCharBtn').disabled = state.index >= state.book.chars.length - 1;
  }

  function closeModal() {
    if (!state.modalOpen) return;
    state.modalOpen = false;
    modalDemo.stop();
    $('modal').hidden = true;
    unlockScroll();
    // 主页面继续显示当前进度，并按需重绘
    drawDemo();
    markSeq();
  }

  function drawModal() {
    var c = curChar();
    if (!c || !state.modalOpen) return;
    modalDemo.render(c, state.current, true);
    updateModalProgress(state.current);
  }

  function updateModalProgress(done) {
    var c = curChar();
    var total = c ? c.count : 0;
    $('modalStep').textContent = '第 ' + done + ' / ' + total + ' 笔';
    $('modalBar').style.width = (total ? (done / total * 100) : 0) + '%';
  }

  /* ---------------- 写字表 / 识字表共用全览 ---------------- */

  var gridView = { mode: 'write', request: 0, busy: false };

  function overviewSource() {
    return gridView.mode === 'read' ? read : state;
  }

  function overviewBooks() {
    return gridView.mode === 'read' ? read.catalog : state.books;
  }

  function overviewIndex() {
    return overviewBooks().findIndex(function (b) { return b.id === overviewSource().bookId; });
  }

  function openGridModal(mode) {
    gridView.mode = mode;
    var source = overviewSource();
    if (state.gridOpen || !source.book || $(mode === 'read' ? 'readExpandBtn' : 'expandBtn').disabled) return;
    state.gridOpen = true;
    gridView.busy = false;
    lockScroll();
    $(mode === 'read' ? 'readExpandBtn' : 'expandBtn').setAttribute('aria-expanded', 'true');
    $('gridModal').hidden = false;
    renderGridModal();
    keepSelectedInGrid($('gridAll'));
  }

  function closeGridModal() {
    if (!state.gridOpen) return;
    state.gridOpen = false;
    gridView.request++;
    $(gridView.mode === 'read' ? 'readExpandBtn' : 'expandBtn').setAttribute('aria-expanded', 'false');
    $('gridModal').hidden = true;
    unlockScroll();
  }

  function renderGridModal(status) {
    var source = overviewSource();
    var book = status ? null : source.book;
    var entry = overviewBooks()[overviewIndex()];
    var name = gridView.mode === 'read' ? '识字表' : '必会写字表';
    $('gridModalType').textContent = name + ' · 全册浏览';
    $('gridModalTitle').textContent = entry ? entry.title : name;
    $('gridAllCount').textContent = !book ? '' : gridView.mode === 'read'
      ? readBookTally(book, book.chars.length) : '共 ' + book.chars.length + ' 字';
    $('gridLegend').hidden = $('gridOverviewHelp').hidden = gridView.mode !== 'read';
    var grid = $('gridAll');
    if (status) {
      grid.innerHTML = '<p class="empty" role="status">' + status + '</p>';
    } else {
      grid.innerHTML = renderBookCells(book, gridView.mode, source.index);
    }
    grid.scrollTop = 0;
    var idx = overviewIndex();
    $('gridPrevTerm').disabled = gridView.busy || idx <= 0;
    $('gridNextTerm').disabled = gridView.busy || idx >= overviewBooks().length - 1;
  }

  function stepTerm(dir) {
    if (gridView.busy) return;
    var next = overviewBooks()[overviewIndex() + dir];
    if (!next) return;
    var control = $(dir < 0 ? 'gridPrevTerm' : 'gridNextTerm');
    var hadFocus = document.activeElement === control;
    var ticket = ++gridView.request;
    gridView.busy = true;
    var loading = gridView.mode === 'read' ? selectReadBookEntry(next) : selectBook(next.id);
    renderGridModal('加载中…');
    if (hadFocus) $('gridModalClose').focus({ preventScroll: true });
    function finish(status) {
      if (!state.gridOpen || ticket !== gridView.request) return;
      gridView.busy = false;
      renderGridModal(status);
      if (hadFocus && !control.disabled && document.activeElement === $('gridModalClose')) {
        control.focus({ preventScroll: true });
      }
    }
    loading.then(function (book) {
      finish(book ? '' : '该册数据加载失败，可切换到其他册重试。');
    }, function () { finish('该册数据加载失败，可切换到其他册重试。'); });
  }

  function chooseListChar(mode, i) {
    if (mode === 'read') selectReadChar(i);
    else selectChar(i);
    revealCard(mode);
  }

  /* ---------------- 事件 ---------------- */

  function bindEvents() {
    // 自动播放默认开启：让开关的视觉状态与 state 保持一致
    var autoBox = $('autoPlay');
    if (autoBox) autoBox.checked = state.autoPlay;

    // 年级
    $('gradeTabs').addEventListener('click', function (e) {
      var t = e.target.closest('.grade-tab');
      if (!t) return;
      var g = parseInt(t.dataset.g, 10);
      if (g === state.grade) return;
      var list = state.books.filter(function (b) { return b.grade === g; });
      if (!list.length) return;
      var prev = state.books.filter(function (b) { return b.id === state.bookId; })[0];
      var wantLower = prev && prev.term === '下册';
      var target = null;
      list.forEach(function (b) { if (!target && b.term === (wantLower ? '下册' : '上册')) target = b; });
      selectBook((target || list[0]).id);
    });

    // 册信息栏的「全部展开」按钮
    $('expandBtn').addEventListener('click', function () { openGridModal('write'); });
    $('readExpandBtn').addEventListener('click', function () { openGridModal('read'); });

    // 全览弹窗：上一册 / 下一册
    $('gridPrevTerm').addEventListener('click', function () { stepTerm(-1); });
    $('gridNextTerm').addEventListener('click', function () { stepTerm(1); });
    $('gridModalClose').addEventListener('click', closeGridModal);
    $('gridModal').addEventListener('click', function (e) {
      if (e.target === this) closeGridModal();
    });
    $('gridAll').addEventListener('click', function (e) {
      var t = e.target.closest('.cell');
      if (!t || gridView.busy) return;
      closeGridModal();
      chooseListChar(gridView.mode, parseInt(t.dataset.i, 10));
    });

    // 上下册
    $('termTabs').addEventListener('click', function (e) {
      var t = e.target.closest('.term-tab');
      if (!t || t.dataset.id === state.bookId) return;
      selectBook(t.dataset.id);
    });

    // 字表点击
    $('charGrid').addEventListener('click', function (e) {
      var t = e.target.closest('.cell');
      if (t) chooseListChar('write', parseInt(t.dataset.i, 10));
    });

    // 上/下一个字
    $('prevCharBtn').addEventListener('click', function () { selectChar(state.index - 1); });
    $('nextCharBtn').addEventListener('click', function () { selectChar(state.index + 1); });

    // 播放
    $('playBtn').addEventListener('click', function () {
      var c = curChar();
      if (!c) return;
      if (state.playing) {
        demo.stop();
        state.playing = false;
        $('playBtn').textContent = '播放笔顺';
        drawDemo();
        return;
      }
      setMode('demo');
      state.playing = true;
      $('playBtn').textContent = '暂停';
      demo.play(c, state.current >= c.count ? 0 : state.current);
    });

    // 自动播放开关：开启时切换新字自动播放；关闭时停止当前播放
    $('autoPlay').addEventListener('change', function () {
      state.autoPlay = this.checked;
      if (state.autoPlay) {
        playCurrent();
      } else {
        demo.stop();
        modalDemo.stop();
        state.playing = false;
        $('playBtn').textContent = '播放笔顺';
        $('mPlayBtn').textContent = '播放';
        drawDemo();
        updateProgress();
      }
    });

    $('replayBtn').addEventListener('click', function () {
      var c = curChar();
      if (!c) return;
      setMode('demo');
      state.current = 0;
      state.playing = true;
      $('playBtn').textContent = '暂停';
      updateProgress();
      demo.play(c, 0);
    });

    $('prevBtn').addEventListener('click', function () {
      var c = curChar();
      if (!c) return;
      demo.stop();
      state.playing = false;
      $('playBtn').textContent = '播放笔顺';
      setMode('demo');
      state.current = Math.max(0, state.current - 1);
      updateProgress();
      drawDemo();
    });

    $('nextBtn').addEventListener('click', function () {
      var c = curChar();
      if (!c) return;
      demo.stop();
      state.playing = false;
      $('playBtn').textContent = '播放笔顺';
      setMode('demo');
      state.current = Math.min(c.count, state.current + 1);
      updateProgress();
      drawDemo();
    });

    $('traceBtn').addEventListener('click', function () {
      if (state.mode === 'trace') {
        setMode('demo');
      } else {
        board.clear();
        setMode('trace');
      }
    });

    // 笔顺总览点击：跳到该笔
    $('seqScroll').addEventListener('click', function (e) {
      var t = e.target.closest('.seq-item');
      if (!t) return;
      var n = parseInt(t.dataset.s, 10) + 1;
      demo.stop();
      state.playing = false;
      $('playBtn').textContent = '播放笔顺';
      setMode('demo');
      state.current = n;
      updateProgress();
      drawDemo();
    });

    // 放大
    $('zoomBtn').addEventListener('click', openModal);
    $('modalClose').addEventListener('click', closeModal);
    $('modal').addEventListener('click', function (e) {
      if (e.target === $('modal')) closeModal();
    });

    $('mPlayBtn').addEventListener('click', function () {
      var c = curChar();
      if (!c) return;
      if (state.playing) {                 // 正在播放 -> 暂停
        modalDemo.stop();
        demo.stop();
        state.playing = false;
        $('mPlayBtn').textContent = '播放';
        $('playBtn').textContent = '播放笔顺';
        return;
      }
      playInModal(false);                  // 从当前笔继续
    });

    $('mPrevBtn').addEventListener('click', function () {
      var c = curChar();
      if (!c) return;
      modalDemo.stop();
      $('mPlayBtn').textContent = '播放';
      state.current = Math.max(0, state.current - 1);
      updateProgress();
      drawModal();
      markSeq();
    });

    $('mNextBtn').addEventListener('click', function () {
      var c = curChar();
      if (!c) return;
      modalDemo.stop();
      $('mPlayBtn').textContent = '播放';
      state.current = Math.min(c.count, state.current + 1);
      updateProgress();
      drawModal();
      markSeq();
    });

    // 弹窗内切换上/下一个字
    $('mPrevCharBtn').addEventListener('click', function () {
      selectChar(state.index - 1);
    });
    $('mNextCharBtn').addEventListener('click', function () {
      selectChar(state.index + 1);
    });

    // 弹窗内点笔顺分解跳笔
    $('mSeqGrid').addEventListener('click', function (e) {
      var t = e.target.closest('.seq-item');
      if (!t) return;
      modalDemo.stop();
      $('mPlayBtn').textContent = '播放';
      state.current = parseInt(t.dataset.s, 10) + 1;
      updateProgress();
      drawModal();
      markSeq();
    });

    $('mReplayBtn').addEventListener('click', function () {
      if (!curChar()) return;
      playInModal(true);
    });

    $('mTraceBtn').addEventListener('click', function () {
      if (!state.modalOpen) return;
      var c = curChar();
      if (!c) return;
      // 弹窗内直接显示完整字，提示可在此练习
      modalDemo.stop();
      modalDemo.render(c, c.count, false);
      $('modalStep').textContent = '完整字形 · ' + c.count + ' 画';
      $('modalBar').style.width = '100%';
    });

    if ($('traceUndo')) $('traceUndo').addEventListener('click', function () {
      if (board && state.mode === 'trace') { board.undo(); drawTrace(); }
    });
    if ($('traceClear')) $('traceClear').addEventListener('click', function () {
      if (board && state.mode === 'trace') { board.clear(); drawTrace(); }
    });

    // 搜索
    var input = $('search');
    var timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { doSearch(input.value.trim()); }, 200);
    });

    // 键盘
    document.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey ||
          (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
      if (e.key === 'Escape') { closeModal(); return; }
      if (state.gridOpen || zoomView.open || !$('viewRef').hidden || !$('viewMistakes').hidden || !$('viewErrors').hidden || !$('viewRecognition').hidden ||
          e.target.closest('#mainTabs')) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      var dir = e.key === 'ArrowLeft' ? -1 : 1;
      if (!$('viewRead').hidden) selectReadChar(read.index + dir);
      else if (!$('viewElem').hidden) selectElem(elem.index + dir);
      else if (state.book && state.index >= 0) selectChar(state.index + dir);
    });
  }

  /* ---------------- 搜索 ---------------- */

  function plainPinyin(py) {
    return (py || '')
      .replace(/[āáǎà]/g, 'a').replace(/[ēéěè]/g, 'e')
      .replace(/[īíǐì]/g, 'i').replace(/[ōóǒò]/g, 'o')
      .replace(/[ūúǔù]/g, 'u').replace(/[ǖǘǚǜ]/g, 'v')
      .replace(/[ńňǹ]/g, 'n').replace(/[ḿ]/g, 'm');
  }

  var RADICAL_ALIAS = {
    '三点水': '氵', '两点水': '冫', '提手旁': '扌', '木字旁': '木', '单人旁': '亻',
    '双人旁': '彳', '言字旁': '讠', '竖心旁': '忄', '宝盖头': '宀', '广字旁': '广',
    '走之底': '辶', '走之旁': '辶', '捺': '辶', '绞丝旁': '纟', '丝字旁': '纟',
    '草字头': '艹', '竹字头': '⺮', '反犬旁': '犭', '犬字旁': '犭', '月字旁': '月',
    '肉月旁': '月', '耳刀旁': '阝', '左耳旁': '阝', '右耳旁': '阝',
    '立刀旁': '刂', '刀字旁': '刂', '建之旁': '廴', '宿字头': '宀', '点字头': '亠',
    '单人': '亻', '双人': '彳', '宝盖': '宀', '草头': '艹', '竹头': '⺮',
    '提手': '扌', '木字': '木', '言字': '讠', '竖心': '忄', '走之': '辶',
    '绞丝': '纟', '反犬': '犭', '立刀': '刂', '耳刀': '阝', '点字': '亠',
    '三点': '氵', '两点': '冫'
  };

  function normalizeRadical(q) {
    if (!q) return q;
    if (RADICAL_ALIAS[q]) return RADICAL_ALIAS[q];
    var stripped = q.replace(/(旁|边|底|头)$/, '');
    if (stripped !== q) {
      if (RADICAL_ALIAS[stripped]) return RADICAL_ALIAS[stripped];
      var noZi = stripped.replace(/字$/, '');
      if (RADICAL_ALIAS[noZi]) return RADICAL_ALIAS[noZi];
      if (noZi.length === 1) return noZi;
    }
    return q;
  }

  function buildIndex() {
    if (state.allChars) return Promise.resolve(state.allChars);
    var jobs = state.books.map(function (b) {
      return loadBookText(b.id).then(function (book) {
        return book.chars.map(function (c, i) {
          return {
            ch: book.meta.chars[i],
            pinyin: c.pinyin,
            py: plainPinyin(c.pinyin),
            radical: c.radical,
            struct: c.struct,
            count: c.count,
            book: b.id,
            i: i,
            title: book.meta.title
          };
        });
      });
    });
    return Promise.all(jobs).then(function (lists) {
      state.allChars = [].concat.apply([], lists);
      return state.allChars;
    });
  }

  function doSearch(q) {
    var box = $('searchRes');
    if (!q) { box.innerHTML = ''; return; }

    buildIndex().then(function (list) {
      var lower = q.toLowerCase();
      var lowerPlain = plainPinyin(lower);
      var rad = normalizeRadical(q);
      var hits = list.filter(function (o) {
        if (o.ch === q) return true;
        if (o.pinyin && o.pinyin.toLowerCase().indexOf(lower) === 0) return true;
        if (o.py && o.py.indexOf(lowerPlain) === 0) return true;
        if (rad && o.radical === rad) return true;
        return false;
      });

      if (!hits.length) {
        box.innerHTML = '<div class="none">没有找到「' + q + '」</div>';
        return;
      }
      var html = hits.slice(0, 50).map(function (o) {
        return '<div class="r" data-book="' + o.book + '" data-i="' + o.i + '">' +
          o.ch + '<b>' + o.pinyin + '</b>' +
          '<span class="rs">' + o.radical + '部 ' + o.struct + '</span></div>';
      }).join('');
      if (hits.length > 50) html += '<div class="none">共 ' + hits.length + ' 个</div>';
      box.innerHTML = html;
    });
  }

  $('searchRes').addEventListener('click', function (e) {
    var r = e.target.closest('.r');
    if (!r || !r.dataset.book) return;
    var book = r.dataset.book, i = parseInt(r.dataset.i, 10);
    $('searchRes').innerHTML = '';
    $('search').value = '';
    if (book === state.bookId && !$('expandBtn').disabled) {
      chooseListChar('write', i);
    } else {
      selectBook(book).then(function (loaded) { if (loaded) chooseListChar('write', i); });
    }
  });

  /* ================================================================
   *  识字表视图
   * ================================================================ */

  var read = {
    catalog: [],        // 目录（id/title/grade/term/count）
    books: [],          // 已加载的册
    grade: 1,
    bookId: null,
    book: null,
    index: -1,          // 当前字下标
    current: 0,
    playing: false,
    autoPlay: true,
    demo: null
  };

  function readChar() {
    if (!read.book || read.index < 0) return null;
    return read.book.chars[read.index];
  }

  function initReadView() {
    read.demo = new StrokeAnimator($('readCanvas'), {
      strokeColor: '#1f2937',
      tipColor: '#e2703a',
      speed: 1 / 3,
      onFrame: function (done) {
        read.current = done;
        updateReadProgress();
        markReadSeq();
      },
      onEnd: function () {
        read.playing = false;
        read.current = readChar() ? readChar().strokes.length : 0;
        $('readPlay').textContent = '播放笔顺';
        updateReadProgress();
        drawRead();
        markReadSeq();
      }
    });

    var box = $('rAutoPlay');
    if (box) box.checked = read.autoPlay;

    loadShiziIndex().then(function (idx) {
      if (!idx || !idx.length) {
        $('readTitle').textContent = '识字表数据加载失败';
        $('readGrid').innerHTML = '<div class="empty">未能读取识字表数据</div>';
        return;
      }
      read.catalog = idx;        // 目录（只有 id/title/count）
      $('tabReadCount').textContent = countBookEntries(idx) + ' 条';
      read.books = [];           // 已加载的册
      var first = idx.filter(function (b) { return b.grade === 1; })[0] || idx[0];
      read.grade = first.grade;
      renderReadGradeTabs();
      selectReadBookEntry(first);
    });
  }

  /** 目录里该年级的册（含未加载的） */
  function readEntriesOf(grade) {
    return (read.catalog || []).filter(function (b) { return b.grade === grade; });
  }

  function renderReadGradeTabs() {
    var html = '';
    for (var g = 1; g <= 6; g++) {
      var list = readEntriesOf(g);
      if (!list.length) continue;
      var total = 0;
      list.forEach(function (b) { total += b.count || 0; });
      html += '<div class="grade-tab' + (g === read.grade ? ' on' : '') +
        '" data-g="' + g + '">' + g + '年级<span class="n">' + total + '</span></div>';
    }
    $('readGradeTabs').innerHTML = html;
  }

  function renderReadTermTabs() {
    var list = readEntriesOf(read.grade);
    var html = '';
    list.forEach(function (b) {
      html += '<div class="term-tab' + (b.id === read.bookId ? ' on' : '') +
        '" data-id="' + b.id + '">' + b.title +
        '<span class="n">' + (b.count || 0) + '字</span></div>';
    });
    $('readTermTabs').innerHTML = html;

    $('readNote').hidden = true;
    $('readNote').textContent = '';
  }

  /** 按目录项加载并显示某一册 */
  function selectReadBookEntry(entry) {
    if (!entry) return;
    read.bookId = entry.id;
    $('readExpandBtn').disabled = true;
    syncErrorBook('read');
    read.grade = entry.grade;
    $('readTitle').textContent = entry.title + '识字表';
    $('readCount').textContent = readBookTally(entry, entry.count || 0);
    if (!read.book || read.book.id !== entry.id) {
      $('readGrid').innerHTML = '<div class="empty">加载中…</div>';
    }
    renderReadGradeTabs();
    renderReadTermTabs();

    return loadShiziBook(entry).then(function (b) {
      if (read.bookId !== entry.id) return null;   // 用户已切走
      if (!b) {
        $('readGrid').innerHTML = '<div class="empty">该册数据加载失败</div>';
        return null;
      }
      applyReadBook(b);
      return b;
    });
  }

  function readBookTally(book, count) {
    if (typeof book.newCount !== 'number') return count + ' 条';
    return book.newCount + ' 生字' + (book.polyCount ? ' · ' + book.polyCount + ' 多音' : '');
  }

  function applyReadBook(book) {
    // 字段名对齐
    (book.chars || []).forEach(function (c) {
      if (c.nm && !c.strokes) c.strokes = c.nm;
      if (c.strokes && !c.nm) c.nm = c.strokes;
      if (c.ol && !c.paths) { c.paths = c.ol; c.medians = c.med; }
    });
    read.book = book;
    read.grade = book.grade || read.grade;
    $('readTitle').textContent = book.title + '识字表';
    $('readCount').textContent = readBookTally(book, (book.chars || []).length);
    renderReadGradeTabs();
    renderReadTermTabs();
    renderReadGrid();
    $('readGrid').scrollTop = 0;
    $('readExpandBtn').disabled = !(book.chars && book.chars.length);
    if (book.chars && book.chars.length) selectReadChar(0);
  }

  /** 兼容旧调用 */
  function selectReadBook(id) {
    var e = (read.catalog || []).filter(function (b) { return b.id === id; })[0];
    return e ? selectReadBookEntry(e) : Promise.resolve(null);
  }

  function readPronunciations(c) {
    if (!c || !c.poly) return [];
    var catalog = window.__HANZI_POLYPHONES__ || {};
    var current = (c.py || '').trim().toLowerCase();
    var values = ((catalog.readings || {})[c.ch] || []).slice();
    // Keep this textbook's pronunciation first, including neutral tones.
    if (current) values = [current].concat(values.filter(function (py) { return py !== current; }));
    return values;
  }

  function showReadPronunciations(c) {
    var poly = !!c.poly;
    $('rBigChar').classList.toggle('poly', poly);
    $('rPy').classList.toggle('poly', poly);
    var box = $('rReadings');
    box.hidden = !poly;
    box.textContent = '';
    if (!poly) return;
    var label = document.createElement('span');
    label.className = 'reading-label'; label.textContent = '读音';
    box.appendChild(label);
    var data = window.__HANZI_POLYPHONES__ || {};
    var notes = (data.notes || {})[c.ch] || {};
    readPronunciations(c).forEach(function (py, i) {
      var chip = document.createElement('span');
      chip.className = 'reading-chip' + (i === 0 ? ' current' : '');
      chip.textContent = py;
      if (notes[py]) { chip.title = notes[py]; chip.setAttribute('aria-label', py + '，' + notes[py]); }
      if (i === 0 || notes[py]) {
        var small = document.createElement('small');
        small.textContent = i === 0 ? '本册' : notes[py];
        chip.appendChild(small);
      }
      box.appendChild(chip);
    });
  }

  function renderReadGrid() {
    $('readGrid').innerHTML = renderBookCells(read.book, 'read', read.index);
  }

  function selectReadChar(i) {
    var b = read.book;
    if (!b || i < 0 || i >= b.chars.length) return;
    read.index = i;
    syncErrorBook('read');
    read.current = 0;
    read.playing = false;
    read.demo.stop();
    $('readPlay').textContent = '播放笔顺';

    var c = b.chars[i];
    $('rBigChar').textContent = c.ch;
    $('rPy').textContent = c.py || '';
    $('rInfo').textContent = b.title + ' · 第 ' + (i + 1) + ' / ' + b.chars.length + ' 字';
    $('rStroke').textContent = (c.strokes ? c.strokes.length : 0) + ' 画';
    $('rPolyTag').hidden = !c.poly;
    showReadPronunciations(c);

    var cells = $('readGrid').querySelectorAll('.cell');
    for (var k = 0; k < cells.length; k++) cells[k].classList.toggle('on', k === i);
    keepSelectedInGrid($('readGrid'));

    updateReadProgress();
    drawRead();
    renderReadSeq();
    markReadSeq();

    var token = read.selectionToken = (read.selectionToken || 0) + 1;
    var ready = toStrokeData(c).strokes.length > 0;
    setReadControls(!ready);
    $('readTip').textContent = ready ? '' : '正在加载笔顺…';
    $('readTip').hidden = ready;
    ensureReadStrokes(c).then(function () {
      if (readChar() !== c || read.selectionToken !== token) return;
      setReadControls(false);
      $('readTip').textContent = '';
      $('readTip').hidden = true;
      drawRead(); renderReadSeq(); markReadSeq();
      if (read.autoPlay && !$('viewRead').hidden) playRead();
    }).catch(function () {
      if (readChar() !== c || read.selectionToken !== token) return;
      setReadControls(true);
      $('readTip').textContent = '笔顺加载失败，请重新点选此字重试。';
      $('readTip').hidden = false;
    });
  }

  function drawRead() {
    var c = readChar();
    if (!c) return;
    read.demo.resize();
    var d = toStrokeData(c);
    if (!d.strokes.length) {
      var g = read.demo._geom();
      TianZiGe.drawGrid(read.demo.ctx, g.ox, g.oy, g.size, g.size, read.demo.gridOpt || {});
      return;
    }
    read.demo.render(d, read.current, true);
  }

  /* 写字表里的字可直接借用它的笔顺轮廓，识字表只为独有字内置轮廓 */
  var pathIndex = {};      // ch -> {medians, outlines}

  /** Reading and writing lists use different textbook locations. */
  function writingBookFor(ch) {
    var catalog = window.__HANZI_WRITING_BOOKS__ || [];
    for (var i = 0; i < catalog.length; i++) {
      if (catalog[i].indexOf(ch) >= 0) return 'b' + i;
    }
    return null;
  }

  function decodeOutline(list) {
    return (list || []).map(function (s) {
      return (typeof s === 'string') ? HanziCodec.decodePath(s) : s;
    });
  }

  /** Fetch only the textbook actually containing this character. */
  var indexedBooks = {};
  function indexBook(bookId) {
    if (indexedBooks[bookId]) return indexedBooks[bookId];
    indexedBooks[bookId] = loadBookText(bookId).then(function (book) {
      var chars = Array.from(book.meta.chars);
      book.chars.forEach(function (c, i) {
        var ch = chars[i];
        if (ch && !pathIndex[ch]) pathIndex[ch] = { medians: c.medians, outlines: c.strokes };
      });
    }).catch(function (error) {
      delete indexedBooks[bookId];
      throw error;
    });
    return indexedBooks[bookId];
  }

  function toStrokeData(c) {
    // Some original reading entries contain truncated custom encoding or raw
    // SVG strings. Prefer the complete, locally restored paths for those chars.
    var restored = (window.__HANZI_READING_STROKES__ || {})[c.ch];
    var paths = restored ? restored.paths : c.paths;
    var medians = restored ? restored.medians : c.medians;
    var cached = pathIndex[c.ch];
    if (!paths && cached) { paths = cached.outlines; medians = cached.medians; }
    return {
      strokes: decodeOutline(paths),
      medians: medians || [],
      count: (c.strokes || c.nm || []).length
    };
  }

  // A character removed from a writing book can still appear in a reading book.
  var textbookStrokeChars = "棋年参旗影猜组算怀幸选圈喊轮蚂蚁晨铃炮偷浮露迈淘牵表熊舌扔澡棉姑娘熟啦摆脑袋腿鼓滴庄稼灾脚挺雾稻溪铜桐杉猛恨假富镜喂鼻靠颗梯省著抢央整葡萄效卧沿际将盯赛托艰扁伍敬敲碗刘派烈蜜蜂盖茫甚堆柴旺哎栋赞傍俩架呜推拂醉趁脱狐狸籽迹蒙瓣觅磨随娇演峡赏损蘑菇溜腻躺般郊骑枪模型修嘻坊淹蜘蛛辨稠舞罩编栽愣愉玻璃跨滋腾帝帽按败橙绒墙荒臂振掠吟阔途局联恐诱纪聚饶载欣赠扮激旋俗欧洲帘锅倦痕录益犹妇凭煤搏卵县匠智慧择掏墨剩婴跪庙贼旱余豌预亿质跃暮逊斧劈浊惨锁怖奈捶顽掐亏砸骂帅溃豪催租索焉卒砚乾坤恰歇抑淌纯栅魏";
  var textbookStrokeLoad = null;
  function ensureReadStrokes(c) {
    if (textbookStrokeChars.includes(c.ch) && !(window.__HANZI_READING_STROKES__ || {})[c.ch]) {
      if (!textbookStrokeLoad) textbookStrokeLoad = loadScript('assets/data/textbook-strokes-20261208.js').catch(function (error) {
        textbookStrokeLoad = null;
        throw error;
      });
      return textbookStrokeLoad.then(function () { return ensureSourceReadStrokes(c); });
    }
    return ensureSourceReadStrokes(c);
  }

  function ensureSourceReadStrokes(c) {
    if (toStrokeData(c).strokes.length) return Promise.resolve();
    var bookId = writingBookFor(c.ch);
    if (!bookId) return Promise.reject(new Error('未找到该字的笔顺数据'));
    return indexBook(bookId).then(function () {
      if (!toStrokeData(c).strokes.length) throw new Error('笔顺数据暂未就绪');
    });
  }

  function setReadControls(loading) {
    ['readPlay', 'readReplay', 'readPrev', 'readNext', 'readZoomBtn'].forEach(function (id) {
      $(id).disabled = loading;
    });
    $('readCanvas').setAttribute('aria-busy', loading ? 'true' : 'false');
  }

  function playRead() {
    var c = readChar();
    if (!c || !toStrokeData(c).strokes.length) return;
    read.current = 0;
    read.playing = true;
    $('readPlay').textContent = '暂停';
    updateReadProgress();
    read.demo.play(toStrokeData(c), 0);
  }

  function updateReadProgress() {
    var c = readChar();
    var total = c ? (c.strokes ? c.strokes.length : 0) : 0;
    $('readStep').textContent = '第 ' + read.current + ' / ' + total + ' 笔';
    $('readBar').style.width = (total ? (read.current / total * 100) : 0) + '%';
  }

  function renderReadSeq() {
    var c = readChar();
    var box = $('readSeq');
    if (!c || !box) return;
    var names = c.strokes || [];
    var html = '';
    for (var i = 0; i < names.length; i++) {
      html += '<div class="seq-item" data-s="' + i + '">' +
        '<canvas id="readCv' + i + '"></canvas>' +
        '<div class="no">' + (names[i] ? '<b class="nm">' + names[i] + '</b>' : '') + '第' + (i + 1) + '笔</div></div>';
    }
    box.innerHTML = html;

    var dpr = window.devicePixelRatio || 1, size = 56;
    // 关键：共用写字表数据时 c.paths 不存在，必须走 toStrokeData 的取路径逻辑
    var strokeData = toStrokeData(c);
    var paths = strokeData.strokes;
    for (var j = 0; j < names.length; j++) {
      var cv = $('readCv' + j);
      if (!cv) continue;
      cv.width = size * dpr; cv.height = size * dpr;
      var ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      TianZiGe.drawGrid(ctx, 0, 0, size, size, { lineWidth: 1, showDiagonal: false });
      TianZiGe.drawStrokes(ctx, paths.slice(0, j + 1), 0, 0, size, {
        color: '#1f2937', pad: size * 0.06
      });
    }
  }

  function markReadSeq() {
    var box = $('readSeq');
    if (!box) return;
    var items = box.querySelectorAll('.seq-item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('on', i === read.current - 1);
    }
  }

  function bindReadEvents() {
    $('readGradeTabs').addEventListener('click', function (e) {
      var t = e.target.closest('.grade-tab');
      if (!t) return;
      var g = parseInt(t.dataset.g, 10);
      if (g === read.grade) return;
      var list = readEntriesOf(g);
      if (!list.length) return;
      var wantLower = read.book && read.book.term === '下册';
      var target = null;
      list.forEach(function (b) {
        if (!target && b.term === (wantLower ? '下册' : '上册')) target = b;
      });
      selectReadBookEntry(target || list[0]);
    });

    $('readTermTabs').addEventListener('click', function (e) {
      var t = e.target.closest('.term-tab');
      if (!t || t.dataset.id === read.bookId) return;
      selectReadBook(t.dataset.id);
    });

    $('readGrid').addEventListener('click', function (e) {
      var t = e.target.closest('.cell');
      if (t) chooseListChar('read', parseInt(t.dataset.i, 10));
    });

    $('readPrevChar').addEventListener('click', function () { selectReadChar(read.index - 1); });
    $('readNextChar').addEventListener('click', function () { selectReadChar(read.index + 1); });

    $('readPlay').addEventListener('click', function () {
      if (!readChar()) return;
      if (read.playing) {
        read.demo.stop();
        read.playing = false;
        $('readPlay').textContent = '播放笔顺';
        drawRead();
        return;
      }
      read.demo.play(toStrokeData(readChar()), read.current >= (readChar().strokes || []).length ? 0 : read.current);
      read.playing = true;
      $('readPlay').textContent = '暂停';
    });

    $('readReplay').addEventListener('click', function () { playRead(); });

    $('readPrev').addEventListener('click', function () {
      var c = readChar(); if (!c) return;
      read.demo.stop(); read.playing = false;
      $('readPlay').textContent = '播放笔顺';
      read.current = Math.max(0, read.current - 1);
      updateReadProgress(); drawRead(); markReadSeq();
    });

    $('readNext').addEventListener('click', function () {
      var c = readChar(); if (!c) return;
      read.demo.stop(); read.playing = false;
      $('readPlay').textContent = '播放笔顺';
      read.current = Math.min((c.strokes || []).length, read.current + 1);
      updateReadProgress(); drawRead(); markReadSeq();
    });

    $('readSeq').addEventListener('click', function (e) {
      var t = e.target.closest('.seq-item');
      if (!t) return;
      read.demo.stop(); read.playing = false;
      $('readPlay').textContent = '播放笔顺';
      read.current = parseInt(t.dataset.s, 10) + 1;
      updateReadProgress(); drawRead(); markReadSeq();
    });

    $('rAutoPlay').addEventListener('change', function () {
      read.autoPlay = this.checked;
      if (read.autoPlay) playRead();
      else { read.demo.stop(); read.playing = false; $('readPlay').textContent = '播放笔顺'; drawRead(); }
    });

    window.addEventListener('resize', function () {
      if (!$('viewRead').hidden) { read.demo.resize(); drawRead(); }
    });
  }

  /* ================================================================
   *  名称表视图（笔画名称表 / 常用偏旁名称表）
   * ================================================================ */

  var refState = { tab: 'stroke', strokes: null, radicals: null };

  /**
   * 笔画示意：楷体真实笔画轮廓。
   * 数据 m = [scale, tx, ty]，已按正方形视框等比缩放并居中，笔形不变形。
   */
  /**
   * 字形/笔画示意。
   *  data.vb = [x,y,w,h]  -> 用 viewBox 裁切（偏旁部件，保持原字形不变形）
   *  data.m  = [s, tx, ty] -> 等比缩放并居中（笔画）
   */
  /**
   * 字形/笔画示意。
   *  data.vb = [x,y,w,h] -> 裁出该区域并铺满格子（偏旁部件）
   *  data.m  = [s, tx, ty] -> 等比缩放居中（笔画）
   */
  function glyphHtml(glyph, data) {
    if (data && data.d && data.vb) {
      var v = data.vb;
      return '<div class="glyph-cell">' +
        '<svg viewBox="' + v.join(' ') + '" width="52" height="52" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' +
        '<path d="' + data.d + '" fill="#1a1a1a" fill-rule="nonzero"/></svg></div>';
    }
    if (data && data.d && data.m) {
      var m = data.m;
      return '<div class="glyph-cell">' +
        '<svg viewBox="0 0 100 100" width="52" height="52" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' +
        '<g transform="translate(' + m[1] + ',' + m[2] + ') scale(' + m[0] + ')">' +
        '<path d="' + data.d + '" fill="#1a1a1a" fill-rule="nonzero"/></g></svg></div>';
    }
    if (!glyph) return '<div class="glyph-cell"></div>';
    return '<div class="glyph-cell">' + glyph + '</div>';
  }

  function refRow(glyph, name, examples, svg, headLabel) {
    if (headLabel) {
      return '<div class="ref-row head"><div>' + headLabel[0] + '</div><div>' +
        headLabel[1] + '</div><div>' + headLabel[2] + '</div></div>';
    }
    var ex = '';
    for (var i = 0; i < examples.length; i++) {
      ex += '<span data-ch="' + examples[i] + '">' + examples[i] + '</span>';
    }
    return '<div class="ref-row">' +
      glyphHtml(glyph, svg) +
      '<div class="name-cell">' + name + '</div>' +
      '<div class="ex">' + ex + '</div>' +
      '</div>';
  }

  function renderRefTables() {
    var st = $('strokeTable'), rd = $('radicalTable');

    if (refState.strokes) {
      var h = refRow('', '', [], null, ['笔画', '名称', '例字']);
      refState.strokes.forEach(function (row) {
        h += refRow(row[0], row[1], splitChars(row[2]), row[3]);
      });
      st.innerHTML = h;
      $('strokeTableCount').textContent = refState.strokes.length + ' 种';
    }

    if (refState.radicals) {
      var h2 = refRow('', '', [], null, ['偏旁', '名称', '例字']);
      refState.radicals.forEach(function (row) {
        h2 += refRow(row[0], row[1], splitChars(row[2]), row[3]);
      });
      rd.innerHTML = h2;
      $('radicalTableCount').textContent = refState.radicals.length + ' 种';
    }
  }

  function splitChars(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) out.push(s.charAt(i));
    return out;
  }

  /** 点例字 -> 跳到该字的笔顺（优先必会写字表，其次识字表） */
  function openCharFromRef(ch) {
    if (!ch) return;
    var inWrite = null;
    if (state.books && state.allChars) {
      inWrite = state.allChars.filter(function (o) { return o.ch === ch; })[0];
    }
    if (inWrite) {
      switchView('write');
      if (inWrite.book === state.bookId && !$('expandBtn').disabled) chooseListChar('write', inWrite.i);
      else selectBook(inWrite.book).then(function (book) { if (book) chooseListChar('write', inWrite.i); });
      return;
    }
    var hit = null;
    if (read.books) {
      for (var i = 0; i < read.books.length; i++) {
        var idx = read.books[i].chars.findIndex(function (c) { return c.ch === ch; });
        if (idx >= 0) { hit = { book: read.books[i].id, i: idx }; break; }
      }
    }
    if (hit) {
      switchView('read');
      selectReadBook(hit.book).then(function (book) { if (book) chooseListChar('read', hit.i); });
      return;
    }
    searchChar(ch);
  }

  function searchChar(ch) {
    switchView('write');
    var s = $('search');
    s.value = ch;
    s.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function bindRefEvents() {
    $('refTabs').addEventListener('click', function (e) {
      var t = e.target.closest('.main-tab');
      if (!t) return;
      refState.tab = t.dataset.ref;
      var btns = $('refTabs').querySelectorAll('.main-tab');
      for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('on', btns[i] === t);
      $('strokePanel').hidden = refState.tab !== 'stroke';
      $('radicalPanel').hidden = refState.tab !== 'radical';
    });

    ['strokeTable', 'radicalTable', 'refResult'].forEach(function (id) {
      $(id).addEventListener('click', function (e) {
        var t = e.target.closest('[data-ch]');
        if (!t) return;
        openCharFromRef(t.dataset.ch);
      });
    });

    var input = $('refSearch');
    var timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { doRefSearch(input.value.trim()); }, 180);
    });
  }

  function doRefSearch(q) {
    var box = $('refResult');
    if (!q) { box.innerHTML = ''; return; }
    var hits = [];
    if (refState.strokes) {
      refState.strokes.forEach(function (r) {
        if (r[1].indexOf(q) >= 0 || r[0] === q) hits.push({ kind: '笔画', g: r[0], n: r[1], ex: r[2] });
      });
    }
    if (refState.radicals) {
      refState.radicals.forEach(function (r) {
        if (r[1].indexOf(q) >= 0 || r[0] === q) hits.push({ kind: '偏旁', g: r[0], n: r[1], ex: r[2] });
      });
    }
    if (!hits.length) {
      box.innerHTML = '<div class="none">没有找到「' + q + '」相关的笔画或偏旁</div>';
      return;
    }
    box.innerHTML = hits.map(function (h) {
      var ex = splitChars(h.ex).map(function (c) {
        return '<span data-ch="' + c + '">' + c + '</span>';
      }).join('');
      return '<div class="hit"><div class="g">' + h.g + '</div>' +
        '<div class="n">' + h.n + '<small>' + h.kind + '</small></div>' +
        '<div class="ex">' + ex + '</div></div>';
    }).join('');
  }

  function initRefView() {
    loadRefTables().then(function (r) {
      if (!r) {
        $('strokeTable').innerHTML = '<div class="empty">笔画名称表加载失败</div>';
        $('radicalTable').innerHTML = '<div class="empty">偏旁名称表加载失败</div>';
        return;
      }
      refState.strokes = r.strokes;
      refState.radicals = r.radicals;
      renderRefTables();
    });
  }

  /** 名称表按需加载（切到该页签时才取） */
  function ensureRefTables() {
    if (refState.strokes && refState.radicals) return Promise.resolve();
    if (refState.loading) return refState.loading;
    refState.strokes = refState.strokes || null;
    refState.loading = loadRefTables().then(function (r) {
      refState.loading = null;
      if (!r) return;
      refState.strokes = r.strokes;
      refState.radicals = r.radicals;
      renderRefTables();
    });
    return refState.loading;
  }

  /* ---------------- 主视图切换 ---------------- */

  var lastBookView = 'write';

  function revealMainTab(tab) {
    var nav = $('mainTabs');
    var bounds = nav.getBoundingClientRect();
    var item = tab.getBoundingClientRect();
    if (item.left < bounds.left + 2) nav.scrollLeft += item.left - bounds.left - 2;
    else if (item.right > bounds.right - 2) nav.scrollLeft += item.right - bounds.right + 2;
  }

  function switchView(name) {
    practiceRequest += 1;
    if (name === 'write' || name === 'read') lastBookView = name;
    if (name !== 'write') { demo.stop(); state.playing = false; $('playBtn').textContent = '播放笔顺'; }
    if (name !== 'read' && read.demo) { read.demo.stop(); read.playing = false; $('readPlay').textContent = '播放笔顺'; }
    if (name !== 'elem' && elem.demo) { elem.demo.stop(); elem.playing = false; $('ePlay').textContent = '播放笔顺'; }
    ['write', 'read', 'ref', 'elem', 'mistakes', 'errors', 'recognition'].forEach(function (v) {
      var el = $('view' + v.charAt(0).toUpperCase() + v.slice(1));
      if (el) el.hidden = (v !== name);
    });
    var btns = $('mainTabs').querySelectorAll('.main-tab');
    for (var i = 0; i < btns.length; i++) {
      var current = btns[i].dataset.view === name;
      btns[i].classList.toggle('on', current);
      if (current) {
        btns[i].setAttribute('aria-current', 'page');
        revealMainTab(btns[i]);
      } else btns[i].removeAttribute('aria-current');
    }
    $('verTag').hidden = name === 'recognition' || name === 'errors' || name === 'mistakes' || name === 'ref' || name === 'elem';
    $('appTitle').textContent = name === 'recognition' ? '识字榜' : name === 'errors' ? '消灭错字' : name === 'mistakes' ? '易错字分类' : name === 'read' ? '小学必认识字'
      : name === 'ref' ? '字表速查'
      : name === 'elem' ? '化学元素周期表' : '小学必会写字';

    if (name === 'write') {
      demo.resize(); drawDemo(); drawSeq();
    } else if (name === 'read') {
      if (read.charTick === undefined && $('readGrid').children.length === 0) {
        // 视图首次打开时若数据未就绪，补一次
        var first = read.catalog.filter(function (b) { return b.grade === read.grade; })[0];
        if (first) selectReadBookEntry(first);
      }
      if (read.demo) { read.demo.resize(); drawRead(); renderReadSeq(); markReadSeq(); }
    } else if (name === 'recognition') {
      recognition.refreshLegacy();
    } else if (name === 'ref') {
      ensureRefTables();
    } else if (name === 'elem') {
      if (elem.demo) { elem.demo.resize(); drawElem(); renderElemSeq(); markElemSeq(); }
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function bindMainTabs() {
    var nav = $('mainTabs');
    nav.addEventListener('click', function (e) {
      var t = e.target.closest('.main-tab');
      if (!t) return;
      switchView(t.dataset.view);
    });
    nav.addEventListener('focusin', function (e) {
      if (e.target.matches('.main-tab')) revealMainTab(e.target);
    });
    nav.addEventListener('keydown', function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey || !e.target.matches('.main-tab')) return;
      var target;
      if (e.key === 'ArrowLeft') target = e.target.previousElementSibling;
      else if (e.key === 'ArrowRight') target = e.target.nextElementSibling;
      else if (e.key === 'Home') target = nav.firstElementChild;
      else if (e.key === 'End') target = nav.lastElementChild;
      else return;
      if (target) target.focus({ preventScroll: true });
      e.preventDefault();
    });

    // 支持 ?view=read / ?view=ref 直达（便于分享与二维码）
    var m = /[?&]view=(write|read|ref|elem|mistakes|errors|recognition)(?:&|$)/.exec(location.search || '');
    if (m) {
      setTimeout(function () { switchView(m[1]); }, 60);
    }
  }

  function bindMistakes() {
    $('backFromMistakes').addEventListener('click', function () {
      switchView(lastBookView);
      $('mainTabs').querySelector('.on').focus({ preventScroll: true });
    });
    if (window.HanziMistakes) window.HanziMistakes(function (hit) {
      var isWrite = hit.kind === 'write';
      var source = isWrite ? state : read;
      var button = $(isWrite ? 'expandBtn' : 'readExpandBtn');
      var current = source.bookId === hit.book && source.book && !button.disabled;
      var load = current ? Promise.resolve(source.book) :
        (isWrite ? selectBook(hit.book) : selectReadBook(hit.book));
      return load.then(function (book) {
        if (!book || $('viewMistakes').hidden) return false;
        var ch = isWrite ? book.meta.chars[hit.i] : book.chars[hit.i] && book.chars[hit.i].ch;
        if (ch !== hit.ch) return false;
        switchView(hit.kind);
        chooseListChar(hit.kind, hit.i);
        var glyph = $(isWrite ? 'bigChar' : 'rBigChar');
        glyph.tabIndex = -1;
        glyph.focus({ preventScroll: true });
        return true;
      });
    });
  }

  /* ================================================================
   *  元素周期表视图
   * ================================================================ */

  var elem = { list: null, index: 0, current: 0, playing: false, autoPlay: true, demo: null, byPeriod: false };

  function loadElements() {
    var inline = typeof window !== 'undefined' && window.__HANZI_ELEMENTS__;
    if (inline) return Promise.resolve(inline.val !== undefined ? inline.val : inline);
    return loadData('elements', 'assets/data/elements.json');
  }

  function curElem() {
    if (!elem.list || !elem.list.length) return null;
    return elem.list[elem.index] || null;
  }

  function initElemView() {
    elem.demo = new StrokeAnimator($('elemCanvas'), {
      strokeColor: '#1f2937',
      tipColor: '#e2703a',
      speed: 1 / 3,
      onFrame: function (done) {
        elem.current = done;
        updateElemProgress();
        markElemSeq();
      },
      onEnd: function () {
        elem.playing = false;
        var e = curElem();
        elem.current = e && e.strokes ? e.strokes.length : 0;
        $('ePlay').textContent = '播放笔顺';
        updateElemProgress();
        drawElem();
        markElemSeq();
      }
    });
    var box = $('eAutoPlay');
    if (box) box.checked = elem.autoPlay;

    loadElements().then(function (list) {
      if (!list || !list.length) {
        $('elemGrid').innerHTML = '<div class="empty">元素数据加载失败</div>';
        return;
      }
      var glyphs = window.__HANZI_ELEMENT_GLYPHS__ || {};
      list.forEach(function (entry) {
        if (entry.noGlyph && glyphs[entry.ch]) {
          entry.glyphPath = glyphs[entry.ch];
          entry.noGlyph = false;
          delete entry.fallback;
        }
      });
      elem.list = list;
      $('tabElemCount').textContent = list.length + ' 种';
      renderElemGrid();
      selectElem(0);
    });
  }

  function renderElemGrid() {
    var html = '';
    for (var i = 0; i < elem.list.length; i++) {
      var e = elem.list[i];
      // 新造字（104 号起）系统字体里有字形，格子照常显示汉字与拼音
      html += '<div class="elem-cell' + (i === elem.index ? ' on' : '') +
        (e.noGlyph ? ' nostroke' : '') + '" data-i="' + i + '">' +
        '<div class="no"><span>' + e.no + '</span><span class="sym">' + e.symbol + '</span></div>' +
        '<div class="ch">' + (e.fallback || e.ch) + '</div>' +
        '<div class="py">' + (e.py || '') + '</div></div>';
    }
    $('elemGrid').innerHTML = html;
    $('elemCount').textContent = elem.list.length + ' 种';
  }

  function elemStrokeData(e) {
    if (!e) return null;
    var paths = e.paths || e.strokes;
    if (!paths || !paths.length) return null;
    return { strokes: paths, medians: e.medians || [], count: paths.length };
  }

  function selectElem(i) {
    if (!elem.list || i < 0 || i >= elem.list.length) return;
    elem.index = i;
    elem.current = 0;
    elem.playing = false;
    elem.demo.stop();
    $('ePlay').textContent = '播放笔顺';

    var e = curElem();
    $('eBigChar').textContent = e.noGlyph ? '—' : e.ch;
    $('eBigChar').style.removeProperty('font-family');
    $('ePy').textContent = e.noGlyph ? '' : (e.py || '');
    $('eInfo').textContent = '第 ' + e.no + ' 号元素 · ' + e.symbol +
      (e.noGlyph ? ' · 该元素汉字暂无可用字形' : '');
    $('eNo').textContent = e.no;
    $('eSym').textContent = e.symbol;
    var esd = elemStrokeData(e);
    $('eStroke').textContent = esd ? (esd.count + ' 画') : '暂无';
    ['ePlay', 'eReplay', 'ePrevStroke', 'eNextStroke', 'elemZoomBtn'].forEach(function (id) {
      $(id).disabled = !esd;
    });

    var cells = $('elemGrid').querySelectorAll('.elem-cell');
    for (var k = 0; k < cells.length; k++) cells[k].classList.toggle('on', k === i);

    var gw = $('elemCanvas').closest('.grid-box');
    if (gw) gw.style.display = e.noGlyph ? 'none' : '';
    var zb = $('elemZoomBtn');
    if (zb) zb.style.display = e.noGlyph ? 'none' : '';

    updateElemProgress();
    drawElem();
    renderElemSeq();
    markElemSeq();
    if (esd && elem.autoPlay) playElem();
  }

  function drawElem() {
    var e = curElem();
    if (!e) return;
    elem.demo.resize();
    var d = elemStrokeData(e);
    if (d) { elem.demo.render(d, elem.current, true); return; }
    // 无笔顺数据：直接画字形轮廓
    var ctx = elem.demo.ctx;
    var g = elem.demo._geom();
    var size = g.size, ox = g.ox, oy = g.oy;
    TianZiGe.drawGrid(ctx, ox, oy, size, size, elem.demo.gridOpt || {});
    if (e.glyphPath) {
      TianZiGe.drawStrokes(ctx, [e.glyphPath], ox, oy, size, {
        color: '#243042', pad: size * 0.06
      });
    }
  }

  function renderElemSeq() {
    var e = curElem();
    var box = $('elemSeq');
    if (!e || !box) return;
    var esd = elemStrokeData(e);
    if (!esd) {
      // 新造字没有分笔数据：显示整字一格 + 说明，避免整块空白
      if (e.glyphPath) {
        box.innerHTML = '<div class="seq-item" data-s="0">' +
          '<canvas id="elemCvGlyph"></canvas>' +
          '<div class="no"><b class="nm">整字</b>暂无分笔</div></div>' +
          '<div class="empty" style="padding:10px 0;width:100%">该元素汉字为近年新造字，暂无笔顺分解</div>';
        var cv0 = $('elemCvGlyph');
        if (cv0) {
          var dpr0 = window.devicePixelRatio || 1, sz0 = 56;
          cv0.width = sz0 * dpr0; cv0.height = sz0 * dpr0;
          var c0 = cv0.getContext('2d');
          c0.setTransform(dpr0, 0, 0, dpr0, 0, 0);
          TianZiGe.drawGrid(c0, 0, 0, sz0, sz0, { lineWidth: 1, showDiagonal: false });
          TianZiGe.drawStrokes(c0, [e.glyphPath], 0, 0, sz0, { color: '#1f2937', pad: sz0 * 0.06 });
        }
      } else {
        box.innerHTML = '<div class="empty" style="padding:14px 0">该元素汉字为近年新造字，暂缺笔顺数据</div>';
      }
      return;
    }
    var paths = esd.strokes;
    var html = '';
    for (var i = 0; i < paths.length; i++) {
      html += '<div class="seq-item" data-s="' + i + '">' +
        '<canvas id="elemCv' + i + '"></canvas>' +
        '<div class="no">第' + (i + 1) + '笔</div></div>';
    }
    box.innerHTML = html;
    var dpr = window.devicePixelRatio || 1, size = 56;
    for (var j = 0; j < paths.length; j++) {
      var cv = $('elemCv' + j);
      if (!cv) continue;
      cv.width = size * dpr; cv.height = size * dpr;
      var ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      TianZiGe.drawGrid(ctx, 0, 0, size, size, { lineWidth: 1, showDiagonal: false });
      TianZiGe.drawStrokes(ctx, paths.slice(0, j + 1), 0, 0, size, { color: '#1f2937', pad: size * 0.06 });
    }
  }

  function markElemSeq() {
    var box = $('elemSeq');
    if (!box) return;
    var items = box.querySelectorAll('.seq-item');
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('on', i === elem.current - 1);
  }

  function updateElemProgress() {
    var e = curElem();
    var esd = e ? elemStrokeData(e) : null;
    var total = esd ? esd.count : 0;
    $('eStep').textContent = '第 ' + elem.current + ' / ' + total + ' 笔';
    $('eBar').style.width = (total ? (elem.current / total * 100) : 0) + '%';
    markElemSeq();
  }

  function playElem() {
    var e = curElem();
    var d = elemStrokeData(e);
    if (!d) return;
    elem.current = 0;
    elem.playing = true;
    $('ePlay').textContent = '暂停';
    updateElemProgress();
    elem.demo.play(d, 0);
  }

  function bindElemEvents() {
    $('elemGrid').addEventListener('click', function (ev) {
      var t = ev.target.closest('.elem-cell');
      if (!t) return;
      selectElem(parseInt(t.dataset.i, 10));
    });
    $('ePrev').addEventListener('click', function () { selectElem(elem.index - 1); });
    $('eNext').addEventListener('click', function () { selectElem(elem.index + 1); });
    $('ePlay').addEventListener('click', function () {
      var d = elemStrokeData(curElem());
      if (!d) return;
      if (elem.playing) {
        elem.demo.stop(); elem.playing = false;
        $('ePlay').textContent = '播放笔顺'; drawElem(); return;
      }
      elem.demo.play(d, elem.current >= d.count ? 0 : elem.current);
      elem.playing = true;
      $('ePlay').textContent = '暂停';
    });
    $('eReplay').addEventListener('click', playElem);
    $('ePrevStroke').addEventListener('click', function () {
      var d = elemStrokeData(curElem()); if (!d) return;
      elem.demo.stop(); elem.playing = false; $('ePlay').textContent = '播放笔顺';
      elem.current = Math.max(0, elem.current - 1);
      updateElemProgress(); drawElem(); markElemSeq();
    });
    $('eNextStroke').addEventListener('click', function () {
      var d2 = elemStrokeData(curElem()); if (!d2) return;
      elem.demo.stop(); elem.playing = false; $('ePlay').textContent = '播放笔顺';
      elem.current = Math.min(d2.count, elem.current + 1);
      updateElemProgress(); drawElem(); markElemSeq();
    });
    $('elemSeq').addEventListener('click', function (ev) {
      var t = ev.target.closest('.seq-item');
      if (!t) return;
      elem.demo.stop(); elem.playing = false; $('ePlay').textContent = '播放笔顺';
      elem.current = parseInt(t.dataset.s, 10) + 1;
      updateElemProgress(); drawElem(); markElemSeq();
    });
    $('eAutoPlay').addEventListener('change', function () {
      elem.autoPlay = this.checked;
      if (elem.autoPlay) playElem();
      else { elem.demo.stop(); elem.playing = false; $('ePlay').textContent = '播放笔顺'; drawElem(); }
    });
    $('eBack').addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    $('elemToggle').addEventListener('click', function () {
      elem.byPeriod = !elem.byPeriod;
      $('elemGrid').classList.toggle('by-period', elem.byPeriod);
      this.textContent = elem.byPeriod ? '按列表显示' : '按周期显示';
    });
  }

  /* ================================================================
   *  全库查询（写字表 + 识字表 + 元素周期表）
   * ================================================================ */

  var gIndex = null;         // [{ch, py, plain, kind, ref...}]
  var gIndexPromise = null;

  function plainPinyin2(py) {
    return (py || '')
      .replace(/[āáǎà]/g, 'a').replace(/[ēéěè]/g, 'e')
      .replace(/[īíǐì]/g, 'i').replace(/[ōóǒò]/g, 'o')
      .replace(/[ūúǔù]/g, 'u').replace(/[ǖǘǚǜü]/g, 'v')
      .replace(/[ńňǹ]/g, 'n').replace(/[ḿ]/g, 'm')
      .toLowerCase();
  }

  /** 懒加载地建立全库索引（只建一次） */
  function buildGlobalIndex() {
    if (gIndex) return Promise.resolve(gIndex);
    if (gIndexPromise) return gIndexPromise;

    var jobs = [];

    // 1) 写字表：12 册
    (state.books || []).forEach(function (b) {
      jobs.push(loadBookText(b.id).then(function (book) {
        return book.chars.map(function (c, i) {
          return {
            ch: book.meta.chars[i], py: c.pinyin, plain: plainPinyin2(c.pinyin),
            kind: 'write', book: b.id, i: i, title: book.meta.title,
            extra: (c.radical || '') + '部 · ' + (c.count || 0) + '画'
          };
        });
      }).catch(function () { return []; }));
    });

    // 2) 识字表：目录中的每一册
    var cat = read.catalog || [];
    cat.forEach(function (entry) {
      jobs.push(loadShiziBook(entry).then(function (book) {
        if (!book || !book.chars) return [];
        return book.chars.map(function (c, i) {
          return {
            ch: c.ch, py: c.py, plain: plainPinyin2(c.py),
            kind: 'read', book: entry.id, i: i, title: entry.title,
            extra: (c.strokes ? c.strokes.length : 0) + '画'
          };
        });
      }).catch(function () { return []; }));
    });

    // 3) 元素周期表
    jobs.push(loadElements().then(function (list) {
      if (!list) return [];
      return list.map(function (e, i) {
        return {
          ch: e.ch, py: e.py, plain: plainPinyin2(e.py),
          kind: 'elem', i: i, title: '元素周期表',
          symbol: e.symbol, no: e.no,
          extra: e.no + '号 · ' + e.symbol
        };
      });
    }).catch(function () { return []; }));

    gIndexPromise = Promise.all(jobs).then(function (lists) {
      gIndex = [].concat.apply([], lists).filter(function (o) { return o && o.ch; });
      return gIndex;
    });
    return gIndexPromise;
  }

  function doGlobalSearch(q) {
    var box = $('gSearchRes');
    if (!q) { box.innerHTML = ''; return; }
    buildGlobalIndex().then(function (list) {
      var low = q.trim().toLowerCase();
      var plain = plainPinyin2(low);
      var hits = list.filter(function (o) {
        if (o.ch === q) return true;
        if (o.symbol && o.symbol.toLowerCase() === low) return true;
        if (o.py && o.py.toLowerCase().indexOf(low) === 0) return true;
        if (o.plain && o.plain.indexOf(plain) === 0) return true;
        if (String(o.no) === low) return true;
        return false;
      });
      // 同一个字在多处出现时合并显示，优先显示写字表
      var order = { write: 0, read: 1, elem: 2 };
      hits.sort(function (a, b) {
        // Exact symbols such as Fe take precedence over broad pinyin prefixes.
        var exactA = a.ch === q || (a.symbol && a.symbol.toLowerCase() === low) ? 0 : 1;
        var exactB = b.ch === q || (b.symbol && b.symbol.toLowerCase() === low) ? 0 : 1;
        return exactA - exactB || order[a.kind] - order[b.kind];
      });
      if (!hits.length) {
        box.innerHTML = '<div class="gr-more">没有找到「' + q + '」</div>';
        return;
      }
      var shown = hits.slice(0, 40);
      var label = { write: '写字', read: '识字', elem: '元素' };
      box.innerHTML = shown.map(function (o, i) {
        var meta = o.kind === 'elem' ? (o.no + '号 ' + o.symbol) : (o.title || '');
        return '<div class="gr-chip" data-k="' + i + '">' +
          '<span class="c">' + o.ch + '</span>' +
          '<span class="p">' + (o.py || '') + '</span>' +
          '<span class="t ' + o.kind + '">' + label[o.kind] + '</span>' +
          '</div>';
      }).join('') + (hits.length > 40 ?
        '<div class="gr-more">共 ' + hits.length + ' 条，仅显示前 40 条</div>' : '');

      var btns = box.querySelectorAll('.gr-chip');
      for (var k = 0; k < btns.length; k++) {
        (function (idx) {
          btns[k].addEventListener('click', function () { openGlobalHit(shown[idx]); });
        })(k);
      }
    });
  }

  /** 点击搜索结果 -> 跳到对应视图并选中 */
  function openGlobalHit(o) {
    $('gSearchRes').innerHTML = '';
    $('gSearch').value = '';
    if (o.kind === 'write') {
      switchView('write');
      if (o.book === state.bookId && !$('expandBtn').disabled) chooseListChar('write', o.i);
      else selectBook(o.book).then(function (book) { if (book) chooseListChar('write', o.i); });
    } else if (o.kind === 'read') {
      switchView('read');
      selectReadBook(o.book).then(function (book) { if (book) chooseListChar('read', o.i); });
    } else if (o.kind === 'elem') {
      switchView('elem');
      selectElem(o.i);
    }
  }

  function bindGlobalSearch() {
    var input = $('gSearch');
    var timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      var v = input.value.trim();
      timer = setTimeout(function () { doGlobalSearch(v); }, 180);
    });
    // 预建索引：空闲时后台做，不阻塞首屏
    setTimeout(function () { buildGlobalIndex(); }, 2500);
  }

  /* ================================================================
   *  通用放大弹窗（识字表 / 元素周期表共用）
   * ================================================================ */

  var zoomView = {
    anim: null, src: null, cur: 0, playing: false, open: false
  };

  function zoomData() {
    if (zoomView.src === 'read') {
      var c = readChar();
      return c ? toStrokeData(c) : null;
    }
    if (zoomView.src === 'elem') {
      return elemStrokeData(curElem());
    }
    return null;
  }

  function zoomCaption() {
    if (zoomView.src === 'read') {
      var c = readChar();
      return c ? (c.ch + (c.poly ? ' · ' + readPronunciations(c).join(' / ') : '') + ' · ' + read.book.title) : '田字格';
    }
    if (zoomView.src === 'elem') {
      var e = curElem();
      return e ? (e.ch + ' · ' + e.no + ' 号元素 ' + e.symbol) : '田字格';
    }
    return '田字格';
  }

  function openZoom(src) {
    zoomView.src = src;
    var d = zoomData();
    if (!d || !d.count) return;
    zoomView.open = true;
    lockScroll();
    $('zoomModal').hidden = false;
    $('zoomTitle').textContent = zoomCaption();
    $('zoomTitle').classList.toggle('poly', src === 'read' && !!(readChar() && readChar().poly));

    if (!zoomView.anim) {
      zoomView.anim = new StrokeAnimator($('zoomCanvas'), {
        strokeColor: '#1f2937',
        tipColor: '#e2703a',
        speed: 1 / 3,
        onFrame: function (done) {
          zoomView.cur = done;
          $('zoomStep').textContent = '第 ' + done + ' / ' + d.count + ' 笔';
          $('zoomBar').style.width = (done / d.count * 100) + '%';
        },
        onEnd: function () {
          zoomView.playing = false;
          $('zoomPlay').textContent = '播放笔顺';
        }
      });
    }
    buildZoomSeq(d);
    $('zoomStep').textContent = '第 0 / ' + d.count + ' 笔';
    $('zoomBar').style.width = '0%';
    zoomView.cur = 0;
    setTimeout(function () {
      if (!zoomView.open) return;
      zoomView.anim.resize();
      zoomView.anim.render(d, 0, true);
      setTimeout(function () {
        if (!zoomView.open) return;
        zoomView.anim.resize();
        zoomView.anim.render(d, 0, true);
      }, 60);
    }, 40);
  }

  function buildZoomSeq(d) {
    var box = $('zoomSeq');
    var html = '';
    var names = [];
    if (zoomView.src === 'read') {
      var c = readChar();
      names = (c && c.strokes) || [];
    }
    for (var i = 0; i < d.count; i++) {
      html += '<div class="seq-item" data-s="' + i + '">' +
        '<canvas id="zCv' + i + '"></canvas>' +
        '<div class="no">' + (names[i] ? '<b class="nm">' + names[i] + '</b>' : '') +
        '第' + (i + 1) + '笔</div></div>';
    }
    box.innerHTML = html;
    var dpr = window.devicePixelRatio || 1, size = 52;
    for (var j = 0; j < d.count; j++) {
      var cv = $('zCv' + j);
      if (!cv) continue;
      cv.width = size * dpr; cv.height = size * dpr;
      var ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      TianZiGe.drawGrid(ctx, 0, 0, size, size, { lineWidth: 1, showDiagonal: false });
      TianZiGe.drawStrokes(ctx, d.strokes.slice(0, j + 1), 0, 0, size,
        { color: '#1f2937', pad: size * 0.06 });
    }
  }

  function closeZoom() {
    if (!zoomView.open) return;
    zoomView.open = false;
    if (zoomView.anim) zoomView.anim.stop();
    $('zoomModal').hidden = true;
    unlockScroll();
  }

  function bindZoomModal() {
    $('readZoomBtn').addEventListener('click', function () { openZoom('read'); });
    $('elemZoomBtn').addEventListener('click', function () { openZoom('elem'); });
    $('zoomClose').addEventListener('click', closeZoom);
    $('zoomModal').addEventListener('click', function (e) {
      if (e.target === $('zoomModal')) closeZoom();
    });
    $('zoomPlay').addEventListener('click', function () {
      var d = zoomData();
      if (!d) return;
      if (zoomView.playing) {
        zoomView.anim.stop();
        zoomView.playing = false;
        $('zoomPlay').textContent = '播放笔顺';
        zoomView.anim.render(d, zoomView.cur, true);
        return;
      }
      zoomView.anim.play(d, zoomView.cur >= d.count ? 0 : zoomView.cur);
      zoomView.playing = true;
      $('zoomPlay').textContent = '暂停';
    });
    $('zoomReplay').addEventListener('click', function () {
      var d = zoomData();
      if (!d) return;
      zoomView.cur = 0;
      zoomView.anim.play(d, 0);
      zoomView.playing = true;
      $('zoomPlay').textContent = '暂停';
    });
    $('zoomPrev').addEventListener('click', function () {
      var d = zoomData();
      if (!d) return;
      zoomView.anim.stop(); zoomView.playing = false;
      $('zoomPlay').textContent = '播放笔顺';
      zoomView.cur = Math.max(0, zoomView.cur - 1);
      $('zoomStep').textContent = '第 ' + zoomView.cur + ' / ' + d.count + ' 笔';
      $('zoomBar').style.width = (zoomView.cur / d.count * 100) + '%';
      zoomView.anim.render(d, zoomView.cur, true);
    });
    $('zoomNext').addEventListener('click', function () {
      var d = zoomData();
      if (!d) return;
      zoomView.anim.stop(); zoomView.playing = false;
      $('zoomPlay').textContent = '播放笔顺';
      zoomView.cur = Math.min(d.count, zoomView.cur + 1);
      $('zoomStep').textContent = '第 ' + zoomView.cur + ' / ' + d.count + ' 笔';
      $('zoomBar').style.width = (zoomView.cur / d.count * 100) + '%';
      zoomView.anim.render(d, zoomView.cur, true);
    });
    $('zoomSeq').addEventListener('click', function (e) {
      var t = e.target.closest('.seq-item');
      if (!t) return;
      var d = zoomData();
      if (!d) return;
      zoomView.anim.stop(); zoomView.playing = false;
      $('zoomPlay').textContent = '播放笔顺';
      zoomView.cur = parseInt(t.dataset.s, 10) + 1;
      $('zoomStep').textContent = '第 ' + zoomView.cur + ' / ' + d.count + ' 笔';
      $('zoomBar').style.width = (zoomView.cur / d.count * 100) + '%';
      zoomView.anim.render(d, zoomView.cur, true);
    });
    window.addEventListener('resize', function () {
      if (!zoomView.open) return;
      var d = zoomData();
      if (!d) return;
      zoomView.anim.resize();
      zoomView.anim.render(d, zoomView.cur, true);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
