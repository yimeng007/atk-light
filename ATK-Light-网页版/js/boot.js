/* boot.js —— <head> 里最先加载：读到 URL 参数就在样式生效前给 <html> 打上模式标记
   （tray=1 托盘弹层样式；glass=1 Windows 11 DWM 亚克力玻璃样式） */
(function () {
  'use strict';
  const q = new URLSearchParams(location.search);
  if (q.get('tray') === '1') document.documentElement.dataset.mode = 'tray';
  if (q.get('glass') === '1') document.documentElement.dataset.glass = '1';
})();
