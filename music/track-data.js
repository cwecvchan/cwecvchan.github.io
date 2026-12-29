const ID = /^[A-Za-z0-9]{22}$/;
const LINK = /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2,3}(?:-[a-z]{2,4})?\/)?(?:embed\/)?track\/([a-z0-9]{22})\/?(?:[?#][^\s<>"'\\\x00-\x1f]*)?$/i;
const ART = /^https:\/\/(?:i\.scdn\.co|image-cdn(?:-[a-z0-9]+)?\.spotifycdn\.com)\/image\/[a-z0-9_-]+$/i;
const ATTRIBUTES = new Set([
  'src', 'data-testid', 'title', 'style', 'width', 'height', 'frameborder', 'allow',
  'allowfullscreen', 'loading', 'referrerpolicy', 'sandbox', 'id', 'class', 'scrolling',
  'name', 'aria-label', 'tabindex'
]);

export function isId(value) {
  return typeof value === 'string' && ID.test(value);
}

// 只读取一个完整 iframe 的 src。粘贴的 HTML 和属性不会交给浏览器执行。
function iframeSource(text) {
  const match = /^<iframe(\s+[^<>]+)>\s*<\/iframe\s*>$/i.exec(text);
  if (!match) return '';
  const raw = match[1].trimEnd();
  const attr = /\s+([a-z][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/iy;
  const seen = new Set();
  let source = '';
  while (attr.lastIndex < raw.length) {
    const pair = attr.exec(raw);
    if (!pair) return '';
    const name = pair[1].toLowerCase();
    if (!ATTRIBUTES.has(name) || seen.has(name)) return '';
    seen.add(name);
    if (name === 'src') source = pair[2] ?? pair[3] ?? pair[4] ?? '';
  }
  return source;
}

export function parseTrack(text) {
  if (typeof text !== 'string' || text.length > 16384) return '';
  // 聊天或 Markdown 编辑器可能给标签、冒号和斜杠加上反斜线。
  const input = text.trim().replace(/\\([<>:/])/g, '$1');
  const uri = /^spotify:track:([A-Za-z0-9]{22})$/.exec(input);
  if (uri) return uri[1];
  const url = input.startsWith('<') ? iframeSource(input) : input;
  return LINK.exec(url)?.[1] ?? '';
}

export function coverUrl(value) {
  return typeof value === 'string' && ART.test(value) ? value : '';
}

export async function loadTrack(id, signal) {
  if (!isId(id)) throw new TypeError('Spotify 歌曲编号无效。');
  const url = 'https://open.spotify.com/track/' + id;
  const response = await fetch('https://open.spotify.com/oembed?url=' + encodeURIComponent(url), {
    signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error'
  });
  if (!response.ok) throw new Error('Spotify 暂时无法提供这首歌的信息。');
  const data = await response.json();
  const title = typeof data?.title === 'string' ? data.title.trim() : '';
  if (!title) throw new Error('Spotify 没有返回歌名。');
  return { id, title, cover: coverUrl(data.thumbnail_url) };
}

export function serviceId(service, value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    if (service === 'netease' && /^(?:y\.)?music\.163\.com$/.test(url.hostname)) {
      const u = url.hash.startsWith('#/') ? new URL(url.origin+url.hash.slice(1)) : url;
      if (!/^\/(?:m\/)?song\/?$/.test(u.pathname)) return '';
      if (u.searchParams.getAll('id').length!==1) return '';
      const id = u.searchParams.get('id');
      return /^[1-9]\d{0,14}$/.test(id) ? id : '';
    }
    if (service === 'qq' && /^(?:i\.)?y\.qq\.com$/.test(url.hostname)) {
      const detail = url.pathname.match(/^\/(?:n\/ryqq(?:_v2)?\/songDetail|n\/yqq\/song)\/([a-zA-Z0-9]{14})(?:\.html)?\/?$/);
      if (detail) return detail[1];
      const mid = url.searchParams.get('songmid');
      return /\/song(?:Detail)?\/?/i.test(url.pathname) && /^[a-zA-Z0-9]{14}$/.test(mid) ? mid : '';
    }
    if (service === 'apple' && ['music.apple.com','geo.music.apple.com'].includes(url.hostname)) {
      if (url.searchParams.getAll('i').length>1) return '';
      const path = url.pathname.match(/^\/(?:[a-z]{2}\/)?(song|album)\/(?:[^/]+\/)?(\d{5,14})\/?$/i);
      if (!path) return '';
      const id = path[1] === 'album' ? url.searchParams.get('i') : path[2];
      return /^\d{5,14}$/.test(id) ? id : '';
    }
    if (service === 'youtube') {
      if (url.searchParams.getAll('v').length>1) return '';
      const id = url.hostname === 'youtu.be' ? url.pathname.slice(1) :
        /^(?:(?:www|music|m)\.)?youtube\.com$/.test(url.hostname) && url.pathname === '/watch' ? url.searchParams.get('v') : '';
      return /^[\w-]{11}$/.test(id) ? id : '';
    }
  } catch { return ''; }
  return '';
}

export function publication({ id, title, artist = '', note = '', cover, added, apple, youtube, qq, netease, auto, manual }) {
  if (!isId(id)) throw new TypeError('Spotify 歌曲编号无效。');
  if (typeof title !== 'string' || !title.trim()) throw new TypeError('请填写歌名。');
  if (typeof added !== 'string' || !Number.isFinite(Date.parse(added))) {
    throw new TypeError('歌曲的添加时间无效。');
  }
  const record = { id, preview:true, title: title.trim(), artist: artist.trim(), note: note.trim(), cover: coverUrl(cover), added };
  if (/^\d{5,14}$/.test(apple || '')) record.apple = apple;
  if (/^[\w-]{11}$/.test(youtube || '')) record.youtube = youtube;
  if (/^[A-Za-z0-9]{14}$/.test(qq || '')) record.qq = qq;
  if (/^[1-9]\d{0,14}$/.test(netease || '')) record.netease = netease;
  if (auto && Object.keys(auto).length) record.auto = auto;
  if (manual && Object.keys(manual).length) record.links = manual;
  return githubFile(record, 'tracks', 'track', 's');
}

export function githubFile(record, folder, key, route) {
  // 保留单行 JSON，防止歌名或备注里的换行、Liquid 标签或 HTML 被当作模板处理。
  const json = JSON.stringify(record).replace(/[<>\u007f-\u009f\u2028\u2029\ufeff]|\{(?=[{%#])/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const path = 'music/' + folder + '/' + record.id + '.json';
  const content = '---\nlayout: null\n' + key + ': ' + json + '\nredirect_from: /music/' +
    route + '/' + record.id + '/\n---\n{{ page.' + key + ' | jsonify }}\n';
  const url = 'https://github.com/cwecvchan/cwecvchan.github.io/new/main?filename=' +
    encodeURIComponent(path) + '&value=' + encodeURIComponent(content);
  return { path, content, url };
}
