(function () {
  'use strict';

  var storageKey = 'hanzi-error-book-v1';
  var types = [['stroke', '笔顺'], ['write', '写错'], ['read', '读错']];
  var labels = Object.fromEntries(types);
  var byId = function (id) { return document.getElementById(id); };

  function recordKey(entry) {
    return JSON.stringify([entry.source, entry.book, entry.char, entry.pinyin]);
  }

  function load() {
    var raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    var records = JSON.parse(raw);
    if (!Array.isArray(records)) throw new Error('Invalid error book');
    return records.filter(function (entry) {
      if (!entry || typeof entry.char !== 'string' || !/^\p{Unified_Ideograph}$/u.test(entry.char) ||
          typeof entry.pinyin !== 'string' || !Number.isInteger(entry.grade) || entry.grade < 1 || entry.grade > 6 ||
          !['write', 'read'].includes(entry.source) || !['上册', '下册'].includes(entry.term) ||
          !Array.isArray(entry.types) || !entry.types.length) return false;
      var number = (entry.grade - 1) * 2 + (entry.term === '下册' ? 1 : 0);
      var prefix = entry.source === 'write' ? 'b' : 'shizi';
      return entry.book === prefix + number && entry.types.every(function (type) { return Object.prototype.hasOwnProperty.call(labels, type); });
    });
  }

  function element(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    if (tag === 'button') el.type = 'button';
    return el;
  }

  window.HanziErrorBook = function (getCurrent, openPractice) {
    var records = [];
    var groups = { write: byId('writeErrorMarks'), read: byId('readErrorMarks') };
    var panel = byId('viewErrors');
    var list = byId('errorEntries');
    var grade = byId('errorGrade');
    var notice = byId('errorNotice');
    var selectedType = 'all';

    function readRecords() {
      try { records = load(); }
      catch (error) { notice.textContent = '暂时无法读取本机错字记录。'; }
    }

    function announce(source, message) {
      byId(source + 'ErrorStatus').textContent = message;
      notice.textContent = message;
    }

    function sync(source) {
      var current = getCurrent(source);
      var entry = current && records.find(function (row) { return recordKey(row) === recordKey(current); });
      groups[source].querySelectorAll('button').forEach(function (button) {
        var marked = !!entry && entry.types.includes(button.dataset.mark);
        button.disabled = !current;
        button.setAttribute('aria-pressed', String(marked));
      });
    }

    function buildRow(entry) {
      var item = element('li', 'error-entry');
      var glyph = element('button', 'error-glyph', entry.char);
      glyph.dataset.action = 'open';
      glyph.setAttribute('aria-label', '练习' + entry.char + (entry.pinyin ? ' ' + entry.pinyin : ''));
      var body = element('div', 'error-entry-info');
      var source = entry.source === 'write' ? '必会写字表' : '识字表';
      var where = element('div', 'error-entry-source', entry.grade + '年级' + entry.term + ' · ' + source);
      var heading = element('div', 'error-entry-heading');
      if (entry.pinyin) heading.append(element('span', 'error-pinyin', entry.pinyin));
      var writing = entry.source === 'write' || (window.__HANZI_WRITING_BOOKS__ || []).some(function (book) {
        return book.includes(entry.char);
      });
      heading.append(element('span', 'error-badge' + (writing ? ' required' : ''), writing ? '必会写字' : '识字表字'));
      body.append(heading, where);
      var tags = element('div', 'error-record-tags');
      types.forEach(function (type) {
        if (!entry.types.includes(type[0])) return;
        var clear = element('button', 'btn error-clear', type[1] + ' ×');
        clear.dataset.action = 'remove';
        clear.dataset.mark = type[0];
        clear.setAttribute('aria-label', '移除' + entry.char + '的' + type[1] + '标记');
        tags.append(clear);
      });
      item.dataset.key = recordKey(entry);
      item.append(glyph, body, tags);
      return item;
    }

    function render() {
      byId('tabErrorCount').textContent = records.length + ' 条';
      var scope = grade.value ? records.filter(function (entry) { return entry.grade === Number(grade.value); }) : records;
      var counts = { all: scope.length, stroke: 0, write: 0, read: 0 };
      scope.forEach(function (entry) { entry.types.forEach(function (type) { counts[type] += 1; }); });
      byId('errorStats').querySelectorAll('button').forEach(function (button) {
        var type = button.dataset.type;
        button.setAttribute('aria-pressed', String(selectedType === type));
        button.querySelector('strong').textContent = counts[type];
      });
      var filtered = selectedType === 'all' ? scope : scope.filter(function (entry) { return entry.types.includes(selectedType); });
      var rendered = [];
      var lastGrade = 0;
      filtered.slice().sort(function (a, b) { return a.grade - b.grade; }).forEach(function (entry) {
        if (!grade.value && entry.grade !== lastGrade) {
          var divider = element('li', 'error-grade-heading');
          divider.append(element('h2', '', entry.grade + '年级'));
          rendered.push(divider);
          lastGrade = entry.grade;
        }
        rendered.push(buildRow(entry));
      });
      list.replaceChildren(...rendered);
      byId('errorEmpty').hidden = filtered.length > 0;
      byId('errorEmpty').textContent = records.length ? '当前筛选没有错字记录。' : '在笔顺练习中标记错字后，可在这里复习。';
    }

    function toggle(entry, type, removeOnly) {
      var removing;
      try {
        var rows = load();
        var key = recordKey(entry);
        var target = rows.find(function (row) { return recordKey(row) === key; });
        removing = !!target && target.types.includes(type);
        if (removeOnly && !removing) return;
        if (removing) {
          target.types = target.types.filter(function (name) { return name !== type; });
          rows = rows.filter(function (row) { return row.types.length; });
        } else if (target) {
          target.types.push(type);
        } else {
          rows.unshift(Object.assign({}, entry, { types: [type] }));
        }
        localStorage.setItem(storageKey, JSON.stringify(rows));
        records = rows;
      } catch (error) {
        announce(entry.source, '暂时无法保存错字记录，请检查浏览器存储设置。');
        return;
      }
      sync('write');
      sync('read');
      render();
      announce(entry.source, (removing ? '已移除' : '已标记') + '「' + entry.char + '」的' + labels[type] + '问题。');
    }

    ['write', 'read'].forEach(function (source) {
      groups[source].addEventListener('click', function (event) {
        var button = event.target.closest('button[data-mark]');
        var entry = getCurrent(source);
        if (button && entry) toggle(entry, button.dataset.mark, false);
      });
    });
    byId('errorStats').addEventListener('click', function (event) {
      var button = event.target.closest('button[data-type]');
      if (!button) return;
      selectedType = button.dataset.type;
      render();
    });
    grade.addEventListener('change', render);
    list.addEventListener('click', async function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) return;
      var row = button.closest('.error-entry');
      var entry = records.find(function (record) { return recordKey(record) === row.dataset.key; });
      if (!entry) return;
      if (button.dataset.action === 'remove') {
        var index = Array.from(list.querySelectorAll('.error-entry')).indexOf(row);
        toggle(entry, button.dataset.mark, true);
        if (!button.isConnected) {
          var next = list.querySelectorAll('.error-glyph');
          (next[Math.min(index, next.length - 1)] || grade).focus({ preventScroll: true });
        }
        return;
      }
      button.disabled = true;
      try {
        if (!await openPractice(entry) && !panel.hidden) notice.textContent = '当前教材中找不到这条记录对应的练习。';
      } catch (error) {
        if (!panel.hidden) notice.textContent = '练习暂时无法打开，请重试。';
      } finally { button.disabled = false; }
    });
    window.addEventListener('storage', function (event) {
      if (event.key !== storageKey && event.key !== null) return;
      readRecords();
      sync('write');
      sync('read');
      render();
    });
    readRecords();
    render();
    return { sync: sync };
  };
})();
