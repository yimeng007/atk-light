// preload：向渲染进程暴露托盘宿主能力（打开链接 / 收起面板 / 退出 / 开机自启动）
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__ATK_TRAY__', {
  /* 打开外部链接。
     ⚠ 必须走 IPC：preload 在 sandbox 里运行，`require('electron').shell` 是 undefined，
     直接在 preload 里调 shell.openExternal 会抛 "Cannot read properties of undefined"。
     这就是「打开 ATK HUB 点了没反应」的真正原因。 */
  openExternal: (url) => ipcRenderer.invoke('open-external', String(url)),

  // 收起面板（不是退出进程）
  hide: () => { ipcRenderer.send('panel-hide'); },

  /* 图钉：钉住后点外面不收起（主进程 win.on('blur') 据此决定是否立即 hide） */
  setPinned: (on) => { ipcRenderer.send('panel-pin', !!on); },

  // 真正退出应用：交给主进程 app.quit()，先标记 isQuitting 避免被 hide-on-close 拦住
  quit: () => { ipcRenderer.send('app-quit'); },

  /* 托盘右键「打开设置」：主进程发事件，渲染层切视图。
     以前是主进程直接 executeJavaScript 点按钮——窗口没加载完就静默失败。 */
  onOpenSettings: (cb) => { ipcRenderer.on('panel-open-settings', () => cb()); },

  /* 把画好的托盘图标 PNG（dataURL）交给主进程 */
  setTrayBattery: (payload) => { ipcRenderer.send('tray-battery', payload); },
  setWindowBg: (color) => { ipcRenderer.send('window-bg', String(color)); },

  /* 主进程要求弹一条面板内 toast（second-instance「已经在运行了」）。
     以前主进程用 executeJavaScript 调页面全局 toast()，重构后 toast 收进模块，改走 IPC。 */
  onToast: (cb) => { ipcRenderer.on('panel-toast', (_event, msg) => cb(String(msg))); },

  /* 面板显示/隐藏（主进程 showPanel/hidePanel 发出）。backgroundThrottling:false 时
     document.hidden 恒为 false，3 秒实时轮询改由这个事件控制开关。 */
  onPanelVisible: (cb) => { ipcRenderer.on('panel-visible', (_event, v) => cb(!!v)); },

  // 开机自启动：读/写都由主进程处理，渲染层只拿结果
  getAutoStart: () => ipcRenderer.invoke('autostart:get'),
  setAutoStart: (on) => ipcRenderer.invoke('autostart:set', !!on),
});
