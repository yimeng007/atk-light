/* =========================================================
   devices.js —— 设备视图：视图模型 / 渲染 / 全部参数控件的写入交互
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});
  const C = ATKApp.config, S = ATKApp.store, P = ATKApp.protocol, H = ATKApp.hid;
  const U = ATKApp.ui;
  const state = S.state;

  let writeConfirmed = false;   // 本次运行是否已确认过「写入设备」
  /* 展开中的卡片 id：原来每次 renderDevices() 重建 innerHTML 就把展开态丢了，
     设备数据一刷新（电量 / 3 秒短轮询 / 30 秒全量）面板就自动收起。现在记住它。 */
  const expanded = new Set();

  /* 把「设备记录」映射成渲染用的视图模型 */
  function viewDevices() {
    return state.known.map(k => ({
      id: k.key,
      name: k.name,
      type: k.type || 'mouse',
      state: k.status === 'online' ? '在线' : (k.status === 'sleep' ? '睡眠' : '离线'),
      statusCls: k.status || 'offline',
      conn: (function () {
        /* 连接方式不能只看名字：本体经接收器无线连接时名字里没有 wireless/dongle。
           判据是「同 VID 下有没有接收器在线」—— 有接收器 → 走无线；没有 → 有线直连。 */
        if (k.status !== 'online') return k.conn || '';
        const vid = String(k.key || '').split(':')[0];
        const hasDongle = (state.known || []).some(o =>
          String(o.key || '').split(':')[0] === vid &&
          o.status === 'online' &&
          /dongle|wireless|receiver/i.test(o.name || ''));
        const selfIsDongle = /dongle|wireless|receiver/i.test(k.name || '');
        if (selfIsDongle) return '无线';
        return hasDongle ? '无线' : '有线';
      })(),
      rate: k.polling ? C.fmtHz(k.polling) : '',
      battery: k.battery,
      mv: k.mv || 0,
      charging: !!k.charging,
      expandable: k.type === 'mouse',
      polling: k.polling || 1000,
      dpi: k.dpi || 0,
      stage: k.curStage || 0,
      stages: (k.stageValues && k.stageValues.length) ? k.stageValues : [400, 800, 1600, 3200],
      sleepUnits: k.sleepUnits || 0,
      lodRaw: k.lodRaw || 0,
      debounce: (k.debounce == null ? null : k.debounce),
      rgb: k.rgb || null,
      maxStage: k.maxStage || (k.stageValues ? k.stageValues.length : 4),
      sensor: (k.sensor == null ? null : k.sensor),
      keymap: k.keymap || null,
      correct: k.correct || null,
      dpiToggle: (k.dpiToggle == null ? null : k.dpiToggle),
      bhopRaw: k.bhopRaw || 0,
      rotate: k.rotate || null,
      curve: k.curve || null,
      vmOffset: k.vmOffset || null
    }));
  }

  function renderDevices() {
    const list = U.$('deviceList');

    // 未知设备一律不显示：只有「首次成功读到数据」的设备才会进入 known
    if (!state.known.length) {
      list.innerHTML = `
      <div class="empty">
        <div class="empty-title">尚未记录设备</div>
        <div class="empty-sub">首次连接并成功读到数据后，这台设备才会被记住并留在列表里；之后断开则显示「睡眠 / 离线」。</div>
        <button class="hid-btn primary" id="emptyConnect">连接设备</button>
      </div>`;
      const b = U.$('emptyConnect');
      if (b) b.addEventListener('click', ATKApp.service.connectHid);
      return;
    }

    list.innerHTML = viewDevices().map(d => {
      const sub = [
        `<span class="pill ${U.esc(d.statusCls)}">${U.esc(d.state)}</span>`,
        `<span>${U.esc(d.conn)}</span>`,
        d.rate ? `<span class="sep">·</span><span>${U.esc(d.rate)}</span>` : '',
        (d.type === 'mouse' && d.stage) ? `<span class="sep">·</span><span>第 ${d.stage} 档</span>` : ''
      ].join('');

      /* 电量徽标：
         · 离线 → 「—」（数据是旧的，不再拿上次的 100% 糊弄）
         · 睡眠 → zzz；· 在线 → 百分比，悬停出「百分比 · mV · 充电状态」 */
      const batt = (() => {
        if (d.statusCls === 'offline')
          return `<div class="battery off" title="设备离线，无法读取电量"><span>—</span></div>`;
        if (d.statusCls === 'sleep')
          return `<div class="battery" title="设备睡眠中"><span>zzz</span></div>`;
        if (d.battery == null)
          return `<div class="battery" title="暂无电量数据"><span>—</span></div>`;
        const tip = [
          `${d.battery}%`,
          d.mv ? `${d.mv} mV` : '',
          d.charging ? '充电中' : '未充电'
        ].filter(Boolean).join(' · ');
        return `<div class="battery full" title="${U.esc(tip)}" style="border-style:solid">${d.battery}%</div>`;
      })();

      let body = '';
      if (d.expandable) {
        body = `
      <div class="card-body">
        <div class="field">
          <div class="field-head">
            <span class="field-label">轮询率 (Polling Rate)</span>
            <span class="field-value">${C.fmtHz(d.polling)} · ${1000 / d.polling >= 1 ? (1000 / d.polling) : ''}${1000 / d.polling >= 1 ? 'ms' : ''}</span>
          </div>
          <div class="seg" data-role="poll">
            ${C.POLL_OPTIONS.map(v => `<button data-hz="${v}" class="${v === d.polling ? 'active' : ''}">${C.labelHz(v)}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">灵敏度档位与微调 (DPI)</span>
            <span class="field-value">档位 ${d.stage || '—'}/${d.maxStage || 4} · ${d.dpi ? d.dpi + ' DPI' : '未读取'}</span>
          </div>
          <div class="seg" data-role="dpi">
            ${(d.stages || []).map((v, i) => `<button data-dpi="${v}" title="DPI${i + 1}" class="${(i + 1) === d.stage ? 'active' : ''}" ${((i + 1) <= d.maxStage) ? '' : 'disabled'}>${v || '—'}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">休眠时间 (Sleep Time)</span>
            <span class="field-value">${d.sleepUnits ? C.sleepLabel(d.sleepUnits) : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="sleep">
            ${C.SLEEP_OPTIONS.map(o => `<button data-units="${o.units}" class="${o.units === d.sleepUnits ? 'active' : ''}">${o.label}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">LOD 静默高度 (Silent Height)</span>
            <span class="field-value">${d.lodRaw ? C.lodMm(d.lodRaw).toFixed(1) + ' mm' : '未读取'}</span>
          </div>
          <div class="slider-wrap">
            <span class="edge">0.7</span>
            <input type="range" min="0.7" max="1.7" step="0.1" value="${d.lodRaw ? C.lodMm(d.lodRaw) : 1.0}" data-role="lod">
            <span class="edge">1.7</span>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">按键防抖 (Debounce)</span>
            <span class="field-value">${d.debounce != null ? d.debounce + ' ms' : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="debounce">
            ${C.DEBOUNCE_OPTIONS.map(v => `<button data-ms="${v}" class="${v === d.debounce ? 'active' : ''}">${v}ms</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">DPI 灯效 (Lighting)</span>
            <span class="field-value">${d.rgb ? ((C.RGB_MODES.find(m => m.v === d.rgb.mode) || {}).label || '未知') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="rgbmode">
            ${C.RGB_MODES.map(m => `<button data-mode="${m.v}" class="${d.rgb && d.rgb.mode === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
          <div class="seg tight" data-role="rgbbright">
            ${C.RGB_BRIGHT.map(m => `<button data-bright="${m.v}" class="${d.rgb && d.rgb.bright === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
          <div class="seg tight" data-role="rgbspeed">
            ${C.RGB_SPEED.map(m => `<button data-speed="${m.v}" class="${d.rgb && d.rgb.speed === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">传感器采样率 (Sensor Mode)</span>
            <span class="field-value">${d.sensor != null ? ((C.SENSOR_MODES.find(m => m.v === d.sensor) || {}).label || '未知(' + d.sensor + ')') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="sensor">
            ${C.SENSOR_MODES.map(m => `<button data-sensor="${m.v}" class="${d.sensor === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">传感器修正</span>
            <span class="field-value">${(() => {
              if (!d.correct) return '未读取';
              const names = { motionSync: '移动同步', linear: '直线修正', ripple: '波纹修正' };
              const parts = Object.keys(names).map(k =>
                d.correct[k] == null ? null : names[k] + (d.correct[k] ? ' 开' : ' 关'));
              return parts.filter(Boolean).join(' · ') || '未读取';
            })()}</span>
          </div>
          <div class="seg tight" data-role="correct">
            <button data-kind="motionSync" class="${d.correct && d.correct.motionSync ? 'active' : ''}">移动同步</button>
            <button data-kind="linear" class="${d.correct && d.correct.linear ? 'active' : ''}">直线修正</button>
            <button data-kind="ripple" class="${d.correct && d.correct.ripple ? 'active' : ''}">波纹修正</button>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">超远距离模式 / DPI 快捷切换</span>
            <span class="field-value">超远距离 本次连接有效 ·（重连复位）${d.dpiToggle != null ? ' · ' + (d.dpiToggle ? 'DPI快捷 开' : 'DPI快捷 关') : ''}</span>
          </div>
          <div class="seg tight" data-role="far">
            <button data-far="1">开启超远距离</button>
            <button data-far="0">关闭</button>
          </div>
          <div class="seg tight" data-role="dpitoggle">
            <button data-toggle="1" class="${d.dpiToggle ? 'active' : ''}">DPI 快捷切换 开</button>
            <button data-toggle="0" class="${d.dpiToggle === 0 ? 'active' : ''}">关</button>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">BHOP 滚轮防误触</span>
            <span class="field-value">${d.bhopRaw ? '开 · ' + C.bhopValue(d.bhopRaw) : '关'}</span>
          </div>
          <div class="seg tight" data-role="bhop">
            <button data-bhop-on="0" class="${d.bhopRaw ? '' : 'active'}">关</button>
            <button data-bhop-on="1" class="${d.bhopRaw ? 'active' : ''}">开</button>
          </div>
          <div class="slider-wrap">
            <span class="edge">${C.BHOP_MIN}</span>
            <input type="range" min="${C.BHOP_MIN}" max="${C.BHOP_MAX}" step="${C.BHOP_STEP}" value="${d.bhopRaw ? C.bhopValue(d.bhopRaw) : 100}" data-role="bhop-value">
            <span class="edge">${C.BHOP_MAX}</span>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">传感器旋转</span>
            <span class="field-value">${d.rotate ? (d.rotate.on ? '开' : '关') + (d.rotate.angle != null ? ' · ' + d.rotate.angle + '°' : '') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="rotate">
            <button data-rot-on="0" class="${d.rotate && d.rotate.on === 0 ? 'active' : ''}">关</button>
            <button data-rot-on="1" class="${d.rotate && d.rotate.on === 1 ? 'active' : ''}">开</button>
          </div>
          <div class="slider-wrap">
            <span class="edge">${C.ROTATE_MIN}°</span>
            <input type="range" min="${C.ROTATE_MIN}" max="${C.ROTATE_MAX}" step="1" value="${d.rotate && d.rotate.angle != null ? d.rotate.angle : 0}" data-role="rotate-angle">
            <span class="edge">${C.ROTATE_MAX}°</span>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">动态 DPI 曲线</span>
            <span class="field-value">${d.curve ? (d.curve.on ? '开' : '关') + (d.curve.mode != null ? ' · ' + ((C.CURVE_MODES.find(m => m.v === d.curve.mode) || {}).label || ('模式' + d.curve.mode)) : '') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="curve">
            <button data-curve-on="0" class="${d.curve && d.curve.on === 0 ? 'active' : ''}">关</button>
            <button data-curve-on="1" class="${d.curve && d.curve.on === 1 ? 'active' : ''}">开</button>
          </div>
          <div class="seg tight" data-role="curve-mode">
            ${C.CURVE_MODES.map(m => `<button data-curve-mode="${m.v}" class="${d.curve && d.curve.mode === m.v ? 'active' : ''}">${m.label}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">传感器虚拟偏移 (Y 轴)</span>
            <span class="field-value">${d.vmOffset ? (d.vmOffset.on ? '开' : '关') + (d.vmOffset.y != null ? ' · Y ' + d.vmOffset.y : '') : '未读取'}</span>
          </div>
          <div class="seg tight" data-role="vmoffset">
            <button data-vm-on="0" class="${d.vmOffset && d.vmOffset.on === 0 ? 'active' : ''}">关</button>
            <button data-vm-on="1" class="${d.vmOffset && d.vmOffset.on === 1 ? 'active' : ''}">开</button>
          </div>
          <div class="slider-wrap">
            <span class="edge">${C.VMOFFSET_MIN}</span>
            <input type="range" min="${C.VMOFFSET_MIN}" max="${C.VMOFFSET_MAX}" step="1" value="${d.vmOffset && d.vmOffset.y != null ? d.vmOffset.y : 0}" data-role="vmoffset-y">
            <span class="edge">${C.VMOFFSET_MAX}</span>
          </div>
        </div>

        <div class="field">
          <div class="field-head">
            <span class="field-label">按键映射</span>
            <span class="field-value">${d.keymap ? '可改 5 键' : '未读取'}</span>
          </div>
          <div class="keymap" data-role="keymap">
            ${d.keymap ? C.KEY_DISPLAY_ORDER.map(i => {
              const k = d.keymap[i];
              if (!k) return '';
              const cur = `${k.type}:${k.code}:${k.ext || 0}`;
              const known = C.KEY_ACTIONS.some(a => a.type === k.type && a.code === k.code && (a.ext || 0) === (k.ext || 0));
              return `<label class="keymap-row">
                <span class="keymap-name">${C.KEY_LABELS[k.index] || ('键' + k.index)}</span>
                <select class="keymap-sel" data-idx="${k.index}">
                  ${C.KEY_ACTIONS.map(a => `<option value="${a.type}:${a.code}:${a.ext}"${a.type === k.type && a.code === k.code && (a.ext || 0) === (k.ext || 0) ? ' selected' : ''}>${a.name}</option>`).join('')}
                  ${known ? '' : `<option value="${cur}" selected>未知 ${k.type}/${k.code}</option>`}
                </select>
                ${k.valid ? '' : '<span class="keymap-bad" title="校验不通过">!</span>'}
              </label>`;
            }).join('') : '<div class="keymap-empty">连接设备后读取</div>'}
          </div>
        </div>
      </div>`;
      }

      const openCls = (d.expandable && expanded.has(d.id)) ? ' open' : '';
      return `
    <article class="card ${d.expandable ? 'expandable' : ''}${openCls}" data-id="${U.esc(d.id)}" data-status="${U.esc(d.statusCls)}">
      <header class="card-head">
        <div class="dev-icon">${C.ICONS[d.type] || C.ICONS.mouse}</div>
        <div class="dev-meta">
          <div class="dev-name">${U.esc(d.name)}</div>
          <div class="dev-sub">${sub}</div>
        </div>
        ${batt}
      </header>
      ${body}
    </article>`;
    }).join('');

    // 展开/收起（状态记在 expanded 里，重绘后保持）
    list.querySelectorAll('.card.expandable .card-head').forEach(h => {
      h.addEventListener('click', () => {
        const card = h.parentElement;
        const open = card.classList.toggle('open');
        const id = card.dataset.id;
        if (open) expanded.add(id); else expanded.delete(id);
      });
    });

    /* 所有参数控件：写入前确认一次；写入后读回校验；异常则全量回读纠正显示 */
    list.querySelectorAll('[data-role]').forEach(box => {
      const card = box.closest('.card');
      const rec = state.known.find(x => x.key === card.dataset.id);
      if (!rec) return;
      const online = rec.status === 'online';
      const hid = H.handleFor(rec);

      // 第一次真正写设备前确认一次
      async function canWrite() {
        if (!online || !hid) return false;
        if (writeConfirmed) return true;
        const ok = await U.askConfirm({
          title: '即将写入设备',
          body: '接下来的改动会直接写入鼠标，改变实际参数。\n每次写入后都会自动读回校验。\n\n（本次运行只需确认一次）',
          okText: '继续',
          danger: false,
        });
        if (ok) writeConfirmed = true;
        else await ATKApp.service.refreshAll({ quiet: true });     // 取消 → 回到真实值
        return ok;
      }
      /* 写入异常时：先弹提示，再把真实值读回来（原来只 toast，界面会停在乐观更新值上） */
      function writeFailed(err, prefix) {
        U.toast((prefix || '写入失败：') + err.message);
        ATKApp.service.refreshAll({ quiet: true }).catch(() => {});
      }

      if (box.dataset.role === 'poll') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const hz = +b.dataset.hz;
          rec.polling = hz; S.save(); renderDevices();

          if (!(await canWrite())) { if (online && hid) return; U.toast(`未连接：仅记录 ${C.fmtHz(hz)}，未写入设备`); return; }
          try {
            const mask = C.POLL_TO_MASK[hz];
            await P.writeEeprom(hid, 0, [mask, (0x55 - mask) & 0xff]);
            const r = await P.ask(hid, 8, 0, 10);
            const real = C.POLL_MASK[r[5]] || null;
            if (real === hz) { rec.polling = real; U.toast(`已写入设备：${C.fmtHz(real)}`); }
            else { rec.polling = real || rec.polling; U.toast(`设备回报 ${real ? C.fmtHz(real) : '未知'}（写入可能未生效）`); }
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }

      if (box.dataset.role === 'dpi') {
        const btns = [...box.querySelectorAll('button')];
        btns.forEach((b, i) => b.addEventListener('click', async e => {
          e.stopPropagation();
          const dpi = +b.dataset.dpi;
          rec.dpi = dpi; rec.curStage = i + 1; S.save(); renderDevices();

          if (!(await canWrite())) { if (online && hid) return; U.toast(`未连接：仅记录第 ${i + 1} 档（${dpi}），未写入设备`); return; }
          try {
            // ① 数值不同才写槽位；② 无论是否相同，都要切到这一档（等价于 HUB 里「点板块」）
            const before = await P.readDpiSlot(hid, i + 1);
            if (!before || !before.valid || before.x !== dpi) await P.writeDpiSlot(hid, i + 1, dpi);
            await P.writeCurrentStage(hid, i + 1);

            const slot = await P.readDpiSlot(hid, i + 1);
            const cur = await P.ask(hid, 8, 0, 10);
            if (cur[1] === 0) rec.curStage = cur[9] + 1;   // 0 基 → 1 基

            if (slot && slot.valid) {
              rec.dpi = slot.x;
              if (rec.stageValues) rec.stageValues[i] = slot.x;
              U.toast(`已切到第 ${rec.curStage || i + 1} 档 · ${slot.x} DPI`);
            } else {
              U.toast('回读校验失败，该档可能未生效');
            }
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }

      if (box.dataset.role === 'sleep') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const units = +b.dataset.units;
          rec.sleepUnits = units; S.save(); renderDevices();

          if (!(await canWrite())) {
            if (online && hid) return;
            U.toast(`未连接：仅记录 ${C.sleepLabel(units)}，未写入设备`); return;
          }
          try {
            await P.writeSleepBlock(hid, C.SLEEP_ADDR_A, 10, C.SLEEP_ADDR_A_OFF, units);
            await P.writeSleepBlock(hid, C.SLEEP_ADDR_B, 6, C.SLEEP_ADDR_B_OFF, units);
            const back = await P.readSleep(hid);
            if (back != null) rec.sleepUnits = back;
            U.toast(back === units
              ? `已写入设备：休眠 ${C.sleepLabel(units)}`
              : `设备回报 ${back != null ? C.sleepLabel(back) : '未知'}（写入可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }

      /* LOD 静默高度：滑块松手即写 */
      if (box.dataset.role === 'lod') {
        box.addEventListener('click', e => e.stopPropagation());
        box.addEventListener('input', e => {
          const mm = +e.target.value;
          const fv = box.parentElement.querySelector('.field-value');
          if (fv) fv.textContent = mm.toFixed(1) + ' mm';
        });
        box.addEventListener('change', async e => {
          const raw = C.lodRaw(+e.target.value);
          rec.lodRaw = raw; S.save();
          if (!(await canWrite())) { if (online && hid) return; U.toast(`未连接：仅记录 LOD ${C.lodMm(raw).toFixed(1)}mm，未写入设备`); return; }
          try {
            await P.writeLod(hid, raw);
            const back = await P.readLod(hid);
            if (back != null) rec.lodRaw = back;
            U.toast(back === raw ? `已写入设备：LOD ${C.lodMm(raw).toFixed(1)}mm` : '设备回报与写入不一致，可能未生效');
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        });
      }

      /* 按键防抖 */
      if (box.dataset.role === 'debounce') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const ms = +b.dataset.ms;
          /* 与 ATK HUB 一致：低于 4ms 会弹警告（按键可能抖动/双击） */
          if (ms < 4 && ms !== rec.debounce) {
            const goOn = await U.askConfirm({
              title: '⚠ 防抖延迟过低',
              body: `过低的防抖延迟可能导致按键不稳定，出现误触或双击。\n\n建议设置在 4ms 或以上。\n\n确定要设为 ${ms}ms 吗？`,
              okText: `仍要设为 ${ms}ms`,
            });
            if (!goOn) { renderDevices(); return; }
          }
          rec.debounce = ms; S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast(`未连接：仅记录防抖 ${ms}ms，未写入设备`); return; }
          try {
            await P.writeDebounce(hid, ms);
            const back = await P.readDebounce(hid);
            if (back != null) rec.debounce = back;
            U.toast(back === ms ? `已写入设备：防抖 ${ms}ms` : `设备回报 ${back != null ? back + 'ms' : '未知'}（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }

      /* 灯效：模式 / 亮度 / 速度 共用一个写入口 */
      const RGB_ROLE_KEY = { rgbmode: 'mode', rgbbright: 'bright', rgbspeed: 'speed' };
      if (RGB_ROLE_KEY[box.dataset.role]) {
        const key = RGB_ROLE_KEY[box.dataset.role];
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const v = +b.dataset[key];
          rec.rgb = Object.assign({ mode: 0, bright: 0x80, speed: 0x03, on: 0 }, rec.rgb || {}, { [key]: v });
          if (key === 'mode') rec.rgb.on = v === 0 ? 0 : 1;
          S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录灯效，未写入设备'); return; }
          try {
            await P.writeRgb(hid, { [key]: v });
            const back = await P.readRgb(hid);
            if (back) rec.rgb = back;
            U.toast(back ? `已写入设备：${(C.RGB_MODES.find(m => m.v === back.mode) || { label: '?' }).label}` : '回读失败');
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }

      /* 传感器采样率 */
      if (box.dataset.role === 'sensor') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const v = +b.dataset.sensor;
          rec.sensor = v; S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录采样率模式，未写入设备'); return; }
          try {
            await P.writeSensor(hid, v);
            const back = await P.readSensor(hid);
            if (back != null) rec.sensor = back;
            U.toast(back === v ? `已写入设备：${(C.SENSOR_MODES.find(m => m.v === back) || { label: '?' }).label}` : `设备回报 ${back != null ? back : '未知'}（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }

      /* 三个修正开关：点一下切换 */
      if (box.dataset.role === 'correct') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const kind = b.dataset.kind;
          const on = !(rec.correct && rec.correct[kind]) ? 1 : 0;
          rec.correct = Object.assign({}, rec.correct || {}, { [kind]: on });
          S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录开关状态，未写入设备'); return; }
          try {
            await P.writeCorrect(hid, kind, on);
            const back = await P.readCorrect(hid);
            if (back) rec.correct = back;
            U.toast(back && back[kind] === on ? '已写入设备' : '设备回报与预期不同（可能未生效）');
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }

      /* 超远距离模式（独立命令 cmd=22）：纯运行时命令，不落盘、无法回读，重连即复位。
         做成「动作按钮」：不做 active 高亮、不用乐观更新，设备回 status=0 才算发送成功。 */
      if (box.dataset.role === 'far') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const on = +b.dataset.far;
          if (!(await canWrite())) { U.toast('未连接设备：无法发送超远距离命令'); return; }
          try {
            const ok = await P.writeFarMode(hid, on);
            U.toast(ok
              ? `已发送：超远距离 ${on ? '开启' : '关闭'}（本次连接有效，重新连接会复位）`
              : '设备未确认发送（可能未生效）');
          } catch (err) { writeFailed(err, '发送失败：'); }
        }));
      }

      /* DPI 快捷切换（头部偏移 8） */
      if (box.dataset.role === 'dpitoggle') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const on = +b.dataset.toggle;
          rec.dpiToggle = on; S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录 DPI 快捷切换，未写入设备'); return; }
          try {
            await P.writeDpiToggle(hid, on);
            const h = await P.ask(hid, 8, 0, 10);
            const back = h[1] === 0 && ((0x55 - h[13]) & 0xff) === h[14] ? (h[13] ? 1 : 0) : null;
            if (back != null) rec.dpiToggle = back;
            U.toast(back === on ? `已写入设备：DPI 快捷切换 ${on ? '开' : '关'}` : `设备回报 ${back != null ? back : '未知'}（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }

      /* BHOP 滚轮防误触：开关 + 数值（值 ÷10 存设备，关=0） */
      if (box.dataset.role === 'bhop') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const on = +b.dataset.bhopOn;
          const curVal = rec.bhopRaw ? C.bhopValue(rec.bhopRaw) : 100;
          rec.bhopRaw = on ? C.bhopRaw(curVal) : 0; S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录 BHOP 防误触，未写入设备'); return; }
          try {
            await P.writeBhop(hid, on, curVal);
            const back = await P.readBhop(hid);
            if (back != null) rec.bhopRaw = back;
            U.toast(back != null && (back > 0) === !!on
              ? `已写入设备：BHOP 滚轮防误触 ${back ? '开 · ' + C.bhopValue(back) : '关'}`
              : `设备回报 ${back != null ? back : '未知'}（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }
      if (box.dataset.role === 'bhop-value') {
        box.addEventListener('click', e => e.stopPropagation());
        box.addEventListener('input', e => {
          const fv = box.parentElement.querySelector('.field-value');
          if (fv) fv.textContent = rec.bhopRaw ? '开 · ' + e.target.value : '关';
        });
        box.addEventListener('change', async e => {
          if (!rec.bhopRaw) { U.toast('请先开启 BHOP 滚轮防误触'); renderDevices(); return; }
          const val = +e.target.value;
          rec.bhopRaw = C.bhopRaw(val); S.save();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录 BHOP 数值，未写入设备'); return; }
          try {
            await P.writeBhop(hid, true, val);
            const back = await P.readBhop(hid);
            if (back != null) rec.bhopRaw = back;
            U.toast(back != null && back > 0 ? `已写入设备：BHOP 防误触 ${C.bhopValue(back)}` : '设备回报与写入不一致，可能未生效');
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        });
      }

      /* 传感器旋转：开关 + 角度（-30°..30°） */
      if (box.dataset.role === 'rotate') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const on = +b.dataset.rotOn;
          rec.rotate = Object.assign({ angle: 0, on: 0 }, rec.rotate || {}, { on }); S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录传感器旋转开关，未写入设备'); return; }
          try {
            await P.writeRotate(hid, { on });
            const back = await P.readRotate(hid);
            if (back) rec.rotate = Object.assign({}, rec.rotate, back);
            U.toast(back && back.on === on ? `已写入设备：传感器旋转 ${on ? '开' : '关'}` : `设备回报 ${back ? back.on : '未知'}（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }
      if (box.dataset.role === 'rotate-angle') {
        box.addEventListener('click', e => e.stopPropagation());
        box.addEventListener('input', e => {
          const fv = box.parentElement.querySelector('.field-value');
          if (fv && rec.rotate) fv.textContent = (rec.rotate.on ? '开' : '关') + ' · ' + e.target.value + '°';
        });
        box.addEventListener('change', async e => {
          const angle = +e.target.value;
          rec.rotate = Object.assign({ angle: 0, on: 0 }, rec.rotate || {}, { angle }); S.save();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录旋转角度，未写入设备'); return; }
          try {
            await P.writeRotate(hid, { angle });
            const back = await P.readRotate(hid);
            if (back) rec.rotate = Object.assign({}, rec.rotate, back);
            U.toast(back && back.angle === angle ? `已写入设备：传感器旋转 ${angle}°` : `设备回报 ${back ? back.angle : '未知'}°（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        });
      }

      /* 动态 DPI 曲线：开关 + 模式（经典/自然） */
      if (box.dataset.role === 'curve') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const on = +b.dataset.curveOn;
          rec.curve = Object.assign({ mode: 0, on: 0 }, rec.curve || {}, { on }); S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录动态 DPI 曲线开关，未写入设备'); return; }
          try {
            await P.writeCurve(hid, { on });
            const back = await P.readCurve(hid);
            if (back) rec.curve = Object.assign({}, rec.curve, back);
            U.toast(back && back.on === on ? `已写入设备：动态 DPI 曲线 ${on ? '开' : '关'}` : `设备回报 ${back ? back.on : '未知'}（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }
      if (box.dataset.role === 'curve-mode') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const mode = +b.dataset.curveMode;
          rec.curve = Object.assign({ mode: 0, on: 0 }, rec.curve || {}, { mode }); S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录动态 DPI 曲线模式，未写入设备'); return; }
          try {
            await P.writeCurve(hid, { mode });
            const back = await P.readCurve(hid);
            if (back) rec.curve = Object.assign({}, rec.curve, back);
            const label = (C.CURVE_MODES.find(m => m.v === mode) || {}).label || mode;
            U.toast(back && back.mode === mode ? `已写入设备：动态 DPI 曲线 · ${label}` : `设备回报 ${back ? back.mode : '未知'}（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }

      /* 传感器虚拟偏移：开关 + Y 偏移（-100..100） */
      if (box.dataset.role === 'vmoffset') {
        box.querySelectorAll('button').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const on = +b.dataset.vmOn;
          rec.vmOffset = Object.assign({ y: 0, on: 0 }, rec.vmOffset || {}, { on }); S.save(); renderDevices();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录虚拟偏移开关，未写入设备'); return; }
          try {
            await P.writeVmOffset(hid, { on });
            const back = await P.readVmOffset(hid);
            if (back) rec.vmOffset = Object.assign({}, rec.vmOffset, back);
            U.toast(back && back.on === on ? `已写入设备：传感器虚拟偏移 ${on ? '开' : '关'}` : `设备回报 ${back ? back.on : '未知'}（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        }));
      }
      if (box.dataset.role === 'vmoffset-y') {
        box.addEventListener('click', e => e.stopPropagation());
        box.addEventListener('input', e => {
          const fv = box.parentElement.querySelector('.field-value');
          if (fv && rec.vmOffset) fv.textContent = (rec.vmOffset.on ? '开' : '关') + ' · Y ' + e.target.value;
        });
        box.addEventListener('change', async e => {
          const y = +e.target.value;
          rec.vmOffset = Object.assign({ y: 0, on: 0 }, rec.vmOffset || {}, { y }); S.save();
          if (!(await canWrite())) { if (online && hid) return; U.toast('未连接：仅记录虚拟偏移 Y，未写入设备'); return; }
          try {
            await P.writeVmOffset(hid, { y });
            const back = await P.readVmOffset(hid);
            if (back) rec.vmOffset = Object.assign({}, rec.vmOffset, back);
            U.toast(back && back.y === y ? `已写入设备：虚拟偏移 Y ${y}` : `设备回报 ${back ? back.y : '未知'}（可能未生效）`);
          } catch (err) { writeFailed(err); }
          S.save(); renderDevices();
        });
      }

      /* 按键映射：5 键下拉。写入后立刻回读校验，不靠乐观更新 */
      if (box.dataset.role === 'keymap') {
        box.querySelectorAll('select').forEach(sel => {
          sel.addEventListener('click', e => e.stopPropagation());
          sel.addEventListener('change', async e => {
            e.stopPropagation();
            const idx = +sel.dataset.idx;
            const [type, code, ext] = sel.value.split(':').map(Number);

            /* 左键是主按键：改成别的会让「点击」失效，单独做一次强确认 */
            if (idx === 0 && !(type === 1 && code === 1)) {
              const target = C.keyActionName(type, code, ext);
              const okKey = await U.askConfirm({
                title: '⚠ 左键是鼠标主按键',
                body: `把「左键」改成「${target}」之后：\n\n· 按左键不再执行「点击」\n· 选中、拖动、确认等操作会受影响\n· 有些界面会变得难以操作\n\n改错了可以回到这个下拉再改回来。`,
                okText: `仍要改成「${target}」`,
              });
              if (!okKey) { renderDevices(); return; }
            }

            if (!(await canWrite())) { renderDevices(); return; }
            try {
              const ok = await P.writeKey(hid, idx, type, code, ext || 0);
              if (!ok) { U.toast('设备未确认写入（可能未生效）'); renderDevices(); return; }
              const fresh = await P.readKeymap(hid, 5);
              if (fresh) { rec.keymap = fresh; S.save(); }
              U.toast(`已写入：${C.KEY_LABELS[idx] || ('键' + idx)} → ${C.keyActionName(type, code, ext)}`);
            } catch (err) { writeFailed(err); }
            renderDevices();
          });
        });
      }
    });
  }

  ATKApp.devices = { viewDevices, renderDevices };
})(window);
