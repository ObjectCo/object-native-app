import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, 'ig-sync-config.json');

const SUPABASE_URL = 'https://seuykiuhurpmmltcyrzb.supabase.co';
const SUPABASE_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNldXlraXVodXJwbW1sdGN5cnpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ2ODM1NzIsImV4cCI6MjEwMDI1OTU3Mn0.cTRkRHfHVkRF_uMCmTntQqJy9m-r57oUgnu0p5VVPjE';

const DEFAULT_CFG = {
  accountHandle: 'objectlab.kr',
  accessToken: '',
  tokenRefreshedAt: 0,
  tokenExpiresInSec: 5184000,
  feedJsonUrl: 'https://feeds.behold.so/3QJMaBTXezvqUOT5MmGq',
  autoSyncEnabled: true,
  intervalMinutes: 30,
  supabaseEmail: '',
  supabasePassword: '',
  lastSyncAt: '',
  lastSyncResult: '',
  lastError: '',
  ignoredKeys: [],
};

// 동시 클릭이나 스케줄러 겹침 시 중복 실행을 원천 차단하는 서버 뮤텍스
let activeSyncPromise = null;


async function detectArticlesFromDataUris(dataUris = []) {
  if (process.platform !== 'darwin' || !Array.isArray(dataUris) || dataUris.length === 0) return [];
  const swiftScript = path.join(__dirname, 'ocr-article-detector.swift');
  if (!fs.existsSync(swiftScript)) return [];
  const tmpFiles = [];
  try {
    dataUris.slice(0, 6).forEach((dUri, i) => {
      if (typeof dUri === 'string' && dUri.startsWith('data:image/')) {
        const b64 = dUri.split(',')[1];
        if (b64) {
          const fp = path.join(os.tmpdir(), `ot_ocr_${Date.now()}_${i}.jpg`);
          fs.writeFileSync(fp, Buffer.from(b64, 'base64'));
          tmpFiles.push(fp);
        }
      }
    });
    if (tmpFiles.length === 0) return [];
    const { stdout } = await execFileAsync('/usr/bin/swift', [swiftScript, ...tmpFiles], { timeout: 25000 });
    return String(stdout || '').trim().split(',').map((s) => s.trim()).filter(Boolean);
  } catch (e) {
    return [];
  } finally {
    tmpFiles.forEach((f) => { try { fs.unlinkSync(f); } catch (e) {} });
  }
}

export function loadIgConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      const merged = { ...DEFAULT_CFG, ...raw };
      delete merged.syncedKeys;
      return merged;
    }
  } catch (e) {}
  return { ...DEFAULT_CFG };
}

export function saveIgConfig(patch) {
  const cur = loadIgConfig();
  const next = { ...cur, ...patch };
  delete next.syncedKeys;
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2));
  return next;
}

async function getSupabaseClientWithAuth(cfg) {
  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  if (cfg.supabaseEmail && cfg.supabasePassword) {
    const { error } = await sb.auth.signInWithPassword({
      email: cfg.supabaseEmail.trim(),
      password: cfg.supabasePassword,
    });
    if (error) {
      throw new Error('앱 계정 로그인 실패: ' + error.message);
    }
  }
  return sb;
}

export async function downloadAndCompressIgImage(imgUrl) {
  if (!imgUrl || typeof imgUrl !== 'string') return null;
  if (imgUrl.startsWith('data:image/')) return imgUrl;

  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  let tmpIn = path.join(os.tmpdir(), `ot_ig_in_${id}.img`);
  const tmpOut = path.join(os.tmpdir(), `ot_ig_out_${id}.jpg`);

  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 14000);
    const res = await fetch(imgUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      signal: ctrl.signal,
    });
    clearTimeout(tid);
    if (!res.ok) return imgUrl;

    const cType = String(res.headers.get('content-type') || '').toLowerCase();
    const ext = cType.includes('webp') || imgUrl.endsWith('.webp')
      ? '.webp'
      : cType.includes('png')
      ? '.png'
      : '.jpg';
    tmpIn = path.join(os.tmpdir(), `ot_ig_in_${id}${ext}`);

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 200) return imgUrl;
    fs.writeFileSync(tmpIn, buf);

    if (process.platform === 'darwin' && fs.existsSync('/usr/bin/sips')) {
      await execFileAsync('/usr/bin/sips', [
        '-Z',
        '880',
        '-s',
        'format',
        'jpeg',
        '-s',
        'formatOptions',
        '65',
        tmpIn,
        '--out',
        tmpOut,
      ]);
      if (fs.existsSync(tmpOut)) {
        const outBuf = fs.readFileSync(tmpOut);
        if (outBuf.length > 200) {
          return `data:image/jpeg;base64,${outBuf.toString('base64')}`;
        }
      }
    }

    if (buf.length <= 380 * 1024) {
      const mime = ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg';
      return `data:${mime};base64,${buf.toString('base64')}`;
    }
    return imgUrl;
  } catch (e) {
    return imgUrl;
  } finally {
    try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch (e) {}
    try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch (e) {}
  }
}

async function maybeRefreshMetaToken(cfg) {
  const token = String(cfg.accessToken || '').trim();
  if (!token) return token;
  const now = Date.now();
  const ageMs = now - (cfg.tokenRefreshedAt || 0);
  if (cfg.tokenRefreshedAt && ageMs < 7 * 24 * 3600 * 1000) {
    return token;
  }
  try {
    const url = `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`;
    const res = await fetch(url);
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.access_token) {
      saveIgConfig({
        accessToken: json.access_token,
        tokenRefreshedAt: now,
        tokenExpiresInSec: Number(json.expires_in) || 5184000,
      });
      return json.access_token;
    }
  } catch (e) {}
  if (!cfg.tokenRefreshedAt) saveIgConfig({ tokenRefreshedAt: now });
  return token;
}

async function fetchFromMetaGraphApi(token) {
  const fields =
    'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{id,media_type,media_url,thumbnail_url}';
  const igRes = await fetch(
    `https://graph.instagram.com/me/media?fields=${encodeURIComponent(fields)}&limit=15&access_token=${encodeURIComponent(token)}`
  );
  const igJson = await igRes.json().catch(() => ({}));
  let rawList = Array.isArray(igJson?.data) ? igJson.data : null;

  if (!rawList) {
    const fbAccRes = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=name,instagram_business_account{id,username}&access_token=${encodeURIComponent(token)}`
    );
    const fbAccJson = await fbAccRes.json().catch(() => ({}));
    const pages = Array.isArray(fbAccJson?.data) ? fbAccJson.data : [];
    const matchedPage =
      pages.find((p) => String(p?.instagram_business_account?.username || '').toLowerCase() === 'objectlab.kr') ||
      pages.find((p) => p?.instagram_business_account?.id);

    if (!matchedPage?.instagram_business_account?.id) {
      throw new Error(
        igJson?.error?.message ||
          fbAccJson?.error?.message ||
          '유효한 Instagram 프로페셔널 계정 미디어를 조회하지 못했습니다.'
      );
    }

    const igBizId = matchedPage.instagram_business_account.id;
    const fbMediaRes = await fetch(
      `https://graph.facebook.com/v21.0/${igBizId}/media?fields=${encodeURIComponent(fields)}&limit=15&access_token=${encodeURIComponent(token)}`
    );
    const fbMediaJson = await fbMediaRes.json().catch(() => ({}));
    if (!Array.isArray(fbMediaJson?.data)) {
      throw new Error(fbMediaJson?.error?.message || 'Facebook Graph 미디어 조회 실패');
    }
    rawList = fbMediaJson.data;
  }

  return rawList.map((m) => {
    const urls = [];
    if (m.media_type === 'CAROUSEL_ALBUM' && Array.isArray(m.children?.data)) {
      m.children.data.forEach((ch) => {
        const u = ch.media_type === 'VIDEO' ? ch.thumbnail_url || ch.media_url : ch.media_url || ch.thumbnail_url;
        if (u) urls.push(u);
      });
    }
    if (urls.length === 0) {
      const single = m.media_type === 'VIDEO' ? m.thumbnail_url || m.media_url : m.media_url || m.thumbnail_url;
      if (single) urls.push(single);
    }
    return {
      igId: String(m.id),
      permalink: String(m.permalink || 'https://www.instagram.com/objectlab.kr').replace(/\/$/, ''),
      caption: String(m.caption || '').trim(),
      imageUrls: urls.slice(0, 10),
      timestamp: m.timestamp || new Date().toISOString(),
    };
  });
}

async function fetchFromJsonFeedUrl(feedUrl) {
  const res = await fetch(feedUrl, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error(`JSON 피드 응답 오류 (HTTP ${res.status})`);
  const json = await res.json();

  const beholdArr = Array.isArray(json)
    ? json
    : Array.isArray(json?.posts)
    ? json.posts
    : Array.isArray(json?.media)
    ? json.media
    : null;

  if (beholdArr) {
    return beholdArr.slice(0, 20).map((p) => {
      const urls = [];
      if (Array.isArray(p.children) && p.children.length > 0) {
        p.children.forEach((ch) => {
          const u = ch.sizes?.large?.mediaUrl || ch.sizes?.medium?.mediaUrl || ch.thumbnailUrl || ch.mediaUrl;
          if (u) urls.push(u);
        });
      }
      if (urls.length === 0) {
        const u =
          p.sizes?.large?.mediaUrl ||
          p.sizes?.medium?.mediaUrl ||
          p.thumbnailUrl ||
          p.mediaUrl;
        if (u) urls.push(u);
      }
      return {
        igId: String(p.id || p.permalink),
        permalink: String(p.permalink || 'https://www.instagram.com/objectlab.kr').replace(/\/$/, ''),
        caption: String(p.caption || p.prunedCaption || '').trim(),
        imageUrls: urls.slice(0, 10),
        timestamp: p.timestamp || new Date().toISOString(),
      };
    });
  }

  if (Array.isArray(json?.items)) {
    return json.items.slice(0, 20).map((it) => {
      const urls = [];
      if (it.image) urls.push(it.image);
      if (Array.isArray(it.attachments)) {
        it.attachments.forEach((a) => {
          if (a.url && String(a.mime_type || '').startsWith('image/')) urls.push(a.url);
        });
      }
      return {
        igId: String(it.id || it.url),
        permalink: String(it.url || 'https://www.instagram.com/objectlab.kr').replace(/\/$/, ''),
        caption: String(it.content_text || it.title || '').trim(),
        imageUrls: Array.from(new Set(urls)).slice(0, 10),
        timestamp: it.date_published || new Date().toISOString(),
      };
    });
  }

  throw new Error('지원되지 않는 JSON 피드 형식입니다.');
}

function parseIgRowKey(row) {
  const th = String(row?.threads_handle || '');
  if (th.startsWith('ig:')) {
    const [igId, link] = th.slice(3).split('|');
    const cleanLink = String(link || '').replace(/\/$/, '');
    return { igId: igId || '', link: cleanLink, uniqueKey: igId || cleanLink || String(row.id) };
  }
  return { igId: '', link: '', uniqueKey: String(row?.content || '').trim().slice(0, 120) || String(row.id) };
}

// Supabase에 중복 저장된 인스타그램 글이 있으면 1건만 남기고 자동 삭제
export async function deduplicateSyncedIgPosts(existingSb = null) {
  const cfg = loadIgConfig();
  const sb = existingSb || (await getSupabaseClientWithAuth(cfg));
  const { data: rows, error } = await sb
    .from('community_posts')
    .select('id, threads_handle, content, created_at')
    .eq('category', '인스타그램')
    .order('id', { ascending: true })
    .limit(500);

  if (error || !Array.isArray(rows)) return 0;

  const seenKeys = new Set();
  const dupIds = [];

  for (const r of rows) {
    const { igId, link, uniqueKey } = parseIgRowKey(r);
    const isDup =
      (igId && seenKeys.has(`id:${igId}`)) ||
      (link && link !== 'https://www.instagram.com/objectlab.kr' && seenKeys.has(`link:${link}`)) ||
      seenKeys.has(`uk:${uniqueKey}`);

    if (isDup) {
      dupIds.push(r.id);
    } else {
      if (igId) seenKeys.add(`id:${igId}`);
      if (link && link !== 'https://www.instagram.com/objectlab.kr') seenKeys.add(`link:${link}`);
      seenKeys.add(`uk:${uniqueKey}`);
    }
  }

  if (dupIds.length > 0) {
    await sb.from('community_posts').delete().in('id', dupIds);
  }
  return dupIds.length;
}

export async function listSyncedCommunityIgPosts() {
  const cfg = loadIgConfig();
  const sb = await getSupabaseClientWithAuth(cfg);
  const { data, error } = await sb
    .from('community_posts')
    .select('id, author_name, content, images, threads_handle, created_at, likes, comments')
    .eq('category', '인스타그램')
    .order('created_at', { ascending: false })
    .limit(40);
  if (error) throw new Error(error.message);
  return data || [];
}

async function runSyncInternal({ resetIgnored = false } = {}) {
  let cfg = loadIgConfig();
  if (resetIgnored) {
    cfg = saveIgConfig({ ignoredKeys: [] });
  }

  const hasToken = Boolean(String(cfg.accessToken || '').trim());
  const hasFeedUrl = Boolean(String(cfg.feedJsonUrl || '').trim());

  if (!hasToken && !hasFeedUrl) {
    return { ok: false, error: 'Meta 액세스 토큰 또는 JSON 피드 URL을 먼저 입력해 주세요.' };
  }

  try {
    const sb = await getSupabaseClientWithAuth(cfg);

    // 1) 먼저 기존 중복 행이 있다면 깨끗하게 1건씩만 남기고 정리
    const removedDups = await deduplicateSyncedIgPosts(sb);

    // 2) 피드 원격 조회
    let posts = [];
    if (hasToken) {
      const activeToken = await maybeRefreshMetaToken(cfg);
      posts = await fetchFromMetaGraphApi(activeToken);
    } else {
      posts = await fetchFromJsonFeedUrl(cfg.feedJsonUrl.trim());
    }

    // 3) 로컬 캐시가 아닌 실제 Supabase community_posts 테이블의 현재 행만 기준으로 대조!
    const { data: existingRows, error: selErr } = await sb
      .from('community_posts')
      .select('id, threads_handle, content')
      .eq('category', '인스타그램')
      .limit(400);
    if (selErr) throw new Error(selErr.message);

    // 만약 사용자가 Supabase에서 인스타그램 글을 전부 비웠다면 숨김 목록(ignoredKeys)도 자동 초기화
    let ignoredList = Array.isArray(cfg.ignoredKeys) ? cfg.ignoredKeys : [];
    if ((existingRows || []).length === 0 && ignoredList.length > 0) {
      ignoredList = [];
      saveIgConfig({ ignoredKeys: [] });
    }

    const existingSet = new Set(ignoredList);
    (existingRows || []).forEach((r) => {
      const { igId, link } = parseIgRowKey(r);
      if (igId) existingSet.add(igId);
      if (link) existingSet.add(link);
    });

    const chronological = [...posts].sort((a, b) =>
      String(a.timestamp).localeCompare(String(b.timestamp))
    );

    let importedCount = 0;
    let skippedCount = 0;

    for (const post of chronological) {
      const cleanPermalink = String(post.permalink || '').replace(/\/$/, '');
      if (existingSet.has(post.igId) || (cleanPermalink && existingSet.has(cleanPermalink))) {
        skippedCount++;
        continue;
      }

      const compressedImages = [];
      for (const u of post.imageUrls.slice(0, 10)) {
        const dataUri = await downloadAndCompressIgImage(u);
        if (dataUri) compressedImages.push(dataUri);
      }

      const cleanCaption = post.caption || '@objectlab.kr 공식 인스타그램 신규 소식입니다.';
      const ocrCodes = await detectArticlesFromDataUris(compressedImages);
      const handleMeta = `ig:${post.igId}|${cleanPermalink || 'https://www.instagram.com/objectlab.kr'}${ocrCodes.length > 0 ? '|' + ocrCodes.join(',') : ''}`;

      const { error: insErr } = await sb.from('community_posts').insert([
        {
          author_name: 'objectlab.kr',
          author_company: 'OBJECT LAB',
          content: cleanCaption,
          images: compressedImages,
          category: '인스타그램',
          is_anonymous: false,
          threads_handle: handleMeta,
          created_at: post.timestamp || new Date().toISOString(),
          views: 0,
          likes: 0,
          comments: 0,
        },
      ]);

      if (insErr) {
        if (/row-level security|permission|42501/i.test(insErr.message)) {
          throw new Error(
            'Supabase 보안 정책(RLS)상 로그인 세션이 필요합니다. [앱 계정 이메일/비밀번호]를 1회 저장해 주세요.'
          );
        }
        throw new Error(insErr.message);
      }

      existingSet.add(post.igId);
      if (cleanPermalink) existingSet.add(cleanPermalink);
      importedCount++;
    }

    // 4) 혹시 모를 레이스 컨디션 방지를 위해 마무리 중복 점검 1회 더 수행
    const postDups = await deduplicateSyncedIgPosts(sb);
    const totalRemovedDups = removedDups + postDups;

    const nowStr = new Date().toLocaleString('ko-KR', { hour12: false });
    const resultText =
      `신규 ${importedCount}건 등록 (기존 ${skippedCount}건 유지` +
      (totalRemovedDups > 0 ? ` · 중복 ${totalRemovedDups}건 정리` : '') +
      ')';

    saveIgConfig({
      lastSyncAt: nowStr,
      lastSyncResult: resultText,
      lastError: '',
    });

    return {
      ok: true,
      importedCount,
      skippedCount,
      removedDuplicates: totalRemovedDups,
      totalFetched: posts.length,
    };
  } catch (err) {
    const msg = err?.message || String(err);
    saveIgConfig({
      lastSyncAt: new Date().toLocaleString('ko-KR', { hour12: false }),
      lastError: msg,
    });
    return { ok: false, error: msg };
  }
}

export async function syncInstagramToCommunity(opts = {}) {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }
  activeSyncPromise = runSyncInternal(opts).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

export async function publishManualInstagramPost({ permalink, caption, imageDataUris = [], imageUrl = '' }) {
  const cfg = loadIgConfig();
  const sb = await getSupabaseClientWithAuth(cfg);

  const finalImages = [];
  for (const dUri of imageDataUris.slice(0, 10)) {
    const comp = await downloadAndCompressIgImage(dUri);
    if (comp) finalImages.push(comp);
  }
  if (imageUrl && finalImages.length < 4) {
    const comp = await downloadAndCompressIgImage(imageUrl);
    if (comp) finalImages.push(comp);
  }

  const cleanLink = String(permalink || '').trim() || 'https://www.instagram.com/objectlab.kr';
  const cleanCaption = String(caption || '').trim();
  if (!cleanCaption && finalImages.length === 0) {
    throw new Error('본문 내용 또는 사진을 입력해 주세요.');
  }

  const manualId = `manual_${Date.now()}`;
  const { error } = await sb.from('community_posts').insert([
    {
      author_name: 'objectlab.kr',
      author_company: 'OBJECT LAB',
      content: cleanCaption || '@objectlab.kr 공식 인스타그램 소식입니다.',
      images: finalImages,
      category: '인스타그램',
      is_anonymous: false,
      threads_handle: `ig:${manualId}|${cleanLink}`,
      views: 0,
      likes: 0,
      comments: 0,
    },
  ]);

  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function deleteSyncedInstagramPost(postId) {
  const cfg = loadIgConfig();
  const sb = await getSupabaseClientWithAuth(cfg);

  // 상황판에서 특정 게시물 1개만 지울 때는 자동 동기화로 다시 살아나지 않도록 ignoredKeys에 기록
  const { data: row } = await sb
    .from('community_posts')
    .select('id, threads_handle')
    .eq('id', postId)
    .maybeSingle();

  if (row?.threads_handle && String(row.threads_handle).startsWith('ig:')) {
    const [igId] = String(row.threads_handle).slice(3).split('|');
    if (igId && !igId.startsWith('manual_')) {
      const nextIgnored = Array.from(new Set([...(cfg.ignoredKeys || []), igId]));
      saveIgConfig({ ignoredKeys: nextIgnored });
    }
  }

  const { error } = await sb
    .from('community_posts')
    .delete()
    .eq('id', postId)
    .eq('category', '인스타그램');
  if (error) throw new Error(error.message);
  return { ok: true };
}
