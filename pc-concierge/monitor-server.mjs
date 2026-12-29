import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { exec, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  loadIgConfig,
  saveIgConfig,
  syncInstagramToCommunity,
  listSyncedCommunityIgPosts,
  publishManualInstagramPost,
  deleteSyncedInstagramPost,
} from './ig-sync-engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 4782;
const HTML_PATH = path.join(__dirname, '오브젝트텍스_사무실호출벨.html');
const HUD_BIN = path.join(__dirname, 'ot-desktop-hud');

const SUPABASE_URL = 'https://seuykiuhurpmmltcyrzb.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNldXlraXVodXJwbW1sdGN5cnpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ2ODM1NzIsImV4cCI6MjEwMDI1OTU3Mn0.cTRkRHfHVkRF_uMCmTntQqJy9m-r57oUgnu0p5VVPjE';

const sseClients = new Set();
const seenEventKeys = new Map(); // eventKey -> timestamp
const activeHudProcs = new Map(); // eventKey -> ChildProcess

function broadcastSse(obj) {
  const chunk = `data: ${JSON.stringify(obj)}\n\n`;
  for (const res of sseClients) {
    try { res.write(chunk); } catch (e) { sseClients.delete(res); }
  }
}

function dismissHudByKey(key) {
  if (!key) return;
  const proc = activeHudProcs.get(key);
  if (proc) {
    try { proc.kill('SIGTERM'); } catch (e) {}
    activeHudProcs.delete(key);
  }
}

function focusMonitorInChrome(tab = 'CALLS', targetId = '') {
  broadcastSse({ type: 'FOCUS_TARGET', tab, targetId });

  if (process.platform === 'darwin') {
    const script = `
      tell application "Google Chrome"
        activate
        set foundTab to false
        repeat with w in windows
          set tIdx to 1
          repeat with t in tabs of w
            if URL of t starts with "http://localhost:${PORT}" or URL of t starts with "http://127.0.0.1:${PORT}" then
              set active tab index of w to tIdx
              set index of w to 1
              set foundTab to true
              exit repeat
            end if
            set tIdx to tIdx + 1
          end repeat
          if foundTab then exit repeat
        end repeat
        if not foundTab then
          open location "http://localhost:${PORT}/?tab=${tab}"
        end if
      end tell
    `;
    exec(`osascript -e ${JSON.stringify(script)}`, (err) => {
      if (err) exec(`open "http://localhost:${PORT}/?tab=${tab}"`, () => {});
    });
  }
}

function showDesktopTopRightBanner({ eventKey, title, body, tab = 'CALLS', targetId = '', playSound = false, durationSec = 15 }) {
  const now = Date.now();
  for (const [k, ts] of seenEventKeys.entries()) {
    if (now - ts > 60000) seenEventKeys.delete(k);
  }
  if (eventKey && seenEventKeys.has(eventKey)) return;
  if (eventKey) seenEventKeys.set(eventKey, now);

  if (playSound && process.platform === 'darwin') {
    exec(`afplay /System/Library/Sounds/Glass.aiff`, () => {});
  }

  const slotIdx = Math.min(3, activeHudProcs.size);
  const clickUrl = `http://127.0.0.1:${PORT}/api/open-monitor?tab=${encodeURIComponent(tab)}&targetId=${encodeURIComponent(targetId)}&key=${encodeURIComponent(eventKey || '')}`;

  if (process.platform === 'darwin' && fs.existsSync(HUD_BIN)) {
    const k = eventKey || `hud_${now}`;
    dismissHudByKey(k);
    const child = spawn(HUD_BIN, [String(title || 'object.tex 알림'), String(body || ''), clickUrl, String(slotIdx), String(durationSec)], {
      stdio: 'ignore',
    });
    activeHudProcs.set(k, child);
    child.on('exit', () => {
      if (activeHudProcs.get(k) === child) activeHudProcs.delete(k);
    });
  } else if (process.platform === 'darwin') {
    const safeTitle = String(title || '').replace(/"/g, '\\"');
    const safeBody = String(body || '').replace(/"/g, '\\"');
    exec(`osascript -e 'display notification "${safeBody}" with title "${safeTitle}"'`, () => {});
  }
}

// 크롬 탭을 닫아두었을 때도 백그라운드에서 직접 호출·신규발주를 감지해 데스크탑 우측 상단 배너 표시
(async () => {
  try {
    const { createClient } = await import('@supabase/supabase-js');
    const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

    sb.channel('object-tex-concierge-v1')
      .on('broadcast', { event: 'CONCIERGE_EVENT' }, ({ payload }) => {
        if (!payload?.callId) return;
        if (payload.action === 'CALL_CREATED') {
          // 열려 있는 브라우저 탭이 없을 때만 백그라운드 데몬이 직접 사운드까지 재생
          const noBrowserOpen = sseClients.size === 0;
          if (noBrowserOpen) {
            showDesktopTopRightBanner({
              eventKey: `call_${payload.callId}`,
              title: `[매니저 호출] ${payload.company || '방문고객'} · ${payload.callerName || '고객'}`,
              body: `${payload.category || '문의'} (전담: ${payload.assignedManager || '미지정'})${payload.memo ? ' · ' + payload.memo : ''}`,
              tab: 'CALLS',
              targetId: `card_${payload.callId}`,
              playSound: true,
              durationSec: 20,
            });
          }
        } else if (payload.action === 'CALL_ACKNOWLEDGED' || payload.action === 'CALL_RESOLVED' || payload.action === 'CALL_CANCELED') {
          dismissHudByKey(`call_${payload.callId}`);
        }
      })
      .subscribe();

    sb.channel('bg-orders-watch')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, (ev) => {
        if (sseClients.size === 0 && ev.new) {
          const items = typeof ev.new.items === 'string' ? JSON.parse(ev.new.items) : (ev.new.items || []);
          const summary = (items[0]?.article || '원단') + (items.length > 1 ? ` 외 ${items.length - 1}건` : '');
          showDesktopTopRightBanner({
            eventKey: `ord_${ev.new.id}`,
            title: `[모바일 앱 신규 발주] 접수 도착`,
            body: `${summary} · 클릭하여 상황판에서 확인하세요`,
            tab: 'ORDERS',
            targetId: `ord_${ev.new.id}`,
            playSound: true,
            durationSec: 15,
          });
        }
      })
      .subscribe();
  } catch (e) {}
})();

const SW_JS = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = event.notification.data || {};
  event.waitUntil(fetch('/api/open-monitor?tab=' + encodeURIComponent(d.tab || 'CALLS') + '&targetId=' + encodeURIComponent(d.targetId || ''), { method: 'POST' }));
});
`;

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);

  
  if (urlObj.pathname === '/api/ig/status' && req.method === 'GET') {
    (async () => {
      try {
        const cfg = loadIgConfig();
        const posts = await listSyncedCommunityIgPosts().catch(() => []);
        const tokenDaysLeft = cfg.accessToken && cfg.tokenRefreshedAt
          ? Math.max(0, Math.round(((cfg.tokenExpiresInSec || 5184000) * 1000 - (Date.now() - cfg.tokenRefreshedAt)) / 86400000))
          : null;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          ok: true,
          hasToken: Boolean(cfg.accessToken),
          maskedToken: cfg.accessToken ? cfg.accessToken.slice(0, 10) + '...' + cfg.accessToken.slice(-6) : '',
          tokenDaysLeft,
          feedJsonUrl: cfg.feedJsonUrl || '',
          autoSyncEnabled: cfg.autoSyncEnabled !== false,
          intervalMinutes: cfg.intervalMinutes || 30,
          supabaseEmail: cfg.supabaseEmail || '',
          hasSupabasePassword: Boolean(cfg.supabasePassword),
          lastSyncAt: cfg.lastSyncAt || '',
          lastSyncResult: cfg.lastSyncResult || '',
          lastError: cfg.lastError || '',
          posts,
        }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    })();
    return;
  }

  if (urlObj.pathname === '/api/ig/config' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      try {
        const data = JSON.parse(body || '{}');
        const cur = loadIgConfig();
        const patch = {
          autoSyncEnabled: data.autoSyncEnabled !== false,
          intervalMinutes: Math.max(10, Number(data.intervalMinutes) || 30),
          feedJsonUrl: data.feedJsonUrl !== undefined ? String(data.feedJsonUrl).trim() : cur.feedJsonUrl,
          supabaseEmail: data.supabaseEmail !== undefined ? String(data.supabaseEmail).trim() : cur.supabaseEmail,
        };
        if (data.accessToken !== undefined && String(data.accessToken).trim() !== '') {
          patch.accessToken = String(data.accessToken).trim();
          patch.tokenRefreshedAt = Date.now();
        } else if (data.clearToken) {
          patch.accessToken = '';
          patch.tokenRefreshedAt = 0;
        }
        if (data.supabasePassword !== undefined && String(data.supabasePassword) !== '') {
          patch.supabasePassword = String(data.supabasePassword);
        }
        saveIgConfig(patch);
        let syncRes = null;
        if (data.runSyncNow) {
          syncRes = await syncInstagramToCommunity();
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, syncRes }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  if (urlObj.pathname === '/api/ig/sync' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      let opts = {};
      try { opts = JSON.parse(body || '{}'); } catch (e) {}
      const out = await syncInstagramToCommunity({ resetIgnored: Boolean(opts.resetIgnored) });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(out));
    });
    return;
  }

  if (urlObj.pathname === '/api/ig/manual-post' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      try {
        const data = JSON.parse(body || '{}');
        await publishManualInstagramPost(data);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  if (urlObj.pathname === '/api/ig/delete-post' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      try {
        const { id } = JSON.parse(body || '{}');
        await deleteSyncedInstagramPost(id);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  if (urlObj.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ ok: true, port: PORT, nativeHud: fs.existsSync(HUD_BIN) }));
  }

  if (urlObj.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify({ type: 'CONNECTED' })}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (urlObj.pathname === '/sw.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(SW_JS);
  }

  if (urlObj.pathname === '/api/open-monitor') {
    const tab = urlObj.searchParams.get('tab') || 'CALLS';
    const targetId = urlObj.searchParams.get('targetId') || '';
    const key = urlObj.searchParams.get('key') || '';
    if (key) dismissHudByKey(key);
    focusMonitorInChrome(tab, targetId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }

  if (urlObj.pathname === '/api/desktop-notify' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        showDesktopTopRightBanner(data);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
      }
    });
    return;
  }

  if (urlObj.pathname === '/api/dismiss-hud' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const { eventKey } = JSON.parse(body || '{}');
        dismissHudByKey(eventKey);
      } catch (e) {}
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }

  if (urlObj.pathname === '/api/chime' && req.method === 'POST') {
    if (process.platform === 'darwin') {
      exec(`afplay /System/Library/Sounds/Glass.aiff`, () => {});
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }

  if (urlObj.pathname === '/api/slack' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const { webhookUrl, payload } = JSON.parse(body || '{}');
        if (!webhookUrl || !webhookUrl.startsWith('https://hooks.slack.com/')) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false }));
        }
        const target = new URL(webhookUrl);
        const postData = JSON.stringify(payload || {});
        const sReq = https.request(
          {
            hostname: target.hostname,
            path: target.pathname + target.search,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) },
          },
          (sRes) => {
            sRes.on('data', () => {});
            sRes.on('end', () => {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: sRes.statusCode >= 200 && sRes.statusCode < 300 }));
            });
          }
        );
        sReq.on('error', (err) => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err.message }));
        });
        sReq.write(postData);
        sReq.end();
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
      }
    });
    return;
  }

  try {
    const html = fs.readFileSync(HTML_PATH, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(html);
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Monitor HTML missing: ' + e.message);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Object.tex Desktop Monitor running at http://localhost:${PORT}`);
});


// 백그라운드 인스타그램 자동 수집 타이머 (기본 30분 주기 + 서버 시작 20초 후 자동 점검)
setTimeout(() => {
  const c = loadIgConfig();
  if (c.autoSyncEnabled && (c.accessToken || c.feedJsonUrl)) {
    syncInstagramToCommunity().catch(() => {});
  }
}, 20000);

setInterval(() => {
  const c = loadIgConfig();
  if (c.autoSyncEnabled && (c.accessToken || c.feedJsonUrl)) {
    syncInstagramToCommunity().catch(() => {});
  }
}, 30 * 60 * 1000);
