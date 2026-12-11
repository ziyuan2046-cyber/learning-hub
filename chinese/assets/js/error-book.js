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
    var getVolume = window.HanziGradeFilter(grade, render);
    var notice = byId('errorNotice');
    var selectedType = 'all';

    function readRecords() {
      try { records = load(); }
      catch (error) { notice.textContent = '暂时无法读取本机错字记录。'; }
    }

    function announce(source, message, show) {
      byId(source + 'ErrorStatus').textContent = message;
      notice.classList.toggle('sr-only', !show);
      notice.textContent = message;
    }

    function showError(message) {
      notice.classList.remove('sr-only');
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
      var body = element('div', 'error-entry-info');
      var source = entry.source === 'write' ? '必会写字表' : '识字表';
      glyph.setAttribute('aria-label', '练习' + entry.char + ' ' + entry.pinyin + '，' + entry.grade + '年级' + entry.term + source);
      if (entry.pinyin) body.append(element('span', 'error-pinyin', entry.pinyin));
      var tags = element('div', 'error-record-tags');
      types.forEach(function (type) {
        var marked = entry.types.includes(type[0]);
        var button = element('button', 'btn error-type-button', type[1]);
        button.dataset.action = 'toggle';
        button.dataset.mark = type[0];
        button.setAttribute('aria-pressed', String(marked));
        button.setAttribute('aria-label', entry.char + '的' + type[1] + '标记');
        tags.append(button);
      });
      item.dataset.key = recordKey(entry);
      item.append(glyph, body, tags);
      return item;
    }

    function render() {
      byId('tabErrorCount').textContent = records.length + ' 条';
      var volume = getVolume();
      var scope = volume ? records.filter(function (entry) { return entry.grade + '-' + entry.term === volume; }) : records;
      var counts = { all: scope.length, stroke: 0, write: 0, read: 0 };
      scope.forEach(function (entry) { entry.types.forEach(function (type) { counts[type] += 1; }); });
      byId('errorStats').querySelectorAll('button').forEach(function (button) {
        var type = button.dataset.type;
        button.setAttribute('aria-pressed', String(selectedType === type));
        button.querySelector('strong').textContent = counts[type];
      });
      var filtered = selectedType === 'all' ? scope : scope.filter(function (entry) { return entry.types.includes(selectedType); });
      var rendered = [];
      var grades = Array.from(new Set(scope.map(function (entry) { return entry.grade; }))).sort(function (a, b) { return a - b; });
      grades.forEach(function (gradeNumber) {
        var hasClearButton = false;
        var gradeName = window.HanziStudyGradeName(gradeNumber);
        var gradeHasMatches = filtered.some(function (entry) { return entry.grade === gradeNumber; });
        ['上册', '下册'].forEach(function (term) {
          if (!scope.some(function (entry) { return entry.grade === gradeNumber && entry.term === term; })) return;
          var rows = filtered.filter(function (entry) { return entry.grade === gradeNumber && entry.term === term; });
          if (!rows.length && (gradeHasMatches || hasClearButton)) return;
          var heading = element('li', 'error-grade-heading');
          heading.append(element('h2', '', gradeName + term));
          if (!hasClearButton) {
            var clear = element('button', 'btn error-clear-grade', '全部消灭');
            clear.dataset.action = 'clear-grade';
            clear.dataset.grade = gradeNumber;
            clear.title = '清除' + gradeName + '上、下册的全部错字标记';
            clear.setAttribute('aria-label', clear.title);
            heading.append(clear);
            hasClearButton = true;
          }
          rendered.push(heading);
          rows.forEach(function (row) { rendered.push(buildRow(row)); });
        });
      });
      list.replaceChildren(...rendered);
      byId('errorEmpty').hidden = filtered.length > 0;
      byId('errorEmpty').textContent = scope.length ? '当前分类暂无错字记录。' : '暂无错字记录。';
    }

    function clearGrade(gradeNumber) {
      if (!window.confirm('清除' + window.HanziStudyGradeName(gradeNumber) + '上、下册的全部错字标记？')) return;
      try {
        var rows = load();
        var remaining = rows.filter(function (row) { return row.grade !== gradeNumber; });
        localStorage.setItem(storageKey, JSON.stringify(remaining));
        records = remaining;
      } catch (error) {
        showError('暂时无法保存错字记录，请检查浏览器存储设置。');
        return;
      }
      sync('write');
      sync('read');
      render();
      showError('已清除' + window.HanziStudyGradeName(gradeNumber) + '上、下册的全部错字标记。');
      grade.focus({ preventScroll: true });
    }

    function toggle(entry, type) {
      var removing;
      try {
        var rows = load();
        var key = recordKey(entry);
        var target = rows.find(function (row) { return recordKey(row) === key; });
        removing = !!target && target.types.includes(type);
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
        announce(entry.source, '暂时无法保存错字记录，请检查浏览器存储设置。', true);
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
        if (button && entry) toggle(entry, button.dataset.mark);
      });
    });
    byId('errorStats').addEventListener('click', function (event) {
      var button = event.target.closest('button[data-type]');
      if (!button) return;
      selectedType = button.dataset.type;
      render();
    });
    list.addEventListener('click', async function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) return;
      if (button.dataset.action === 'clear-grade') {
        clearGrade(Number(button.dataset.grade));
        return;
      }
      var row = button.closest('.error-entry');
      var entry = records.find(function (record) { return recordKey(record) === row.dataset.key; });
      if (!entry) return;
      if (button.dataset.action === 'toggle') {
        var index = Array.from(list.querySelectorAll('.error-entry')).indexOf(row);
        toggle(entry, button.dataset.mark);
        if (!button.isConnected) {
          var next = Array.from(list.querySelectorAll('.error-entry'));
          var same = next.find(function (item) { return item.dataset.key === row.dataset.key; });
          var focus = same && same.querySelector('[data-mark="' + button.dataset.mark + '"]');
          (focus || next[Math.min(index, next.length - 1)]?.querySelector('.error-glyph') || grade).focus({ preventScroll: true });
        }
        return;
      }
      button.disabled = true;
      try {
        if (!await openPractice(entry) && !panel.hidden) showError('当前教材中找不到这条记录对应的练习。');
      } catch (error) {
        if (!panel.hidden) showError('练习暂时无法打开，请重试。');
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
