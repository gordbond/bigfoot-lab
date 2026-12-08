// Load-time diagnostic (classic script, no modern syntax). Shows on screen if
// the app script fails to start or throws, so a device with no dev tools can
// report what happened. The app removes #diag once it has rendered.
(function () {
  var box = document.createElement('pre');
  box.id = 'diag';
  box.style.cssText = 'margin:8px;padding:8px;border:2px solid #f5a623;color:#e8f2e8;white-space:pre-wrap;font:13px monospace';
  var lines = ['Page loaded. Starting app...'];
  function show() {
    box.textContent = lines.join('\n');
  }
  function add(text) {
    lines.push(text);
    show();
  }
  show();
  document.addEventListener('DOMContentLoaded', function () {
    document.body.insertBefore(box, document.body.firstChild);
  });
  window.addEventListener('error', function (e) {
    add('ERROR: ' + e.message + ' (' + (e.filename || '?') + ':' + (e.lineno || '?') + ')');
  });
  window.addEventListener('unhandledrejection', function (e) {
    add('REJECTED: ' + String(e.reason));
  });
  setTimeout(function () {
    if (document.getElementById('diag')) {
      add('App did not start after 4 s.\n' + navigator.userAgent);
    }
  }, 4000);
})();
