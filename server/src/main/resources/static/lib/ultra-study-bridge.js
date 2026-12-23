/*!
 * Ultra Study embed bridge (protocol v1) — drop into any web app that should run inside Ultra Study.
 *
 *   <script src="https://<ultra-study-host>/embed/ultra-study-bridge.js"></script>
 *   <script>
 *     UltraStudy.onLocale(function (lang) { myApp.setLanguage(lang); });
 *     UltraStudy.ready({ title: 'Star Atlas' });
 *     // optional: UltraStudy.award('first-galaxy', '🌌'); UltraStudy.navigate('/m/history-china');
 *   </script>
 *
 * When the page is NOT inside Ultra Study, every call is a harmless no-op, and the initial language
 * is still available from the ?lang= query parameter. See docs/embedding.md.
 */
(function (w) {
  'use strict';
  var NS = 'ultra-study';
  var inFrame = w.parent && w.parent !== w;
  var params = new URLSearchParams(w.location.search);
  var hostOrigin = null;
  var localeHandlers = [];
  var initHandlers = [];
  var state = { lang: params.get('lang') || null, theme: 'light', moduleId: null, embedded: inFrame && params.get('host') === NS };

  function post(msg) {
    if (!inFrame) return;
    msg.ns = NS;
    // Before the host has answered we do not know its origin; '*' is safe because messages carry no secrets.
    w.parent.postMessage(msg, hostOrigin || '*');
  }

  w.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || d.ns !== NS || e.source !== w.parent) return;
    if (!hostOrigin) hostOrigin = e.origin;
    if (e.origin !== hostOrigin) return;
    if (d.type === 'init') {
      state.lang = d.lang; state.theme = d.theme; state.moduleId = d.moduleId;
      initHandlers.forEach(function (f) { f(state); });
      localeHandlers.forEach(function (f) { f(d.lang); });
    } else if (d.type === 'locale') {
      state.lang = d.lang;
      localeHandlers.forEach(function (f) { f(d.lang); });
    }
  });

  var lastH = 0;
  function reportHeight() {
    var h = Math.ceil(document.documentElement.scrollHeight);
    if (Math.abs(h - lastH) > 4) { lastH = h; post({ type: 'resize', height: h }); }
  }

  w.UltraStudy = {
    version: 1,
    get state() { return state; },
    /** Call once your app has rendered. */
    ready: function (opts) {
      post({ type: 'ready', title: opts && opts.title });
      if (opts && opts.autoHeight && 'ResizeObserver' in w) new ResizeObserver(reportHeight).observe(document.documentElement);
    },
    onInit: function (f) { initHandlers.push(f); },
    onLocale: function (f) { localeHandlers.push(f); if (state.lang) f(state.lang); },
    award: function (id, emoji) { post({ type: 'award', id: String(id), emoji: emoji }); },
    progress: function (key, value) { post({ type: 'progress', key: String(key), value: value }); },
    navigate: function (to) { post({ type: 'navigate', to: String(to) }); },
    resize: function (height) { post({ type: 'resize', height: Number(height) }); },
  };
})(window);
