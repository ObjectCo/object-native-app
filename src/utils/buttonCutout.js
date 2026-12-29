import React, { useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { WebView } from 'react-native-webview';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { toFastThumbUrl, FastThumb } from './fastBoot';

const DISK_PREFIX = '@btn_cutout_hd_v5:';
const MEM_CACHE = new Map();
const INFLIGHT = new Map();
const QUEUE = [];

let bridgeSend = null;
let bridgeReady = false;
let reqSeq = 1;

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const len = bytes.length;
  let out = '';
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < len ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < len ? B64_CHARS[b2 & 63] : '=';
  }
  return out;
}

function shortKey(url = '') {
  let h = 2166136261;
  for (let i = 0; i < url.length; i++) {
    h ^= url.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return DISK_PREFIX + (h >>> 0).toString(36);
}

async function fetchAsDataUri(rawUrl) {
  let res = null;
  try {
    res = await fetch(rawUrl);
  } catch {}

  if (!res || !res.ok) {
    const fallbackFast = toFastThumbUrl(rawUrl);
    if (fallbackFast && fallbackFast !== rawUrl) {
      res = await fetch(fallbackFast);
    }
  }
  if (!res || !res.ok) throw new Error('img_fetch_failed');

  let buf = await res.arrayBuffer();
  if (buf.byteLength > 2800000) {
    const fallbackFast = toFastThumbUrl(rawUrl);
    if (fallbackFast && fallbackFast !== rawUrl) {
      const r2 = await fetch(fallbackFast);
      if (r2.ok) {
        res = r2;
        buf = await r2.arrayBuffer();
      }
    }
  }
  const contentType = res.headers?.get?.('content-type') || 'image/jpeg';
  return `data:${contentType};base64,${arrayBufferToBase64(buf)}`;
}

function flushQueue() {
  if (!bridgeReady || !bridgeSend) return;
  while (QUEUE.length > 0) {
    const job = QUEUE.shift();
    bridgeSend(job);
  }
}

export async function getButtonCutoutUri(rawUrl) {
  const cleanUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!cleanUrl) return null;
  if (cleanUrl.startsWith('data:image/png')) return cleanUrl;

  if (MEM_CACHE.has(cleanUrl)) {
    return MEM_CACHE.get(cleanUrl);
  }

  const dKey = shortKey(cleanUrl);
  try {
    const saved = await AsyncStorage.getItem(dKey);
    if (saved) {
      const val = saved === '__PASS__' ? cleanUrl : saved;
      MEM_CACHE.set(cleanUrl, val);
      return val;
    }
  } catch {}

  if (INFLIGHT.has(cleanUrl)) {
    return INFLIGHT.get(cleanUrl).promise;
  }

  let resolveFn;
  const promise = new Promise((resolve) => {
    resolveFn = resolve;
  });

  const id = `BC_${reqSeq++}`;
  const timer = setTimeout(() => {
    if (INFLIGHT.has(cleanUrl)) {
      INFLIGHT.delete(cleanUrl);
      resolveFn(cleanUrl);
    }
  }, 8500);

  INFLIGHT.set(cleanUrl, { id, promise, resolve: resolveFn, timer, cleanUrl, dKey });

  try {
    const dataUri = await fetchAsDataUri(cleanUrl);
    const job = { id, dataUri, cleanUrl };
    if (bridgeReady && bridgeSend) {
      bridgeSend(job);
    } else {
      QUEUE.push(job);
    }
  } catch {
    clearTimeout(timer);
    INFLIGHT.delete(cleanUrl);
    resolveFn(cleanUrl);
  }

  return promise;
}

const CUTOUT_HTML = `<!DOCTYPE html><html><body><canvas id="c"></canvas><canvas id="o"></canvas><script>
(function() {
  var c = document.getElementById('c');
  var ctx = c.getContext('2d', { willReadFrequently: true });
  var o = document.getElementById('o');
  var octx = o.getContext('2d');

  function median(arr) {
    if (!arr.length) return 252;
    var s = arr.slice().sort(function(a, b) { return a - b; });
    return s[Math.floor(s.length / 2)];
  }

  function sampleBorderBg(data, w, h) {
    var rs = [], gs = [], bs = [];
    var stepX = Math.max(2, Math.floor(w / 60));
    var stepY = Math.max(2, Math.floor(h / 60));
    for (var bx = 0; bx < w; bx += stepX) {
      var pT = bx * 4;
      var pB = ((h - 1) * w + bx) * 4;
      rs.push(data[pT], data[pB]);
      gs.push(data[pT + 1], data[pB + 1]);
      bs.push(data[pT + 2], data[pB + 2]);
    }
    for (var by = 0; by < h; by += stepY) {
      var pL = (by * w) * 4;
      var pR = (by * w + (w - 1)) * 4;
      rs.push(data[pL], data[pR]);
      gs.push(data[pL + 1], data[pR + 1]);
      bs.push(data[pL + 2], data[pR + 2]);
    }
    return { r: median(rs), g: median(gs), b: median(bs) };
  }

  function runFlood(data, w, h, bR, bG, bB, bgTol, stepTol, allowShadow) {
    var total = w * h;
    var vis = new Uint8Array(total);
    var q = new Int32Array(total);
    var head = 0, tail = 0;

    function seedOk(idx) {
      var p = idx * 4;
      return Math.max(Math.abs(data[p] - bR), Math.abs(data[p + 1] - bG), Math.abs(data[p + 2] - bB)) <= bgTol + 6;
    }

    for (var x = 0; x < w; x++) {
      if (!vis[x] && seedOk(x)) { vis[x] = 1; q[tail++] = x; }
      var bi = (h - 1) * w + x;
      if (!vis[bi] && seedOk(bi)) { vis[bi] = 1; q[tail++] = bi; }
    }
    for (var y = 1; y < h - 1; y++) {
      var li = y * w, ri = y * w + (w - 1);
      if (!vis[li] && seedOk(li)) { vis[li] = 1; q[tail++] = li; }
      if (!vis[ri] && seedOk(ri)) { vis[ri] = 1; q[tail++] = ri; }
    }

    while (head < tail) {
      var cur = q[head++];
      var cx = cur % w;
      var cy = (cur / w) | 0;
      var cp = cur * 4;
      var cr = data[cp], cg = data[cp + 1], cb = data[cp + 2];

      for (var dir = 0; dir < 4; dir++) {
        var nb = -1;
        if (dir === 0) { if (cx > 0) nb = cur - 1; }
        else if (dir === 1) { if (cx < w - 1) nb = cur + 1; }
        else if (dir === 2) { if (cy > 0) nb = cur - w; }
        else { if (cy < h - 1) nb = cur + w; }
        if (nb < 0 || vis[nb]) continue;

        var np = nb * 4;
        var nr = data[np], ng = data[np + 1], nbv = data[np + 2];
        var distBg = Math.max(Math.abs(nr - bR), Math.abs(ng - bG), Math.abs(nbv - bB));
        var distStep = Math.max(Math.abs(nr - cr), Math.abs(ng - cg), Math.abs(nbv - cb));
        var sat = Math.max(nr, ng, nbv) - Math.min(nr, ng, nbv);
        var lum = 0.299 * nr + 0.587 * ng + 0.114 * nbv;

        var okBg = distBg <= bgTol || (allowShadow && sat <= 8 && lum >= 215 && distBg <= bgTol + 18);
        if (okBg && distStep <= stepTol) {
          vis[nb] = 1;
          q[tail++] = nb;
        }
      }
    }
    return { vis: vis, filled: tail };
  }

  function findBBox(vis, w, h) {
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y = 0; y < h; y++) {
      var rowOff = y * w;
      for (var x = 0; x < w; x++) {
        if (!vis[rowOff + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
  }

  function healRimNotches(vis, w, h) {
    var eroded = new Uint8Array(w * h);
    for (var y = 1; y < h - 1; y++) {
      var r = y * w;
      for (var x = 1; x < w - 1; x++) {
        var i = r + x;
        if (vis[i] && vis[i - 1] && vis[i + 1] && vis[i - w] && vis[i + w]) {
          eroded[i] = 1;
        }
      }
    }
    for (var x0 = 0; x0 < w; x0++) {
      eroded[x0] = vis[x0];
      eroded[(h - 1) * w + x0] = vis[(h - 1) * w + x0];
    }
    for (var y0 = 0; y0 < h; y0++) {
      eroded[y0 * w] = vis[y0 * w];
      eroded[y0 * w + (w - 1)] = vis[y0 * w + (w - 1)];
    }

    var out = new Uint8Array(eroded);
    for (var y2 = 1; y2 < h - 1; y2++) {
      var r2 = y2 * w;
      for (var x2 = 1; x2 < w - 1; x2++) {
        var j = r2 + x2;
        if (!eroded[j] && (eroded[j - 1] || eroded[j + 1] || eroded[j - w] || eroded[j + w])) {
          out[j] = vis[j];
        }
      }
    }
    return out;
  }

  window.__cutBtn = function(id, dataUri) {
    var img = new Image();
    img.onload = function() {
      try {
        var nw = img.naturalWidth || img.width;
        var nh = img.naturalHeight || img.height;
        if (!nw || !nh) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, passthrough: true }));
          return;
        }

        var DET_MAX = 460;
        var detScale = Math.min(1, DET_MAX / Math.max(nw, nh));
        var W = Math.max(20, Math.round(nw * detScale));
        var H = Math.max(20, Math.round(nh * detScale));

        c.width = W;
        c.height = H;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(img, 0, 0, W, H);

        var detIm = ctx.getImageData(0, 0, W, H);
        var bg = sampleBorderBg(detIm.data, W, H);
        var bgLum = 0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b;

        if (bgLum < 190) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, passthrough: true }));
          return;
        }

        var detRes = runFlood(detIm.data, W, H, bg.r, bg.g, bg.b, 22, 11, true);
        var detRemain = 1 - (detRes.filled / (W * H));
        if (detRemain < 0.015) {
          detRes = runFlood(detIm.data, W, H, bg.r, bg.g, bg.b, 9, 4, false);
          detRemain = 1 - (detRes.filled / (W * H));
        }

        if (detRemain < 0.012 || detRemain > 0.94) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, passthrough: true }));
          return;
        }

        var bb1 = findBBox(detRes.vis, W, H);
        if (bb1.maxX <= bb1.minX || bb1.maxY <= bb1.minY) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, passthrough: true }));
          return;
        }

        var scaleX = nw / W;
        var scaleY = nh / H;
        var origX0 = Math.floor(bb1.minX * scaleX);
        var origX1 = Math.ceil((bb1.maxX + 1) * scaleX);
        var origY0 = Math.floor(bb1.minY * scaleY);
        var origY1 = Math.ceil((bb1.maxY + 1) * scaleY);
        var origSpan = Math.max(origX1 - origX0, origY1 - origY0);
        var padOrig = Math.max(10, Math.round(origSpan * 0.11));

        var cropX = Math.max(0, origX0 - padOrig);
        var cropY = Math.max(0, origY0 - padOrig);
        var cropW = Math.min(nw - cropX, (origX1 + padOrig) - cropX);
        var cropH = Math.min(nh - cropY, (origY1 + padOrig) - cropY);

        var HD_TARGET = 440;
        var hdScale = Math.min(1.4, HD_TARGET / Math.max(cropW, cropH));
        var cw = Math.max(32, Math.round(cropW * hdScale));
        var ch = Math.max(32, Math.round(cropH * hdScale));

        c.width = cw;
        c.height = ch;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, cw, ch);
        ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cw, ch);

        var im = ctx.getImageData(0, 0, cw, ch);
        var d = im.data;
        var hdBg = sampleBorderBg(d, cw, ch);
        var bgR = hdBg.r, bgG = hdBg.g, bgB = hdBg.b;

        var hdRes = runFlood(d, cw, ch, bgR, bgG, bgB, 21, 10, true);
        var hdRemain = 1 - (hdRes.filled / (cw * ch));
        if (hdRemain < 0.08) {
          hdRes = runFlood(d, cw, ch, bgR, bgG, bgB, 9, 4, false);
          hdRemain = 1 - (hdRes.filled / (cw * ch));
        }

        if (hdRemain < 0.05 || hdRemain > 0.96) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, passthrough: true }));
          return;
        }

        var vis = healRimNotches(hdRes.vis, cw, ch);
        var bb2 = findBBox(vis, cw, ch);
        if (bb2.maxX <= bb2.minX || bb2.maxY <= bb2.minY) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, passthrough: true }));
          return;
        }

        var tw = bb2.maxX - bb2.minX + 1;
        var th = bb2.maxY - bb2.minY + 1;
        var cx0 = (bb2.minX + bb2.maxX) / 2;
        var cy0 = (bb2.minY + bb2.maxY) / 2;
        var rad = Math.max(tw, th) / 2;

        var ringLums = [];
        for (var ry = bb2.minY; ry <= bb2.maxY; ry += 3) {
          for (var rx = bb2.minX; rx <= bb2.maxX; rx += 3) {
            var rIdx = ry * cw + rx;
            if (vis[rIdx]) continue;
            var dc0 = Math.hypot(rx - cx0, ry - cy0);
            if (dc0 >= rad * 0.40 && dc0 <= rad * 0.82) {
              var rp = rIdx * 4;
              ringLums.push(0.299 * d[rp] + 0.587 * d[rp + 1] + 0.114 * d[rp + 2]);
            }
          }
        }
        var bodyLum = ringLums.length ? median(ringLums) : 220;

        var alphaBuf = new Float32Array(cw * ch);
        for (var y2 = 0; y2 < ch; y2++) {
          for (var x2 = 0; x2 < cw; x2++) {
            var i2 = y2 * cw + x2;
            var p2 = i2 * 4;
            if (vis[i2]) {
              alphaBuf[i2] = 0;
              continue;
            }

            if (bodyLum < 188) {
              var dc = Math.hypot(x2 - cx0, y2 - cy0);
              if (dc < rad * 0.34) {
                var hDist = Math.max(Math.abs(d[p2] - bgR), Math.abs(d[p2 + 1] - bgG), Math.abs(d[p2 + 2] - bgB));
                var hSat = Math.max(d[p2], d[p2 + 1], d[p2 + 2]) - Math.min(d[p2], d[p2 + 1], d[p2 + 2]);
                if (hDist <= 34 && hSat <= 16) {
                  alphaBuf[i2] = hDist <= 18 ? 0 : (hDist - 18) / 16;
                  continue;
                }
              }
            }

            var edge =
              (x2 > 0 && vis[i2 - 1]) ||
              (x2 < cw - 1 && vis[i2 + 1]) ||
              (y2 > 0 && vis[i2 - cw]) ||
              (y2 < ch - 1 && vis[i2 + cw]);

            if (edge) {
              var eDist = Math.max(Math.abs(d[p2] - bgR), Math.abs(d[p2 + 1] - bgG), Math.abs(d[p2 + 2] - bgB));
              var a = Math.min(1, Math.max(0.18, eDist / 52));
              d[p2] = Math.max(0, Math.min(255, Math.round((d[p2] - (1 - a) * bgR) / a)));
              d[p2 + 1] = Math.max(0, Math.min(255, Math.round((d[p2 + 1] - (1 - a) * bgG) / a)));
              d[p2 + 2] = Math.max(0, Math.min(255, Math.round((d[p2 + 2] - (1 - a) * bgB) / a)));
              alphaBuf[i2] = a;
            } else {
              alphaBuf[i2] = 1;
            }
          }
        }

        for (var fy = 1; fy < ch - 1; fy++) {
          var fr = fy * cw;
          for (var fx = 1; fx < cw - 1; fx++) {
            var fi = fr + fx;
            var ca = alphaBuf[fi];
            if (ca === 0) {
              d[fi * 4 + 3] = 0;
              continue;
            }
            var hasZero =
              alphaBuf[fi - 1] === 0 || alphaBuf[fi + 1] === 0 ||
              alphaBuf[fi - cw] === 0 || alphaBuf[fi + cw] === 0;
            if (hasZero) {
              var sum9 =
                alphaBuf[fi - cw - 1] + alphaBuf[fi - cw] + alphaBuf[fi - cw + 1] +
                alphaBuf[fi - 1] + ca + alphaBuf[fi + 1] +
                alphaBuf[fi + cw - 1] + alphaBuf[fi + cw] + alphaBuf[fi + cw + 1];
              var smoothA = Math.min(1, ca * 0.62 + (sum9 / 9) * 0.38);
              d[fi * 4 + 3] = Math.round(smoothA * 255);
            } else {
              d[fi * 4 + 3] = Math.round(ca * 255);
            }
          }
        }

        ctx.putImageData(im, 0, 0);

        var OUT = 440;
        var avail = 404;
        var uSc = avail / Math.max(tw, th);
        var dw = Math.max(1, Math.round(tw * uSc));
        var dh = Math.max(1, Math.round(th * uSc));
        var dx = Math.round((OUT - dw) / 2);
        var dy = Math.round((OUT - dh) / 2);

        o.width = OUT;
        o.height = OUT;
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = 'high';
        octx.clearRect(0, 0, OUT, OUT);
        octx.save();
        octx.shadowColor = 'rgba(15, 23, 42, 0.28)';
        octx.shadowBlur = 9;
        octx.shadowOffsetX = 0;
        octx.shadowOffsetY = 3;
        octx.drawImage(c, bb2.minX, bb2.minY, tw, th, dx, dy, dw, dh);
        octx.restore();

        window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, png: o.toDataURL('image/png') }));
      } catch (e) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, passthrough: true }));
      }
    };
    img.onerror = function() {
      window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, passthrough: true }));
    };
    img.src = dataUri;
  };

  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ ready: true }));
})();
</script></body></html>`;

export function ButtonCutoutProvider() {
  const webRef = useRef(null);

  useEffect(() => {
    AsyncStorage.getAllKeys()
      .then((keys) => {
        const legacy = (keys || []).filter(
          (k) => k.startsWith('@btn_cutout_v2:') || k.startsWith('@btn_cutout_v3:')
        );
        if (legacy.length > 0) {
          AsyncStorage.multiRemove(legacy).catch(() => {});
        }
      })
      .catch(() => {});

    bridgeSend = (job) => {
      const safeId = JSON.stringify(job.id);
      const safeUri = JSON.stringify(job.dataUri);
      webRef.current?.injectJavaScript(`window.__cutBtn && window.__cutBtn(${safeId}, ${safeUri}); true;`);
    };
    return () => {
      bridgeSend = null;
      bridgeReady = false;
    };
  }, []);

  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', width: 1, height: 1, opacity: 0, left: -200, top: -200 }}
    >
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={{ html: CUTOUT_HTML }}
        javaScriptEnabled
        onMessage={(e) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data || '{}');
            if (msg.ready) {
              bridgeReady = true;
              flushQueue();
              return;
            }
            if (!msg.id) return;
            for (const [urlKey, entry] of INFLIGHT.entries()) {
              if (entry.id === msg.id) {
                clearTimeout(entry.timer);
                INFLIGHT.delete(urlKey);
                const finalVal = msg.png || entry.cleanUrl;
                MEM_CACHE.set(urlKey, finalVal);
                if (msg.png && msg.png.length < 380000) {
                  AsyncStorage.setItem(entry.dKey, msg.png).catch(() => {});
                } else if (msg.passthrough) {
                  AsyncStorage.setItem(entry.dKey, '__PASS__').catch(() => {});
                }
                entry.resolve(finalVal);
                break;
              }
            }
          } catch {}
        }}
      />
    </View>
  );
}

export function ButtonCutoutThumb({
  uri,
  enabled = true,
  style,
  contentFit = 'contain',
  showSpinner = false,
}) {
  const cleanUri = typeof uri === 'string' ? uri.trim() : '';
  const cached = cleanUri ? MEM_CACHE.get(cleanUri) : null;
  const [cutUri, setCutUri] = useState(cached || null);

  useEffect(() => {
    if (!cleanUri || !enabled) {
      setCutUri(cleanUri || null);
      return;
    }
    if (MEM_CACHE.has(cleanUri)) {
      setCutUri(MEM_CACHE.get(cleanUri));
      return;
    }
    let alive = true;
    setCutUri(null);
    getButtonCutoutUri(cleanUri).then((res) => {
      if (alive) setCutUri(res || cleanUri);
    });
    return () => {
      alive = false;
    };
  }, [cleanUri, enabled]);

  if (!cleanUri) return null;
  if (!enabled) {
    return <FastThumb uri={cleanUri} style={style} contentFit={contentFit} />;
  }
  if (!cutUri) {
    return showSpinner ? (
      <View style={[style, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="small" color="#9CA3AF" />
      </View>
    ) : (
      <View style={style} />
    );
  }
  if (cutUri.startsWith('data:image/')) {
    return <Image source={{ uri: cutUri }} style={style} contentFit="contain" transition={90} />;
  }
  return <FastThumb uri={cutUri} style={style} contentFit="contain" />;
}
