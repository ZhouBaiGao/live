/**
 * 个人直播台 · 中转服务器
 * 零依赖：只用 Node 内置模块，不需要 npm install
 * 作用：主播手机推 MJPEG 帧 -> 服务器广播给所有观众；观众/主播互通评论和在线人数
 * 启动：node server.js  （或 PORT=xxxx node server.js）
 */
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;

// 打包成单文件版时，这里会被自动填入整个网页（public/index.html）
const INLINE_INDEX = "<!DOCTYPE html>\n<html lang=\"zh-CN\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<title>直播台 · 观看</title>\n<link rel=\"stylesheet\" href=\"https://miaoda.feishu.cn/fonts/css2?family=Noto+Sans+SC:wght@300;400;500;700&display=swap\">\n<style>\n  :root{\n    --bg:#f2f5fa;\n    --card:#ffffff;\n    --ink:#0f172a;\n    --sub:#64748b;\n    --line:#e3e9f2;\n    --brand:#2563eb;\n    --brand-soft:#e8efff;\n    --live:#ef4444;\n    --ok:#16a34a;\n    --radius:16px;\n    --shadow:0 1px 2px rgba(15,23,42,.04), 0 8px 24px rgba(15,23,42,.06);\n  }\n  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}\n  html,body{margin:0;height:100%}\n  body{\n    background:var(--bg);\n    color:var(--ink);\n    font-family:\"Noto Sans SC\",\"PingFang SC\",\"Microsoft YaHei\",system-ui,-apple-system,sans-serif;\n    overflow:hidden;\n    display:flex;\n    flex-direction:column;\n  }\n\n  /* ===== 顶栏 ===== */\n  .bar{\n    flex:0 0 56px;display:flex;align-items:center;gap:12px;\n    padding:0 16px;background:rgba(255,255,255,.86);\n    border-bottom:1px solid var(--line);backdrop-filter:blur(10px);\n    position:relative;z-index:10;\n  }\n  .logo{display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px;letter-spacing:.2px}\n  .logo i{\n    width:26px;height:26px;border-radius:9px;display:grid;place-items:center;\n    background:linear-gradient(135deg,#3b82f6,#6366f1);color:#fff;font-style:normal;font-size:13px;\n  }\n  .spacer{flex:1}\n  .pill{\n    display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;\n    border-radius:999px;background:var(--brand-soft);color:#1d4ed8;font-size:13px;font-weight:500;\n  }\n  .pill.off{background:#f1f5f9;color:var(--sub)}\n  .dot{width:7px;height:7px;border-radius:50%;background:currentColor}\n  .pill.live{background:#fee2e2;color:#b91c1c}\n  .pill.live .dot{animation:blink 1.2s infinite}\n  @keyframes blink{0%,100%{opacity:1}50%{opacity:.25}}\n  .iconbtn{\n    width:34px;height:34px;border-radius:10px;border:1px solid var(--line);background:#fff;\n    display:grid;place-items:center;cursor:pointer;color:var(--sub);font-size:15px;\n  }\n  .iconbtn:hover{background:#f8fafc;color:var(--ink)}\n\n  /* ===== 主区 ===== */\n  .wrap{\n    flex:1;min-height:0;display:flex;gap:14px;padding:14px;\n    max-width:1320px;margin:0 auto;width:100%;\n  }\n  .stage{\n    flex:1;min-width:0;background:#0b1220;border-radius:var(--radius);\n    position:relative;overflow:hidden;box-shadow:var(--shadow);\n    display:flex;align-items:center;justify-content:center;\n  }\n  #screen{\n    max-width:100%;max-height:100%;width:100%;height:100%;\n    object-fit:contain;display:none;background:#0b1220;\n  }\n  .stage .hint{\n    position:absolute;inset:0;display:flex;flex-direction:column;\n    align-items:center;justify-content:center;gap:10px;color:#93a4bf;text-align:center;padding:24px;\n  }\n  .stage .hint .big{font-size:15px;font-weight:500;color:#c7d2e4}\n  .stage .hint .sm{font-size:12.5px;line-height:1.7;color:#7c8da9;max-width:320px}\n  .stage .badge{\n    position:absolute;left:12px;top:12px;height:28px;padding:0 11px;border-radius:999px;\n    background:rgba(11,18,32,.62);backdrop-filter:blur(6px);color:#fff;\n    font-size:12px;display:none;align-items:center;gap:6px;font-weight:500;\n  }\n  .stage .badge .rd{width:6px;height:6px;border-radius:50%;background:#ef4444;animation:blink 1.2s infinite}\n  .spin{\n    width:22px;height:22px;border-radius:50%;border:2.5px solid #2a3a55;border-top-color:#60a5fa;\n    animation:spin .9s linear infinite;\n  }\n  @keyframes spin{to{transform:rotate(360deg)}}\n\n  /* ===== 聊天 ===== */\n  .chat{\n    width:352px;flex:none;background:var(--card);border-radius:var(--radius);\n    box-shadow:var(--shadow);display:flex;flex-direction:column;overflow:hidden;\n  }\n  .chat .head{\n    height:46px;display:flex;align-items:center;justify-content:space-between;\n    padding:0 14px;border-bottom:1px solid var(--line);font-size:13.5px;font-weight:600;\n  }\n  .chat .head span.c{color:var(--sub);font-weight:400;font-size:12.5px}\n  .msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:9px}\n  .msgs::-webkit-scrollbar{width:6px}\n  .msgs::-webkit-scrollbar-thumb{background:#dfe6f1;border-radius:3px}\n  .msg{display:flex;gap:8px;align-items:flex-start;animation:in .18s ease-out}\n  @keyframes in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}\n  .av{\n    width:26px;height:26px;border-radius:9px;flex:none;display:grid;place-items:center;\n    font-size:11.5px;font-weight:600;color:#fff;background:#94a3b8;\n  }\n  .bubble{min-width:0}\n  .nm{font-size:12px;color:var(--sub);margin-bottom:3px;line-height:1}\n  .tx{\n    font-size:13.5px;line-height:1.55;color:var(--ink);word-break:break-word;\n    background:#f4f7fc;border-radius:10px;padding:7px 10px;display:inline-block;max-width:100%;\n  }\n  .msg.me .tx{background:var(--brand);color:#fff}\n  .msg.sys{justify-content:center}\n  .msg.sys .tx{background:#f1f5f9;color:var(--sub);font-size:12px;border-radius:999px;padding:5px 12px}\n  .composer{\n    border-top:1px solid var(--line);padding:10px;display:flex;gap:8px;align-items:center;\n    background:#fcfdff;\n  }\n  .composer input{\n    flex:1;min-width:0;height:38px;border:1px solid var(--line);border-radius:11px;\n    padding:0 12px;font-size:13.5px;background:#fff;color:var(--ink);outline:none;\n    font-family:inherit;\n  }\n  .composer input:focus{border-color:#b9ccf5;box-shadow:0 0 0 3px #e8efff}\n  .send{\n    height:38px;padding:0 15px;border-radius:11px;border:0;background:var(--brand);color:#fff;\n    font-size:13.5px;font-weight:600;cursor:pointer;font-family:inherit;\n  }\n  .send:disabled{background:#c7d3e6;cursor:not-allowed}\n\n  /* ===== 进房遮罩 ===== */\n  .join{\n    position:fixed;inset:0;z-index:50;background:rgba(242,245,250,.92);\n    backdrop-filter:blur(6px);display:grid;place-items:center;padding:20px;\n  }\n  .join .box{\n    width:100%;max-width:360px;background:#fff;border-radius:20px;padding:26px 22px;\n    box-shadow:0 12px 40px rgba(15,23,42,.12);text-align:center;\n  }\n  .join h1{margin:0 0 6px;font-size:19px;letter-spacing:.3px}\n  .join p{margin:0 0 18px;font-size:13px;color:var(--sub);line-height:1.6}\n  .join label{display:block;text-align:left;font-size:12px;color:var(--sub);margin:0 0 6px 2px}\n  .join input{\n    width:100%;height:44px;border:1px solid var(--line);border-radius:12px;padding:0 13px;\n    font-size:15px;font-family:inherit;outline:none;letter-spacing:1px;\n  }\n  .join input:focus{border-color:#b9ccf5;box-shadow:0 0 0 3px #e8efff}\n  .join .go{\n    width:100%;height:46px;margin-top:16px;border:0;border-radius:12px;background:var(--brand);\n    color:#fff;font-size:15px;font-weight:600;font-family:inherit;cursor:pointer;\n  }\n  .join .adv{margin-top:14px;font-size:12px;color:var(--sub);cursor:pointer;text-decoration:underline;text-underline-offset:3px}\n  .joinfoot{margin-top:18px;font-size:11.5px;color:#94a3b8;line-height:1.6}\n\n  @media (max-width:820px){\n    .wrap{flex-direction:column;padding:10px;gap:10px}\n    .stage{flex:none;height:auto;aspect-ratio:9/16;max-height:56vh}\n    .chat{width:auto;flex:1;min-height:0}\n    .logo{font-size:14px}\n    .bar{padding:0 12px;gap:8px}\n  }\n</style>\n</head>\n<body>\n\n<!-- ===== 顶栏 ===== -->\n<div class=\"bar\">\n  <div class=\"logo\"><i>◉</i>直播台</div>\n  <div class=\"barsp\"></div>\n  <div class=\"spacer\"></div>\n  <div class=\"pill off\" id=\"statePill\"><span class=\"dot\"></span><span id=\"stateText\">未连接</span></div>\n  <div class=\"iconbtn\" id=\"btnSet\" title=\"服务器设置\">⚙</div>\n</div>\n\n<!-- ===== 主区 ===== -->\n<div class=\"wrap\">\n  <div class=\"stage\">\n    <img id=\"screen\" alt=\"直播画面\">\n    <div class=\"hint\" id=\"hintBox\">\n      <div class=\"spin\"></div>\n      <div class=\"big\">正在连接直播…</div>\n      <div class=\"sm\">如果长时间停在这里，可能是主播还没开播。</div>\n    </div>\n    <div class=\"badge\" id=\"badge\"><span class=\"rd\"></span><span id=\"badgeText\">直播中</span></div>\n  </div>\n\n  <div class=\"chat\">\n    <div class=\"head\">\n      <div>直播评论 <span class=\"c\" id=\"msgCount\"></span></div>\n      <div class=\"c\" id=\"viewerNum\">0 人在看</div>\n    </div>\n    <div class=\"msgs\" id=\"msgs\"></div>\n    <div class=\"composer\">\n      <input id=\"nameInput\" maxlength=\"12\" placeholder=\"昵称\" style=\"max-width:92px;flex:none\">\n      <input id=\"msgInput\" maxlength=\"120\" placeholder=\"说点什么…\">\n      <button class=\"send\" id=\"btnSend\" disabled>发送</button>\n    </div>\n  </div>\n</div>\n\n<!-- ===== 进房 ===== -->\n<div class=\"join\" id=\"joinMask\">\n  <div class=\"box\">\n    <h1>进入直播间</h1>\n    <p>输入主播给你的 6 位房间号</p>\n    <label>房间号</label>\n    <input id=\"roomInput\" inputmode=\"numeric\" maxlength=\"8\" placeholder=\"例如 428631\">\n    <label style=\"margin-top:12px\">你的昵称</label>\n    <input id=\"nameInput2\" maxlength=\"12\" placeholder=\"随便起一个\">\n    <button class=\"go\" id=\"btnJoin\">进入</button>\n    <div class=\"adv\" id=\"btnAdv\">服务器地址设置</div>\n    <div class=\"joinfoot\">本站不设打赏、不设付费，只有画面、在线人数和评论。</div>\n  </div>\n</div>\n\n<script>\n/* ================= 基础状态 ================= */\nvar S = {\n  ws: null,\n  room: '',\n  name: '',\n  viewerNum: 0,\n  lastUrl: null,\n  retry: 0,\n  alive: false,\n  timer: null\n};\n\nvar $ = function (id) { return document.getElementById(id); };\nvar msgs = $('msgs');\n\n/* ================= 服务器地址 ================= */\nfunction getServer() {\n  var custom = localStorage.getItem('live_server') || '';\n  if (custom) return custom.replace(/\\/+$/, '');\n  return location.origin;\n}\nfunction setServer(v) {\n  if (v) localStorage.setItem('live_server', v.replace(/\\/+$/, ''));\n  else localStorage.removeItem('live_server');\n}\nfunction wsAddr(role) {\n  var base = getServer();\n  var proto = /^https:/i.test(base) ? 'wss:' : 'ws:';\n  var host = base.replace(/^https?:\\/\\//i, '').replace(/\\/.*$/, '');\n  return proto + '//' + host + '/ws?role=' + role + '&room=' + encodeURIComponent(S.room);\n}\n\n/* ================= 界面辅助 ================= */\nfunction setState(kind, text) {\n  var p = $('statePill');\n  p.className = 'pill ' + (kind === 'live' ? 'live' : (kind === 'ok' ? '' : 'off'));\n  $('stateText').textContent = text;\n}\nfunction showHint(title, sub, spin) {\n  var h = $('hintBox');\n  h.style.display = 'flex';\n  h.innerHTML =\n    (spin ? '<div class=\"spin\"></div>' : '') +\n    '<div class=\"big\">' + title + '</div>' +\n    (sub ? '<div class=\"sm\">' + sub + '</div>' : '');\n}\nfunction hideHint() { $('hintBox').style.display = 'none'; }\n\nfunction addMsg(name, text, mine, sys) {\n  var wrap = document.createElement('div');\n  wrap.className = 'msg' + (sys ? ' sys' : (mine ? ' me' : ''));\n  if (sys) {\n    var t0 = document.createElement('div');\n    t0.className = 'tx';\n    t0.textContent = text;\n    wrap.appendChild(t0);\n  } else {\n    var av = document.createElement('div');\n    av.className = 'av';\n    av.textContent = (name || '观').slice(0, 1);\n    av.style.background = colorOf(name);\n    var b = document.createElement('div');\n    b.className = 'bubble';\n    var nm = document.createElement('div');\n    nm.className = 'nm';\n    nm.textContent = name || '观众';\n    var tx = document.createElement('div');\n    tx.className = 'tx';\n    tx.textContent = text;\n    b.appendChild(nm);\n    b.appendChild(tx);\n    wrap.appendChild(av);\n    wrap.appendChild(b);\n  }\n  msgs.appendChild(wrap);\n  while (msgs.children.length > 300) msgs.removeChild(msgs.firstChild);\n  msgs.scrollTop = msgs.scrollHeight;\n  $('msgCount').textContent = '(' + (msgs.children.length) + ')';\n}\nfunction colorOf(name) {\n  var h = 0, s = name || 'x';\n  for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;\n  return 'hsl(' + h + ',58%,56%)';\n}\n\n/* ================= 连接 ================= */\nfunction connect() {\n  if (!S.room) { $('joinMask').style.display = 'grid'; return; }\n  closeWs();\n  setState('wait', '连接中…');\n  showHint('正在连接直播…', '如果长时间停在这里，可能是主播还没开播。', true);\n\n  var ws;\n  try {\n    ws = new WebSocket(wsAddr('viewer'));\n  } catch (e) {\n    setTimeout(connect, 3000);\n    return;\n  }\n  ws.binaryType = 'arraybuffer';\n  S.ws = ws;\n\n  ws.onopen = function () {\n    S.retry = 0;\n    S.alive = true;\n    ws.send(JSON.stringify({ t: 'hello' }));\n  };\n\n  ws.onmessage = function (ev) {\n    if (typeof ev.data === 'string') {\n      var d;\n      try { d = JSON.parse(ev.data); } catch (e) { return; }\n      if (d.t === 'viewers') {\n        S.viewerNum = d.n;\n        $('viewerNum').textContent = d.n + ' 人在看';\n        if (d.host && $('badge').style.display === 'flex') {\n          $('badgeText').textContent = '直播中 · ' + d.n + ' 人在看';\n        }\n        if (d.host) {\n          setState('live', '直播中');\n          $('btnSend').disabled = false;\n        } else {\n          setState('wait', '等待主播');\n          $('btnSend').disabled = true;\n          if (!S.alive || true) {\n            // 主播不在时保留画面最后一帧，但不覆盖提示\n          }\n        }\n      } else if (d.t === 'offline') {\n        setState('wait', '主播未开播');\n        $('badge').style.display = 'none';\n        $('btnSend').disabled = true;\n        showHint('主播还没开播', '先等一会儿，主播开播后画面会自动出现，不用刷新页面。', true);\n      } else if (d.t === 'online') {\n        setState('live', '直播中');\n        $('badge').style.display = 'flex';\n        $('badgeText').textContent = '直播中 · ' + S.viewerNum + ' 人在看';\n        $('btnSend').disabled = false;\n      } else if (d.t === 'comment') {\n        addMsg(d.name, d.text, d.name === S.name && d.from === 'viewer', false);\n      } else if (d.t === 'history') {\n        (d.comments || []).forEach(function (c) {\n          addMsg(c.name, c.text, false, false);\n        });\n      }\n    } else {\n      var buf = ev.data;\n      var view = new Uint8Array(buf);\n      if (view[0] !== 0x00) return;\n      var blob = new Blob([view.subarray(1)], { type: 'image/jpeg' });\n      var url = URL.createObjectURL(blob);\n      var img = $('screen');\n      if (!img.dataset.ar) {\n        img.dataset.ar = '1';\n        img.onload = function () {\n          if (!img.naturalWidth || !img.naturalHeight) return;\n          var ar = img.naturalWidth / img.naturalHeight;\n          var stage = document.querySelector('.stage');\n          if (stage) {\n            stage.dataset.ratio = ar;\n            if (window.innerWidth <= 820) {\n              stage.style.aspectRatio = String(ar);\n              stage.style.maxHeight = ar < 1 ? '64vh' : '56vh';\n            }\n          }\n        };\n      }\n      img.src = url;\n      if (!img.dataset.on) {\n        img.dataset.on = '1';\n        img.style.display = 'block';\n        hideHint();\n        $('badge').style.display = 'flex';\n      }\n      if (S.lastUrl) URL.revokeObjectURL(S.lastUrl);\n      S.lastUrl = url;\n      setState('live', '直播中');\n    }\n  };\n\n  ws.onclose = function () {\n    S.alive = false;\n    $('btnSend').disabled = true;\n    setState('off', '已断开');\n    S.retry++;\n    var wait = Math.min(1000 * Math.pow(1.6, Math.min(S.retry, 5)), 8000);\n    setTimeout(connect, wait);\n  };\n\n  ws.onerror = function () {};\n}\n\nfunction closeWs() {\n  if (S.ws) {\n    try { S.ws.onclose = null; S.ws.close(); } catch (e) {}\n    S.ws = null;\n  }\n}\n\n/* ================= 发送评论 ================= */\nfunction sendMsg() {\n  var input = $('msgInput');\n  var text = input.value.trim();\n  if (!text || !S.ws || S.ws.readyState !== 1) return;\n  S.ws.send(JSON.stringify({ t: 'comment', name: S.name, text: text }));\n  input.value = '';\n}\n\n/* ================= 进房流程 ================= */\nfunction enterRoom(room, name) {\n  S.room = String(room || '').replace(/\\D/g, '').slice(0, 8);\n  S.name = (name || '').slice(0, 12) || ('观众' + Math.floor(Math.random() * 900 + 100));\n  localStorage.setItem('live_name', S.name);\n  if (!S.room) return false;\n  localStorage.setItem('live_room', S.room);\n  $('joinMask').style.display = 'none';\n  if (location.hash !== '#room=' + S.room) {\n    history.replaceState(null, '', '#room=' + S.room);\n  }\n  $('nameInput').value = S.name;\n  $('screen').dataset.on = '';\n  $('screen').style.display = 'none';\n  msgs.innerHTML = '';\n  connect();\n  return true;\n}\n\n/* ================= 事件绑定 ================= */\n$('btnJoin').onclick = function () {\n  var room = $('roomInput').value;\n  var name = $('nameInput2').value;\n  if (!enterRoom(room, name)) {\n    $('roomInput').style.borderColor = '#fca5a5';\n    return;\n  }\n};\n$('btnAdv').onclick = function () {\n  var cur = getServer();\n  var v = prompt('服务器地址（例如 https://your-app.onrender.com，留空则使用当前网址）', cur);\n  if (v === null) return;\n  setServer(v.trim());\n  if (S.room) connect();\n};\n$('btnSet').onclick = $('btnAdv');\n$('btnSend').onclick = sendMsg;\n$('msgInput').addEventListener('keydown', function (e) {\n  if (e.key === 'Enter') sendMsg();\n});\n$('nameInput').addEventListener('change', function () {\n  S.name = this.value.slice(0, 12) || S.name;\n  localStorage.setItem('live_name', S.name);\n});\n\n/* ================= 启动 ================= */\n(function boot() {\n  var hash = location.hash || '';\n  var m = hash.match(/room=(\\d+)/);\n  var room = m ? m[1] : (localStorage.getItem('live_room') || '');\n  var name = localStorage.getItem('live_name') || '';\n  $('nameInput2').value = name;\n  if (room) {\n    $('roomInput').value = room;\n    enterRoom(room, name);\n  } else {\n    $('joinMask').style.display = 'grid';\n  }\n})();\n</script>\n</body>\n</html>\n";
const PUBLIC_DIR = path.join(__dirname, 'public');

/* ========== 房间状态 ========== */
// room -> { host: WS|null, key: string, viewers: Set<WS>, comments: [] }
const rooms = new Map();

function roomOf(id, key) {
  let r = rooms.get(id);
  if (!r) {
    r = { host: null, key: key || '', viewers: new Set(), comments: [] };
    rooms.set(id, r);
  }
  return r;
}

/* ========== WebSocket 底层 ========== */
function wsSend(ws, opcode, payload) {
  if (ws.dead || !ws.socket.writable) return;
  const len = payload.length;
  let head;
  if (len < 126) {
    head = Buffer.alloc(2);
    head[0] = 0x80 | opcode;
    head[1] = len;
  } else if (len < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  try {
    ws.socket.write(Buffer.concat([head, payload]));
  } catch (e) {
    wsClose(ws, 1011, 'write error');
  }
}

function wsText(ws, obj) {
  wsSend(ws, 0x1, Buffer.from(JSON.stringify(obj), 'utf8'));
}

function wsClose(ws, code, reason) {
  if (ws.dead) return;
  ws.dead = true;
  try {
    const p = Buffer.alloc(2 + Buffer.byteLength(reason || ''));
    p.writeUInt16BE(code || 1000, 0);
    p.write(reason || '', 2);
    wsSend(ws, 0x8, p);
    ws.socket.end();
  } catch (e) {}
  onWsGone(ws);
}

function onWsGone(ws) {
  const r = rooms.get(ws.room);
  if (!r) return;
  if (ws.role === 'host' && r.host === ws) {
    r.host = null;
    for (const v of r.viewers) wsText(v, { t: 'offline' });
    console.log(`[${ws.room}] host left`);
  } else if (ws.role === 'viewer') {
    r.viewers.delete(ws);
    broadcastViewers(r);
  }
  if (!r.host && r.viewers.size === 0) {
    // 保留 10 分钟评论，避免刷新丢历史；这里简单保留不删
  }
}

function broadcastViewers(r) {
  const msg = { t: 'viewers', n: r.viewers.size, host: !!r.host };
  if (r.host) wsText(r.host, msg);
  for (const v of r.viewers) wsText(v, msg);
}

function broadcastComment(r, payload) {
  if (r.host) wsText(r.host, payload);
  for (const v of r.viewers) wsText(v, payload);
}

function parseFrame(ws, opcode, payload) {
  if (opcode === 0x8) {
    wsClose(ws, 1000, 'bye');
    return;
  }
  if (opcode === 0x9) {
    wsSend(ws, 0xa, payload); // pong
    return;
  }
  if (opcode === 0x1) {
    let data;
    try {
      data = JSON.parse(payload.toString('utf8'));
    } catch (e) {
      return;
    }
    const r = rooms.get(ws.room);
    if (!r) return;

    if (data.t === 'comment') {
      const text = String(data.text || '').slice(0, 200).trim();
      const name = String(data.name || '观众').slice(0, 16).trim() || '观众';
      if (!text) return;
      // 限流：每秒 2 条
      const now = Date.now();
      if (ws.lastComment && now - ws.lastComment < 500) return;
      ws.lastComment = now;
      const item = { t: 'comment', name, text, ts: now, from: ws.role };
      if (r.comments.length > 200) r.comments.shift();
      r.comments.push(item);
      broadcastComment(r, item);
    } else if (data.t === 'ping') {
      wsText(ws, { t: 'pong' });
    } else if (data.t === 'hello') {
      // 观众进房补发最近 30 条评论
      wsText(ws, { t: 'history', comments: r.comments.slice(-30) });
      broadcastViewers(r);
      if (ws.role === 'viewer') wsText(ws, { t: r.host ? 'online' : 'offline' });
      if (ws.role === 'host') {
        const size = data.width ? `${data.width}x${data.height}` : '';
        ws.width = data.width;
        ws.height = data.height;
        console.log(`[${ws.room}] host online ${size}`);
        for (const v of r.viewers) wsText(v, { t: 'online', w: data.width, h: data.height });
        broadcastViewers(r);
      }
    }
    return;
  }
  if (opcode === 0x2) {
    // 主播推来的 JPEG 帧
    if (ws.role !== 'host') return;
    const r = rooms.get(ws.room);
    if (!r) return;
    const frame = Buffer.concat([
      Buffer.from([0x00]), // 二进制帧标记
      payload,
    ]);
    for (const v of r.viewers) wsSend(v, 0x2, frame);
    ws.frameCount = (ws.frameCount || 0) + 1;
    return;
  }
}

function attachWs(socket, req, head) {
  const u = new URL(req.url, 'http://x');
  const role = u.searchParams.get('role') === 'host' ? 'host' : 'viewer';
  const room = (u.searchParams.get('room') || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 12);
  const key = u.searchParams.get('key') || '';

  const keyHeader = req.headers['sec-websocket-key'];
  const accept = crypto
    .createHash('sha1')
    .update(keyHeader + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' +
      accept +
      '\r\n\r\n'
  );
  socket.setNoDelay(true);

  const ws = { socket, role, room, dead: false };
  if (!room) {
    wsClose(ws, 4002, 'bad room');
    return;
  }

  const r = roomOf(room, key);
  if (key && r.key && key !== r.key) {
    wsClose(ws, 4003, 'bad key');
    return;
  }
  if (role === 'host' && r.host) {
    wsClose(ws, 4001, 'host exists');
    return;
  }
  if (role === 'host') {
    r.host = ws;
    r.key = key || r.key;
  } else {
    r.viewers.add(ws);
  }

  wsText(ws, { t: 'welcome', role, room });

  // 帧解析
  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      if (buf.length < 2) return;
      const b0 = buf[0];
      const b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        off = 10;
      }
      let mask;
      if (masked) {
        if (buf.length < off + 4) return;
        mask = buf.subarray(off, off + 4);
        off += 4;
      }
      if (buf.length < off + len) return;
      let payload = buf.subarray(off, off + len);
      if (masked) {
        const out = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
        payload = out;
      } else {
        payload = Buffer.from(payload);
      }
      buf = buf.subarray(off + len);
      parseFrame(ws, opcode, payload);
      if (ws.dead) return;
    }
  });

  socket.on('error', () => {
    ws.dead = true;
    onWsGone(ws);
  });
  socket.on('close', () => {
    ws.dead = true;
    onWsGone(ws);
  });

  if (role === 'viewer') broadcastViewers(r);
}

/* ========== HTTP 与静态文件 ========== */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let p = decodeURIComponent(u.pathname);

  if (p === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  if (p === '/api/room') {
    // 给 APK / 网页查询房间是否在播
    const id = (u.searchParams.get('room') || '').replace(/[^0-9A-Za-z]/g, '');
    const r = rooms.get(id);
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ online: !!(r && r.host), viewers: r ? r.viewers.size : 0 }));
    return;
  }

  if (p === '/') p = '/index.html';
  if (p.includes('..')) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }
  const file = path.join(PUBLIC_DIR, p);
  fs.readFile(file, (err, data) => {
    if (err) {
      if (p === '/index.html' && INLINE_INDEX) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
        res.end(INLINE_INDEX);
        return;
      }
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('404 页面不存在');
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(data);
  });
});

server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  if (!req.headers['sec-websocket-key']) {
    socket.destroy();
    return;
  }
  attachWs(socket, req, head);
});

/* 保活：定期 ping，防免费平台因空闲掐断 */
setInterval(() => {
  for (const r of rooms.values()) {
    const all = [];
    if (r.host) all.push(r.host);
    for (const v of r.viewers) all.push(v);
    for (const ws of all) wsSend(ws, 0x9, Buffer.alloc(0));
  }
}, 25000);

server.listen(PORT, () => {
  console.log(`直播台服务器已启动：http://localhost:${PORT}`);
});
