/* =========================================================
   service.js —— 设备生命周期：建档 / 刷新状态机 / 轮询 / 电量通知
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});
  const C = ATKApp.config, S = ATKApp.store, P = ATKApp.protocol, H = ATKApp.hid;
  const U = ATKApp.ui, T = ATKApp.tray;
  const state = S.state;

  /* ---------- 电量通知（满电 / 低电量）—— 边沿触发，只有跨过阈值那一刻才提醒 ---------- */
  function notifyBattery(title, body) {
    if (!('Notification' in window)) { U.toast(title); return; }
    const fire = () => new Notification('ATK-Light', { body: title + (body ? ' · ' + body : '') });
    if (Notification.permission === 'granted') { fire(); return; }
    if (Notification.permission === 'denied') { U.toast(title); return; }
    Notification.requestPermission().then(p => { if (p === 'granted') fire(); else U.toast(title); });
  }

  function checkBatteryNotify(rec, prevBatt, newBatt) {
    if (newBatt == null) return;

    /* 满电：跨到 100% 才提醒一次；掉下来才允许再次提醒 */
    if (state.fullNotify) {
      if (newBatt === 100) {
        if (!rec._fullNotified) {
          rec._fullNotified = true;
          notifyBattery('电量已充满', `${rec.name} 100%`);
        }
      } else if (newBatt < 100) {
        rec._fullNotified = false;
      }
    }

    /* 低电量：从「高于阈值」掉到「不高于阈值」才提醒（边沿），恢复后重新武装 */
    const th = state.lowThreshold || 20;
    if (state.lowNotify) {
      if (prevBatt != null && prevBatt > th && newBatt <= th) {
        rec._lowNotified = true;
        notifyBattery(`电量低（${newBatt}%）`, `${rec.name} 低于 ${th}%`);
      }
      if (newBatt > th) rec._lowNotified = false;
    }
  }

  /* 首次读到数据 → 建档；之后只更新字段（读失败的字段保留旧值） */
  function upsertKnown(dev, data) {
    const prefix = H.pidPrefix(dev);
    const key = `${prefix}:${data.cid ?? '?'}:${data.mid ?? '?'}`;
    /* 内置设备型号表：先按 VID:PID + collection 找名称/类型；
       读不到时再退回设备自报字符串 + 旧的猜名规则 */
    const off = (ATKApp.catalog && ATKApp.catalog.lookupHid(dev)) || null;
    const cidMid = (data.cid != null && data.mid != null && ATKApp.catalog)
      ? ATKApp.catalog.lookupCidMid(data.cid, data.mid) : null;
    const offName = (off && off.name) || (cidMid && cidMid.name) || null;
    const fallbackName = dev.productName || 'ATK 设备';
    const dispName = offName || fallbackName;
    const offType = off ? ATKApp.catalog.uiType(off.deviceType) : null;

    let rec = state.known.find(k => k.key === key);
    /* 型号字段没读到时（key 带 ?）按 VID:PID + 名称兜底匹配，避免出现两条同名记录 */
    if (!rec) {
      rec = state.known.find(k =>
        k.key.split(':').slice(0, 2).join(':') === prefix &&
        (k.name === dispName || k.name === fallbackName));
    }
    const now = Date.now();
    if (!rec) {
      rec = {
        key, name: dispName, type: offType || guessType(dispName),
        conn: ((off && off.receiver) || /dongle|wireless|receiver/i.test(fallbackName)) ? '无线' : '有线',
        firstSeen: now, misses: 0
      };
      state.known.push(rec);
    } else if (rec.key !== key && data.cid != null && data.mid != null) {
      rec.key = key;                       // 补到完整 key
    }
    rec.name = offName || rec.name || fallbackName;
    if (offType) rec.type = offType;
    if (off) {                             // 型号表给出的元数据（显示/调试用）
      rec.fw = off.firmwareMark || rec.fw;
      rec.sensor = rec.sensor || off.sensor;
    }
    rec.lastSeen = now;
    const wasOffline = rec.status !== 'online';
    rec.status = 'online';
    rec.misses = 0;
    rec.lastOkAt = now;          // 最后一次真正读到数据的时间（睡眠判定用）
    if (data.battery != null) {
      const prevBatt = rec.battery;
      rec.battery = data.battery;
      if (prevBatt !== data.battery) {
        checkBatteryNotify(rec, prevBatt, data.battery);
      }
    }
    if (data.charging != null) rec.charging = data.charging;
    /* 托盘重画放在电量/充电状态都更新之后：
       ① 从离线回到在线必须重画；② 电量或充电状态变了也要重画（syncTrayIcon 内部有防抖）。 */
    if (wasOffline || data.battery != null) T.syncTrayIcon();
    if (data.mv) rec.mv = data.mv;
    if (data.polling) rec.polling = data.polling;
    if (data.maxStage) rec.maxStage = data.maxStage;
    if (data.curStage) rec.curStage = data.curStage;
    if (data.dpi) rec.dpi = data.dpi;
    if (data.stageValues && data.stageValues.length) {
      /* 读失败的档（0）保留上一次已知值，不要因为一次超时把按钮变成「—」 */
      rec.stageValues = data.stageValues.map((v, i) => v || ((rec.stageValues || [])[i] || 0));
    }
    if (data.sleepUnits != null) rec.sleepUnits = data.sleepUnits;
    if (data.lodRaw != null) rec.lodRaw = data.lodRaw;
    if (data.debounce != null) rec.debounce = data.debounce;
    if (data.rgb) rec.rgb = data.rgb;
    if (data.sensor != null) rec.sensor = data.sensor;
    /* 逐字段合并：读取失败（null）的项保留原值，避免一次读失败把三个开关全冲掉 */
    if (data.correct) {
      const merged = Object.assign({}, rec.correct || {});
      Object.keys(data.correct).forEach(k => {
        if (data.correct[k] != null) merged[k] = data.correct[k];
      });
      rec.correct = merged;
    }
    if (data.dpiToggle != null) rec.dpiToggle = data.dpiToggle;
    if (data.bhopRaw != null) rec.bhopRaw = data.bhopRaw;
    if (data.rotate) rec.rotate = data.rotate;
    if (data.curve) rec.curve = data.curve;
    if (data.vmOffset) rec.vmOffset = data.vmOffset;
    if (data.keymap && data.keymap.length) rec.keymap = data.keymap;
    if (data.cid != null) rec.cid = data.cid;
    if (data.mid != null) rec.mid = data.mid;
    return rec;
  }

  function guessType(name) {
    const n = (name || '').toLowerCase();
    if (/keyboard|kbd|87|68|75/.test(n)) return 'keyboard';
    if (/headset|audio|n9|speaker/.test(n)) return 'audio';
    return 'mouse';
  }

  /* 扫描已授权设备并刷新状态；未知设备不会进入列表 */
  async function refreshAllInner({ quiet = false } = {}) {
    const status = U.$('hidStatus');
    if (!H.supported()) { if (status) status.textContent = '当前浏览器不支持 WebHID，请用 Chrome / Edge'; return; }

    const atk = await H.listAtkDevices();
    H.setHandles(atk);            // 句柄表与本轮枚举对齐（顺带清掉已拔掉的旧句柄）

    const answered = new Set();   // 本轮成功读到
    const present = new Set();    // 本轮枚举到

    for (const dev of atk) {
      const prefix = H.pidPrefix(dev);
      present.add(prefix);
      try {
        if (!dev.opened) await dev.open();
        let data = await P.readDevice(dev);
        /* 单次读失败多半是 HID 通道忙（鼠标正在移动、上报密集，或接收器这一拍没应答），
           不是设备真的睡了。隔 120ms 再读一次，两次都失败才认。 */
        if (!data.ok) {
          await new Promise(r => setTimeout(r, 120));
          data = await P.readDevice(dev);
        }
        if (data.ok) {
          upsertKnown(dev, data);
          answered.add(prefix);
        }
      } catch (e) { /* 打开失败 → 视为不可用 */ }
    }

    /* 状态机（三级捕捉）
       L1 接收器灭灯  = 设备从 HID 枚举里彻底消失          → 立即判 offline
       L2 鼠标灯灭    = 接收器还在、鼠标长时间不响应        → 超过 sleepTimeoutFor 判 sleep
       L3 唤醒        = 睡眠后重新能读到                   → 立即回 online
       单次读失败不算数：HID 通道在鼠标高速上报时会短暂占线。 */
    state.known.forEach(k => {
      const prefix = k.key.split(':').slice(0, 2).join(':');
      const prev = k.status;
      let next = prev;

      if (answered.has(prefix)) {
        next = 'online';
        k.misses = 0;
        k.lastOkAt = Date.now();
      } else if (present.has(prefix)) {
        /* 接收器还在：只有「长时间读不到」才算鼠标睡了 */
        k.misses = (k.misses || 0) + 1;
        const idle = Date.now() - (k.lastOkAt || Date.now());
        if (idle >= C.sleepTimeoutFor(k) && k.misses >= C.SLEEP_MIN_MISSES) next = 'sleep';
        else if (prev === 'offline') next = 'online';   // 刚重新接入但还没读到
      } else {
        next = 'offline';                                // L1：枚举都消失了
      }

      k.status = next;

      if (prev !== next) {
        T.syncTrayIcon();   // 状态变了，托盘要跟着变（离线就该恢复原图）
        const t = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        if (prev === 'online' && next === 'offline') U.toast(`[L1 ${t}] 接收器已断开`);
        else if (prev === 'online' && next === 'sleep') U.toast(`[L2 ${t}] 鼠标进入睡眠`);
        else if (prev === 'sleep' && next === 'online') U.toast(`[L3 ${t}] 鼠标已唤醒`);
        else if (prev === 'offline' && next !== 'offline') U.toast(`[${t}] 设备已重新接入`);
      }
    });

    /* 接收器断开 → 先看它的配对鼠标是不是还活着，再决定要不要联动：
       · 有线还连着（online） → 不动它；· 它也读不到（sleep） → 一起标离线 */
    const deadDongles = state.known.filter(k =>
      k.status === 'offline' && /dongle|receiver|8k/i.test(k.name || ''));
    if (deadDongles.length) {
      const vids = new Set(deadDongles.map(d => String(d.key || '').split(':')[0]));
      let synced = 0;
      state.known.forEach(k => {
        if (k.type !== 'mouse') return;
        if (k.status === 'online') return;                    // 有线活着，保留
        if (k.status === 'offline') return;                   // 已经是离线，不用重复
        if (!vids.has(String(k.key || '').split(':')[0])) return;
        k.status = 'offline';
        synced++;
      });
      if (synced) {
        T.syncTrayIcon();
        const t = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        U.toast(`[L1 ${t}] 接收器与配对设备均已断开`);
      } else {
        const alive = state.known.filter(k => k.type === 'mouse' && k.status === 'online').length;
        if (alive) {
          const t = new Date().toLocaleTimeString('zh-CN', { hour12: false });
          U.toast(`[L1 ${t}] 接收器已断开，仍有 1 个设备在线`);
        }
      }
    }

    S.save();
    ATKApp.devices.renderDevices();

    if (status) {
      const on = state.known.filter(k => k.status === 'online').length;
      const total = state.known.length;
      status.innerHTML = total
        ? `已记录 <b>${total}</b> 台 · 在线 <b>${on}</b> 台${atk.length ? '' : '（当前未枚举到 ATK 设备）'}`
        : '尚未记录设备 · 首次连接成功后会记住';
    }
    if (!quiet && state.known.length) U.toast('设备状态已刷新');
  }

  /* 防重入：refreshAll 有三个触发源——定时器、HID connect/disconnect 事件、手动刷新。
     它们可能同时在跑，而对同一设备并发 ATK.ask 会撞 HID 通道读到错值。
     加一把锁：正在刷新时后来的调用直接跳过。 */
  let refreshing = false;
  async function refreshAll(opts) {
    if (refreshing) return;
    refreshing = true;
    try {
      return await refreshAllInner(opts);
    } finally {
      refreshing = false;
    }
  }

  /* 用户手势触发：请求授权新设备 */
  async function connectHid() {
    const status = U.$('hidStatus');
    if (!H.supported()) { if (status) status.textContent = '当前浏览器不支持 WebHID，请用 Chrome / Edge'; return; }
    try {
      const devs = await H.requestDevice();
      if (!devs.length) { if (status) status.textContent = '未选中设备'; return; }
      await refreshAll();
    } catch (e) {
      if (status) status.textContent = '连接失败：' + e.message;
    }
  }

  /* ---------- 定时轮询（按设置里的间隔；0 = 仅弹窗） ---------- */
  let pollTimer = null;
  function restartPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    const min = Number(state.interval) || 0;
    if (min <= 0) return;
    pollTimer = setInterval(() => refreshAll({ quiet: true }), min * 60 * 1000);
  }

  /* ---------- 短周期轮询：让面板能跟上 HUB 侧的改动（DPI / 档位 / 轮询率） ----------
     只读两处：头部 10 字节（轮询率 + 当前档）+ 当前档的 DPI 槽位。
     仅在「面板可见 + 设备在线」时跑，值变了才重渲染，避免打断正在进行的拖动操作。 */
  const LIVE_POLL_MS = 3000;
  const FULL_CHECK_MS = 30 * 1000;   // L1 枚举检测间隔：拔接收器要尽快发现
  let liveTimer = null;
  let lastFullCheck = Date.now();
  /* 面板是否可见：Electron 文档：backgroundThrottling:false 时 document.visibilityState 恒为 visible
     （即使 win.hide()），所以不能用 document.hidden 判断，改由主进程 panel-visible IPC 通知。 */
  let panelVisible = false;
  function setPanelVisible(v) {
    v = !!v;
    if (v === panelVisible) { if (v) refreshAll({ quiet: true }).catch(() => {}); return; }
    panelVisible = v;
    if (v) refreshAll({ quiet: true }).catch(() => {});
  }
  function startLivePoll() {
    if (liveTimer) return;
    liveTimer = setInterval(async () => {
      if (!panelVisible) return;   // 面板隐藏时停（避免后台无谓读 HID / 与 HUB 页面抢通道）
      if (refreshing) return;   // refreshAll 正在跑，别抢 HID 通道

      /* 每 30 秒做一次完整枚举，专门判 L1（接收器灭灯 / 从 HID 里彻底消失） */
      if (Date.now() - lastFullCheck >= FULL_CHECK_MS) {
        lastFullCheck = Date.now();
        refreshAll({ quiet: true }).catch(() => {});
      }

      /* 不依赖 status：设备枚举偶尔失败会被标成 offline，但只要句柄还能读就继续轮询 */
      const rec = (state.known || []).find(r => H.handleFor(r));
      if (!rec) return;
      const dev = H.handleFor(rec);
      if (!dev) return;

      try {
        const h = await P.ask(dev, 8, 0, 10, 700);
        if (h[1] !== 0) throw new Error('device returned non-zero status');

        /* ===== 读到了：判「在线」，并捕捉 L3 唤醒 ===== */
        const wasAsleep = rec.status === 'sleep';
        rec.status = 'online';
        T.syncTrayIcon();
        rec.misses = 0;
        rec.lastOkAt = Date.now();
        if (wasAsleep) {
          const t = new Date().toLocaleTimeString('zh-CN', { hour12: false });
          U.toast(`[L3 ${t}] 鼠标已唤醒`);
          S.save(); ATKApp.devices.renderDevices();
        }

        const poll = C.POLL_MASK[h[5]] || null;
        const cur = (h[9] | 0) + 1;
        let changed = false;
        let stageSwitched = null;          // 外部改档（按 DPI 键 / HUB 改）时用于提示
        if (poll && poll !== rec.polling) { rec.polling = poll; changed = true; }
        if (cur > 0 && cur !== rec.curStage) {
          stageSwitched = cur;
          rec.curStage = cur;
          changed = true;
        }
        const slot = await P.readDpiSlot(dev, rec.curStage || cur);
        if (slot && slot.valid) {
          if (slot.x !== rec.dpi) { rec.dpi = slot.x; changed = true; }
          if (Array.isArray(rec.stageValues) && rec.stageValues[(rec.curStage || cur) - 1] !== slot.x) {
            rec.stageValues[(rec.curStage || cur) - 1] = slot.x; changed = true;
          }
        }

        /* 其余设置也从设备实时同步（3 秒轮询；值变了才重渲染）：
           LOD / 防抖(0xA9 偏移0) / 移动同步·直线·波纹(同块 2/6/8) / 休眠(A9 偏移4 或 B5 偏移2)
           / 传感器采样率(B5 偏移4) / 灯效(0x4C) / BHOP·DPI快捷(头部块) / 旋转(0xBD) / 动态曲线(0x1B30)
           / 虚拟偏移(0x1B48) / 改键前 5 键 —— 外部 HUB 改动后程序界面能跟上 */
        try {
          const pairOk = o => ((0x55 - h[5 + o]) & 0xff) === h[6 + o];
          if (pairOk(C.BHOP_OFF)) {
            const v = h[5 + C.BHOP_OFF];
            if ((rec.bhopRaw || 0) !== v) { rec.bhopRaw = v; changed = true; }
          }
          if (pairOk(C.DPI_TOGGLE_OFF)) {
            const v = h[5 + C.DPI_TOGGLE_OFF] ? 1 : 0;
            if (rec.dpiToggle !== v) { rec.dpiToggle = v; changed = true; }
          }
        } catch (e) {}
        try {
          const r = await P.ask(dev, 8, C.LOD_ADDR, 2, 700);
          if (r[1] === 0 && ((0x55 - r[5]) & 0xff) === r[6] && rec.lodRaw !== r[5]) { rec.lodRaw = r[5]; changed = true; }
        } catch (e) {}
        try {
          const r = await P.ask(dev, 8, C.CORRECT_ADDR, 10, 700);
          if (r[1] === 0) {
            const pick = off => ((0x55 - r[5 + off]) & 0xff) === r[6 + off] ? r[5 + off] : null;
            const d = pick(0);
            if (d != null && rec.debounce !== d) { rec.debounce = d; changed = true; }
            const setC = (k, v) => {
              if (v == null) return;
              const curC = rec.correct || {};
              if (curC[k] !== v) { rec.correct = Object.assign({}, curC, { [k]: v }); changed = true; }
            };
            setC('motionSync', pick(C.MOTION_SYNC_OFF));
            setC('linear', pick(C.LINEAR_OFF));
            setC('ripple', pick(C.RIPPLE_OFF));
            const slpA = pick(C.SLEEP_ADDR_A_OFF);
            if (slpA != null && rec.sleepUnits !== slpA) { rec.sleepUnits = slpA; changed = true; }
          }
        } catch (e) {}
        try {
          const r = await P.ask(dev, 8, C.SENSOR_ADDR, C.SENSOR_LEN, 700);
          if (r[1] === 0) {
            const s = r[5 + C.SENSOR_OFF], sc = r[6 + C.SENSOR_OFF];
            if (((0x55 - s) & 0xff) === sc && rec.sensor !== s) { rec.sensor = s; changed = true; }
            const slp = r[5 + C.SLEEP_ADDR_B_OFF], slpc = r[6 + C.SLEEP_ADDR_B_OFF];
            if (((0x55 - slp) & 0xff) === slpc && rec.sleepUnits !== slp) { rec.sleepUnits = slp; changed = true; }
          }
        } catch (e) {}
        try {
          const r = await P.ask(dev, 8, C.RGB_ADDR, C.RGB_LEN, 700);
          if (r[1] === 0) {
            const rgb = { mode: r[5], bright: r[7], speed: r[9], on: r[11] };
            const c = rec.rgb || {};
            if (c.mode !== rgb.mode || c.bright !== rgb.bright || c.speed !== rgb.speed || c.on !== rgb.on) { rec.rgb = rgb; changed = true; }
          }
        } catch (e) {}
        try {
          const v = await P.readRotate(dev);
          if (v) { const c = rec.rotate || {}; if (c.on !== v.on || c.angle !== v.angle) { rec.rotate = v; changed = true; } }
        } catch (e) {}
        try {
          const v = await P.readCurve(dev);
          if (v) { const c = rec.curve || {}; if (c.on !== v.on || c.mode !== v.mode) { rec.curve = v; changed = true; } }
        } catch (e) {}
        try {
          const v = await P.readVmOffset(dev);
          if (v) { const c = rec.vmOffset || {}; if (c.on !== v.on || c.y !== v.y) { rec.vmOffset = v; changed = true; } }
        } catch (e) {}
        try {
          const km = await P.readKeymap(dev, 5);
          if (km && km.length) {
            const sig = a => (a || []).map(k => `${k.type}:${k.code}:${k.ext || 0}:${k.valid ? 1 : 0}`).join(',');
            if (sig(rec.keymap) !== sig(km)) { rec.keymap = km; changed = true; }
          }
        } catch (e) {}
        if (changed) {
          S.save();
          /* 正在拖滑块/下拉时先不重绘（rec 已更新，失焦后的下一轮轮询会补渲染） */
          const ae = document.activeElement;
          const editing = ae && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName) && ae.closest && ae.closest('#deviceList');
          if (!editing) ATKApp.devices.renderDevices();
        }
        /* 档位被设备侧切走时提示一次（面板自己改档会先同步 rec，不会重复提示） */
        if (stageSwitched != null && slot && slot.valid) {
          U.toast(`DPI 已切到第 ${stageSwitched} 档 · ${slot.x}`);
        }
      } catch (e) {
        /* ===== 读失败：只有「持续读不到超过阈值」才判 L2 睡眠 ===== */
        rec.misses = (rec.misses || 0) + 1;
        const idle = Date.now() - (rec.lastOkAt || Date.now());
        if (idle >= C.sleepTimeoutFor(rec) && rec.misses >= C.SLEEP_MIN_MISSES && rec.status === 'online') {
          rec.status = 'sleep';
          S.save(); ATKApp.devices.renderDevices(); T.syncTrayIcon();
          const t = new Date().toLocaleTimeString('zh-CN', { hour12: false });
          U.toast(`[L2 ${t}] 鼠标进入睡眠`);
        }
      }
    }, LIVE_POLL_MS);
  }

  ATKApp.service = { notifyBattery, upsertKnown, refreshAll, connectHid, restartPolling, startLivePoll, setPanelVisible };
})(window);
