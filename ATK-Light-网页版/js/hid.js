/* =========================================================
   hid.js —— WebHID 传输会话：设备句柄表 / 枚举筛选 / 授权
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});
  const C = ATKApp.config;

  /* 当前运行期的设备句柄（不持久化）：`${vendorId}:${productId}` -> HIDDevice */
  const handles = new Map();

  function pidPrefix(dev) { return `${dev.vendorId}:${dev.productId}`; }

  function supported() { return !!navigator.hid; }

  /* 设备记录 key 形如 "vendorId:productId:cid:mid"（十进制） */
  function handleFor(rec) {
    const parts = rec.key.split(':');
    const exact = handles.get(parts.slice(0, 2).join(':'));
    if (exact) return exact;
    /* 同一台设备换连接方式（无线 ↔ 有线）后 PID 会变，key 前缀对不上就取不到句柄，
       表现为「明明能读却显示离线」。这里退回按 vendorId + 型号名匹配
       （设备自报 productName，或内置设备型号表里的型号名）。 */
    const vid = parts[0];
    const cat = ATKApp.catalog;
    for (const [k, dev] of handles) {
      if (k.split(':')[0] !== vid) continue;
      if (!rec.name) return dev;
      if (dev.productName === rec.name) return dev;
      const hit = cat && cat.lookupHid(dev);
      if (hit && hit.name === rec.name) return dev;
    }
    return undefined;
  }

  /* 枚举"已授权"且带 ATK 协议通道的 HID 接口 */
  async function listAtkDevices() {
    let granted = [];
    try { granted = await navigator.hid.getDevices(); } catch (e) {}
    const P = ATKApp.protocol;
    return granted.filter(d => P.hasChannel(d, C.USAGE_PAGE) || P.hasChannel(d, C.FALLBACK_USAGE_PAGE));
  }

  /* 用本轮枚举结果重建句柄表：并进来的同时清掉已不在枚举里的旧前缀，
     避免设备拔掉后句柄表残留过期 HIDDevice（旧逻辑只 set 不 delete）。 */
  function setHandles(devs) {
    const present = new Set();
    for (const dev of devs) {
      const p = pidPrefix(dev);
      present.add(p);
      handles.set(p, dev);
    }
    for (const k of Array.from(handles.keys())) {
      if (!present.has(k)) handles.delete(k);
    }
  }

  /* 用户手势触发：弹出授权框（Electron 托盘宿主会在主进程 select-hid-device 里自动选） */
  function requestDevice() {
    return navigator.hid.requestDevice({ filters: [{ vendorId: C.ATK_VID }] });
  }

  /* WebHID 接入 / 移除事件（拔掉接收器、重新插回来都能毫秒级反映，不用等枚举周期） */
  function onConnectChange(cb) {
    if (navigator.hid && typeof navigator.hid.addEventListener === 'function') {
      navigator.hid.addEventListener('connect', cb);
      navigator.hid.addEventListener('disconnect', cb);
    }
  }

  ATKApp.hid = {
    handles, pidPrefix, handleFor, supported, listAtkDevices, setHandles, requestDevice, onConnectChange,
  };
})(window);
