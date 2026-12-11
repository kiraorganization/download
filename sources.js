// sources.js — بحث وتحميل من مصادر مرخّصة فقط
// نفس الملف بيشتغل في المتصفح وفي اختبار node.

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const OPENVERSE_API = 'https://api.openverse.org/v1';
const ARCHIVE_SEARCH = 'https://archive.org/advancedsearch.php';
const ARCHIVE_META = 'https://archive.org/metadata';
const PEXELS_API = 'https://api.pexels.com';

export function stripHtml(s = '') {
  return String(s)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

const MIME_EXT = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/svg+xml': 'svg', 'image/tiff': 'tif', 'image/avif': 'avif', 'image/bmp': 'bmp',
  'video/webm': 'webm', 'video/mp4': 'mp4', 'video/ogg': 'ogv',
  'application/ogg': 'ogg', 'video/x-matroska': 'mkv', 'video/quicktime': 'mov',
  'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/mp4': 'm4a', 'audio/opus': 'opus'
};

const KNOWN_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'tif', 'tiff', 'bmp',
  'avif', 'mp4', 'webm', 'ogv', 'oga', 'ogg', 'mp3', 'wav', 'flac', 'm4a', 'mov', 'mkv', 'opus',
  'mpeg', 'mpg', 'avi', 'm4v', 'rm']);

export function extFromMime(mime, url = '') {
  const path = String(url).split('?')[0];
  const e = path.includes('.') ? path.split('.').pop().toLowerCase() : '';
  if (KNOWN_EXT.has(e)) return e === 'jpeg' ? 'jpg' : e;
  const m = (mime || '').split(';')[0].trim().toLowerCase();
  return MIME_EXT[m] || 'bin';
}

export function safeName(title, mime, url) {
  const base = stripHtml(title)
    .replace(/^File:/i, '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[\\/:*?"<>|\n\r\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'download';
  return `${base}.${extFromMime(mime, url)}`;
}

async function getJson(url, opts = {}, tries = 2) {
  let last = 'network';
  for (let i = 0; i < tries; i++) {
    let r;
    try { r = await fetch(url, opts); }
    catch (e) { last = 'network'; await new Promise(s => setTimeout(s, 500 * (i + 1))); continue; }
    if (r.ok) return r.json();
    last = r.status;
    if (r.status === 429 || r.status === 401 || r.status === 403 || r.status >= 500) {
      await new Promise(s => setTimeout(s, 700 * (i + 1)));
      continue;
    }
    throw new Error(`http ${r.status}`);
  }
  throw new Error(`http ${last}`);
}

// ---------- ويكيميديا كومنز ----------
function commonsItem(p) {
  const ii = p.imageinfo?.[0];
  if (!ii || !ii.url) return null;
  const em = ii.extmetadata || {};
  return {
    id: `commons:${p.pageid || p.title}`,
    source: 'commons',
    sourceLabel: 'ويكيميديا كومنز',
    title: stripHtml(p.title || '').replace(/^File:/, ''),
    author: stripHtml(em.Artist?.value || '').slice(0, 70) || 'غير معروف',
    license: stripHtml(em.LicenseShortName?.value || '') || 'رخصة حرة',
    licenseUrl: em.LicenseUrl?.value || 'https://commons.wikimedia.org/wiki/Commons:Licensing',
    pageUrl: `https://commons.wikimedia.org/?curid=${p.pageid}`,
    thumbUrl: ii.thumburl || ii.url,
    fileUrl: String(ii.url).split('?')[0],
    mime: ii.mime || '',
    size: ii.size || 0,
    width: ii.width || null,
    height: ii.height || null,
    duration: ii.duration ? Math.round(ii.duration) : null
  };
}

export async function searchCommons(q, type, limit = 24) {
  const ft = type === 'video' ? 'filetype:video'
    : type === 'audio' ? 'filetype:audio' : 'filetype:bitmap';
  const params = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search',
    gsrsearch: `${ft} ${q}`, gsrnamespace: '6', gsrlimit: String(limit),
    prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: '480'
  });
  const d = await getJson(`${COMMONS_API}?${params}`);
  return Object.values(d?.query?.pages || {}).map(commonsItem).filter(Boolean);
}

async function commonsByTitle(title) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', titles: title,
    prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: '480'
  });
  const d = await getJson(`${COMMONS_API}?${params}`);
  return Object.values(d?.query?.pages || {}).map(commonsItem).filter(Boolean);
}

// ---------- أوبنفيرس ----------
export async function searchOpenverse(q, type, limit = 24) {
  if (type === 'video') return []; // أوبنفيرس مفيهوش فيديو
  const kind = type === 'audio' ? 'audio' : 'images';
  const params = new URLSearchParams({ q, page_size: String(limit), mature: 'false' });
  const d = await getJson(`${OPENVERSE_API}/${kind}/?${params}`);
  return (d.results || []).map(it => {
    const lic = String(it.license || '').toLowerCase();
    return {
      id: `ov:${it.id}`,
      source: 'openverse',
      sourceLabel: 'أوبنفيرس',
      title: stripHtml(it.title || '') || 'بدون عنوان',
      author: stripHtml(it.creator || '') || 'غير معروف',
      license: lic ? `${lic.toUpperCase()}${it.license_version ? ' ' + it.license_version : ''}` : 'رخصة حرة',
      licenseUrl: it.license_url || (lic ? `https://creativecommons.org/licenses/${lic}/${it.license_version || ''}` : ''),
      pageUrl: it.foreign_landing_url || it.detail_url || '',
      thumbUrl: it.thumbnail || it.url,
      fileUrl: it.url,
      mime: type === 'audio' ? 'audio/mpeg' : '',
      size: it.filesize || 0,
      width: it.width || null,
      height: it.height || null,
      duration: it.duration ? Math.round(it.duration / 1000) : null
    };
  }).filter(x => x.fileUrl);
}

// ---------- أرشيف الإنترنت ----------
const ARCHIVE_LIC = [
  [/publicdomain\/zero/i, 'CC0 1.0'],
  [/publicdomain\/mark/i, 'ملك عام'],
  [/by-nc-sa\/(\d\.\d)/i, 'CC BY-NC-SA $1'],
  [/by-sa\/(\d\.\d)/i, 'CC BY-SA $1'],
  [/by-nc\/(\d\.\d)/i, 'CC BY-NC $1'],
  [/by\/(\d\.\d)/i, 'CC BY $1'],
  [/publicdomain/i, 'ملك عام'],
  [/creativecommons/i, 'كرييتيف كومنز']
];

function licName(url = '') {
  for (const [re, name] of ARCHIVE_LIC) {
    const m = String(url).match(re);
    if (m) return name.replace('$1', m[1] || '');
  }
  return 'رخصة حرة';
}

// مجموعات مؤسسية/مفتوحة معروفة، عشان نتجنّب الملفات المرفوعة بحقوق ومعلّمة غلط كملك عام
const IA_COLLECTIONS = {
  image: ['glam', 'europeana', 'smithsonian', 'getty', 'clevelandart', 'metmuseum',
    'brooklynmuseum', 'nationalgalleryofart', 'opensource_image'],
  video: ['prelinger', 'classic_tv', 'computerchronicles', 'ephemera'],
  audio: ['opensource_audio']
};

export async function searchArchive(q, type, limit = 12) {
  const mt = type === 'video' ? 'movies' : type === 'audio' ? 'audio' : 'image';
  const cols = (IA_COLLECTIONS[type] || IA_COLLECTIONS.image).join(' OR ');
  const solr = `(${q}) AND mediatype:(${mt}) AND licenseurl:(*publicdomain* OR *creativecommons*) AND collection:(${cols})`;
  const params = new URLSearchParams();
  params.set('q', solr);
  params.set('rows', String(limit));
  params.set('page', '1');
  params.set('output', 'json');
  ['identifier', 'title', 'creator', 'licenseurl', 'mediatype'].forEach(f => params.append('fl[]', f));
  const d = await getJson(`${ARCHIVE_SEARCH}?${params}`);
  return (d?.response?.docs || []).map(x => ({
    id: `ia:${x.identifier}`,
    source: 'archive',
    sourceLabel: 'أرشيف الإنترنت',
    title: stripHtml(Array.isArray(x.title) ? x.title[0] : (x.title || x.identifier)),
    author: stripHtml(Array.isArray(x.creator) ? x.creator[0] : (x.creator || '')) || 'غير معروف',
    license: licName(x.licenseurl),
    licenseUrl: x.licenseurl || '',
    pageUrl: `https://archive.org/details/${x.identifier}`,
    thumbUrl: `https://archive.org/services/img/${x.identifier}`,
    fileUrl: null, mime: '', size: 0,
    width: null, height: null, duration: null,
    needsResolve: true
  }));
}

// الترتيب هنا مهم: بنفضّل صيغة معقولة الحجم على أكبر ملف
const IA_FORMATS = {
  image: [/^JPEG$/i, /^PNG$/i, /^WebP$/i, /^GIF$/i, /image/i],
  video: [/h\.?264|^MPEG4$|512Kb MPEG4/i, /^Ogg Video$/i, /WebM|Matroska/i,
    /MPEG2|MPEG1/i, /QuickTime|Cinepack/i, /Real Media/i],
  audio: [/Ogg Vorbis/i, /^VBR MP3$|^MP3$/i, /Flac/i, /WAVE|AAC/i]
};

export async function resolveArchiveFile(item, type) {
  const ident = String(item.id).replace(/^ia:/, '');
  const d = await getJson(`${ARCHIVE_META}/${ident}`);
  const files = (d.files || []).filter(f => {
    const n = f.name || '';
    return n && !/_thumb|__ia_thumb|\.torrent$|_meta\.|_files\.xml|\.sqlite$/i.test(n);
  });
  const patterns = IA_FORMATS[type] || IA_FORMATS.image;
  const rank = f => {
    const s = `${f.format || ''} ${f.name || ''}`;
    for (let i = 0; i < patterns.length; i++) if (patterns[i].test(f.format || '') || patterns[i].test(f.name || '')) return i;
    return patterns.length + 1;
  };
  let pool = files.filter(f => rank(f) <= patterns.length);
  if (!pool.length) pool = files.filter(f => !/\.(xml|sqlite|torrent|txt|md|json)$/i.test(f.name));
  if (!pool.length) throw new Error('no file');
  // أفضل صيغة الأول، وبعدها الأكبر حجمًا جوه نفس الصيغة
  pool.sort((a, b) => (rank(a) - rank(b)) || (Number(b.size || 0) - Number(a.size || 0)));
  const best = pool[0];
  const ext = (best.name.split('.').pop() || '').toLowerCase();
  const guess = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mp3: 'audio/mpeg', ogg: 'audio/ogg',
    oga: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav' }[ext] || '';
  return {
    fileUrl: `https://archive.org/download/${ident}/${encodeURIComponent(best.name)}`,
    mime: guess,
    size: Number(best.size || 0)
  };
}

// ---------- بيكسلز (بمفتاح المستخدم) ----------
function pexelsPhoto(p) {
  return {
    id: `px:${p.id}`, source: 'pexels', sourceLabel: 'بيكسلز',
    title: stripHtml(p.alt || '') || `صورة ${p.id}`,
    author: p.photographer || 'غير معروف',
    license: 'رخصة بيكسلز',
    licenseUrl: 'https://www.pexels.com/license/',
    pageUrl: p.url || '',
    thumbUrl: p.src?.medium || p.src?.small || p.src?.original,
    fileUrl: p.src?.original || p.src?.large2x,
    mime: 'image/jpeg', size: 0,
    width: p.width || null, height: p.height || null, duration: null
  };
}

function pexelsVideo(v) {
  const files = (v.video_files || []).filter(f => f.link).sort((a, b) => (b.width || 0) - (a.width || 0));
  const best = files.find(f => /mp4/i.test(f.file_type || '')) || files[0];
  return {
    id: `pxv:${v.id}`, source: 'pexels', sourceLabel: 'بيكسلز',
    title: `فيديو ${v.id}`,
    author: v.user?.name || 'غير معروف',
    license: 'رخصة بيكسلز',
    licenseUrl: 'https://www.pexels.com/license/',
    pageUrl: v.url || '',
    thumbUrl: v.image || '',
    fileUrl: best?.link || null,
    mime: best?.file_type || 'video/mp4', size: 0,
    width: best?.width || v.width || null, height: best?.height || v.height || null,
    duration: v.duration || null
  };
}

export async function searchPexels(q, type, limit, key) {
  if (!key) throw new Error('no key');
  const base = type === 'video' ? 'videos' : 'photos';
  if (type === 'audio') return []; // بيكسلز مفيهوش صوت
  const params = new URLSearchParams({ query: q, per_page: String(limit), page: '1' });
  const d = await getJson(`${PEXELS_API}/v1/${base}/search?${params}`, {
    headers: { Authorization: key }
  });
  const list = type === 'video' ? (d.videos || []) : (d.photos || []);
  return list.map(type === 'video' ? pexelsVideo : pexelsPhoto).filter(x => x.fileUrl);
}

// ---------- التجميع ----------
export async function searchAll({ q, type = 'image', source = 'all', limit = 24, keys = {} }) {
  const query = String(q || '').trim();
  if (!query) return { items: [], errors: [] };
  const jobs = [], errors = [];
  const wrap = (name, p) => p.catch(e => { errors.push({ name, code: e.message }); return []; });

  if (source === 'all' || source === 'commons') jobs.push(wrap('كومنز', searchCommons(query, type, limit)));
  if (source === 'all' || source === 'openverse') jobs.push(wrap('أوبنفيرس', searchOpenverse(query, type, limit)));
  if (source === 'archive') jobs.push(wrap('أرشيف الإنترنت', searchArchive(query, type, Math.min(limit, 12))));
  if (source === 'all') jobs.push(wrap('أرشيف الإنترنت', searchArchive(query, type, 10)));
  if ((source === 'all' || source === 'pexels') && keys.pexels && type !== 'audio') {
    jobs.push(wrap('بيكسلز', searchPexels(query, type, Math.min(limit, 24), keys.pexels)));
  }

  const groups = await Promise.all(jobs);
  let items = [];
  if (source === 'all') {
    const max = Math.max(...groups.map(g => g.length), 0);
    for (let i = 0; i < max; i++) for (const g of groups) if (g[i]) items.push(g[i]);
  } else {
    items = groups.flat();
  }
  return { items, errors };
}

// ---------- تحليل اللينك المُلصق ----------
export function looksLikeUrl(s = '') {
  return /^https?:\/\//i.test(String(s).trim());
}

export async function resolveUrl(rawUrl, { type = 'image', keys = {} } = {}) {
  let u;
  try { u = new URL(String(rawUrl).trim()); } catch { throw new Error('لينك غير صالح'); }
  const host = u.hostname.replace(/^www\./, '');
  const path = decodeURIComponent(u.pathname);

  // كومنز: صفحة ملف
  if (host.endsWith('wikimedia.org') && path.startsWith('/wiki/')) {
    const title = path.slice('/wiki/'.length).replace(/_/g, ' ');
    const found = await commonsByTitle(title.startsWith('File:') ? title : `File:${title}`);
    if (found.length) return found;
    throw new Error('الملف مش موجود على كومنز');
  }
  // كومنز: رابط ملف مباشر
  if (host === 'upload.wikimedia.org') {
    const name = path.split('/').pop() || 'ملف';
    return [{
      id: `direct:${u.href}`, source: 'commons', sourceLabel: 'ويكيميديا كومنز',
      title: name, author: 'راجع صفحة الملف', license: 'رخصة حرة',
      licenseUrl: 'https://commons.wikimedia.org/wiki/Commons:Licensing',
      pageUrl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(name)}`,
      thumbUrl: u.href, fileUrl: u.href, mime: '', size: 0,
      width: null, height: null, duration: null, direct: true
    }];
  }
  // أرشيف الإنترنت
  if (host === 'archive.org') {
    const m = path.match(/^\/(?:details|download|embed)\/([^/]+)/);
    if (m) {
      const ident = m[1];
      const meta = await getJson(`${ARCHIVE_META}/${ident}`).catch(() => null);
      const md = meta?.metadata || {};
      const item = {
        id: `ia:${ident}`, source: 'archive', sourceLabel: 'أرشيف الإنترنت',
        title: stripHtml(md.title || ident),
        author: stripHtml(md.creator || '') || 'غير معروف',
        license: licName(md.licenseurl),
        licenseUrl: md.licenseurl || '',
        pageUrl: `https://archive.org/details/${ident}`,
        thumbUrl: `https://archive.org/services/img/${ident}`,
        fileUrl: null, mime: '', size: 0, width: null, height: null, duration: null,
        needsResolve: true
      };
      // لو اللينك لملف بعينه، نستخدمه زي ما هو
      if (/^\/download\//.test(path) && path.split('/').length > 3) {
        item.fileUrl = `https://archive.org/download/${ident}/${encodeURIComponent(path.split('/').slice(3).join('/'))}`;
      } else {
        // نستنتج النوع من العنصر نفسه، مش من فلتر الصفحة
        const t = md.mediatype === 'movies' ? 'video' : md.mediatype === 'audio' ? 'audio' : 'image';
        try {
          const res = await resolveArchiveFile(item, t);
          Object.assign(item, res, { needsResolve: false });
        } catch {}
      }
      return [item];
    }
  }
  // أوبنفيرس
  if (host.endsWith('openverse.org')) {
    const m = path.match(/\/(?:image|audio)\/([0-9a-f-]{20,})/i);
    if (m) {
      const kind = path.includes('/audio/') ? 'audio' : 'images';
      const d = await getJson(`${OPENVERSE_API}/${kind}/${m[1]}/`).catch(() => null);
      if (d) {
        const lic = String(d.license || '').toLowerCase();
        return [{
          id: `ov:${d.id}`, source: 'openverse', sourceLabel: 'أوبنفيرس',
          title: stripHtml(d.title || '') || 'بدون عنوان',
          author: stripHtml(d.creator || '') || 'غير معروف',
          license: lic ? lic.toUpperCase() : 'رخصة حرة',
          licenseUrl: d.license_url || '', pageUrl: d.foreign_landing_url || u.href,
          thumbUrl: d.thumbnail || d.url, fileUrl: d.url, mime: '', size: 0,
          width: d.width || null, height: d.height || null, duration: null
        }];
      }
    }
  }
  // روابط ملفات مباشرة من مضيفات مدعومة
  const directHosts = ['upload.wikimedia.org', 'archive.org', 'images.pexels.com', 'live.staticflickr.com'];
  if (directHosts.some(h => host === h || host.endsWith('.' + h))) {
    const name = path.split('/').pop() || 'ملف';
    return [{
      id: `direct:${u.href}`, source: 'direct', sourceLabel: 'رابط مباشر',
      title: name, author: 'راجع المصدر', license: 'راجع رخصة المصدر',
      licenseUrl: '', pageUrl: u.href, thumbUrl: u.href, fileUrl: u.href,
      mime: '', size: 0, width: null, height: null, duration: null, direct: true
    }];
  }
  throw new Error('اللينك ده مش من مصدر مدعوم. المدعوم: ويكيميديا كومنز، أرشيف الإنترنت، أوبنفيرس، بيكسلز.');
}

// ---------- جلب الملف ----------
export async function fetchFile(item, { type = 'image' } = {}) {
  let src = item;
  if (!src.fileUrl && src.needsResolve) src = { ...item, ...(await resolveArchiveFile(item, type)) };
  if (!src.fileUrl) throw new Error('لا يوجد رابط ملف');
  const res = await fetch(src.fileUrl, { mode: 'cors' });
  if (!res.ok) throw new Error(`http ${res.status}`);
  const ct = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (/^text\/html/i.test(ct)) throw new Error('المصدر رجّع صفحة بدل الملف');
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength < 256) throw new Error('الملف فاضي أو غير متاح');
  const mime = ct || src.mime || '';
  return {
    buffer, contentType: mime, bytes: buffer.byteLength,
    filename: safeName(src.title, mime, src.fileUrl),
    resolvedUrl: src.fileUrl
  };
}
