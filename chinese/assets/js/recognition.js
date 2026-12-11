(function () {
  'use strict';

  var storageKey = 'hanzi-recognition-v1';
  var pressTime = 550;
  var selector = '#charGrid button.cell, #readGrid button.cell, #gridAll button.cell, #recognitionEntries button.recognition-tile';
  var byId = function (id) { return document.getElementById(id); };

  function element(tag, className, text) {
    var node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function key(entry, term) {
    return JSON.stringify([entry.grade, term || entry.term || '', entry.char, entry.pinyin.trim().toLowerCase()]);
  }

  function load() {
    var stored = localStorage.getItem(storageKey);
    var entries = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(entries)) throw new Error('Invalid recognition list');
    return entries.filter(function (entry) {
      if (!(entry && typeof entry.char === 'string' && /^\p{Unified_Ideograph}$/u.test(entry.char) &&
        Number.isInteger(entry.grade) && entry.grade >= 1 && entry.grade <= 6 && typeof entry.pinyin === 'string')) return false;
      if (!entry.term && !entry.source && !entry.book) return true;
      if (!['上册', '下册'].includes(entry.term) || !['write', 'read'].includes(entry.source)) return false;
      var number = (entry.grade - 1) * 2 + (entry.term === '下册' ? 1 : 0);
      return entry.book === (entry.source === 'write' ? 'b' : 'shizi') + number;
    });
  }

  window.HanziRecognition = function (resolveEntry, resolveLegacy, openPractice) {
    var entries = [];
    var pending = null;
    var skipClick = null;
    var legacy = new Map();
    var pendingLegacy = new Map();
    var detailRequest = 0;
    var panel = byId('viewRecognition');
    var list = byId('recognitionEntries');
    var trigger = byId('recognitionGrade');
    var getVolume = window.HanziGradeFilter(trigger, render);

    function announce(message) {
      byId('recognitionStatus').textContent = message;
      // Keep the confirmation visible in the full-book view, where the main page is inert.
      var overview = byId('gridModal');
      var feedback = overview.hidden ? byId('recognitionFeedback') : byId('recognitionOverviewFeedback');
      feedback.textContent = message;
      clearTimeout(feedback.hideTimer);
      feedback.hidden = false;
      feedback.hideTimer = setTimeout(function () { feedback.hidden = true; }, 1700);
    }

    function lookupLegacy(entry) {
      var id = key(entry);
      if (legacy.has(id)) return Promise.resolve(legacy.get(id));
      if (!pendingLegacy.has(id)) {
        pendingLegacy.set(id, resolveLegacy(entry).then(function (matches) {
          legacy.set(id, matches);
          return matches;
        }).finally(function () { pendingLegacy.delete(id); }));
      }
      return pendingLegacy.get(id);
    }

    function volume(entry) {
      if (entry.term) return entry.term;
      var matches = legacy.get(key(entry));
      if (!matches) return '待核对册次';
      var terms = new Set(matches.map(function (match) { return match.term; }));
      return terms.size === 1 ? matches[0].term : '册次待定';
    }

    function refreshLegacy() {
      detailRequest += 1;
      var unresolved = entries.filter(function (entry) { return !entry.term && !legacy.has(key(entry)); });
      if (!unresolved.length) return;
      Promise.allSettled(unresolved.map(lookupLegacy)).then(function () {
        if (!panel.hidden) render();
      });
    }

    function buildTile(entry) {
      var item = element('li', 'recognition-item');
      var tile = element('button', 'recognition-tile');
      tile.type = 'button';
      tile.dataset.key = key(entry);
      tile.setAttribute('aria-label', entry.char + ' ' + entry.pinyin + '，查看详情，长按或按 Shift+Enter 移除');
      tile.setAttribute('aria-keyshortcuts', 'Shift+Enter');
      tile.append(element('span', 'recognition-pinyin', entry.pinyin), element('span', 'recognition-glyph', entry.char));
      item.append(tile);
      return item;
    }

    function render() {
      var selected = getVolume();
      var visible = selected ? entries.filter(function (entry) { return entry.grade + '-' + volume(entry) === selected; }) : entries;
      var active = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      var grades = Array.from(new Set(visible.map(function (entry) { return entry.grade; }))).sort(function (a, b) { return a - b; });
      var tiles = [];
      grades.forEach(function (gradeNumber) {
        var rows = visible.filter(function (entry) { return entry.grade === gradeNumber; });
        ['上册', '下册', '册次待定', '待核对册次'].forEach(function (term) {
          var group = rows.filter(function (entry) { return volume(entry) === term; });
          if (!group.length) return;
          if (!selected) {
            var heading = element('li', 'error-grade-heading');
            var name = window.HanziStudyGradeName(gradeNumber);
            heading.append(element('h2', '', name + (term.endsWith('册') ? '' : ' · ') + term));
            tiles.push(heading);
          }
          group.forEach(function (entry) { tiles.push(buildTile(entry)); });
        });
      });
      list.replaceChildren(...tiles);
      if (active) {
        var focus = Array.from(list.querySelectorAll('.recognition-tile')).find(function (tile) { return tile.dataset.key === active; });
        if (focus) focus.focus({ preventScroll: true });
      }
      byId('tabRecognitionCount').textContent = entries.length + ' 条';
      byId('recognitionTotal').textContent = entries.length;
      byId('recognitionVisible').textContent = visible.length;
      byId('recognitionGradeCount').textContent = new Set(entries.map(function (entry) { return entry.grade; })).size;
      byId('recognitionEmpty').hidden = visible.length > 0;
    }

    function updateView() {
      try { entries = load(); }
      catch (error) { announce('暂时无法读取本机识字榜。'); }
      render();
      if (!panel.hidden) refreshLegacy();
    }

    async function apply(tile) {
      var remove = tile.classList.contains('recognition-tile');
      var entry = remove ? entries.find(function (row) { return key(row) === tile.dataset.key; }) : resolveEntry(tile);
      if (!entry) return;
      if (remove) detailRequest += 1;
      var focused = remove && document.activeElement === tile;
      var index = focused ? Array.from(list.querySelectorAll('.recognition-tile')).indexOf(tile) : -1;
      try {
        var current = load();
        var id = key(entry);
        if (!remove) {
          // Resolve a matching old record before adding, even if the list has not been opened.
          var previous = current.find(function (row) { return !row.term && key(row, entry.term) === id; });
          if (previous && !legacy.has(key(previous))) {
            await lookupLegacy(previous).catch(function () {});
            current = load();
          }
        }
        if (remove) current = current.filter(function (row) { return key(row) !== id; });
        else if (current.some(function (row) { return key(row, volume(row)) === id; })) {
          announce('「' + entry.char + '」已在识字榜。');
          return;
        } else current.unshift(entry);
        localStorage.setItem(storageKey, JSON.stringify(current));
        entries = current;
      } catch (error) {
        announce('暂时无法保存识字榜，请检查浏览器存储设置。');
        return;
      }
      render();
      if (focused) {
        var remaining = list.querySelectorAll('.recognition-tile');
        (remaining[Math.min(index, remaining.length - 1)] || trigger).focus({ preventScroll: true });
      }
      announce('「' + entry.char + '」' + (remove ? '已从识字榜移除。' : '已加入识字榜。'));
    }

    function cancel() {
      if (!pending) return;
      clearTimeout(pending.timer);
      pending.tile.classList.remove('recognition-holding');
      pending = null;
    }

    document.addEventListener('pointerdown', function (event) {
      cancel();
      skipClick = null;
      if (!event.isPrimary || event.button !== 0) return;
      var tile = event.target.closest(selector);
      if (!tile || tile.disabled) return;
      var press = { pointer: event.pointerId, tile: tile, x: event.clientX, y: event.clientY, ready: false };
      press.timer = setTimeout(function () {
        if (pending !== press || !tile.isConnected || !tile.getClientRects().length) return;
        press.ready = true;
        tile.classList.add('recognition-holding');
      }, pressTime);
      pending = press;
    }, { passive: true });

    document.addEventListener('pointermove', function (event) {
      if (pending && event.pointerId === pending.pointer && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 10) cancel();
    }, { passive: true });
    document.addEventListener('pointerup', function (event) {
      if (!pending || event.pointerId !== pending.pointer) return;
      var press = pending;
      cancel();
      if (!press.ready || !press.tile.isConnected || !press.tile.getClientRects().length) return;
      skipClick = { x: event.clientX, y: event.clientY, until: performance.now() + 600 };
      apply(press.tile);
    }, { passive: true });
    document.addEventListener('pointercancel', cancel, { passive: true });
    document.addEventListener('scroll', cancel, { capture: true, passive: true });
    window.addEventListener('blur', cancel);

    document.addEventListener('click', function (event) {
      if (!skipClick || event.detail === 0 || performance.now() > skipClick.until ||
          Math.hypot(event.clientX - skipClick.x, event.clientY - skipClick.y) > 22) return;
      skipClick = null;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    document.addEventListener('contextmenu', function (event) {
      if (event.target.closest(selector) && (pending || event.pointerType === 'touch')) event.preventDefault();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' || !event.shiftKey || event.repeat) return;
      var tile = event.target.closest(selector);
      if (!tile || tile.disabled) return;
      event.preventDefault();
      apply(tile);
    });
    list.addEventListener('click', async function (event) {
      var tile = event.target.closest('.recognition-tile');
      if (!tile) return;
      var entry = entries.find(function (row) { return key(row) === tile.dataset.key; });
      if (!entry) return;
      var request = ++detailRequest;
      try {
        var target = entry.book ? entry : (await lookupLegacy(entry))[0];
        if (request !== detailRequest || panel.hidden) return;
        if (!target || !await openPractice(target)) {
          if (request === detailRequest && !panel.hidden) announce('当前教材中找不到「' + entry.char + '」的详情。');
        }
      } catch (error) {
        if (request === detailRequest && !panel.hidden) announce('字词详情暂时无法打开，请重试。');
      }
    });
    window.addEventListener('storage', function (event) {
      if (event.key === storageKey || event.key === null) updateView();
    });
    updateView();
    return { refreshLegacy: refreshLegacy };
  };
})();
