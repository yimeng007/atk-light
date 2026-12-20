/* =========================================================
   ATK-Light 面板 · 拉板网页演示
   界面与文案照程序界面还原；设备数据为示例值，交互只改本地状态。
   ========================================================= */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const root = document.documentElement;

  /* ---------- 图标（同 js/config.js） ---------- */
  const ICONS = {
    mouse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="6.5" y="2.8" width="11" height="18.4" rx="5.5"/><path d="M12 6.4v3.2"/></svg>',
    keyboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="2.2" y="6.4" width="19.6" height="11.2" rx="2.6"/><path d="M6 10.2h.01M9.4 10.2h.01M12.8 10.2h.01M16.2 10.2h.01M18.6 10.2h.01M6 13.6h.01M8.6 13.6h.01M11.2 13.6h.01M13.8 13.6h.01M16.4 13.6h.01M18.6 13.6h.01"/></svg>',
    audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4.2 14.5v-2.9a7.8 7.8 0 0 1 15.6 0v2.9"/><rect x="2.4" y="14" width="4" height="6.4" rx="2"/><rect x="17.6" y="14" width="4" height="6.4" rx="2"/></svg>'
  };

  /* ---------- 枚举 / 格式化（同 js/config.js） ---------- */
  const POLL_OPTIONS = [125, 250, 500, 1000, 2000, 4000, 8000];
  const labelHz = v => v >= 1000 ? (v / 1000) + 'K' : String(v);
  const fmtHz = v => v + ' Hz';
  const SLEEP_OPTIONS = [
    { label: '30秒', units: 3 }, { label: '1分', units: 6 }, { label: '2分', units: 12 }, { label: '3分', units: 18 },
    { label: '5分', units: 30 }, { label: '20分', units: 120 }, { label: '25分', units: 150 }, { label: '30分', units: 180 }
  ];
  const sleepLabel = u => {
    const hit = SLEEP_OPTIONS.find(o => o.units === u);
    if (hit) return hit.label;
    return u ? (u / 6).toFixed(1).replace('.0', '') + '分' : '—';
  };
  const LOD_MIN_MM = 0.7, LOD_MAX_MM = 1.7;
  const lodToRaw = mm => Math.max(1, Math.min(11, Math.round(1 + (mm - LOD_MIN_MM) * 10)));
  const lodToMm = raw => +(LOD_MIN_MM + (raw - 1) * 0.1).toFixed(1);
  const DEBOUNCE_OPTIONS = [0, 1, 2, 4, 8, 15, 20];
  const RGB_MODES = [{ label: '关闭', v: 0 }, { label: '常亮', v: 1 }, { label: '呼吸', v: 2 }];
  const RGB_BRIGHT = [{ label: '最暗', v: 0x10 }, { label: '中等', v: 0x80 }, { label: '最亮', v: 0xFF }];
  const RGB_SPEED = [{ label: '最慢', v: 0x01 }, { label: '中等', v: 0x03 }, { label: '最快', v: 0x05 }];
  const SENSOR_MODES = [
    { label: '基础模式', v: 0 }, { label: '绝鲨竞技', v: 1 }, { label: '绝鲨竞技 MAX', v: 2 }
  ];
  const BHOP_MIN = 100, BHOP_MAX = 1000, BHOP_STEP = 10;
  const bhopValue = raw => raw ? raw * 10 : 0;
  const ROTATE_MIN = -30, ROTATE_MAX = 30;
  const CURVE_MODES = [{ label: '经典', v: 0 }, { label: '自然', v: 1 }];
  const VMOFFSET_MIN = -100, VMOFFSET_MAX = 100;
  const KEY_LABELS = ['左键', '右键', '中键', '后退', '前进'];
  const KEY_DISPLAY_ORDER = [0, 1, 2, 4, 3];
  const KEY_ACTIONS = [
    { type: 1, code: 0, ext: 0, name: '禁用' },
    { type: 1, code: 1, ext: 0, name: '左键' },
    { type: 1, code: 2, ext: 0, name: '右键' },
    { type: 1, code: 4, ext: 0, name: '中键' },
    { type: 1, code: 8, ext: 0, name: '后退' },
    { type: 1, code: 16, ext: 0, name: '前进' },
    { type: 2, code: 1, ext: 0, name: 'DPI 循环' }
  ];
  const keyActionName = (type, code, ext) => {
    const a = KEY_ACTIONS.find(x => x.type === type && x.code === code && (x.ext || 0) === (ext || 0));
    return a ? a.name : `${type}/${code}${ext ? '/' + ext : ''}`;
  };

  /* ---------- 示例数据（不连接真实设备） ---------- */
  function makeDevices() {
    return [
      {
        id: '373b:4728', name: 'Wireless mouse 8k dongle-L', type: 'mouse',
        status: 'online', conn: '无线', rate: '1000 Hz', battery: 100, mv: 0, charging: false,
        expandable: false,
        polling: 0, dpi: 0, stage: 0, stages: [], maxStage: 0, sleepUnits: 0, lodRaw: 0,
        debounce: null, rgb: null, sensor: null, keymap: null, correct: null, dpiToggle: null,
        bhopRaw: 0, rotate: null, curve: null, vmOffset: null
      },
      {
        id: '373b:1286', name: 'ATK X1 ULTIMATE 2.0+', type: 'mouse',
        status: 'online', conn: '无线', rate: '1000 Hz', battery: 87, mv: 3940, charging: false,
        expandable: true,
        polling: 1000, dpi: 1700, stage: 3, stages: [400, 800, 1700, 3200], maxStage: 4,
        sleepUnits: 6, lodRaw: 11, debounce: 4,
        rgb: { mode: 1, bright: 0xFF, speed: 0x03, on: 1 },
        sensor: 0,
        correct: { motionSync: 1, linear: 1, ripple: 1 },
        dpiToggle: 1,
        bhopRaw: 50,
        rotate: { on: 1, angle: 5 },
        curve: { on: 1, mode: 1 },
        vmOffset: { on: 1, y: 10 },
        keymap: [
          { index: 0, type: 1, code: 1, ext: 0, valid: true },
          { index: 1, type: 1, code: 2, ext: 0, valid: true },
          { index: 2, type: 1, code: 4, ext: 0, valid: true },
          { index: 4, type: 1, code: 16, ext: 0, valid: true },
          { index: 3, type: 1, code: 8, ext: 0, valid: true }
        ]
      }
    ];
  }

  const state = {
    theme: 'dark',
    glass: true,
    autoStart: true,
    fullNotify: true,
    lowNotify: true,
    interval: 30,
    lowThreshold: 20,
    trayStyle: 'ring',
    pinned: false,
    devices: makeDevices()
  };
  const openSet = new Set(['373b:1286']);

  /* ---------- 通用 UI ---------- */
  let toastTimer;
  function toast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  function askConfirm({ title, body, okText = '确定修改', danger = true }) {
    return new Promise(resolve => {
      const mask = $('modalMask'), t = $('modalTitle'), b = $('modalBody'), ok = $('modalOk'), cancel = $('modalCancel');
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
    const t = state.theme === 'system'
      ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : state.theme;
    root.dataset.theme = t;
    $('settingsHint').textContent =
      `${state.theme === 'system' ? '跟随系统' : (state.theme === 'dark' ? '暗色模式' : '亮色模式')} · ${state.interval === 0 ? '仅弹窗' : state.interval + ' 分钟轮询'}`;
  }

  function switchView(v) {
    $('view-devices').classList.toggle('active', v === 'devices');
    $('view-settings').classList.toggle('active', v === 'settings');
    if (v === 'settings') { syncSettingsUI(); applyTheme(); }
  }

  /* ---------- 设备卡片渲染 ---------- */
  function batteryHtml(d) {
    if (d.status === 'offline') return '<div class="battery" title="设备离线，无法读取电量"><span>—</span></div>';
    if (d.status === 'sleep') return '<div class="battery" title="设备睡眠中"><span>zzz</span></div>';
    if (d.battery == null) return '<div class="battery" title="暂无电量数据"><span>—</span></div>';
    const tip = [`${d.battery}%`, d.mv ? `${d.mv} mV` : '', d.charging ? '充电中' : '未充电'].filter(Boolean).join(' · ');
    return `<div class="battery full" title="${tip}" style="border-style:solid">${d.battery}%</div>`;
  }

  function cardBodyHtml(d) {
    return `
      <div class="card-body">
        <div class="field">
          <div class="field-head">
            <span class="field-label">轮询率 (Polling Rate)</span>
            <span class="field-value">${fmtHz(d.polling)}${1000 / d.polling >= 1 ? ' · ' + (1000 / d.polling) + 'ms' : ''}</span>
          </div>
          <div class="seg" data-role="poll">
            ${POLL_OPTIONS.map(v => `<button type="button" data-hz="${v}" class="${v === d.polling ? 'active' : ''}">${labelHz(v)}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">灵敏度档位与微调 (DPI)</span>
            <span class="field-value">档位 ${d.stage || '—'}/${d.maxStage || 4} · ${d.dpi ? d.dpi + ' DPI' : '未读取'}</span>
          </div>
          <div class="seg" data-role="dpi">
            ${(d.stages || []).map((v, i) => `<button type="button" data-dpi="${v}" title="DPI${i + 1}" class="${(i + 1) === d.stage ? 'active' : ''}" ${((i + 1) <= d.maxStage) ? '' : 'disabled'}>${v || '—'}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">休眠时间 (Sleep Time)</span>
            <span class="field-value">${d.sleepUnits ? sleepLabel(d.sleepUnits) : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="sleep">
            ${SLEEP_OPTIONS.map(o => `<button type="button" data-units="${o.units}" class="${o.units === d.sleepUnits ? 'active' : ''}">${o.label}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">LOD 静默高度 (Silent Height)</span>
            <span class="field-value">${d.lodRaw ? lodToMm(d.lodRaw).toFixed(1) + ' mm' : '未读取'}</span>
          </div>
          <div class="slider-wrap">
            <span class="edge">0.7</span>
            <input type="range" min="0.7" max="1.7" step="0.1" value="${d.lodRaw ? lodToMm(d.lodRaw) : 1.0}" data-role="lod" aria-label="LOD 静默高度（毫米）">
            <span class="edge">1.7</span>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">按键防抖 (Debounce)</span>
            <span class="field-value">${d.debounce != null ? d.debounce + ' ms' : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="debounce">
            ${DEBOUNCE_OPTIONS.map(v => `<button type="button" data-ms="${v}" class="${v === d.debounce ? 'active' : ''}">${v}ms</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">DPI 灯效 (Lighting)</span>
            <span class="field-value">${d.rgb ? ((RGB_MODES.find(m => m.v === d.rgb.mode) || {}).label || '未知') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="rgbmode">
            ${RGB_MODES.map(m => `<button type="button" data-mode="${m.v}" class="${d.rgb && d.rgb.mode === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
          <div class="seg tight" data-role="rgbbright">
            ${RGB_BRIGHT.map(m => `<button type="button" data-bright="${m.v}" class="${d.rgb && d.rgb.bright === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
          <div class="seg tight" data-role="rgbspeed">
            ${RGB_SPEED.map(m => `<button type="button" data-speed="${m.v}" class="${d.rgb && d.rgb.speed === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">传感器采样率 (Sensor Mode)</span>
            <span class="field-value">${d.sensor != null ? ((SENSOR_MODES.find(m => m.v === d.sensor) || {}).label || '未知(' + d.sensor + ')') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="sensor">
            ${SENSOR_MODES.map(m => `<button type="button" data-sensor="${m.v}" class="${d.sensor === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">传感器修正</span>
            <span class="field-value">${(() => {
              if (!d.correct) return '未读取';
              const names = { motionSync: '移动同步', linear: '直线修正', ripple: '波纹修正' };
              const parts = Object.keys(names).map(k => d.correct[k] == null ? null : names[k] + (d.correct[k] ? ' 开' : ' 关'));
              return parts.filter(Boolean).join(' · ') || '未读取';
            })()}</span>
          </div>
          <div class="seg tight" data-role="correct">
            <button type="button" data-kind="motionSync" class="${d.correct && d.correct.motionSync ? 'active' : ''}">移动同步</button>
            <button type="button" data-kind="linear" class="${d.correct && d.correct.linear ? 'active' : ''}">直线修正</button>
            <button type="button" data-kind="ripple" class="${d.correct && d.correct.ripple ? 'active' : ''}">波纹修正</button>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">超远距离模式 / DPI 快捷切换</span>
            <span class="field-value">超远距离 本次连接有效 ·（重连复位）${d.dpiToggle != null ? ' · ' + (d.dpiToggle ? 'DPI快捷 开' : 'DPI快捷 关') : ''}</span>
          </div>
          <div class="seg tight" data-role="far">
            <button type="button" data-far="1">开启超远距离</button>
            <button type="button" data-far="0">关闭</button>
          </div>
          <div class="seg tight" data-role="dpitoggle">
            <button type="button" data-toggle="1" class="${d.dpiToggle ? 'active' : ''}">DPI 快捷切换 开</button>
            <button type="button" data-toggle="0" class="${d.dpiToggle === 0 ? 'active' : ''}">关</button>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">BHOP 滚轮防误触</span>
            <span class="field-value">${d.bhopRaw ? '开 · ' + bhopValue(d.bhopRaw) : '关'}</span>
          </div>
          <div class="seg tight" data-role="bhop">
            <button type="button" data-bhop-on="0" class="${d.bhopRaw ? '' : 'active'}">关</button>
            <button type="button" data-bhop-on="1" class="${d.bhopRaw ? 'active' : ''}">开</button>
          </div>
          <div class="slider-wrap">
            <span class="edge">${BHOP_MIN}</span>
            <input type="range" min="${BHOP_MIN}" max="${BHOP_MAX}" step="${BHOP_STEP}" value="${d.bhopRaw ? bhopValue(d.bhopRaw) : 100}" data-role="bhop-value" aria-label="BHOP 滚轮防误触阈值">
            <span class="edge">${BHOP_MAX}</span>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">传感器旋转</span>
            <span class="field-value">${d.rotate ? (d.rotate.on ? '开' : '关') + (d.rotate.angle != null ? ' · ' + d.rotate.angle + '°' : '') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="rotate">
            <button type="button" data-rot-on="0" class="${d.rotate && d.rotate.on === 0 ? 'active' : ''}">关</button>
            <button type="button" data-rot-on="1" class="${d.rotate && d.rotate.on === 1 ? 'active' : ''}">开</button>
          </div>
          <div class="slider-wrap">
            <span class="edge">${ROTATE_MIN}°</span>
            <input type="range" min="${ROTATE_MIN}" max="${ROTATE_MAX}" step="1" value="${d.rotate && d.rotate.angle != null ? d.rotate.angle : 0}" data-role="rotate-angle" aria-label="传感器旋转角度">
            <span class="edge">${ROTATE_MAX}°</span>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">动态 DPI 曲线</span>
            <span class="field-value">${d.curve ? (d.curve.on ? '开' : '关') + (d.curve.mode != null ? ' · ' + ((CURVE_MODES.find(m => m.v === d.curve.mode) || {}).label || ('模式' + d.curve.mode)) : '') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="curve">
            <button type="button" data-curve-on="0" class="${d.curve && d.curve.on === 0 ? 'active' : ''}">关</button>
            <button type="button" data-curve-on="1" class="${d.curve && d.curve.on === 1 ? 'active' : ''}">开</button>
          </div>
          <div class="seg tight" data-role="curve-mode">
            ${CURVE_MODES.map(m => `<button type="button" data-curve-mode="${m.v}" class="${d.curve && d.curve.mode === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">传感器虚拟偏移 (Y 轴)</span>
            <span class="field-value">${d.vmOffset ? (d.vmOffset.on ? '开' : '关') + (d.vmOffset.y != null ? ' · Y ' + d.vmOffset.y : '') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="vmoffset">
            <button type="button" data-vm-on="0" class="${d.vmOffset && d.vmOffset.on === 0 ? 'active' : ''}">关</button>
            <button type="button" data-vm-on="1" class="${d.vmOffset && d.vmOffset.on === 1 ? 'active' : ''}">开</button>
          </div>
          <div class="slider-wrap">
            <span class="edge">${VMOFFSET_MIN}</span>
            <input type="range" min="${VMOFFSET_MIN}" max="${VMOFFSET_MAX}" step="1" value="${d.vmOffset && d.vmOffset.y != null ? d.vmOffset.y : 0}" data-role="vmoffset-y" aria-label="传感器虚拟偏移 Y 轴">
            <span class="edge">${VMOFFSET_MAX}</span>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">按键映射</span>
            <span class="field-value">${d.keymap ? '可改 5 键' : '未读取'}</span>
          </div>
          <div class="keymap" data-role="keymap">
            ${d.keymap ? KEY_DISPLAY_ORDER.map(i => {
              const k = d.keymap.find(x => x.index === i);
              if (!k) return '';
              const cur = `${k.type}:${k.code}:${k.ext || 0}`;
              const known = KEY_ACTIONS.some(a => a.type === k.type && a.code === k.code && (a.ext || 0) === (k.ext || 0));
              return `<label class="keymap-row">
                <span class="keymap-name">${KEY_LABELS[k.index] || ('键' + k.index)}</span>
                <select class="keymap-sel" data-idx="${k.index}" aria-label="${KEY_LABELS[k.index] || ('键' + k.index)}映射">
                  ${KEY_ACTIONS.map(a => `<option value="${a.type}:${a.code}:${a.ext}"${a.type === k.type && a.code === k.code && (a.ext || 0) === (k.ext || 0) ? ' selected' : ''}>${a.name}</option>`).join('')}
                  ${known ? '' : `<option value="${cur}" selected>未知 ${k.type}/${k.code}</option>`}
                </select>
                ${k.valid ? '' : '<span class="keymap-bad" title="校验不通过">!</span>'}
              </label>`;
            }).join('') : '<div class="keymap-empty">连接设备后读取</div>'}
          </div>
        </div>
      </div>`;
  }

  function renderDevices() {
    const list = $('deviceList');
    if (!state.devices.length) {
      list.innerHTML = `
        <div class="empty">
          <div class="empty-title">尚未记录设备</div>
          <div class="empty-sub">首次连接并成功读到数据后，这台设备才会被记住并留在列表里；之后断开则显示「睡眠 / 离线」。</div>
          <button class="hid-btn primary" id="emptyConnect" type="button">连接设备</button>
        </div>`;
      return;
    }
    list.innerHTML = state.devices.map(d => {
      const sub = [
        `<span class="pill ${d.status}">${d.status === 'online' ? '在线' : (d.status === 'sleep' ? '睡眠' : '离线')}</span>`,
        `<span>${d.conn}</span>`,
        d.rate ? `<span class="sep">·</span><span>${d.rate}</span>` : '',
        (d.expandable && d.stage) ? `<span class="sep">·</span><span>第 ${d.stage} 档</span>` : ''
      ].join('');
      const openCls = (d.expandable && openSet.has(d.id)) ? ' open' : '';
      return `
      <article class="card ${d.expandable ? 'expandable' : ''}${openCls}" data-id="${d.id}" data-status="${d.status}">
        <header class="card-head">
          <div class="dev-icon">${ICONS[d.type] || ICONS.mouse}</div>
          <div class="dev-meta">
            <div class="dev-name">${d.name}</div>
            <div class="dev-sub">${sub}</div>
          </div>
          ${batteryHtml(d)}
        </header>
        ${d.expandable ? cardBodyHtml(d) : ''}
      </article>`;
    }).join('');
  }

  function deviceOf(el) {
    const card = el.closest('.card');
    if (!card) return null;
    return state.devices.find(x => x.id === card.dataset.id) || null;
  }

  /* ---------- 设备控件交互（事件委托） ---------- */
  const list = $('deviceList');

  list.addEventListener('click', async e => {
    const connectBtn = e.target.closest('#emptyConnect');
    if (connectBtn) { restoreDevices(); return; }

    const head = e.target.closest('.card.expandable .card-head');
    if (head && !e.target.closest('button, select, input, a')) {
      const card = head.closest('.card');
      const open = card.classList.toggle('open');
      if (open) openSet.add(card.dataset.id); else openSet.delete(card.dataset.id);
      return;
    }

    const btn = e.target.closest('button');
    const box = btn && btn.closest('[data-role]');
    if (!box) return;
    const d = deviceOf(btn);
    if (!d) return;
    const role = box.dataset.role;

    if (role === 'poll') {
      const hz = +btn.dataset.hz;
      d.polling = hz; renderDevices();
      toast(`已写入设备：${fmtHz(hz)}（演示）`);
    } else if (role === 'dpi') {
      const idx = [...box.querySelectorAll('button')].indexOf(btn);
      const v = +btn.dataset.dpi;
      d.dpi = v; d.stage = idx + 1; renderDevices();
      toast(`已切到第 ${d.stage} 档 · ${v} DPI（演示）`);
    } else if (role === 'sleep') {
      const units = +btn.dataset.units;
      d.sleepUnits = units; renderDevices();
      toast(`已写入设备：休眠 ${sleepLabel(units)}（演示）`);
    } else if (role === 'debounce') {
      const ms = +btn.dataset.ms;
      if (ms < 4 && ms !== d.debounce) {
        const goOn = await askConfirm({
          title: '⚠ 防抖延迟过低',
          body: `过低的防抖延迟可能导致按键不稳定，出现误触或双击。\n\n建议设置在 4ms 或以上。\n\n确定要设为 ${ms}ms 吗？`,
          okText: `仍要设为 ${ms}ms`
        });
        if (!goOn) { renderDevices(); return; }
      }
      d.debounce = ms; renderDevices();
      toast(`已写入设备：防抖 ${ms}ms（演示）`);
    } else if (role === 'rgbmode') {
      const v = +btn.dataset.mode;
      d.rgb = Object.assign({ mode: 0, bright: 0x80, speed: 0x03, on: 0 }, d.rgb || {}, { mode: v, on: v === 0 ? 0 : 1 });
      renderDevices();
      toast(`已写入设备：灯效 ${(RGB_MODES.find(m => m.v === v) || { label: '?' }).label}（演示）`);
    } else if (role === 'rgbbright') {
      const v = +btn.dataset.bright;
      d.rgb = Object.assign({ mode: 0, bright: 0x80, speed: 0x03, on: 0 }, d.rgb || {}, { bright: v });
      renderDevices();
      toast('已写入设备：灯效亮度已更新（演示）');
    } else if (role === 'rgbspeed') {
      const v = +btn.dataset.speed;
      d.rgb = Object.assign({ mode: 0, bright: 0x80, speed: 0x03, on: 0 }, d.rgb || {}, { speed: v });
      renderDevices();
      toast('已写入设备：灯效速度已更新（演示）');
    } else if (role === 'sensor') {
      const v = +btn.dataset.sensor;
      d.sensor = v; renderDevices();
      toast(`已写入设备：${(SENSOR_MODES.find(m => m.v === v) || { label: '?' }).label}（演示）`);
    } else if (role === 'correct') {
      const kind = btn.dataset.kind;
      d.correct = Object.assign({}, d.correct || {}, { [kind]: d.correct && d.correct[kind] ? 0 : 1 });
      renderDevices();
      toast('已写入设备：传感器修正已更新（演示）');
    } else if (role === 'far') {
      const on = +btn.dataset.far;
      toast(`已发送：超远距离 ${on ? '开启' : '关闭'}（本次连接有效，重新连接会复位）（演示）`);
    } else if (role === 'dpitoggle') {
      const on = +btn.dataset.toggle;
      d.dpiToggle = on; renderDevices();
      toast(`已写入设备：DPI 快捷切换 ${on ? '开' : '关'}（演示）`);
    } else if (role === 'bhop') {
      const on = +btn.dataset.bhopOn;
      const curVal = d.bhopRaw ? bhopValue(d.bhopRaw) : 100;
      d.bhopRaw = on ? Math.round(curVal / 10) : 0; renderDevices();
      toast(`已写入设备：BHOP 滚轮防误触 ${d.bhopRaw ? '开 · ' + bhopValue(d.bhopRaw) : '关'}（演示）`);
    } else if (role === 'rotate') {
      const on = +btn.dataset.rotOn;
      d.rotate = Object.assign({ angle: 0, on: 0 }, d.rotate || {}, { on }); renderDevices();
      toast(`已写入设备：传感器旋转 ${on ? '开' : '关'}（演示）`);
    } else if (role === 'curve') {
      const on = +btn.dataset.curveOn;
      d.curve = Object.assign({ mode: 0, on: 0 }, d.curve || {}, { on }); renderDevices();
      toast(`已写入设备：动态 DPI 曲线 ${on ? '开' : '关'}（演示）`);
    } else if (role === 'curve-mode') {
      const mode = +btn.dataset.curveMode;
      d.curve = Object.assign({ mode: 0, on: 0 }, d.curve || {}, { mode }); renderDevices();
      const label = (CURVE_MODES.find(m => m.v === mode) || {}).label || mode;
      toast(`已写入设备：动态 DPI 曲线 · ${label}（演示）`);
    } else if (role === 'vmoffset') {
      const on = +btn.dataset.vmOn;
      d.vmOffset = Object.assign({ y: 0, on: 0 }, d.vmOffset || {}, { on }); renderDevices();
      toast(`已写入设备：传感器虚拟偏移 ${on ? '开' : '关'}（演示）`);
    }
  });

  list.addEventListener('input', e => {
    const fv = e.target.closest('.field') && e.target.closest('.field').querySelector('.field-value');
    const d = deviceOf(e.target);
    if (e.target.matches('input[data-role="lod"]')) {
      if (fv) fv.textContent = (+e.target.value).toFixed(1) + ' mm';
    } else if (e.target.matches('input[data-role="bhop-value"]')) {
      if (fv && d) fv.textContent = d.bhopRaw ? '开 · ' + e.target.value : '关';
    } else if (e.target.matches('input[data-role="rotate-angle"]')) {
      if (fv && d && d.rotate) fv.textContent = (d.rotate.on ? '开' : '关') + ' · ' + e.target.value + '°';
    } else if (e.target.matches('input[data-role="vmoffset-y"]')) {
      if (fv && d && d.vmOffset) fv.textContent = (d.vmOffset.on ? '开' : '关') + ' · Y ' + e.target.value;
    }
  });

  list.addEventListener('change', async e => {
    const el = e.target;
    if (el.matches('input[data-role="lod"]')) {
      const d = deviceOf(el);
      if (!d) return;
      const raw = lodToRaw(+el.value);
      d.lodRaw = raw; renderDevices();
      toast(`已写入设备：LOD ${lodToMm(raw).toFixed(1)}mm（演示）`);
      return;
    }
    if (el.matches('input[data-role="bhop-value"]')) {
      const d = deviceOf(el);
      if (!d) return;
      if (!d.bhopRaw) { toast('请先开启 BHOP 滚轮防误触'); renderDevices(); return; }
      d.bhopRaw = Math.round((+el.value) / 10); renderDevices();
      toast(`已写入设备：BHOP 防误触 ${bhopValue(d.bhopRaw)}（演示）`);
      return;
    }
    if (el.matches('input[data-role="rotate-angle"]')) {
      const d = deviceOf(el);
      if (!d) return;
      const angle = +el.value;
      d.rotate = Object.assign({ angle: 0, on: 0 }, d.rotate || {}, { angle }); renderDevices();
      toast(`已写入设备：传感器旋转 ${angle}°（演示）`);
      return;
    }
    if (el.matches('input[data-role="vmoffset-y"]')) {
      const d = deviceOf(el);
      if (!d) return;
      const y = +el.value;
      d.vmOffset = Object.assign({ y: 0, on: 0 }, d.vmOffset || {}, { y }); renderDevices();
      toast(`已写入设备：虚拟偏移 Y ${y}（演示）`);
      return;
    }
    if (el.matches('select.keymap-sel')) {
      const d = deviceOf(el);
      if (!d) return;
      const idx = +el.dataset.idx;
      const [type, code, ext] = el.value.split(':').map(Number);
      if (idx === 0 && !(type === 1 && code === 1)) {
        const target = keyActionName(type, code, ext);
        const okKey = await askConfirm({
          title: '⚠ 左键是鼠标主按键',
          body: `把「左键」改成「${target}」之后：\n\n· 按左键不再执行「点击」\n· 选中、拖动、确认等操作会受影响\n· 有些界面会变得难以操作\n\n改错了可以回到这个下拉再改回来。`,
          okText: `仍要改成「${target}」`
        });
        if (!okKey) { renderDevices(); return; }
      }
      const k = d.keymap && d.keymap.find(x => x.index === idx);
      if (k) { k.type = type; k.code = code; k.ext = ext || 0; }
      renderDevices();
      toast(`已写入：${KEY_LABELS[idx] || ('键' + idx)} → ${keyActionName(type, code, ext)}（演示）`);
    }
  });

  /* ---------- 设置页 ---------- */
  function syncSettingsUI() {
    $('tgAutoStart').setAttribute('aria-checked', String(!!state.autoStart));
    $('tgFull').setAttribute('aria-checked', String(!!state.fullNotify));
    $('tgLow').setAttribute('aria-checked', String(!!state.lowNotify));
    document.querySelectorAll('#segTheme button').forEach(b => b.classList.toggle('active', b.dataset.v === state.theme));
    document.querySelectorAll('#segInterval button').forEach(b => b.classList.toggle('active', +b.dataset.v === state.interval));
    document.querySelectorAll('#segTrayStyle button').forEach(b => b.classList.toggle('active', b.dataset.v === state.trayStyle));
    document.querySelectorAll('#segThreshold button').forEach(b => b.classList.toggle('active', +b.dataset.v === state.lowThreshold));
  }

  function updateKnownHint() {
    const el = $('knownHint');
    const n = state.devices.length;
    el.textContent = n
      ? `已记录 ${n} 台设备。在线时实时显示，断开后显示「睡眠」（枚举到但无应答）或「离线」（完全枚举不到）。`
      : '首次连接成功读到数据后才会被记住；之后断开显示「睡眠 / 离线」。';
  }

  function updateHidStatus() {
    const n = state.devices.length;
    const online = state.devices.filter(d => d.status === 'online').length;
    $('hidStatus').textContent = n ? `已记录 ${n} 台 · 在线 ${online} 台` : '未连接 · 尚未记录设备';
  }

  function syncPinUI() {
    const b = $('btnPin');
    const on = !!state.pinned;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.title = on ? '已固定：点外面不收起（点击取消）' : '固定面板：点外面不收起';
    b.textContent = on ? '📌 已固定' : '📌 固定面板';
  }

  function restoreDevices() {
    state.devices = makeDevices();
    openSet.clear();
    openSet.add('373b:1286');
    renderDevices();
    updateKnownHint();
    updateHidStatus();
    toast('已连接 2 台设备（演示）');
  }

  function bindSettings() {
    const bindToggle = (id, key, label) => {
      $(id).addEventListener('click', () => {
        state[key] = !state[key];
        $(id).setAttribute('aria-checked', String(!!state[key]));
        toast(`${label}：${state[key] ? '开' : '关'}（演示）`);
      });
    };
    bindToggle('tgAutoStart', 'autoStart', '开机自启动');
    bindToggle('tgFull', 'fullNotify', '满电通知');
    bindToggle('tgLow', 'lowNotify', '低电量通知');

    document.querySelectorAll('#segTheme button').forEach(b => b.addEventListener('click', () => {
      state.theme = b.dataset.v; syncSettingsUI(); applyTheme();
      toast(`外观：${b.textContent.trim()}（演示）`);
    }));
    document.querySelectorAll('#segTrayStyle button').forEach(b => b.addEventListener('click', () => {
      state.trayStyle = b.dataset.v; syncSettingsUI(); root.dataset.tray = state.trayStyle;
      toast(`托盘图标：${b.textContent.trim()}（演示）`);
    }));
    document.querySelectorAll('#segInterval button').forEach(b => b.addEventListener('click', () => {
      state.interval = +b.dataset.v; syncSettingsUI(); applyTheme();
      toast(`轮询间隔：${b.textContent.trim()}（演示）`);
    }));
    document.querySelectorAll('#segThreshold button').forEach(b => b.addEventListener('click', () => {
      state.lowThreshold = +b.dataset.v; syncSettingsUI();
      toast(`低电量阈值：${state.lowThreshold}%（演示）`);
    }));

    document.querySelectorAll('[data-test]').forEach(b => b.addEventListener('click', () => {
      toast(`已发送测试通知（${b.dataset.test === 'full' ? '满电通知' : '低电量通知'}）（演示）`);
    }));

    $('btnRefresh').addEventListener('click', () => { renderDevices(); toast('已刷新（演示）'); });

    $('btnClear').addEventListener('click', async () => {
      if (!state.devices.length) { toast('没有可清除的记录'); return; }
      const ok = await askConfirm({
        title: '清除设备记录',
        body: '清除后会忘掉所有已记录的设备，下次连接前列表是空的。\n（不会改动鼠标里的任何设置）',
        okText: '清除'
      });
      if (!ok) return;
      state.devices = []; openSet.clear();
      renderDevices(); updateKnownHint(); updateHidStatus();
      toast('已清除设备记录（演示）');
    });

    $('btnFactory').addEventListener('click', async () => {
      const d = state.devices.find(x => x.expandable) || state.devices[0];
      if (!d) { toast('未连接设备：请先连接鼠标'); return; }
      const ok = await askConfirm({
        title: '⚠ 恢复出厂设置',
        body: '将把下面这些写入鼠标，立即生效：\n\n· 按键映射 → 左 / 右 / 中 / 后退 / 前进\n· 轮询率 → 1000 Hz\n· LOD 静默高度 → 最低档（6）\n· DPI 四档 → 400 / 800 / 1600 / 3200\n· 灯效 → 呼吸模式 / 中等亮度 / 关闭\n· 传感器修正 → 只保留移动同步，直线与波纹关闭\n\n休眠、防抖、传感器采样率不受影响。\n\n这些出厂值是我在官方 HUB 里点「重置」后逐字节对比出来的，不是猜的。',
        okText: '确认恢复'
      });
      if (!ok) return;
      d.polling = 1000;
      d.lodRaw = 6;
      d.stages = [400, 800, 1600, 3200];
      d.dpi = 400; d.stage = 1;
      d.rgb = { mode: 2, bright: 0x80, speed: 3, on: 0 };
      d.correct = { motionSync: 1, linear: 0, ripple: 0 };
      if (d.keymap) {
        const map = { 0: [1, 1], 1: [1, 2], 2: [1, 4], 3: [1, 8], 4: [1, 16] };
        d.keymap.forEach(k => { const m = map[k.index]; if (m) { k.type = m[0]; k.code = m[1]; k.ext = 0; } });
      }
      renderDevices();
      toast('已恢复出厂设置（按键/轮询/LOD/DPI/灯效/修正）（演示）');
    });

    $('btnHid').addEventListener('click', async () => {
      /* 演示页只调用 WebHID 查看设备信息，不发送任何写入报文。
         filters 参数：ATK 厂商 0x373B + 协议主通道 0xFF02/2、设备识别通道 0xFF04/2，另加厂商兜底 */
      const status = $('hidStatus');
      if (!('hid' in navigator)) {
        status.textContent = '当前浏览器不支持 WebHID，请用 Chrome / Edge';
        toast('当前浏览器不支持 WebHID（需 Chrome / Edge，HTTPS 或 localhost）');
        return;
      }
      try {
        const picked = await navigator.hid.requestDevice({
          filters: [
            { vendorId: 0x373B, usagePage: 0xFF02, usage: 2 },
            { vendorId: 0x373B, usagePage: 0xFF04, usage: 2 },
            { vendorId: 0x373B }
          ]
        });
        if (!picked || !picked.length) {
          status.textContent = '未选择设备（演示：不读取也不写入任何数据）';
          return;
        }
        const dev = picked[0];
        const hex = n => '0x' + n.toString(16).toUpperCase().padStart(4, '0');
        status.textContent = `已选择：${dev.productName || 'HID 设备'}（${hex(dev.vendorId)}:${hex(dev.productId)}）· 仅查看设备信息，不发送写入报文`;
        toast(`已选择设备：${dev.productName || 'HID 设备'}（演示只读）`);
      } catch (err) {
        const name = err && err.name;
        const msg = name === 'NotFoundError'
          ? '已取消选择（未选中设备）'
          : name === 'NotAllowedError'
            ? '需要用户点击按钮才能弹出设备选择框'
            : (err && err.message) || '已取消';
        status.textContent = '未连接：' + msg;
      }
    });

    $('btnBack').addEventListener('click', () => switchView('devices'));
    $('btnSettings').addEventListener('click', () => switchView('settings'));

    $('btnPin').addEventListener('click', () => {
      state.pinned = !state.pinned;
      syncPinUI();
      toast(state.pinned ? '已固定：点外面不收起' : '已取消固定：点外面收起');
    });

    $('btnQuit').addEventListener('click', () => {
      toast('演示：应用已退出——点右下角托盘图标可重新拉出');
      setTimeout(() => setPanelOpen(false), 520);
    });

    const chkGlass = $('chkGlass');
    if (chkGlass) {
      chkGlass.checked = state.glass;
      chkGlass.addEventListener('change', () => {
        state.glass = chkGlass.checked;
        root.dataset.glass = state.glass ? '1' : '0';
        toast(`亚克力玻璃：${state.glass ? '开' : '关'}（演示）`);
      });
    }
  }

  /* ---------- 入场演示提示 ----------
     已确认：只关本次（刷新后会再出现）
     不再提示：localStorage 记住（本浏览器不再自动弹出）
     左下角「ⓘ 演示提示」：随时手动再次打开 */
  const GATE_NEVER_KEY = 'atk-light-panel-demo-never';
  function initDemoGate() {
    const gate = $('demoGate');
    if (!gate) return;
    const showGate = () => {
      gate.hidden = false;
      const ack = $('btnDemoAck');
      if (ack) ack.focus();
    };
    let never = false;
    try { never = localStorage.getItem(GATE_NEVER_KEY) === '1'; } catch (e) { never = false; }
    // ?gate=0 可跳过入场提示（方便直接预览/分享某个界面状态）
    if (new URLSearchParams(location.search).get('gate') === '0') never = true;
    if (never) gate.hidden = true; else showGate();

    $('btnDemoAck').addEventListener('click', () => { gate.hidden = true; });
    $('btnDemoNever').addEventListener('click', () => {
      try { localStorage.setItem(GATE_NEVER_KEY, '1'); } catch (e) {}
      gate.hidden = true;
    });
    const again = $('btnDemoTip');
    if (again) again.addEventListener('click', showGate);
  }

  /* ---------- 彩蛋：左右两块自动漂浮的大光斑（不跟随鼠标） ----------
     右下橙色 + 左下蓝色各自沿椭圆缓慢移动 + 轻微呼吸；减弱动效偏好时静止在默认位置 */
  function initAmbientOrb() {
    const orbs = [
      { el: $('ambientOrb'),  cx: 0.80, cy: 0.64, ax: 0.08, axMax: 115, ay: 0.10, ayMax: 90, speed: 0.55, phase: 0,   breath: 0.9, bAmp: 0.05 },
      { el: $('ambientOrbB'), cx: 0.10, cy: 0.88, ax: 0.07, axMax: 105, ay: 0.07, ayMax: 65, speed: 0.45, phase: 1.9, breath: 0.7, bAmp: 0.05 }
    ].filter(o => o.el);
    if (!orbs.length) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let start = 0;
    const step = now => {
      if (!start) start = now;
      const t = (now - start) / 1000;
      const W = innerWidth, H = innerHeight;
      for (const o of orbs) {
        const ang = t * o.speed + o.phase;
        const x = W * o.cx + Math.min(W * o.ax, o.axMax) * Math.cos(ang);
        const y = H * o.cy + Math.min(H * o.ay, o.ayMax) * Math.sin(ang);
        const s = 1 + o.bAmp * Math.sin(t * o.breath + o.phase);
        o.el.style.setProperty('--gx', x.toFixed(1) + 'px');
        o.el.style.setProperty('--gy', y.toFixed(1) + 'px');
        o.el.style.setProperty('--gs', s.toFixed(3));
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------- 拉板：托盘 / 外部点击 / Esc ---------- */
  let panelOpen = true;
  function setPanelOpen(open) {
    panelOpen = open;
    document.body.classList.toggle('panel-closed', !open);
    document.body.classList.toggle('is-open', open);
    const t = $('btnTogglePanel');
    if (t) {
      t.textContent = open ? '收起面板' : '拉出面板';
      t.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    const tray = $('trayBtn');
    if (tray) tray.setAttribute('aria-pressed', open ? 'true' : 'false');
  }

  $('trayBtn').addEventListener('click', () => setPanelOpen(!panelOpen));
  $('btnTogglePanel').addEventListener('click', () => setPanelOpen(!panelOpen));
  $('btnOpenSettingsDemo').addEventListener('click', () => { setPanelOpen(true); switchView('settings'); });

  document.addEventListener('click', e => {
    const gate = $('demoGate');
    if (gate && !gate.hidden) return;            // 演示弹窗显示时，不响应「点外面收起」
    if (!panelOpen || state.pinned) return;
    const t = e.target;
    if (t instanceof Element) {
      // 面板内控件点击后常常重渲染，目标节点已脱离 DOM —— 不算「点外面」
      if (!t.isConnected) return;
      if (t.closest('.demo-gate, .panel, .taskbar, .intro-actions, .intro a')) return;
    }
    setPanelOpen(false);
  });

  document.addEventListener('keydown', e => {
    const gate = $('demoGate');
    if (e.key === 'Escape' && panelOpen && $('modalMask').hidden && (!gate || gate.hidden)) setPanelOpen(false);
  });

  /* ---------- 任务栏时钟 ---------- */
  function updateClock() {
    const now = new Date();
    const date = `${now.getMonth() + 1}/${now.getDate()}`;
    const time = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
    $('tbClock').innerHTML = `${date}<br>${time}`;
  }
  updateClock();
  setInterval(updateClock, 30000);

  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (state.theme === 'system') applyTheme();
  });

  /* ---------- 初始化 ---------- */
  /* 可选直达参数：?view=settings / ?theme=light|dark|system（方便分享某个界面状态） */
  const qs = new URLSearchParams(location.search);
  if (['system', 'dark', 'light'].includes(qs.get('theme'))) state.theme = qs.get('theme');
  root.dataset.tray = state.trayStyle;
  root.dataset.glass = state.glass ? '1' : '0';
  renderDevices();
  bindSettings();
  syncPinUI();
  syncSettingsUI();
  applyTheme();
  updateKnownHint();
  updateHidStatus();
  setPanelOpen(true);
  if (qs.get('view') === 'settings') switchView('settings');
  initDemoGate();
  initAmbientOrb();
})();
