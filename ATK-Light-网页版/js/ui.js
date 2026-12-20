/* =========================================================
   ui.js —— 通用 UI 基件：DOM 取用 / HTML 转义 / toast / 确认弹层 / 主题 / 视图切换
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});
  const S = ATKApp.store;

  const $ = id => document.getElementById(id);

  /* 转义：设备名、产品名来自 HID 描述符（外部输入），插进 innerHTML 前必须转义 */
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, ch => ESC_MAP[ch]); }

  let toastTimer;
  function toast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
  }

  /* 面板内确认弹层。比系统 confirm() 可靠：不会夺走窗口焦点，面板不会因此收起 */
  function askConfirm({ title, body, okText = '确定修改', danger = true }) {
    return new Promise(resolve => {
      const mask = $('modalMask');
      const t = $('modalTitle');
      const b = $('modalBody');
      const ok = $('modalOk');
      const cancel = $('modalCancel');
      if (!mask || !ok || !cancel) { resolve(window.confirm(title + '\n\n' + body)); return; }
      t.textContent = title;
      b.textContent = body;
      ok.textContent = okText;
      ok.className = 'modal-btn' + (danger ? ' danger' : '');
      mask.hidden = false;
      const done = v => {
        mask.hidden = true;
        ok.onclick = null; cancel.onclick = null; mask.onclick = null;
        resolve(v);
      };
      ok.onclick = () => done(true);
      cancel.onclick = () => done(false);
      mask.onclick = e => { if (e.target === mask) done(false); };
    });
  }

  function applyTheme() {
    const st = S.state;
    const t = st.theme === 'system'
      ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : st.theme;
    document.documentElement.dataset.theme = t;

    /* 纯色模式：窗口是不透明实色，底色必须跟主题一致，否则面板换色后四周会露出旧底色。
       底色直接读 CSS 变量 --panel（原代码硬编码 #15171c，与 --panel 的 #0d0f12 并不一致，一并修正）。
       亚克力模式（?glass=1）：窗口底色由 DWM 材质接管（保持透明），不能再写实色。 */
    if (document.documentElement.dataset.glass !== '1') {
      const panel = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim();
      const api = window.__ATK_TRAY__;
      if (panel && api && typeof api.setWindowBg === 'function') api.setWindowBg(panel);
    }

    $('settingsHint').textContent =
      `${st.theme === 'system' ? '跟随系统' : (st.theme === 'dark' ? '暗色模式' : '亮色模式')} · ${st.interval === 0 ? '仅弹窗' : st.interval + ' 分钟轮询'}`;
  }

  function switchView(v) {
    $('view-devices').classList.toggle('active', v === 'devices');
    $('view-settings').classList.toggle('active', v === 'settings');
    if (v === 'settings') {
      ATKApp.settings.syncSettingsUI();
      applyTheme();
    }
  }

  ATKApp.ui = { $, esc, toast, askConfirm, applyTheme, switchView };
})(window);
