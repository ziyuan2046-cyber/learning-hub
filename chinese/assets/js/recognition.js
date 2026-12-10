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

  function key(entry) {
    return JSON.stringify([entry.grade, entry.char, entry.pinyin.toLowerCase()]);
  }

  function load() {
    var stored = localStorage.getItem(storageKey);
    var entries = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(entries)) throw new Error('Invalid recognition list');
    return entries.filter(function (entry) {
      return entry && typeof entry.char === 'string' && /^\p{Unified_Ideograph}$/u.test(entry.char) &&
        Number.isInteger(entry.grade) && entry.grade >= 1 && entry.grade <= 6 && typeof entry.pinyin === 'string';
    });
  }

  window.HanziRecognition = function (resolveEntry) {
    var entries = [];
    var pending = null;
    var skipClick = null;
    var list = byId('recognitionEntries');
    var trigger = byId('recognitionGrade');
    var getGrade = window.HanziGradeFilter(trigger, render);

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

    function render() {
      var grade = Number(getGrade());
      var visible = grade ? entries.filter(function (entry) { return entry.grade === grade; }) : entries;
      var sorted = visible.slice().sort(function (a, b) { return a.grade - b.grade; });
      var previous = 0;
      var tiles = [];
      sorted.forEach(function (entry) {
        if (!grade && entry.grade !== previous) {
          var heading = element('li', 'error-grade-heading');
          heading.append(element('h2', '', entry.grade + '年级'));
          tiles.push(heading);
          previous = entry.grade;
        }
        var item = element('li', 'recognition-item');
        var tile = element('button', 'recognition-tile');
        tile.type = 'button';
        tile.dataset.key = key(entry);
        tile.setAttribute('aria-label', entry.char + ' ' + entry.pinyin + '，长按或按 Shift+Enter 移除');
        tile.setAttribute('aria-keyshortcuts', 'Shift+Enter');
        tile.append(element('span', 'recognition-pinyin', entry.pinyin), element('span', 'recognition-glyph', entry.char));
        item.append(tile);
        tiles.push(item);
      });
      list.replaceChildren(...tiles);
      byId('tabRecognitionCount').textContent = entries.length + ' 条';
      byId('recognitionTotal').textContent = entries.length;
      byId('recognitionVisible').textContent = visible.length;
      byId('recognitionGradeCount').textContent = new Set(entries.map(function (entry) { return entry.grade; })).size;
      var empty = byId('recognitionEmpty');
      empty.hidden = visible.length > 0;
      empty.textContent = '暂无记录。';
    }

    function updateView() {
      try { entries = load(); }
      catch (error) { announce('暂时无法读取本机识字榜。'); }
      render();
    }

    function apply(tile) {
      var remove = tile.classList.contains('recognition-tile');
      var entry = remove ? entries.find(function (row) { return key(row) === tile.dataset.key; }) : resolveEntry(tile);
      if (!entry) return;
      var focused = remove && document.activeElement === tile;
      var index = focused ? Array.from(list.querySelectorAll('.recognition-tile')).indexOf(tile) : -1;
      try {
        var current = load();
        var id = key(entry);
        if (remove) current = current.filter(function (row) { return key(row) !== id; });
        else if (current.some(function (row) { return key(row) === id; })) {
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
    window.addEventListener('storage', function (event) {
      if (event.key === storageKey || event.key === null) updateView();
    });
    updateView();
  };
})();
