/* =========================================================
   settings.js —— 设置视图：同步 UI / 绑定开关 / 设备记录与恢复出厂
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});
  const C = ATKApp.config, S = ATKApp.store, P = ATKApp.protocol, H = ATKApp.hid;
  const U = ATKApp.ui, T = ATKApp.tray;
  const state = S.state;

  /* ---------- 图钉：钉住后点外面不收起 ----------
     状态存 state.pinned（持久化），并同步给主进程（panel-pin IPC）；
     主进程的 win.on('blur') 在 panelPinned=true 时直接忽略失焦。 */
  function syncPinUI() {
    const b = U.$('btnPin');
    if (!b) return;
    const on = !!state.pinned;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.title = on ? '已固定：点外面不收起（点击取消）' : '固定面板：点外面不收起';
    b.textContent = on ? '📌 已固定' : '📌 固定面板';
  }
  function pushPinToMain() {
    if (window.__ATK_TRAY__ && typeof window.__ATK_TRAY__.setPinned === 'function') {
      window.__ATK_TRAY__.setPinned(!!state.pinned);
    }
  }

  function syncSettingsUI() {
    U.$('tgAutoStart').setAttribute('aria-checked', state.autoStart);
    U.$('tgFull').setAttribute('aria-checked', state.fullNotify);
    U.$('tgLow').setAttribute('aria-checked', state.lowNotify);

    document.querySelectorAll('#segTheme button').forEach(b =>
      b.classList.toggle('active', b.dataset.v === state.theme));
    document.querySelectorAll('#segInterval button').forEach(b =>
      b.classList.toggle('active', +b.dataset.v === state.interval));
    document.querySelectorAll('#segTrayStyle button').forEach(b =>
      b.classList.toggle('active', b.dataset.v === state.trayStyle));
    document.querySelectorAll('#segThreshold button').forEach(b =>
      b.classList.toggle('active', +b.dataset.v === state.lowThreshold));
  }

  function updateKnownHint() {
    const el = U.$('knownHint');
    if (!el) return;
    const n = state.known.length;
    el.textContent = n
      ? `已记录 ${n} 台设备。在线时实时显示，断开后显示「睡眠」（枚举到但无应答）或「离线」（完全枚举不到）。`
      : '首次连接成功读到数据后才会被记住；之后断开显示「睡眠 / 离线」。';
  }

  function bindSettings() {
    const bindToggle = (id, key) => {
      const el = U.$(id);
      el.addEventListener('click', async () => {
        /* 开机自启动：必须落到系统（app.setLoginItemSettings），
           只改内存状态等于没做。改完立刻回读真实状态。 */
        if (key === 'autoStart' && window.__ATK_TRAY__ && typeof window.__ATK_TRAY__.setAutoStart === 'function') {
          const want = !state.autoStart;
          el.disabled = true;
          try {
            const r = await window.__ATK_TRAY__.setAutoStart(want);
            if (!r || !r.ok) {
              U.toast('设置开关失败：' + ((r && r.error) || '未知原因'));
            } else {
              state.autoStart = !!r.enabled;
              el.setAttribute('aria-checked', state.autoStart);
              S.save();
              U.toast(`开机自启动：${state.autoStart ? '开' : '关'}`);
              if (!!r.enabled !== want) U.toast('系统未接受该设置，可能被安全软件拦截');
            }
          } catch (err) { U.toast('设置开关失败：' + err.message); }
          finally { el.disabled = false; }
          return;
        }

        state[key] = !state[key];
        el.setAttribute('aria-checked', state[key]);
        S.save();
        U.toast(`${key === 'autoStart' ? '开机自启动' : key === 'fullNotify' ? '满电通知' : '低电量通知'}：${state[key] ? '开' : '关'}`);
      });
    };
    bindToggle('tgAutoStart', 'autoStart');
    bindToggle('tgFull', 'fullNotify');
    bindToggle('tgLow', 'lowNotify');

    /* 启动时用系统的真实状态覆盖本地记录，避免"显示开着但实际没注册" */
    if (window.__ATK_TRAY__ && typeof window.__ATK_TRAY__.getAutoStart === 'function') {
      window.__ATK_TRAY__.getAutoStart().then(r => {
        if (!r || !r.ok) return;
        state.autoStart = !!r.enabled;
        const el = U.$('tgAutoStart');
        if (el) el.setAttribute('aria-checked', state.autoStart);
        S.save();
      }).catch(() => {});
    }

    document.querySelectorAll('#segTheme button').forEach(b => b.addEventListener('click', () => {
      state.theme = b.dataset.v; S.save(); syncSettingsUI(); U.applyTheme();
      U.toast(`外观：${b.textContent.trim()}`);
    }));
    document.querySelectorAll('#segTrayStyle button').forEach(b => b.addEventListener('click', () => {
      state.trayStyle = b.dataset.v;
      S.save();
      syncSettingsUI();
      T.resetTrayKey();          // 强制重画
      T.syncTrayIcon();
      U.toast(`托盘图标：${b.textContent.trim()}`);
    }));

    document.querySelectorAll('#segInterval button').forEach(b => b.addEventListener('click', () => {
      state.interval = +b.dataset.v; S.save(); syncSettingsUI(); U.applyTheme();
      ATKApp.service.restartPolling();
      U.toast(`轮询间隔：${b.textContent.trim()}`);
    }));
    document.querySelectorAll('#segThreshold button').forEach(b => b.addEventListener('click', () => {
      state.lowThreshold = +b.dataset.v; S.save(); syncSettingsUI();
      U.toast(`低电量阈值：${state.lowThreshold}%`);
    }));

    document.querySelectorAll('[data-test]').forEach(b => b.addEventListener('click', () => {
      const full = b.dataset.test === 'full';
      const title = full ? '设备电量已充满' : `设备电量低于 ${state.lowThreshold}%`;
      if (window.Notification && Notification.permission === 'granted') {
        new Notification('ATK-Light', { body: title });
      } else if (window.Notification) {
        Notification.requestPermission().then(p => {
          if (p === 'granted') new Notification('ATK-Light', { body: title });
          else U.toast('浏览器未授权通知');
        });
      }
      U.toast('已发送测试通知');
    }));

    /* 托盘右键「打开设置」→ 主进程发事件 → 这里切视图 */
    if (window.__ATK_TRAY__ && typeof window.__ATK_TRAY__.onOpenSettings === 'function') {
      window.__ATK_TRAY__.onOpenSettings(() => U.switchView('settings'));
    }

    U.$('btnBack').addEventListener('click', () => U.switchView('devices'));
    U.$('btnSettings').addEventListener('click', () => U.switchView('settings'));

    /* 图钉按钮（页脚最上方 📌）：切换固定状态并同步主进程 */
    const pinBtn = U.$('btnPin');
    if (pinBtn) {
      pinBtn.addEventListener('click', () => {
        state.pinned = !state.pinned;
        S.save();
        syncPinUI();
        pushPinToMain();
        U.toast(state.pinned ? '已固定：点外面不收起' : '已取消固定：点外面收起');
      });
    }
    syncPinUI();
    pushPinToMain();     // 启动时把持久化的图钉状态同步给主进程
    U.$('btnHub').addEventListener('click', async () => {
      // 用系统默认浏览器（Edge / Chrome）打开，而不是 Electron 内嵌窗口
      const url = 'https://hub.atk.pro/';
      const api = window.__ATK_TRAY__;
      if (api && typeof api.openExternal === 'function') {
        const r = await api.openExternal(url).catch(e => ({ ok: false, error: String(e) }));
        if (r && r.ok === false) {
          U.toast('打开失败：' + (r.error || '未知原因'));
          return;
        }
        U.toast('已在浏览器打开 hub.atk.pro');
        return;
      }
      // 纯网页版兜底
      const w = window.open(url, '_blank');
      U.toast(w ? '已在新标签页打开' : '浏览器拦截了弹窗，请手动访问 hub.atk.pro');
    });
    U.$('btnQuit').addEventListener('click', () => {
      /* 托盘版：真正退出进程 */
      if (window.__ATK_TRAY__ && typeof window.__ATK_TRAY__.quit === 'function') {
        U.$('quitHint').textContent = '已退出';
        setTimeout(() => { try { window.__ATK_TRAY__.quit(); } catch (e) {} }, 60);
        return;
      }
      /* 纯网页版：没有进程可退 */
      U.toast('网页版无进程可退，关闭标签页即可');
    });
  }

  /* 设置页里与设备有关的动作按钮：连接设备 / 立即刷新 / 清除记录 / 恢复出厂设置 */
  function bindDeviceActions() {
    U.$('btnHid').addEventListener('click', () => ATKApp.service.connectHid());

    U.$('btnRefresh').addEventListener('click', () => ATKApp.service.refreshAll());

    U.$('btnClear').addEventListener('click', async () => {
      if (!state.known.length) { U.toast('没有可清除的记录'); return; }
      const ok = await U.askConfirm({
        title: '清除设备记录',
        body: '清除后会忘掉所有已记录的设备，下次连接前列表是空的。\n（不会改动鼠标里的任何设置）',
        okText: '清除',
      });
      if (!ok) return;
      state.known = []; S.save(); ATKApp.devices.renderDevices(); updateKnownHint();
      U.toast('已清除设备记录');
    });

    /* 恢复出厂设置：完整复位（与官方 HUB「重置」行为对齐）
       出厂值来源：在 HUB 里执行一次重置，前后对比 320 字节 EEPROM 实测得出。 */
    U.$('btnFactory').addEventListener('click', async () => {
      const rec = (state.known || []).find(r => H.handleFor(r));
      const dev = rec && H.handleFor(rec);
      if (!dev) { U.toast('未连接设备：请先连接鼠标'); return; }

      const ok = await U.askConfirm({
        title: '⚠ 恢复出厂设置',
        body: '将把下面这些写入鼠标，立即生效：\n\n· 按键映射 → 左 / 右 / 中 / 后退 / 前进\n· 轮询率 → 1000 Hz\n· LOD 静默高度 → 最低档（6）\n· DPI 四档 → 400 / 800 / 1600 / 3200\n· 灯效 → 呼吸模式 / 中等亮度 / 关闭\n· 传感器修正 → 只保留移动同步，直线与波纹关闭\n\n休眠、防抖、传感器采样率不受影响。\n\n这些出厂值是我在官方 HUB 里点「重置」后逐字节对比出来的，不是猜的。',
        okText: '确认恢复',
      });
      if (!ok) return;

      try {
        /* 1. 按键映射 */
        for (const [idx, type, code] of [[0, 1, 1], [1, 1, 2], [2, 1, 4], [3, 1, 8], [4, 1, 16]]) {
          if (!await P.writeKey(dev, idx, type, code, 0)) { U.toast(`第 ${idx} 键写入失败，已中止`); return; }
        }
        /* 2. 轮询率 1000 */
        const mask = C.POLL_TO_MASK[1000];
        if (mask != null) await P.writeEeprom(dev, 0, [mask, (0x55 - mask) & 0xff]);
        /* 3. LOD 出厂 = 6 */
        await P.writeLod(dev, 6);
        /* 4. DPI 四档 */
        for (const [slot, val] of [[1, 400], [2, 800], [3, 1600], [4, 3200]]) await P.writeDpiSlot(dev, slot, val);
        /* 5. 灯效：呼吸 / 中等 / 关闭 */
        await P.writeRgb(dev, { mode: 2, bright: 0x80, speed: 3, on: 0 });
        /* 6. 传感器修正：只留移动同步 */
        await P.writeCorrect(dev, 'linear', 0);
        await P.writeCorrect(dev, 'ripple', 0);

        await ATKApp.service.refreshAll({ quiet: true });
        S.save(); ATKApp.devices.renderDevices();
        U.toast('已恢复出厂设置（按键/轮询/LOD/DPI/灯效/修正）');
      } catch (err) { U.toast('恢复失败：' + err.message); }
    });
  }

  /* 版本号：托盘宿主通过 ?v=<version> 传入，纯网页打开则保留 HTML 里的默认值 */
  function syncVersion() {
    const q = new URLSearchParams(location.search);
    if (q.get('v')) {
      const qh = U.$('quitHint');
      if (qh) qh.textContent = 'v' + q.get('v');
    }
  }

  ATKApp.settings = { syncSettingsUI, bindSettings, bindDeviceActions, updateKnownHint, syncVersion };
})(window);
