/* =========================================================
   device-catalog.js —— 设备型号表（只收录已测鼠标；其他型号预留追加接口）

   行格式：[vendorId, productId, usagePage, usage, name, deviceType, firmwareMark, sensor, mouseCidMid, receiver]
   （缺失为 null；deviceType 为 mouse / keyboard / headset 等）

   已完整实测适配：ATK X1 ULTIMATE 2.0+（有线 + 2.4G 接收器）。
   其他型号（预留）：在 DEVICES 末尾按同样格式追加一行即可，lookupHid / lookupCidMid 自动生效；
   协议数据不在这里——按 docs/适配新设备.md →「新配置落在哪」加到 config.js / protocol.js。
   ========================================================= */
(function (global) {
  'use strict';
  const ATKApp = (global.ATKApp = global.ATKApp || {});
  const DEVICES = [
    // 已测鼠标：ATK X1 ULTIMATE 2.0+（有线）
    [14139,4742,65284,2,"ATK X1 Ultimate 2.0 +","mouse","x1","PAW3955MASTER","1,46",0],
    // 已测鼠标的 2.4G 接收器：Wireless mouse 8k dongle-L（receiver=1）
    [14139,4728,65284,2,"Wireless mouse 8k dongle-L","mouse","dongle",null,null,1],
    [14139,4569,65284,2,"Wireless mouse 8k dongle-L","mouse","dongle",null,null,1]
    // 新设备在此按同样格式追加一行（预留接口）
  ];

  const byPid = new Map();
  const byCidMid = new Map();
  for (const r of DEVICES) {
    const k = r[0] + ':' + r[1];
    if (!byPid.has(k)) byPid.set(k, []);
    byPid.get(k).push(r);
    if (r[8] && !byCidMid.has(r[8])) byCidMid.set(r[8], r);
  }

  function rowObj(r) {
    if (!r) return null;
    return {
      vendorId: r[0], productId: r[1], usagePage: r[2], usage: r[3], name: r[4],
      deviceType: r[5], firmwareMark: r[6], sensor: r[7], mouseCidMid: r[8], receiver: !!r[9],
    };
  }

  /* 按 HIDDevice（vendorId / productId / collections）匹配型号表；同 vid:pid 多条时优先 collection 对上的 */
  function lookupHid(dev) {
    if (!dev) return null;
    const cands = byPid.get(dev.vendorId + ':' + dev.productId);
    if (!cands || !cands.length) return null;
    const cols = dev.collections || [];
    for (const r of cands) {
      if (cols.some(c => c.usagePage === r[2] && c.usage === r[3])) return rowObj(r);
    }
    return rowObj(cands[0]);
  }

  /* 按设备读到的 cid / mid（cmd=16）匹配型号表里的 mouseCidMid 字段 */
  function lookupCidMid(cid, mid) {
    if (cid == null || mid == null) return null;
    return rowObj(byCidMid.get(cid + ',' + mid));
  }

  /* 型号表 deviceType → 面板用的图标类型（mouse / keyboard / audio） */
  function uiType(t) {
    if (t === 'keyboard') return 'keyboard';
    if (t === 'headset') return 'audio';
    return 'mouse';
  }

  ATKApp.catalog = { DEVICES, lookupHid, lookupCidMid, uiType };
})(window);
