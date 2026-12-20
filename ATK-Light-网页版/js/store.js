/* =========================================================
   store.js —— 运行时状态 + localStorage 持久化
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});
  const C = ATKApp.config;

  function load() {
    try {
      const raw = localStorage.getItem(C.LS_KEY);
      if (!raw) return structuredClone(C.DEFAULTS);
      const s = JSON.parse(raw);
      const out = Object.assign(structuredClone(C.DEFAULTS), s);
      if (!Array.isArray(out.known)) out.known = [];
      /* 超远距离不落盘、无法回读，历史上存过的 farMode 是不可信状态，加载时直接丢弃 */
      out.known.forEach(k => { if (k && 'farMode' in k) delete k.farMode; });
      return out;
    } catch (e) { return structuredClone(C.DEFAULTS); }
  }

  const state = load();

  function save() {
    try { localStorage.setItem(C.LS_KEY, JSON.stringify(state)); } catch (e) {}
  }

  ATKApp.store = { state, load, save };
})(window);
