(function () {
  'use strict';
  var byId = function (id) { return document.getElementById(id); };

  window.HanziGradeFilter = function (trigger, onChange) {
    var dialog = byId('studyGradeDialog');
    var options = byId('studyGradeOptions');
    var value = '';
    trigger.addEventListener('click', function () {
      options.querySelectorAll('button').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.value === value));
      });
      function choose(event) {
        var button = event.target.closest('button');
        if (!button) return;
        value = button.value;
        trigger.querySelector('.grade-label').textContent = button.textContent;
        dialog.close();
        onChange();
      }
      options.addEventListener('click', choose);
      dialog.addEventListener('close', function () {
        options.removeEventListener('click', choose);
        trigger.setAttribute('aria-expanded', 'false');
        if (trigger.getClientRects().length) trigger.focus({ preventScroll: true });
      }, { once: true });
      dialog.showModal();
      trigger.setAttribute('aria-expanded', 'true');
      options.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    });
    return function () { return value; };
  };

  document.addEventListener('DOMContentLoaded', function () {
    var dialog = byId('studyGradeDialog');
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) dialog.close();
    });
  });
})();
