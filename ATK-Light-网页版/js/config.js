/* =========================================================
   config.js —— 协议常量 / 枚举 / 默认值（无依赖，最先加载）

   已测的完整协议数据只覆盖手头这一只鼠标（ATK X1 ULTIMATE 2.0+）：
   下面的地址 / 编码均在该型号上逐字节实测，换型号不成立、不要照抄。
   其他型号仅在 device-catalog.js 预留识别条目（型号名 / 类型等）；
   新设备的协议常量按 docs/适配新设备.md →「新配置落在哪」加到本文件 + protocol.js。
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});

  /* ---------- 存储 ---------- */
  const LS_KEY = 'atk-light-panel-v2';
  const DEFAULTS = {
    autoStart: true,
    theme: 'dark',
    interval: 30,          // 分钟；0 = 仅弹窗（不自动轮询）
    fullNotify: true,
    lowNotify: true,
    lowThreshold: 20,
    trayStyle: 'ring',     // 托盘图标样式：ring 圆形电量环 / block 数字方块
    pinned: false,         // 图钉：钉住后点外面不收起（主进程 blur 判断据此生效）
    known: []              // 已记录设备：首次成功读到数据才会加进来
  };

  /* ---------- 设备身份 / 协议通道 ----------
     协议主通道：0xFF02/2（in/out 各 17 字节，reportId=8 + 16 字节帧）
     0xFF04/2 只是 8 字节的设备识别通道，发 16 字节帧会被拒绝 */
  const ATK_VID = 0x373B;
  const USAGE_PAGE = 0xFF02;
  const USAGE = 2;
  const FALLBACK_USAGE_PAGE = 0xFF04;

  /* ---------- 图标 ---------- */
  const ICONS = {
    mouse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="6.5" y="2.8" width="11" height="18.4" rx="5.5"/><path d="M12 6.4v3.2"/></svg>',
    keyboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="2.2" y="6.4" width="19.6" height="11.2" rx="2.6"/><path d="M6 10.2h.01M9.4 10.2h.01M12.8 10.2h.01M16.2 10.2h.01M18.6 10.2h.01M6 13.6h.01M8.6 13.6h.01M11.2 13.6h.01M13.8 13.6h.01M16.4 13.6h.01M18.6 13.6h.01"/></svg>',
    audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4.2 14.5v-2.9a7.8 7.8 0 0 1 15.6 0v2.9"/><rect x="2.4" y="14" width="4" height="6.4" rx="2"/><rect x="17.6" y="14" width="4" height="6.4" rx="2"/></svg>'
  };

  /* ---------- 睡眠判定（L2）----------
     跟随设备自身的休眠设置 + 缓冲（最多 20%，上限 10 秒，下限 3 秒）。
     例：休眠设 1 分 → 70 秒判定；设 30 秒 → 36 秒判定。 */
  const SLEEP_GRACE_MS = 10 * 1000;
  const SLEEP_MIN_MISSES = 3;
  function sleepTimeoutFor(rec) {
    const units = (rec && rec.sleepUnits) ? rec.sleepUnits : 6;   // 默认 1 分
    const base = units * 10 * 1000;
    const grace = Math.min(SLEEP_GRACE_MS, Math.round(base * 0.2));
    return base + Math.max(3000, grace);
  }

  /* ---------- 改键：EEPROM 0x0060，16 键 × 4 字节 [type][code][ext][crc] ----------
     crc = 0x55 − (type + code + ext)
     本机可改 5 个键（与 ATK HUB 改键页一致）：
     0: 01 01 左键 / 1: 01 02 右键 / 2: 01 04 中键 / 3: 01 08 后退 / 4: 01 10 前进
     其余 11 条是设备内部固定功能，不对外开放。动作编码表只收录已实测确认的项。 */
  const KEYMAP_ADDR = 0x0060;
  const KEYMAP_COUNT = 16;
  const KEY_BYTES = 4;
  const KEY_LABELS = ['左键', '右键', '中键', '后退', '前进'];
  /* 显示顺序：左、右、中、前进、后退（索引 4 在 3 前，与实物/HUB 侧键位置一致） */
  const KEY_DISPLAY_ORDER = [0, 1, 2, 4, 3];
  const KEY_ACTIONS = [
    { type: 1, code: 0,  ext: 0, name: '禁用' },
    { type: 1, code: 1,  ext: 0, name: '左键' },
    { type: 1, code: 2,  ext: 0, name: '右键' },
    { type: 1, code: 4,  ext: 0, name: '中键' },
    { type: 1, code: 8,  ext: 0, name: '后退' },
    { type: 1, code: 16, ext: 0, name: '前进' },
    { type: 2, code: 1,  ext: 0, name: 'DPI 循环' },
  ];
  function keyActionName(type, code, ext) {
    const a = KEY_ACTIONS.find(x => x.type === type && x.code === code && (x.ext || 0) === (ext || 0));
    return a ? a.name : `${type}/${code}${ext ? '/' + ext : ''}`;
  }

  /* ---------- 轮询率（EEPROM addr 0：1 字节 mask + crc） ---------- */
  const POLL_OPTIONS = [125, 250, 500, 1000, 2000, 4000, 8000];
  const POLL_MASK = { 1: 1000, 2: 500, 4: 250, 8: 125, 16: 2000, 32: 4000, 64: 8000 };
  const POLL_TO_MASK = { 1000: 1, 500: 2, 250: 4, 125: 8, 2000: 16, 4000: 32, 8000: 64 };
  const labelHz = v => v >= 1000 ? (v / 1000) + 'K' : String(v);
  const fmtHz = v => v + ' Hz';

  /* ---------- 休眠时间（HUB 网页版实测：值 = 分钟 × 6，单位 10 秒） ----------
     0x00A9 的 10 字节块值在 [4]；0x00B5 的 6 字节块值在 [2]（CRC 在 [3]） */
  const SLEEP_ADDR_A = 0x00A9, SLEEP_ADDR_A_OFF = 4;
  const SLEEP_ADDR_B = 0x00B5, SLEEP_ADDR_B_OFF = 2;
  const SLEEP_UNIT_PER_MIN = 6;
  const SLEEP_OPTIONS = [
    { label: '30秒', units: 3 },
    { label: '1分',  units: 6 },
    { label: '2分',  units: 12 },
    { label: '3分',  units: 18 },
    { label: '5分',  units: 30 },
    { label: '20分', units: 120 },
    { label: '25分', units: 150 },
    { label: '30分', units: 180 },
  ];
  const sleepLabel = u => {
    const hit = SLEEP_OPTIONS.find(o => o.units === u);
    if (hit) return hit.label;
    return u ? (u / SLEEP_UNIT_PER_MIN).toFixed(1).replace('.0', '') + '分' : '—';
  };

  /* ---------- LOD 静默高度（addr 0x000A，2 字节 = 值 + CRC）
     HUB 滑块 0.7–1.7mm ↔ 设备值 1–11：raw = 1 + (mm − 0.7) / 0.1 ---------- */
  const LOD_ADDR = 0x000A;
  const LOD_MIN_MM = 0.7, LOD_MAX_MM = 1.7;
  const lodRaw = mm => Math.max(1, Math.min(11, Math.round(1 + (mm - LOD_MIN_MM) * 10)));
  const lodMm = raw => +(LOD_MIN_MM + (raw - 1) * 0.1).toFixed(1);

  /* ---------- 按键防抖（0x00A9 的 10 字节块：偏移 0/1 为防抖毫秒 + CRC）
     偏移 2/3 是「移动同步」，6/7 直线修正，8/9 波纹修正（见下）；写防抖只改偏移 0 */
  const DEBOUNCE_ADDR = 0x00A9, DEBOUNCE_LEN = 10;
  const DEBOUNCE_OPTIONS = [0, 1, 2, 4, 8, 15, 20];

  /* ---------- DPI 灯效（addr 0x004C，8 字节：模式/亮度/速度/使能，各带 CRC）
     设备把亮度钳在 0x80（写 0xFF 回读仍是 0x80）；选中态一律用精确相等比较 ---------- */
  const RGB_ADDR = 0x004C, RGB_LEN = 8;
  const RGB_MODES = [{ label: '关闭', v: 0 }, { label: '常亮', v: 1 }, { label: '呼吸', v: 2 }];
  const RGB_BRIGHT = [{ label: '最暗', v: 0x10 }, { label: '中等', v: 0x80 }, { label: '最亮', v: 0xFF }];
  const RGB_SPEED = [{ label: '最慢', v: 0x01 }, { label: '中等', v: 0x03 }, { label: '最快', v: 0x05 }];

  /* ---------- 传感器采样率（0x00B5 块偏移 4）：基础=0 / 绝鲨竞技=1 / MAX=2 ---------- */
  const SENSOR_ADDR = 0x00B5, SENSOR_LEN = 6, SENSOR_OFF = 4;
  const SENSOR_MODES = [
    { label: '基础模式', v: 0 },
    { label: '绝鲨竞技', v: 1 },
    { label: '绝鲨竞技 MAX', v: 2 }
  ];

  /* ---------- 传感器修正（同在 0x00A9 块）/ DPI 快捷切换（头部块偏移 8） ---------- */
  const CORRECT_ADDR = 0x00A9;
  const MOTION_SYNC_OFF = 2, LINEAR_OFF = 6, RIPPLE_OFF = 8;
  const DPI_TOGGLE_OFF = 8;

  /* ---------- DPI 槽位（0x1B00 起，每槽 6 字节：[xLo][xHi][yLo][yHi][ex][crc]，DPI = 原值 + 1） ---------- */
  const DPI_BASE = 0x1B00, DPI_STRIDE = 6, DPI_SLOT = 6;
  const dpiAddr = stage => DPI_BASE + (stage - 1) * DPI_STRIDE;

  /* ---------- BHOP 滚轮防误触（头部块 addr=0 偏移 6：开 = 输入值 / 10，关 = 0） ---------- */
  const BHOP_OFF = 6, BHOP_MIN = 100, BHOP_MAX = 1000, BHOP_STEP = 10;
  const bhopRaw = val => Math.max(10, Math.min(100, Math.round((+val || 100) / 10)));
  const bhopValue = raw => raw ? raw * 10 : 0;

  /* ---------- 传感器旋转（addr 0x00BD，4 字节：角度[0]/CRC[1]、开关[2]/CRC[3]） ---------- */
  const ROTATE_ADDR = 0x00BD, ROTATE_LEN = 4, ROTATE_ANGLE_OFF = 0, ROTATE_SWITCH_OFF = 2;
  const ROTATE_MIN = -30, ROTATE_MAX = 30;

  /* ---------- 动态 DPI 曲线（addr 0x1B30，4 字节：开关[0]/CRC[1]、模式[2]/CRC[3]） ----------
     已实测模式：经典=0 / 自然=1（跳跃 / 自定义未测，暂不开放） */
  const CURVE_ADDR = 0x1B30, CURVE_LEN = 4, CURVE_SWITCH_OFF = 0, CURVE_MODE_OFF = 2;
  const CURVE_MODES = [{ label: '经典', v: 0 }, { label: '自然', v: 1 }];

  /* ---------- 传感器虚拟偏移（addr 0x1B48，4 字节：开关[0]/CRC[1]、Y 偏移[2]/CRC[3]） ---------- */
  const VMOFFSET_ADDR = 0x1B48, VMOFFSET_LEN = 4, VMOFFSET_SWITCH_OFF = 0, VMOFFSET_Y_OFF = 2;
  const VMOFFSET_MIN = -100, VMOFFSET_MAX = 100;

  ATKApp.config = {
    LS_KEY, DEFAULTS, ICONS,
    ATK_VID, USAGE_PAGE, USAGE, FALLBACK_USAGE_PAGE,
    SLEEP_GRACE_MS, SLEEP_MIN_MISSES, sleepTimeoutFor,
    KEYMAP_ADDR, KEYMAP_COUNT, KEY_BYTES, KEY_LABELS, KEY_DISPLAY_ORDER, KEY_ACTIONS, keyActionName,
    POLL_OPTIONS, POLL_MASK, POLL_TO_MASK, labelHz, fmtHz,
    SLEEP_ADDR_A, SLEEP_ADDR_A_OFF, SLEEP_ADDR_B, SLEEP_ADDR_B_OFF, SLEEP_UNIT_PER_MIN, SLEEP_OPTIONS, sleepLabel,
    LOD_ADDR, LOD_MIN_MM, LOD_MAX_MM, lodRaw, lodMm,
    DEBOUNCE_ADDR, DEBOUNCE_LEN, DEBOUNCE_OPTIONS,
    RGB_ADDR, RGB_LEN, RGB_MODES, RGB_BRIGHT, RGB_SPEED,
    SENSOR_ADDR, SENSOR_LEN, SENSOR_OFF, SENSOR_MODES,
    CORRECT_ADDR, MOTION_SYNC_OFF, LINEAR_OFF, RIPPLE_OFF, DPI_TOGGLE_OFF,
    DPI_BASE, DPI_STRIDE, DPI_SLOT, dpiAddr,
    BHOP_OFF, BHOP_MIN, BHOP_MAX, BHOP_STEP, bhopRaw, bhopValue,
    ROTATE_ADDR, ROTATE_LEN, ROTATE_ANGLE_OFF, ROTATE_SWITCH_OFF, ROTATE_MIN, ROTATE_MAX,
    CURVE_ADDR, CURVE_LEN, CURVE_SWITCH_OFF, CURVE_MODE_OFF, CURVE_MODES,
    VMOFFSET_ADDR, VMOFFSET_LEN, VMOFFSET_SWITCH_OFF, VMOFFSET_Y_OFF, VMOFFSET_MIN, VMOFFSET_MAX,
  };
})(window);
