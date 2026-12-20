/* =========================================================
   app.js —— 启动装配（最后加载）：首屏 / 事件监听 / 初始刷新
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = global.ATKApp;
  const ui = ATKApp.ui, dev = ATKApp.devices, st = ATKApp.settings, svc = ATKApp.service, tray = ATKApp.tray;

  /* 首屏渲染与绑定 */
  dev.renderDevices();
  st.bindSettings();
  st.bindDeviceActions();
  ui.applyTheme();
  st.syncSettingsUI();
  svc.restartPolling();
  st.syncVersion();

  /* 主进程发来的面板提示（second-instance「已经在运行了」→ 原来由主进程 executeJavaScript 调全局 toast） */
  if (window.__ATK_TRAY__ && typeof window.__ATK_TRAY__.onToast === 'function') {
    window.__ATK_TRAY__.onToast(msg => ui.toast(String(msg)));
  }
  /* 主进程在面板显示 / 隐藏时通知：控制 3 秒实时轮询开关（backgroundThrottling:false 下 document.hidden 恒为 false） */
  if (window.__ATK_TRAY__ && typeof window.__ATK_TRAY__.onPanelVisible === 'function') {
    window.__ATK_TRAY__.onPanelVisible(v => svc.setPanelVisible(v));
  }

  /* WebHID 的接入 / 移除事件：拔掉接收器、重新插回来都能在毫秒级反映出来 */
  ATKApp.hid.onConnectChange(() => {
    /* 稍等一下再枚举：系统刚挂载设备时句柄可能还没就绪，立刻查会是空的 */
    setTimeout(() => {
      svc.refreshAll({ quiet: true }).catch(() => {});
      // 状态刚变，顺手把轮询里"多久没读到"的计时重置，避免刚插回来就被判睡眠
      const rec = (ATKApp.store.state.known || []).find(r => ATKApp.hid.handleFor(r));
      if (rec && rec.status === 'online') rec.lastOkAt = Date.now();
    }, 350);
  });

  // 打开面板就刷新一次（不弹提示）
  setTimeout(() => {
    st.updateKnownHint();
    svc.refreshAll({ quiet: true }).then(() => tray.syncTrayIcon()).catch(() => {});
    svc.startLivePoll();
  }, 400);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) svc.refreshAll({ quiet: true });
  });
  /* 面板每次弹出/获得焦点时全量刷新一次（HUB 里改过的设置立即跟上；1 秒内防抖） */
  let lastFocusRefresh = 0;
  window.addEventListener('focus', () => {
    const now = Date.now();
    if (now - lastFocusRefresh < 1000) return;
    lastFocusRefresh = now;
    svc.refreshAll({ quiet: true }).catch(() => {});
  });

  /* 系统深浅色切换：托盘图标重画；主题为「跟随系统」时重算主题 */
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    tray.resetTrayKey();
    tray.syncTrayIcon();
  });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (ATKApp.store.state.theme === 'system') ui.applyTheme();
  });
})(window);
