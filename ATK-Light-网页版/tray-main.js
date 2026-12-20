// ATK-Light 托盘宿主：点击托盘图标，在图标上方弹出面板
const { app, BrowserWindow, Tray, Menu, nativeImage, screen, session, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');

/* 轻量日志：排查「面板闪两次」这类时序问题用。
   位置：%TEMP%tk-panel.log，每次启动清空。 */
const LOG_FILE = path.join(os.tmpdir(), 'atk-panel.log');
function logLine(msg){
  try { fs.appendFileSync(LOG_FILE, new Date().toISOString().slice(11, 23) + ' ' + msg + String.fromCharCode(10)); } catch (e) {}
}

// —— 全局错误捕获，便于排查启动问题 ——
process.on('uncaughtException', (err) => { console.error('[uncaught]', err); });
process.on('unhandledRejection', (err) => { console.error('[unhandled]', err); });

/* Windows 通知 / 托盘的身份归属：Electron 文档要求 Windows 应用设置 AppUserModelID，
   否则 Toast 通知可能不显示或归属到 electron.exe（electron-builder 的 appId 同名）。 */
if (process.platform === 'win32') app.setAppUserModelId('com.atk.lightpanel');

/* 窗口比面板每边各多 2px。
   完全不多余量（400=400）时，面板的圆角正好压在窗口矩形边缘上，
   会被窗口边界优先裁掉 —— 浏览器画得出圆角，但窗口矩形裁掉它，看起来就是直角。
   2px 足够让圆角完整渲染，肉眼又看不到那点缝。 */
const WIN_W = 400;
const WIN_H = 676;
let tray = null;
let win = null;

/* IPC 来源校验（Electron 安全清单）：只接受本窗口页面发来的消息 */
function isFromOurPage(e) {
  return !!(win && !win.isDestroyed() && e && e.sender === win.webContents);
}
let ignoreBlurUntil = 0;   // 刚打开面板的一小段时间内忽略失焦（托盘点击会带一次 blur）
let panelPinned = false;   // 图钉：钉住后失焦不收起（渲染层通过 panel-pin IPC 同步）
let lastBlurHideAt = 0;    // 失焦立即收起的时间戳（让紧随其后的那次托盘 click 被忽略、不再弹回来）
let firstPaintReady = false;  // 窗口是否已完成首帧绘制（ready-to-show）
let panelVisible = false;     // 逻辑可见状态：窗口常驻，靠 opacity 控制显示

/* ---------- Windows 11 DWM 亚克力材质（Electron 内置 backgroundMaterial）----------
   仅 Windows 11 22H2+（build ≥ 22621）支持；'acrylic' 由 DWM 实时模糊窗口后面的内容。
   不支持的 Windows 10 / 旧版本回退原来的纯色窗口（GLASS=false，一切照旧）。 */
const WIN_BUILD = (() => {
  if (process.platform !== 'win32') return 0;
  const parts = String(os.release() || '').split('.').map(n => parseInt(n, 10) || 0);
  return parts[2] || 0;
})();
const GLASS = WIN_BUILD >= 22621;

/* ---------- Windows 11 窗口圆角（DWM 原生） ----------
   Electron 源码 native_window_views.cc：frameless 窗口 thickFrame=false 时会把
   DWMWA_WINDOW_CORNER_PREFERENCE 强制设为 DWMWCP_DONOTROUND（roundedCorners:true 也不管用），
   所以四角一直是直角。这里建窗后直接调 Win32 dwmapi!DwmSetWindowAttribute 把它改回
   DWMWCP_ROUND(2)：
   - 窗口仍是 400×676 无边框（不用 thickFrame:true 的 Electron 原生路径——那条路会给窗口加
     8px 不可见边框，client 缩成 400×676 内缩，玻璃模式下四周会露一圈透明边）；
   - 仅 Win11（build ≥ 22000）支持该属性；失败只是保持直角，不影响其它功能。
   调用方式：koffi（预编译 Node-API FFI，无自编译）直接调 dwmapi.dll。
   曾试过 spawn powershell 做 P/Invoke —— 被火绒「隐藏执行 PowerShell」拦截，弃用。 */
let _dwmSetAttr = null;
function applyDwmRoundCorners(targetWin) {
  try {
    if (process.platform !== 'win32' || WIN_BUILD < 22000) return;
    if (!_dwmSetAttr) {
      const koffi = require('koffi');
      const dwmapi = koffi.load('dwmapi.dll');
      /* 33 = DWMWA_WINDOW_CORNER_PREFERENCE（Win11 22000+）；2 = DWMWCP_ROUND */
      _dwmSetAttr = dwmapi.func('int __stdcall DwmSetWindowAttribute(uintptr_t hwnd, uint32_t attr, const int *pv, uint32_t cb)');
    }
    const hwnd = targetWin.getNativeWindowHandle().readBigUInt64LE(0);
    const pref = Buffer.alloc(4);
    pref.writeInt32LE(2);
    const hr = _dwmSetAttr(hwnd, 33, pref, 4);
    if (hr !== 0) console.error('[dwm-corner] hr=' + hr);
  } catch (e) { console.error('[dwm-corner]', e && e.message); }
}

// —— 让面板里的 WebHID 能直接连设备（自动授权 + 自动选设备）——
function setupHid(){
  const ses = session.defaultSession;
  /* 只给 HID 设备默认授权（原来是 ()=>true，连 USB / 串口 / 蓝牙也会一起放行） */
  ses.setDevicePermissionHandler((details) => !details || details.deviceType === 'hid');
  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    const list = details.deviceList || [];
    // 优先有线鼠标（0x1286），其次任意 ATK 设备（0x373B）
    const pick =
      list.find(d => d.vendorId === 0x373b && d.productId === 0x1286) ||
      list.find(d => d.vendorId === 0x373b) ||
      list[0];
    callback(pick ? pick.deviceId : undefined);
  });
}

function createWindow(){
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    show: false,
    frame: false,
    /* 用 Windows 11 的 DWM 原生圆角（不用 CSS 画）。
       ⚠ Electron 源码 native_window_views.cc：frameless 窗口若 thickFrame=false，会把
       rounded_corner_ 强制置 false 并 SetRoundedCorners(false) → DWMWCP_DONOTROUND，
       四角被系统压成直角（`roundedCorners: true` 也不管用）。所以窗口保持 thickFrame=false
       （400×676 尺寸不变、没有 thickFrame:true 带来的 8px 不可见边框），建窗后再由
       applyDwmRoundCorners() 自己调 DwmSetWindowAttribute(DWMWA_WINDOW_CORNER_PREFERENCE,
       DWMWCP_ROUND) 把圆角改回来。 */
    transparent: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    roundedCorners: true,
    thickFrame: false,
    /* Win11 22H2+：让 DWM 在窗口底层画 Acrylic 亚克力（毛玻璃）；
       窗口底色必须是透明的（#00000000），否则 Chromium 的不透明底会把材质盖住。
       页面里再靠 html[data-glass] 的半透明层透出来。
       不支持的 Windows 10 仍用原来的实色底。 */
    ...(GLASS
      ? { backgroundMaterial: 'acrylic', backgroundColor: '#00000000' }
      : { backgroundColor: '#0d0f12' }),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
      /* 隐藏时不要节流：否则 Chromium 会释放合成层，再 show() 时要重建，
         录屏里表现为弹出后约 100ms 的半透明空白期（"闪一下"）。 */
      backgroundThrottling: false,
    },
  });
  win.loadFile(path.join(__dirname, 'index.html'), { query: { tray: '1', v: app.getVersion(), glass: GLASS ? '1' : '0' } });
  /* Win11：把 Electron 对 frameless+thickFrame:false 窗口强制设的 DONOTROUND 覆盖回 ROUND（见函数注释） */
  applyDwmRoundCorners(win);
  /* 安全加固：本地页面不允许开新窗口、不允许导航到别的地址（外链统一走 open-external → 系统浏览器） */
  const pageUrl = pathToFileURL(path.join(__dirname, 'index.html')).href;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (String(url).split('?')[0] !== pageUrl) e.preventDefault();
  });
  /* 首帧可绘制：did-finish-load 只代表 DOM 加载完，Chromium 真正画出内容还要再晚一拍。
     不等这一步就 show()，会先显示一张空白/半透明窗口（录屏里看到的那 4 帧）。 */
  win.once('ready-to-show', () => { firstPaintReady = true; });
  win.setAlwaysOnTop(true, 'pop-up-menu');
  // 「收起面板」请求：由 preload 通过 IPC 发来
  ipcMain.on('panel-hide', (e) => { if (!isFromOurPage(e)) return; hidePanel(); });
  /* 图钉：渲染层点 📌 后通过 IPC 同步；panelPinned=true 时 blur 不收起（见 win.on('blur')） */
  ipcMain.on('panel-pin', (e, on) => { if (!isFromOurPage(e)) return; panelPinned = !!on; logLine('panel-pin=' + panelPinned); });

  /* 窗口是实色的（不透明），切主题时必须同步窗口底色，
     否则面板换成浅色、窗口还留着深色，四周会露出一圈深色边框。 */
  ipcMain.on('window-bg', (e, color) => {
    if (!isFromOurPage(e)) return;
    /* 亚克力模式下窗口底色必须保持透明（Electron 给 backgroundMaterial 窗口自动透明底），
       再写实色会把 DWM 材质整个盖住 → 直接忽略。纯色模式保持原逻辑。 */
    if (GLASS) return;
    const c = String(color || '');
    if (!/^#[0-9a-fA-F]{6}$/.test(c)) return;
    try { if (win && !win.isDestroyed()) win.setBackgroundColor(c); } catch (err) {}
  });

  /* 「退出应用」：渲染层那个按钮以前只改了个文字，进程根本没退。
     这里补上真正的退出通道——先标记 isQuitting，避免被 hide-on-close 之类逻辑拦住。 */
  /* 打开外部链接：必须由主进程执行。
     preload 跑在 sandbox 里，拿不到 shell 模块（require('electron').shell 是 undefined），
     所以渲染层只能发请求上来，这里用主进程的 shell 去打开。 */
  ipcMain.handle('open-external', async (e, url) => {
    if (!isFromOurPage(e)) return { ok: false, error: 'untrusted sender' };
    try {
      const u = String(url || '');
      if (!/^https?:\/\//i.test(u)) return { ok: false, error: '只允许 http/https 链接' };
      await shell.openExternal(u);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err && err.message || err) };
    }
  });

  /* 托盘图标显示电量：渲染层用 canvas 画好 PNG 传上来，这里 setImage。
     为什么要渲染层画：主进程没有 DOM / canvas，纯 JS 手写位图又看不清数字。 */
  ipcMain.on('tray-battery', (e, payload) => {
    if (!isFromOurPage(e)) return;
    if (!tray) return;
    const { dataUrl, name, pct, charging } = payload || {};

    /* dataUrl === null 表示「当前没有在线设备」，恢复原始静态图标 */
    if (dataUrl === null) {
      try {
        const orig = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray-32.png'));
        if (!orig.isEmpty()) tray.setImage(orig);
      } catch (err) {}
      tray.setToolTip('ATK-Light\u000A无设备在线');
      return;
    }

    try {
      if (dataUrl) {
        const img = nativeImage.createFromDataURL(String(dataUrl));
        if (!img.isEmpty()) tray.setImage(img);
      }
    } catch (err) { /* 画坏了就保持原图，不影响运行 */ }

    /* 悬停提示：照 ATK HUB 的格式，两行
         第一行  ATK-Light
         第二行  设备名 · 状态    电量%
       中间用空格拉开，电量和状态分列两侧，扫一眼就能读出两个信息。 */
    if (pct != null) {
      const status = charging ? '充电中' : '在线';
      /* 和 ATK HUB 一致：三段都用「 · 」分隔，电量前也有，
         之前用空格拉开，看起来像少了个符号。 */
      const line2 = name ? `${name} · ${status} · ${pct}%` : `${status} · ${pct}%`;
      const finalTip = `ATK-Light\u000A${line2}`;
      tray.setToolTip(finalTip);
    }
  });

  ipcMain.on('app-quit', (e) => {
    if (!isFromOurPage(e)) return;
    app.isQuitting = true;
    if (tray) { try { tray.destroy(); } catch (e) {} tray = null; }
    if (win && !win.isDestroyed()) { try { win.destroy(); } catch (e) {} }
    app.quit();
    // 兜底：个别情况下 quit 会被异步任务拖住，2 秒后强制退出
    setTimeout(() => { try { process.exit(0); } catch (e) {} }, 2000);
  });
  /* 失焦收起：点外面 → blur 立即收起（原来等 500ms 是为了躲两个瞬时 blur）：
     ① 刚 show 时「托盘点击会带一次 blur」→ 由 ignoreBlurUntil 挡掉；
     ② 面板开着时点托盘：blur 先到（这里立即收起），紧随其后的 tray click 由 toggle() 里的
        lastBlurHideAt 检查忽略，不会把面板又弹回来。
     钉住（📌 panelPinned）时 blur 不收起。 */
  win.on('blur', () => {
    if (!win || win.webContents.isDevToolsOpened()) return;
    if (panelPinned) { logLine('blur 被忽略（已固定）'); return; }
    if (Date.now() < ignoreBlurUntil) {           // 刚打开，忽略托盘点击带来的瞬时失焦
      logLine('blur 被忽略（ignoreBlurUntil 内）');
      return;
    }
    logLine('blur -> 立即收起');
    lastBlurHideAt = Date.now();
    hidePanel();
  });
  win.on('focus', () => { logLine('focus'); });
  win.on('closed', () => { win = null; });
}

// 把窗口摆到托盘图标正上方（底部任务栏），越界时贴边
function positionWindow(){
  if (!win || !tray) return;
  const tb = tray.getBounds();
  const display = screen.getDisplayMatching(tb);
  const wa = display.workArea;
  const [w, h] = win.getSize();

  let x = Math.round(tb.x + tb.width / 2 - w / 2);
  let y = Math.round(tb.y - h - 6);          // 图标上方

  // 托盘在顶部时改为向下弹
  if (tb.y < wa.y + wa.height / 2) y = Math.round(tb.y + tb.height + 6);

  x = Math.min(Math.max(x, wa.x + 4), wa.x + wa.width - w - 4);
  y = Math.min(Math.max(y, wa.y + 4), wa.y + wa.height - h - 4);
  // 位置没变就不设——对隐藏窗口反复 setPosition，show 时会出现一帧停在旧位置的闪烁
  const [cx, cy] = win.getPosition();
  if (cx !== x || cy !== y) win.setPosition(x, y, false);
}

/* 收起面板。
   关键（实测录屏得出）：隐藏状态下的 setPosition 会被延迟到下次 show 才生效，
   于是 show 的第一帧停在旧位置，紧接着再被挪到托盘上方 —— 看起来就是"闪一下"。
   所以收起时趁不可见先把位置摆好，下次 show 直接出现在正确位置，不再跳。 */
/* 收起面板：不 hide，只把透明度归零。
   原因（120fps 录屏逐帧实测）：win.hide() 会让 Chromium 释放合成层的 GPU 纹理，
   再 show() 时要逐帧重建——录屏里表现为「完整一帧 → 掉到 9% → 线性爬升 125ms → 稳定」。
   改成常驻透明后，渲染管线一直活着，show 只是把 opacity 从 0 拨到 1，一帧到位。 */
function hidePanel(){
  if (!win || win.isDestroyed()) return;
  logLine('hidePanel (opacity=0)');
  panelVisible = false;
  try { win.webContents.send('panel-visible', false); } catch (err) {}
  win.setIgnoreMouseEvents(true);   // 看不见时不挡鼠标
  /* 亚克力模式不能走 setOpacity：Windows 上它会把窗口变成 WS_EX_LAYERED 分层窗口，
     DWM 的 Acrylic 材质就不渲染了（2026-12-17 实测：backdrop=3 但画面是纯黑）。
     玻璃模式退回 hide()/show()；纯色模式保持原来的 opacity 方案。 */
  if (GLASS) win.hide(); else win.setOpacity(0);
  positionWindow();
}

let lastToggleAt = 0;   // 托盘点击防抖时间戳（见 toggle 里的说明）
function toggle(){
  /* 防抖：Windows 上托盘图标单击会连发两次 click——
     第一次走"不可见→show"，第二次立刻走"可见→hide"，
     录屏逐帧看就是「面板完整出现 1 帧（258）→ 立刻消失（259）→ 再慢慢重绘（260-269）」。
     250ms 内的第二次点击直接忽略。 */
  const now = Date.now();
  const gap = now - lastToggleAt;
  if (gap < 250) { logLine(`toggle 被忽略（距上次 ${gap}ms）`); return; }
  lastToggleAt = now;
  /* 面板开着时点托盘：blur 先到并已立即收起（lastBlurHideAt）；这次 click 就是「把它收掉的那一下」，
     忽略它，别再弹回来 */
  if (now - lastBlurHideAt < 250) { logLine('toggle 被忽略（刚被 blur 收起）'); return; }

  if (!win) createWindow();
  logLine(`toggle 执行 visible=${panelVisible} gap=${gap}ms`);
  if (panelVisible) { hidePanel(); return; }
  showPanel(null);
}

/* 显示面板；message 有值时顺带在页面里弹一条 toast（用于「已经在运行」提示）
   —— 防闪烁要点 ——
   ① 页面没画完就 show()，会先出一帧空白再补内容（第一次闪）；
   ② show() 之后才应用位置，会先出现在旧位置再跳过去（第二次闪）。
   所以：等页面就绪 → 定位 → 再显示，且只在不可见时 show。 */
function showPanel(message){
  if (!win) createWindow();
  ignoreBlurUntil = Date.now() + (message ? 1200 : 300);   // 只挡托盘点击那一下的瞬时 blur

  const doShow = () => {
    if (!win || win.isDestroyed()) return;
    positionWindow();                       // 先定位
    logLine(`showPanel 执行 visible=${win.isVisible()} opacity=1`);
    if (!win.isVisible()) win.show();       // 首次才需要 show，之后窗口一直存在（玻璃模式 hide 后每次都走这里）
    win.setIgnoreMouseEvents(false);        // 恢复接收鼠标
    if (!GLASS) win.setOpacity(1);          // 从透明拨到可见，一帧到位（玻璃模式不能用 opacity，见 hidePanel 注释）
    panelVisible = true;
    try { win.webContents.send('panel-visible', true); } catch (err) {}
    win.focus();
    if (!message) return;
    /* 走 IPC 让渲染层弹 toast（原来是 executeJavaScript 调页面全局 toast()；重构后 toast 收进模块） */
    try { win.webContents.send('panel-toast', message); } catch (err) {}
  };

  // 首帧未绘制完就等 ready-to-show，否则先出一帧空白（第一次闪）
  if (!firstPaintReady){
    win.once('ready-to-show', () => { firstPaintReady = true; doShow(); });
    return;
  }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', doShow);
  else doShow();
}

/* ---------- 开机自启动 ----------
   坑：portable（单文件 exe）每次运行会解压到临时目录，process.execPath 指向那个临时路径，
   拿它去注册开机启动 → 重启后路径不存在，表现为「开了但没生效」。
   electron-builder 的 portable 会注入 PORTABLE_EXECUTABLE_FILE，指向原始的 exe，
   必须优先用它。 */
function autoStartExePath(){
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function setupAutoStart(){
  ipcMain.handle('autostart:get', (e) => {
    if (!isFromOurPage(e)) return { ok: false, error: 'untrusted sender' };
    try{
      const p = autoStartExePath();
      const s = app.getLoginItemSettings({ path: p });
      return { ok: true, enabled: !!s.openAtLogin, path: p, portable: !!process.env.PORTABLE_EXECUTABLE_FILE };
    }catch(err){ return { ok: false, error: String(err && err.message || err) }; }
  });

  ipcMain.handle('autostart:set', (e, on) => {
    if (!isFromOurPage(e)) return { ok: false, error: 'untrusted sender' };
    try{
      const p = autoStartExePath();
      app.setLoginItemSettings({ openAtLogin: !!on, path: p, args: [] });
      // 立刻回读，确认系统真的记下了（写失败时这里会露馅）
      const s = app.getLoginItemSettings({ path: p });
      return { ok: true, enabled: !!s.openAtLogin, path: p, portable: !!process.env.PORTABLE_EXECUTABLE_FILE };
    }catch(err){ return { ok: false, error: String(err && err.message || err) }; }
  });
}

function startApp(){
app.whenReady().then(() => {
  try { fs.writeFileSync(LOG_FILE, ''); } catch (e) {}
  setupHid();
  createWindow();
  setupAutoStart();

  const iconPath = path.join(__dirname, 'assets', 'tray-32.png');
  const img = nativeImage.createFromPath(iconPath);
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
  tray.setToolTip('ATK-Light · 未连接');
  tray.on('click', toggle);
  // 首次启动直接把面板弹出来（立即走 showPanel：内部等 ready-to-show 首帧后再 show，不再人为等 400ms）
  showPanel(null);
  tray.on('right-click', () => {
    tray.popUpContextMenu(Menu.buildFromTemplate([
      { label: '打开面板', click: toggle },
      { label: '打开设置', click: () => {
        showPanel(null);
        /* 用 IPC 而不是 executeJavaScript：窗口刚创建时 loadFile 还没完成，
           直接点按钮会静默失败。渲染层加载好后自己监听这个事件。 */
        if (win && win.webContents) win.webContents.send('panel-open-settings');
      } },
      { type: 'separator' },
      { label: '退出', click: () => { app.isQuitting = true; app.quit(); } },
    ]));
  });
});

app.on('window-all-closed', () => { /* 托盘常驻：不随窗口关闭退出（有监听器时 Electron 不会自动退出） */ });
app.on('before-quit', () => { app.isQuitting = true; });
}

/* ---------- 单实例：只允许跑一个 ----------
   第二次启动（双击 exe / 再点快捷方式）时：
   · 新进程拿不到锁 → 不再静默退出：等 app ready 后弹窗提示「已在托盘区运行」，点「我知道了」后退出；
     由新进程弹窗（用户刚双击的进程在前台，弹窗不会被遮住）——不会出现第二个托盘图标和第二个面板；
   · 已有实例收到 second-instance 事件 → 只记日志，不再短暂闪一下面板/ toast。 */
if (!app.requestSingleInstanceLock()) {
  app.whenReady().then(() => {
    try {
      dialog.showMessageBoxSync({
        type: 'info',
        title: 'ATK-Light 已在运行',
        message: 'ATK-Light 已经在托盘区运行',
        detail: '请点击右下角托盘区的 ATK-Light 图标打开面板；\n如果看不到图标，点任务栏的 ^ 展开折叠区。',
        buttons: ['我知道了'],
        defaultId: 0,
        noLink: true,
      });
    } catch (e) {}
    app.quit();
  });
} else {
  app.on('second-instance', () => {
    logLine('second-instance：已有实例收到二次启动（由新进程弹窗提示）');
  });
  startApp();
}
