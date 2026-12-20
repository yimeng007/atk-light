/* =========================================================
   tray.js —— 托盘图标（canvas 画电量）+ 同步给主进程
   32×32 画布 → PNG dataURL → preload IPC → 主进程 tray.setImage
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});
  const S = ATKApp.store;

  let lastTrayKey = '';

  /* 任务栏有深浅两种，图标必须跟着变（渲染层 prefers-color-scheme 跟随系统主题） */
  function trayTheme() {
    const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    return {
      dark,
      normal: dark ? '#f2f2f2' : '#1a1a1a',   // 正常电量：深色主题用白，浅色用近黑
      track: dark ? 'rgba(255,255,255,0.24)' : 'rgba(0,0,0,0.18)',
      num: dark ? '#f2f2f2' : '#1a1a1a',
    };
  }

  function trayPalette(pct, charging) {
    const t = trayTheme();
    /* 危险/警示色两种主题下都够醒目 */
    if (charging) return { main: '#22b455', text: '#ffffff' };
    if (pct <= 20) return { main: '#e53535', text: '#ffffff' };
    if (pct <= 40) return { main: '#e08a00', text: '#ffffff' };
    return { main: t.normal, text: t.num };
  }

  /* 圆形电量环：弧长严格按 pct/100 画，环内不画数字 */
  function drawRing(g, pct, charging) {
    const cx = 16, cy = 16, r = 11.5;
    const col = trayPalette(pct, charging);
    const th = trayTheme();
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.strokeStyle = th.track;
    g.lineWidth = 3.6;
    g.stroke();
    /* 进度弧：从 12 点方向顺时针 */
    const p = Math.max(0, Math.min(100, pct)) / 100;
    if (p > 0) {
      g.beginPath();
      g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      g.strokeStyle = col.main;
      g.lineWidth = 3.6;
      g.lineCap = 'round';
      g.stroke();
    }
  }

  /* 纯数字：无底色无边框；字号按位数分档，measureText 兜底不撑出画布 */
  function drawBlock(g, pct, charging) {
    const col = trayPalette(pct, charging);
    const str = String(pct);
    const base = str.length >= 3 ? 18 : (str.length === 2 ? 24 : 29);
    let size = base;
    g.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
    while (size > 9 && g.measureText(str).width > 30.5) {
      size -= 1;
      g.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = col.main;
    g.fillText(str, 16, 17.5);
  }

  function drawTrayIcon(pct, charging, style) {
    const SZ = 32;
    const c = document.createElement('canvas');
    c.width = c.height = SZ;
    const g = c.getContext('2d');
    g.clearRect(0, 0, SZ, SZ);
    if ((style || S.state.trayStyle) === 'block') drawBlock(g, pct, charging);
    else drawRing(g, pct, charging);
    return c.toDataURL('image/png');
  }

  /* 把「最近一次读到数据的那台在线设备」的电量画成托盘图标交给主进程。
     只认在线设备：离线/睡眠设备 battery 还是旧值，拿它画会和面板「离线显示 —」矛盾。
     多设备取 lastOkAt 最新的那台（同一只鼠标无线/有线各一条记录，不能 take first）。 */
  function syncTrayIcon() {
    const api = window.__ATK_TRAY__;
    if (!api || typeof api.setTrayBattery !== 'function') return;

    const online = (S.state.known || []).filter(k => k.battery != null && k.status === 'online');
    const rec = online.length
      ? online.reduce((a, b) => ((b.lastOkAt || 0) > (a.lastOkAt || 0) ? b : a))
      : null;

    if (!rec) {
      /* 没有在线设备 → 恢复原始静态图标 */
      if (lastTrayKey !== '__offline__') {
        lastTrayKey = '__offline__';
        api.setTrayBattery({ dataUrl: null, pct: null });
      }
      return;
    }

    /* 电量 / 充电状态 / 样式 三者任一变化才重画 */
    const key = rec.battery + ':' + (rec.charging ? 1 : 0) + ':' + S.state.trayStyle;
    if (key === lastTrayKey) return;
    lastTrayKey = key;
    api.setTrayBattery({
      dataUrl: drawTrayIcon(rec.battery, !!rec.charging, S.state.trayStyle),
      name: rec.name || 'ATK-Light',
      pct: rec.battery,
      charging: !!rec.charging,
    });
  }

  function resetTrayKey() { lastTrayKey = ''; }

  ATKApp.tray = { syncTrayIcon, resetTrayKey };
})(window);
