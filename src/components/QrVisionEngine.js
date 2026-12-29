import React, { useRef, useImperativeHandle, forwardRef, useEffect } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import QR_DECODERS_JS from '../utils/qrDecodersBundle';

const buildHtml = () => `<!DOCTYPE html>
<html><head><meta charset="utf-8"/></head><body>
<script>${QR_DECODERS_JS}</script>
<script>
(function() {
  var nativeDet = null;
  if (typeof window.BarcodeDetector !== 'undefined') {
    try { nativeDet = new window.BarcodeDetector({ formats: ['qr_code', 'data_matrix'] }); } catch (e) {}
  }

  var zxReader = null;
  if (typeof window.ZXing !== 'undefined' && window.ZXing.MultiFormatReader) {
    try {
      var hints = new Map();
      hints.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [
        window.ZXing.BarcodeFormat.QR_CODE,
        window.ZXing.BarcodeFormat.DATA_MATRIX
      ]);
      hints.set(window.ZXing.DecodeHintType.TRY_HARDER, true);
      zxReader = new window.ZXing.MultiFormatReader();
      zxReader.setHints(hints);
    } catch (e) {}
  }

  function post(obj) { window.ReactNativeWebView.postMessage(JSON.stringify(obj)); }

  function zxDecode(bmp) {
    try { zxReader.reset(); return zxReader.decodeWithState(bmp); } catch (e) { return null; }
  }

  // iOS WebKit에서도 100% 작동하는 픽셀 직접 연산 언샵 마스크(초점 흐림 선명화) + 대비 확장
  function sharpenPixels(cvs) {
    var w = cvs.width, h = cvs.height;
    var ctx = cvs.getContext('2d', { willReadFrequently: true });
    var img = ctx.getImageData(0, 0, w, h);
    var d = img.data;
    var n = w * h;
    var gray = new Uint8Array(n);
    var lo = 255, hi = 0;

    for (var i = 0, p = 0; i < d.length; i += 4, p++) {
      var g = (d[i] * 77 + d[i+1] * 150 + d[i+2] * 29) >> 8;
      gray[p] = g;
      if (g < lo) lo = g;
      if (g > hi) hi = g;
    }
    var span = Math.max(1, hi - lo);
    for (var k = 0; k < n; k++) {
      var v = ((gray[k] - lo) * 255) / span;
      gray[k] = v < 0 ? 0 : (v > 255 ? 255 : v);
    }
    for (var y = 1; y < h - 1; y++) {
      var row = y * w;
      for (var x = 1; x < w - 1; x++) {
        var idx = row + x;
        var s = gray[idx] * 5 - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w];
        s = s < 0 ? 0 : (s > 255 ? 255 : s);
        var di = idx << 2;
        d[di] = s; d[di+1] = s; d[di+2] = s;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // 비닐/스티커 조명 빛반사 및 그림자 제거용 로컬 적응형 이진화
  function adaptiveThresholdCanvas(src) {
    var w = src.width, h = src.height;
    var out = document.createElement('canvas');
    out.width = w; out.height = h;
    var ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0);
    var img = ctx.getImageData(0, 0, w, h);
    var d = img.data;
    var integ = new Float64Array(w * h);
    var gray = new Uint8Array(w * h);

    for (var y = 0; y < h; y++) {
      var rs = 0;
      for (var x = 0; x < w; x++) {
        var i = y * w + x, di = i << 2;
        var g = (d[di] * 77 + d[di+1] * 150 + d[di+2] * 29) >> 8;
        gray[i] = g; rs += g;
        integ[i] = (y > 0 ? integ[(y - 1) * w + x] : 0) + rs;
      }
    }
    var rad = Math.max(8, Math.floor(Math.min(w, h) / 22));
    for (var y2 = 0; y2 < h; y2++) {
      var yA = Math.max(0, y2 - rad), yB = Math.min(h - 1, y2 + rad);
      for (var x2 = 0; x2 < w; x2++) {
        var xA = Math.max(0, x2 - rad), xB = Math.min(w - 1, x2 + rad);
        var cnt = (xB - xA + 1) * (yB - yA + 1);
        var sum = integ[yB * w + xB]
          - (yA > 0 ? integ[(yA - 1) * w + xB] : 0)
          - (xA > 0 ? integ[yB * w + (xA - 1)] : 0)
          + (yA > 0 && xA > 0 ? integ[(yA - 1) * w + (xA - 1)] : 0);
        var pi = y2 * w + x2, pdi = pi << 2;
        var bit = (gray[pi] * cnt) < (sum * 0.87) ? 0 : 255;
        d[pdi] = bit; d[pdi+1] = bit; d[pdi+2] = bit;
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  async function decodeAllInCanvas(cvs, found, useJsQr) {
    var w = cvs.width, h = cvs.height;
    if (w < 24 || h < 24) return;

    if (nativeDet) {
      try {
        var dets = await nativeDet.detect(cvs);
        for (var i = 0; i < dets.length; i++) {
          var rv = String(dets[i].rawValue || '').trim();
          if (rv) found[rv] = true;
        }
      } catch (e) {}
    }

    var work = document.createElement('canvas');
    work.width = w; work.height = h;
    var wctx = work.getContext('2d', { willReadFrequently: true });
    wctx.drawImage(cvs, 0, 0);

    if (zxReader && window.ZXing) {
      var ZX = window.ZXing;
      for (var pass = 0; pass < 6; pass++) {
        var rgba = wctx.getImageData(0, 0, w, h).data;
        var lum = new Uint8ClampedArray(w * h);
        for (var p = 0, q = 0; p < rgba.length; p += 4, q++) {
          lum[q] = ((rgba[p] + (rgba[p + 1] << 1) + rgba[p + 2]) >> 2) & 0xff;
        }
        var src = new ZX.RGBLuminanceSource(lum, w, h);
        var res = zxDecode(new ZX.BinaryBitmap(new ZX.HybridBinarizer(src)))
               || zxDecode(new ZX.BinaryBitmap(new ZX.GlobalHistogramBinarizer(src)));
        if (!res && pass === 0 && src.invert) {
          res = zxDecode(new ZX.BinaryBitmap(new ZX.HybridBinarizer(src.invert())));
        }
        if (!res) break;

        var txt = String(res.getText ? res.getText() : (res.text || '')).trim();
        if (txt) found[txt] = true;

        var pts = res.getResultPoints ? res.getResultPoints() : [];
        if (!pts || pts.length < 2) break;
        var x0 = w, y0 = h, x1 = 0, y1 = 0;
        for (var k = 0; k < pts.length; k++) {
          var px = pts[k].getX ? pts[k].getX() : pts[k].x;
          var py = pts[k].getY ? pts[k].getY() : pts[k].y;
          if (px < x0) x0 = px; if (py < y0) y0 = py;
          if (px > x1) x1 = px; if (py > y1) y1 = py;
        }
        wctx.fillStyle = '#ffffff';
        wctx.fillRect(Math.max(0, x0 - 16), Math.max(0, y0 - 16), Math.max(24, x1 - x0 + 32), Math.max(24, y1 - y0 + 32));
      }
    }

    if (useJsQr && typeof window.jsQR === 'function') {
      var idata = wctx.getImageData(0, 0, w, h);
      var qr = window.jsQR(idata.data, w, h, { inversionAttempts: 'attemptBoth' });
      if (qr && qr.data) found[String(qr.data).trim()] = true;
    }
    work.width = 1; work.height = 1;
  }

  window.__scanImg = function(reqId, dataUrl, opts) {
    opts = opts || {};
    var img = new Image();
    img.onload = async function() {
      var found = {};
      var mlTiles = [];
      var base = document.createElement('canvas');
      var tile = document.createElement('canvas');
      try {
        // 축소 손실 방지를 위해 최대 3200px 고해상도 원본 유지
        var ow = img.naturalWidth || img.width;
        var oh = img.naturalHeight || img.height;
        var bs = Math.min(1, 3200 / Math.max(ow, oh));
        var fw = Math.max(1, Math.round(ow * bs));
        var fh = Math.max(1, Math.round(oh * bs));
        base.width = fw; base.height = fh;
        base.getContext('2d').drawImage(img, 0, 0, fw, fh);

        async function cropAndDecode(sx, sy, sw, sh, targetSide, doSharpen, exportNative, useJsQr) {
          var pad = 24;
          // 작은 영역은 최대 1.35배 업스케일 허용하여 소형 스티커 QR 복원
          var sc = Math.min(1.35, targetSide / Math.max(sw, sh));
          var dw = Math.max(1, Math.round(sw * sc));
          var dh = Math.max(1, Math.round(sh * sc));
          tile.width = dw + pad * 2;
          tile.height = dh + pad * 2;
          var tctx = tile.getContext('2d', { willReadFrequently: true });
          tctx.fillStyle = '#ffffff';
          tctx.fillRect(0, 0, tile.width, tile.height);
          tctx.drawImage(base, sx, sy, sw, sh, pad, pad, dw, dh);

          if (doSharpen) sharpenPixels(tile);
          if (exportNative && mlTiles.length < 15) {
            mlTiles.push(tile.toDataURL('image/jpeg', 0.92));
          }
          await decodeAllInCanvas(tile, found, useJsQr);
        }

        async function scanGrid(n, overlap, targetSide, doSharpen, exportNative, useJsQr) {
          var cw = fw / n, ch = fh / n;
          var px = cw * overlap, py = ch * overlap;
          for (var r = 0; r < n; r++) {
            for (var c = 0; c < n; c++) {
              var sx = Math.max(0, Math.floor(c * cw - px));
              var sy = Math.max(0, Math.floor(r * ch - py));
              var ex = Math.min(fw, Math.ceil((c + 1) * cw + px));
              var ey = Math.min(fh, Math.ceil((r + 1) * ch + py));
              await cropAndDecode(sx, sy, ex - sx, ey - sy, targetSide, doSharpen, exportNative, useJsQr);
              if (!opts.wide && Object.keys(found).length > 0 && !exportNative) return;
            }
          }
        }

        // 1단계: 전체 + 중앙 줌 + 2x2 사분면 샤프닝 크롭 + 3x3 구석 스와치 라벨 정밀 확대
        await cropAndDecode(0, 0, fw, fh, 1200, false, false, true);
        await cropAndDecode(Math.floor(fw * 0.18), Math.floor(fh * 0.18), Math.floor(fw * 0.64), Math.floor(fh * 0.64), 960, true, true, true);
        await scanGrid(2, 0.35, 960, true, true, true);
        if (opts.wide || Object.keys(found).length === 0) {
          await scanGrid(3, 0.38, 900, true, true, true);
        }

        // 2단계: 아직 미검출이거나 단체샷/재스캔 시 -> 4x4 초근접 샤프닝 + 빛반사 제거 적응형 이진화 + 회전 복원
        if (Object.keys(found).length === 0 || opts.rescue) {
          await scanGrid(4, 0.36, 860, true, false, true);

          if (Object.keys(found).length === 0) {
            var qcw = fw / 2, qch = fh / 2;
            for (var qr = 0; qr < 2; qr++) {
              for (var qc = 0; qc < 2; qc++) {
                var qsx = Math.max(0, Math.floor(qc * qcw - qcw * 0.3));
                var qsy = Math.max(0, Math.floor(qr * qch - qch * 0.3));
                var qex = Math.min(fw, Math.ceil((qc + 1) * qcw + qcw * 0.3));
                var qey = Math.min(fh, Math.ceil((qr + 1) * qch + qch * 0.3));
                tile.width = Math.min(920, qex - qsx);
                tile.height = Math.min(920, qey - qsy);
                tile.getContext('2d').drawImage(base, qsx, qsy, qex - qsx, qey - qsy, 0, 0, tile.width, tile.height);
                var binCvs = adaptiveThresholdCanvas(tile);
                await decodeAllInCanvas(binCvs, found, true);
                binCvs.width = 1; binCvs.height = 1;
              }
            }
          }

          if (Object.keys(found).length === 0) {
            var angles = [Math.PI / 6, -Math.PI / 6, Math.PI / 4];
            var side = 1050;
            tile.width = side; tile.height = side;
            var rctx = tile.getContext('2d', { willReadFrequently: true });
            for (var ai = 0; ai < angles.length; ai++) {
              rctx.fillStyle = '#ffffff';
              rctx.fillRect(0, 0, side, side);
              rctx.save();
              rctx.translate(side / 2, side / 2);
              rctx.rotate(angles[ai]);
              var rs = (side * 0.75) / Math.max(fw, fh);
              rctx.drawImage(base, (-fw * rs) / 2, (-fh * rs) / 2, fw * rs, fh * rs);
              rctx.restore();
              sharpenPixels(tile);
              await decodeAllInCanvas(tile, found, true);
              if (Object.keys(found).length > 0) break;
            }
          }
        }

        post({ reqId: reqId, values: Object.keys(found), mlTiles: mlTiles });
      } catch (err) {
        post({ reqId: reqId, values: Object.keys(found), mlTiles: mlTiles });
      } finally {
        base.width = 1; base.height = 1;
        tile.width = 1; tile.height = 1;
      }
    };
    img.onerror = function() { post({ reqId: reqId, values: [], mlTiles: [] }); };
    img.src = dataUrl;
  };

  post({ type: 'READY' });
})();
</script></body></html>`;

const QrVisionEngine = forwardRef((props, ref) => {
  const webRef = useRef(null);
  const readyRef = useRef(false);
  const queueRef = useRef([]);
  const pendingRef = useRef(new Map());
  const htmlRef = useRef(buildHtml());

  useEffect(() => () => {
    pendingRef.current.forEach((p) => p.resolve({ values: [], mlTiles: [] }));
    pendingRef.current.clear();
  }, []);

  const flush = () => {
    if (!readyRef.current || !webRef.current) return;
    while (queueRef.current.length > 0) {
      webRef.current.injectJavaScript(queueRef.current.shift());
    }
  };

  useImperativeHandle(ref, () => ({
    scanDataUrl: (dataUrl, options = {}) =>
      new Promise((resolve) => {
        const reqId = `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const timer = setTimeout(() => {
          if (pendingRef.current.has(reqId)) {
            pendingRef.current.delete(reqId);
            resolve({ values: [], mlTiles: [] });
          }
        }, 22000);

        pendingRef.current.set(reqId, {
          resolve: (res) => { clearTimeout(timer); resolve(res); },
        });

        const cmd = `window.__scanImg(${JSON.stringify(reqId)}, ${JSON.stringify(dataUrl)}, ${JSON.stringify(options)}); true;`;
        if (readyRef.current && webRef.current) webRef.current.injectJavaScript(cmd);
        else queueRef.current.push(cmd);
      }),
  }));

  return (
    <View style={{ position: 'absolute', width: 2, height: 2, opacity: 0, left: -300, top: -300 }} pointerEvents="none">
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={{ html: htmlRef.current }}
        javaScriptEnabled={true}
        onMessage={(e) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data);
            if (msg.type === 'READY') { readyRef.current = true; flush(); return; }
            if (msg.reqId && pendingRef.current.has(msg.reqId)) {
              const h = pendingRef.current.get(msg.reqId);
              pendingRef.current.delete(msg.reqId);
              h.resolve({ values: msg.values || [], mlTiles: msg.mlTiles || [] });
            }
          } catch (err) {}
        }}
      />
    </View>
  );
});

export default QrVisionEngine;
