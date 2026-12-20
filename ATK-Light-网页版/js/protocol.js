/* =========================================================
   protocol.js —— ATK 协议层（帧 / 校验 / EEPROM 读写原语）

   布局与写入序列只在已测鼠标（ATK X1 ULTIMATE 2.0+）上逐字节实测确认；
   其他型号不保证一致，不要照抄。新增设备的协议常量放 config.js，
   读写原语照现有模式加在本文件；步骤与代码落点见 docs/适配新设备.md →「新配置落在哪」。
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});
  const C = ATKApp.config;

  /* 设备是否带指定 usagePage 的 ATK 协议通道（usage 固定为 2） */
  function hasChannel(dev, page) {
    return dev.collections.some(c => c.usagePage === page && c.usage === 2);
  }

  /* 常见帧布局（16 字节）：
     [0]=cmd [1]=status(回包) [2]=addrHi [3]=addrLo [4]=len [5..14]=data [15]=crc
     crc = 0x55 − (8 + Σframe[0..14]) & 0xFF（8 为固定盐） */
  function checksum(frame) {
    let sum = 8;
    for (let i = 0; i < 15; i++) sum += frame[i];
    return (0x55 - (sum & 0xFF)) & 0xFF;
  }
  function frame(cmd, addr = 0, len = 0) {
    const f = new Uint8Array(16);
    f[0] = cmd; f[4] = len;
    /* 设备地址字段是大端：[2]=高字节、[3]=低字节（HUB 网页版实测确认） */
    f[2] = (addr >> 8) & 0xFF; f[3] = addr & 0xFF;
    f[15] = checksum(f);
    return f;
  }

  /* inputreport 事件的数据是 DataView —— 用 byteOffset/byteLength 取视图范围，不假设它覆盖整个 buffer */
  function reportBytes(ev) {
    const dv = ev.data;
    return new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
  }

  /* 发一条已构造好的帧，按 cmd + 地址（大端，0 表示不校验）匹配回包 */
  function askFrame(dev, frameBytes, cmd, addr = 0, timeout = 800) {
    return new Promise((resolve, reject) => {
      const h = ev => {
        if (ev.reportId !== 8) return;
        const d = reportBytes(ev);
        if (d[0] !== cmd) return;
        if (addr && (((d[2] << 8) | d[3]) !== addr)) return;
        clearTimeout(t);
        dev.removeEventListener('inputreport', h);
        resolve(d);
      };
      const t = setTimeout(() => {
        dev.removeEventListener('inputreport', h);
        reject(new Error('超时'));
      }, timeout);
      dev.addEventListener('inputreport', h);
      dev.sendReport(8, frameBytes).catch(err => {
        clearTimeout(t);
        dev.removeEventListener('inputreport', h);
        reject(err);
      });
    });
  }

  /* 发一条命令并等回包（按 cmd + addr 构造帧） */
  function ask(dev, cmd, addr = 0, len = 0, timeout = 700) {
    return askFrame(dev, frame(cmd, addr, len), cmd, addr, timeout);
  }

  /* 写 EEPROM：cmd=7，数据 + 每字段 CRC（0x55 − 值）由调用方拼好 */
  async function writeEeprom(dev, addr, bytes) {
    const f = frame(7, addr, bytes.length);
    bytes.slice(0, 10).forEach((b, i) => { f[5 + i] = b & 0xff; });
    f[15] = checksum(f);
    const r = await askFrame(dev, f, 7, addr, 800);
    return r[1] === 0;
  }

  /* 通用：发一条带数据的命令（cmd 任意），等 status=0 的回包 */
  async function sendCmd(dev, cmd, addr, data) {
    const f = frame(cmd, addr, data.length);
    data.slice(0, 10).forEach((b, i) => { f[5 + i] = b & 0xff; });
    f[15] = checksum(f);
    const r = await askFrame(dev, f, cmd, addr, 800);
    return r[1] === 0;
  }

  /* ---------- EEPROM 分块读写（设备单次最多 10 字节） ---------- */
  async function readBytes(dev, addr, len) {
    const out = [];
    for (let off = 0; off < len; off += 10) {
      const n = Math.min(10, len - off);
      const r = await ask(dev, 8, addr + off, n, 1200);
      if (r[1] !== 0) throw new Error('读失败 @0x' + (addr + off).toString(16).toUpperCase());
      for (let i = 0; i < n; i++) out.push(r[5 + i]);
    }
    return out;
  }
  async function writeBytes(dev, addr, buf) {
    for (let off = 0; off < buf.length; off += 10) {
      const slice = buf.slice(off, off + 10);
      if (!await writeEeprom(dev, addr + off, slice)) return false;
    }
    return true;
  }

  /* ---------- 改键表 ---------- */
  async function readKeymap(dev, count = C.KEYMAP_COUNT) {
    const raw = await readBytes(dev, C.KEYMAP_ADDR, count * C.KEY_BYTES);
    const keys = [];
    for (let i = 0; i < count; i++) {
      const b = raw.slice(i * 4, i * 4 + 4);
      const sum = b[0] + b[1] + b[2];
      keys.push({
        index: i, type: b[0], code: b[1], ext: b[2], crc: b[3],
        valid: ((0x55 - (sum & 0xff)) & 0xff) === b[3]
      });
    }
    return keys;
  }
  /* 写单个键：只写该键 4 字节（与 HUB 改键写入一致，地址 = 0x0060 + 键序号×4） */
  async function writeKey(dev, index, type, code, ext = 0) {
    if (index < 0 || index >= C.KEYMAP_COUNT) throw new Error('键位越界');
    const sum = (type + code + ext) & 0xff;
    const buf = [type & 0xff, code & 0xff, ext & 0xff, (0x55 - sum) & 0xff];
    return writeEeprom(dev, C.KEYMAP_ADDR + index * C.KEY_BYTES, buf);
  }

  /* ---------- DPI 槽位解码：[xLo][xHi][yLo][yHi][ex][crc]，DPI = 原值 + 1 ---------- */
  function decodeDpiSlot(b) {
    const x = b[0] | (b[1] << 8);
    const y = b[2] | (b[3] << 8);
    const ex = b[4];
    let sum = 0; for (let i = 0; i < 5; i++) sum += b[i];
    const valid = ((0x55 - (sum & 0xff)) & 0xff) === b[5];
    return { valid, x: x + 1, y: y + 1, ex };
  }
  async function readDpiSlot(dev, stage) {
    const addr = C.dpiAddr(stage);
    try {
      const r = await ask(dev, 8, addr, C.DPI_SLOT);
      if (r[1] !== 0) return null;
      return decodeDpiSlot(Array.from(r.slice(5, 5 + C.DPI_SLOT)));
    } catch (e) { return null; }
  }
  /* 写某一档 DPI：编码值 = DPI − 1，X/Y 相同，crc = 0x55 − Σ(b0..b4) */
  async function writeDpiSlot(dev, stage, dpi) {
    const addr = C.dpiAddr(stage);
    const raw = Math.max(0, Math.round(dpi) - 1);
    const buf = [raw & 0xff, (raw >> 8) & 0xff, raw & 0xff, (raw >> 8) & 0xff, 0x00];
    let sum = 0; buf.forEach(v => sum += v);
    buf.push((0x55 - (sum & 0xff)) & 0xff);
    return writeEeprom(dev, addr, buf);
  }
  /* 切换当前档：写 addr=0 的 currentDpi（偏移 4，CRC 在 5）；设备/HUB 用 0 基编号 */
  async function writeCurrentStage(dev, stage) {
    const r = await ask(dev, 8, 0, 10);
    if (r[1] !== 0) return false;
    const buf = Array.from(r.slice(5, 15));
    const raw = Math.max(0, stage - 1);
    buf[4] = raw & 0xff;
    buf[5] = (0x55 - raw) & 0xff;
    return writeEeprom(dev, 0, buf);
  }

  /* ---------- 休眠时间 ---------- */
  /* 读休眠时间（先 A 块 0x00A9，再 B 块 0x00B5） */
  async function readSleep(dev) {
    const blocks = [[C.SLEEP_ADDR_A, 10, C.SLEEP_ADDR_A_OFF], [C.SLEEP_ADDR_B, 6, C.SLEEP_ADDR_B_OFF]];
    for (const [addr, len, off] of blocks) {
      try {
        const r = await ask(dev, 8, addr, len);
        if (r[1] === 0) {
          const v = r[5 + off], c = r[5 + off + 1];
          if (((0x55 - v) & 0xff) === c) return v;
        }
      } catch (e) {}
    }
    return null;
  }
  /* 写休眠时间：读原块 → 改值+CRC → 写回（两处都写） */
  async function writeSleepBlock(dev, addr, len, off, units) {
    const r = await ask(dev, 8, addr, len);
    if (r[1] !== 0) return false;
    const buf = Array.from(r.slice(5, 5 + len));
    buf[off] = units & 0xff;
    buf[off + 1] = (0x55 - units) & 0xff;
    return writeEeprom(dev, addr, buf);
  }

  /* 通用：读整块 → 只改指定偏移（并自动补 CRC）→ 写回，保留同块内其他字段 */
  async function editBlock(dev, addr, len, patches) {
    const r = await ask(dev, 8, addr, len);
    if (r[1] !== 0) return false;
    const buf = Array.from(r.slice(5, 5 + len));
    for (const [off, val] of patches) {
      buf[off] = val & 0xff;
      if (off + 1 < len) buf[off + 1] = (0x55 - val) & 0xff;
    }
    return writeEeprom(dev, addr, buf);
  }

  /* ---------- 各字段读写（都走 editBlock，保留同块其他字段） ---------- */
  async function readLod(dev) {
    try {
      const r = await ask(dev, 8, C.LOD_ADDR, 2);
      if (r[1] !== 0) return null;
      return ((0x55 - r[5]) & 0xff) === r[6] ? r[5] : null;
    } catch (e) { return null; }
  }
  const writeLod = (dev, raw) => editBlock(dev, C.LOD_ADDR, 2, [[0, raw]]);

  async function readDebounce(dev) {
    try {
      const r = await ask(dev, 8, C.DEBOUNCE_ADDR, C.DEBOUNCE_LEN);
      if (r[1] !== 0) return null;
      return ((0x55 - r[5]) & 0xff) === r[6] ? r[5] : null;
    } catch (e) { return null; }
  }
  /* 防抖只改 0x00A9 偏移 0；偏移 2 是移动同步，不能一起写 */
  const writeDebounce = (dev, ms) => editBlock(dev, C.DEBOUNCE_ADDR, C.DEBOUNCE_LEN, [[0, ms]]);

  async function readRgb(dev) {
    try {
      const r = await ask(dev, 8, C.RGB_ADDR, C.RGB_LEN);
      if (r[1] !== 0) return null;
      return { mode: r[5], bright: r[7], speed: r[9], on: r[11] };
    } catch (e) { return null; }
  }
  async function writeRgb(dev, patch) {
    const cur = await readRgb(dev);
    if (!cur) return false;
    const mode = patch.mode != null ? patch.mode : cur.mode;
    const bright = patch.bright != null ? patch.bright : cur.bright;
    const speed = patch.speed != null ? patch.speed : cur.speed;
    const on = mode === 0 ? 0 : 1;
    return editBlock(dev, C.RGB_ADDR, C.RGB_LEN, [[0, mode], [2, bright], [4, speed], [6, on]]);
  }

  /* 传感器采样率：0x00B5 块的偏移 4（同一块里偏移 2 是休眠值） */
  async function readSensor(dev) {
    try {
      const r = await ask(dev, 8, C.SENSOR_ADDR, C.SENSOR_LEN);
      if (r[1] !== 0) return null;
      const v = r[5 + C.SENSOR_OFF], c = r[5 + C.SENSOR_OFF + 1];
      return ((0x55 - v) & 0xff) === c ? v : null;
    } catch (e) { return null; }
  }
  const writeSensor = (dev, mode) => editBlock(dev, C.SENSOR_ADDR, C.SENSOR_LEN, [[C.SENSOR_OFF, mode]]);

  /* 三个修正开关同居 0x00A9 块：移动同步[2] / 直线修正[6] / 波纹修正[8] */
  const CORRECT_OFF = { motionSync: C.MOTION_SYNC_OFF, linear: C.LINEAR_OFF, ripple: C.RIPPLE_OFF };
  async function readCorrect(dev) {
    try {
      const r = await ask(dev, 8, C.CORRECT_ADDR, 10);
      if (r[1] !== 0) return null;
      const pick = off => ((0x55 - r[5 + off]) & 0xff) === r[6 + off] ? r[5 + off] : null;
      const c = { motionSync: pick(CORRECT_OFF.motionSync), linear: pick(CORRECT_OFF.linear), ripple: pick(CORRECT_OFF.ripple) };
      /* 三个字段全都没通过校验时视为「没读到」，返回 null —— 否则会把已缓存的正确值整体冲掉 */
      return (c.motionSync != null || c.linear != null || c.ripple != null) ? c : null;
    } catch (e) { return null; }
  }
  const writeCorrect = (dev, kind, on) => editBlock(dev, C.CORRECT_ADDR, 10, [[CORRECT_OFF[kind], on ? 1 : 0]]);

  /* DPI 快捷切换：头部 10 字节块（addr=0）偏移 8，开=0x80 关=0x00（偏移 9 是校验） */
  const writeDpiToggle = (dev, on) => editBlock(dev, 0, 10, [[C.DPI_TOGGLE_OFF, on ? 0x80 : 0]]);

  /* 超远距离模式：独立命令 cmd=22，data[0]=开关（纯运行时命令，不落盘、无法回读） */
  const writeFarMode = (dev, on) => sendCmd(dev, 22, 0, [on ? 1 : 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

  /* ---------- BHOP 滚轮防误触（头部块偏移 6；值 = 输入/10，关 = 0） ---------- */
  async function readBhop(dev) {
    try {
      const r = await ask(dev, 8, 0, 10);
      if (r[1] !== 0) return null;
      const v = r[5 + C.BHOP_OFF], c = r[6 + C.BHOP_OFF];
      return ((0x55 - v) & 0xff) === c ? v : null;
    } catch (e) { return null; }
  }
  const writeBhop = (dev, on, value) => editBlock(dev, 0, 10, [[C.BHOP_OFF, on ? C.bhopRaw(value) : 0]]);

  /* ---------- 传感器旋转（0x00BD：角度[0]/CRC[1]、开关[2]/CRC[3]） ---------- */
  async function readRotate(dev) {
    try {
      const r = await ask(dev, 8, C.ROTATE_ADDR, C.ROTATE_LEN);
      if (r[1] !== 0) return null;
      const a = r[5], ac = r[6], s = r[7], sc = r[8];
      const angle = ((0x55 - a) & 0xff) === ac ? (a > 127 ? a - 256 : a) : null;
      const on = ((0x55 - s) & 0xff) === sc ? (s ? 1 : 0) : null;
      return (angle != null || on != null) ? { angle, on } : null;
    } catch (e) { return null; }
  }
  function writeRotate(dev, patch) {
    const p = [];
    if (patch.angle != null) {
      const v = Math.max(C.ROTATE_MIN, Math.min(C.ROTATE_MAX, Math.round(patch.angle)));
      p.push([C.ROTATE_ANGLE_OFF, v < 0 ? (256 + v) & 0xff : v & 0xff]);
    }
    if (patch.on != null) p.push([C.ROTATE_SWITCH_OFF, patch.on ? 1 : 0]);
    return editBlock(dev, C.ROTATE_ADDR, C.ROTATE_LEN, p);
  }

  /* ---------- 动态 DPI 曲线（0x1B30：开关[0]/CRC[1]、模式[2]/CRC[3]） ---------- */
  async function readCurve(dev) {
    try {
      const r = await ask(dev, 8, C.CURVE_ADDR, C.CURVE_LEN);
      if (r[1] !== 0) return null;
      const s = r[5], sc = r[6], m = r[7], mc = r[8];
      const on = ((0x55 - s) & 0xff) === sc ? (s ? 1 : 0) : null;
      const mode = ((0x55 - m) & 0xff) === mc ? m : null;
      return (on != null || mode != null) ? { on, mode } : null;
    } catch (e) { return null; }
  }
  function writeCurve(dev, patch) {
    const p = [];
    if (patch.on != null) p.push([C.CURVE_SWITCH_OFF, patch.on ? 1 : 0]);
    if (patch.mode != null) p.push([C.CURVE_MODE_OFF, patch.mode & 0xff]);
    return editBlock(dev, C.CURVE_ADDR, C.CURVE_LEN, p);
  }

  /* ---------- 传感器虚拟偏移（0x1B48：开关[0]/CRC[1]、Y 偏移[2]/CRC[3]） ---------- */
  async function readVmOffset(dev) {
    try {
      const r = await ask(dev, 8, C.VMOFFSET_ADDR, C.VMOFFSET_LEN);
      if (r[1] !== 0) return null;
      const s = r[5], sc = r[6], y = r[7], yc = r[8];
      const on = ((0x55 - s) & 0xff) === sc ? (s ? 1 : 0) : null;
      const yv = ((0x55 - y) & 0xff) === yc ? (y > 127 ? y - 256 : y) : null;
      return (on != null || yv != null) ? { on, y: yv } : null;
    } catch (e) { return null; }
  }
  function writeVmOffset(dev, patch) {
    const p = [];
    if (patch.on != null) p.push([C.VMOFFSET_SWITCH_OFF, patch.on ? 1 : 0]);
    if (patch.y != null) {
      const v = Math.max(C.VMOFFSET_MIN, Math.min(C.VMOFFSET_MAX, Math.round(patch.y)));
      p.push([C.VMOFFSET_Y_OFF, v < 0 ? (256 + v) & 0xff : v & 0xff]);
    }
    return editBlock(dev, C.VMOFFSET_ADDR, C.VMOFFSET_LEN, p);
  }

  /* ---------- 聚合只读：把一台设备的可读状态全读一遍（所有字段各自容错，互不影响） ---------- */
  async function readDevice(dev) {
    const out = { ok: false };
    try {
      const r = await ask(dev, 4);
      if (r[1] === 0) {
        out.battery = r[5]; out.charging = !!r[6]; out.mv = (r[7] << 8) | r[8]; out.ok = true;
      }
    } catch (e) {}
    try {
      const r = await ask(dev, 8, 0, 10);
      if (r[1] === 0) {
        out.polling = C.POLL_MASK[r[5]] || null;
        out.maxStage = r[7];
        out.curStage = r[9] + 1;          // 设备是 0 基，对外统一成 1 基
        out.ok = true;
        if (out.curStage) {
          const slot = await readDpiSlot(dev, out.curStage);
          if (slot && slot.valid) out.dpi = slot.x;
        }
        /* 设备物理上有 8 个 DPI 槽位（0x1B00 起，步长 6），即使 maxStage 只开放 4 档也读满，
           界面上 5~8 档的值显示为标灰不可选；读失败重试 3 次，避免 HUB 争抢导致误判为空 */
        out.stageValues = [];
        for (let i = 1; i <= 8; i++) {
          let s = null;
          for (let attempt = 0; attempt < 3 && !(s && s.valid); attempt++) {
            s = await readDpiSlot(dev, i);
            if (!(s && s.valid)) await new Promise(r => setTimeout(r, 60));
          }
          out.stageValues.push(s && s.valid ? s.x : 0);
        }
      }
    } catch (e) {}
    try {
      const r = await ask(dev, 16);
      if (r[1] === 0) { out.cid = r[5]; out.mid = r[6]; }
    } catch (e) {}
    /* 休眠时间：先读 0x00A9 块，失败再读 0x00B5 块（readSleep 内部两处都试） */
    try {
      const su = await readSleep(dev);
      if (su != null) { out.sleepUnits = su; out.ok = true; }
    } catch (e) {}
    try {
      const v = await readLod(dev);
      if (v != null) { out.lodRaw = v; out.ok = true; }
    } catch (e) {}
    try {
      const v = await readDebounce(dev);
      if (v != null) out.debounce = v;
    } catch (e) {}
    try {
      const rgb = await readRgb(dev);
      if (rgb) out.rgb = rgb;
    } catch (e) {}
    try {
      const v = await readSensor(dev);
      if (v != null) out.sensor = v;
    } catch (e) {}
    try {
      const c = await readCorrect(dev);
      if (c) out.correct = c;
    } catch (e) {}
    try {
      const h = await ask(dev, 8, 0, 10);
      if (h[1] === 0) out.dpiToggle = (((0x55 - h[13]) & 0xff) === h[14]) ? (h[13] ? 1 : 0) : null;
    } catch (e) {}
    try {
      const v = await readBhop(dev);
      if (v != null) out.bhopRaw = v;
    } catch (e) {}
    try {
      const v = await readRotate(dev);
      if (v) out.rotate = v;
    } catch (e) {}
    try {
      const v = await readCurve(dev);
      if (v) out.curve = v;
    } catch (e) {}
    try {
      const v = await readVmOffset(dev);
      if (v) out.vmOffset = v;
    } catch (e) {}
    try {
      /* 只读前 5 键（20 字节 = 2 次 ask），足够渲染改键区 */
      const km = await readKeymap(dev, 5);
      if (km && km.length) out.keymap = km;
    } catch (e) {}
    return out;
  }

  ATKApp.protocol = {
    hasChannel, checksum, frame, ask, askFrame, writeEeprom, sendCmd,
    readBytes, writeBytes, readKeymap, writeKey,
    decodeDpiSlot, readDpiSlot, writeDpiSlot, writeCurrentStage,
    readSleep, writeSleepBlock, editBlock,
    readLod, writeLod, readDebounce, writeDebounce,
    readRgb, writeRgb, readSensor, writeSensor, readCorrect, writeCorrect,
    writeDpiToggle, writeFarMode,
    readBhop, writeBhop, readRotate, writeRotate, readCurve, writeCurve, readVmOffset, writeVmOffset,
    readDevice,
  };
})(window);
