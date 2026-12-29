import {isId, parseTrack, coverUrl, loadTrack, publication, serviceId} from './track-data.js';

const $ = id => document.getElementById(id);
const node = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
};
const icon = (name, cls = 'icon') => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#' + name);
  svg.append(use);
  return svg;
};
function link(url, text, cls) {
  const a = node('a', cls, text);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.href = url;
  return a;
}
const shareUrl = id => new URL('./?t=' + id, location.href).href;
const songlink = id => 'https://song.link/s/' + id;
const spotify = id => 'https://open.spotify.com/track/' + id;
const params = new URLSearchParams(location.search);
const requested = params.get('t');
const single = isId(requested);
let catalog = [];
let current = null;
let toastTimer;

function notify(message) {
  const box = $('toast');
  clearTimeout(toastTimer);
  box.textContent = message;
  if (box.showPopover && !box.matches(':popover-open')) box.showPopover();
  toastTimer = setTimeout(() => {
    if (box.hidePopover && box.matches(':popover-open')) box.hidePopover();
    box.textContent = '';
  }, 2400);
}
function options(title, ...children) {
  $('options-title').textContent = title;
  $('options-body').replaceChildren(...children);
  $('options').showModal();
}
async function copy(id) {
  const url = shareUrl(id);
  try {
    await navigator.clipboard.writeText(url);
    notify('分享链接已复制');
  } catch {
    if ($('editor').open) {
      $('result-url').select();
      notify('链接已选中，请手动复制');
      return;
    }
    const field = node('input','manual');
    field.value = url;
    field.readOnly = true;
    field.setAttribute('aria-label', '分享链接');
    options('请手动复制链接', field);
    field.select();
  }
}

function matcher(id, height) {
  const frame = node('iframe');
  frame.title = 'Songlink 匹配到的音乐平台';
  frame.height = height;
  frame.setAttribute('sandbox','allow-same-origin allow-scripts allow-presentation allow-popups allow-popups-to-escape-sandbox');
  frame.referrerPolicy = 'no-referrer';
  frame.src = 'https://odesli.co/embed/?url=' + encodeURIComponent(songlink(id));
  return frame;
}
function morePlatforms(track) {
  const body = [matcher(track.id, 160)];
  const a = link(songlink(track.id), '打开 Songlink 完整列表', 'text-link');
  const tip = node('p','hint');
  tip.append(a, '。各平台可播放的版本可能因地区而不同。');
  body.push(tip);
  if (track.title) {
    const q = encodeURIComponent([track.title, track.artist].filter(Boolean).join(' '));
    const links = node('div','services');
    links.append(
      link('https://music.163.com/#/search/m/?s=' + q + '&type=1','搜网易云音乐','button white'),
      link('https://y.qq.com/n/ryqq/search?w=' + q,'搜 QQ 音乐','button white')
    );
    body.push(links);
  }
  options('更多平台', ...body);
}
function service(logo, label, url, search = false) {
  const el = url ? link(url, '', 'service') : node('button','service');
  el.append(icon(logo,'logo'), node('span', '', label));
  if (search) {
    el.append(node('span','tag','搜索'));
    el.title = '在 ' + label + ' 搜索这首歌';
  } else {
    el.append(icon(url ? 'out' : 'next'));
  }
  return el;
}
function platforms(track) {
  const q = encodeURIComponent([track.title, track.artist].filter(Boolean).join(' '));
  const apple = /^\d{5,14}$/.test(track.apple || '') ? 'https://music.apple.com/us/song/' + track.apple : '';
  const yt = /^[a-zA-Z0-9_-]{11}$/.test(track.youtube || '') ? 'https://music.youtube.com/watch?v=' + track.youtube : '';
  const services = $('services');
  services.replaceChildren(service('spotify','Spotify',spotify(track.id)));
  if (track.title) {
    services.append(
      service('apple','Apple Music', apple || 'https://music.apple.com/search?term=' + q, !apple),
      service('yt','YouTube Music', yt || 'https://music.youtube.com/search?q=' + q, !yt)
    );
  }
  const more = service('more','更多平台');
  more.onclick = () => morePlatforms(track);
  services.append(more);
  // For an uncurated track let Songlink resolve other exact matches in the page.
  $('matches').replaceChildren();
  if (!(apple && yt)) $('matches').append(matcher(track.id, 68));
  $('listening').hidden = false;
}

function explain(text) {
  $('notice').hidden = !text;
  $('notice').textContent = text;
}
function showTrack(track) {
  current = track;
  const index = catalog.findIndex(t => t.id === track.id);
  const num = String(catalog.length - index).padStart(3,'0');
  $('number').textContent = index >= 0 ? 'Nº ' + num : 'SINGLE';
  $('featured-label').textContent = single ? '单曲分享' : '最近分享';
  $('title').textContent = track.title || 'Spotify 单曲';
  $('title').classList.toggle('long', (track.title || '').length > 20);
  document.title = $('title').textContent + (track.artist ? ' · ' + track.artist : '') + '｜听歌手记';
  $('artist').replaceChildren();
  if (track.artist) $('artist').append(node('strong','',track.artist));
  if (track.album) $('artist').append(node('span','',track.album));
  $('note').hidden = !track.note;
  $('note').textContent = track.note || '';
  const img = $('art');
  img.hidden = true;
  img.onload = () => img.hidden = false;
  img.onerror = () => img.hidden = true;
  const art = coverUrl(track.cover);
  if (art) img.src = art;
  platforms(track);
}
$('share').onclick = () => copy(current.id);
$('listen').onclick = () => {
  const frame = node('iframe');
  frame.title = '在 Spotify 试听' + (current.title || '歌曲');
  frame.height = 152;
  frame.allow = 'encrypted-media; fullscreen; picture-in-picture';
  frame.src = 'https://open.spotify.com/embed/track/' + current.id + '?utm_source=generator';
  const tip = node('p','hint','可试听的长度由 Spotify 决定。若播放器未加载，请');
  tip.append(link(spotify(current.id),'在 Spotify 打开','text-link'), '。');
  options('Spotify 试听', frame, tip);
};
$('options').addEventListener('close', () => $('options-body').replaceChildren());
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
}

const batch = 30;
let limit = batch;
function row(track, i) {
  const item = node('li','row');
  const open = node('a','open');
  open.href = shareUrl(track.id);
  const pos = node('span','pos');
  if (current?.id === track.id) pos.append(icon('waves'));
  else pos.textContent = String(i + 1).padStart(2,'0');
  const thumb = node('span','thumb');
  thumb.append(icon('waves'));
  const cover = coverUrl(track.cover);
  if (cover) {
    const img = node('img');
    img.loading = 'lazy';
    img.alt = '';
    img.onerror = () => thumb.replaceChildren(icon('waves'));
    img.src = cover;
    thumb.replaceChildren(img);
  }
  open.append(pos,thumb,node('strong','',track.title),node('span','artist',track.artist),node('span','album',track.album));
  const share = node('button','icon-button');
  share.append(icon('link'));
  share.title = '复制《' + track.title + '》的分享链接';
  share.setAttribute('aria-label', share.title);
  share.onclick = () => copy(track.id);
  item.append(open,share);
  return item;
}
function renderList() {
  const words = $('search-box').value.trim().toLowerCase().split(/\s+/);
  const tracks = catalog.filter(t => {
    const text = [t.title,t.artist,t.album,t.note].join(' ').toLowerCase();
    return words.every(w => text.includes(w));
  });
  $('count').textContent = tracks.length + ' 首';
  $('rows').replaceChildren(...tracks.slice(0,limit).map(row));
  $('nothing').hidden = !!tracks.length;
  $('load').hidden = tracks.length <= limit;
}
$('load').onclick = () => { limit += batch; renderList(); };
$('search-box').oninput = () => { limit = batch; renderList(); };

let draft;
let request;
function prepareCommit() {
  $('write').removeAttribute('href');
  $('filename').value = $('contents').value = '';
  if (!draft || !$('song-title').value.trim()) return;
  const extras = {};
  for (const name of ['apple','youtube']) {
    const field = $('song-' + name);
    extras[name] = serviceId(name, field.value);
    const invalid = field.value && !extras[name];
    field.setCustomValidity(invalid ? '请粘贴这个平台的单曲链接，或留空。' : '');
    if (invalid) return;
  }
  const {url, path, content} = publication({
    ...draft, ...extras, title:$('song-title').value, artist:$('song-artist').value, note:$('song-note').value
  });
  $('write').href = url;
  $('filename').value = path;
  $('contents').value = content;
}
$('publish').addEventListener('input', prepareCommit);
$('write').onclick = event => {
  prepareCommit();
  if (!$('write').hasAttribute('href')) {
    event.preventDefault();
    if (!$('song-title').value.trim()) {
      $('song-title').value = '';
      $('song-title').reportValidity();
    } else {
      $('extra').open = true;
      $('extra').querySelector('input:invalid')?.reportValidity();
    }
    return;
  }
  watchForSong(draft.id);
};
document.querySelectorAll('input[readonly],textarea[readonly]').forEach(el => el.onclick = () => el.select());
$('copy-result').onclick = () => copy(draft.id);
function resetDraft() {
  request?.abort();
  draft = null;
  $('result').hidden = $('error').hidden = true;
  $('generate').hidden = false;
  for (const block of $('result').querySelectorAll('details')) block.open = false;
  for (const field of $('publish').querySelectorAll('input,textarea')) {
    field.value = '';
    field.setCustomValidity('');
  }
}
$('source').addEventListener('input', resetDraft);
$('add').onclick = () => { $('editor').showModal(); $('source').focus(); $('source').select(); };
$('form').onsubmit = async event => {
  event.preventDefault();
  resetDraft();
  const id = parseTrack($('source').value);
  if (!id) {
    $('error').textContent = '请粘贴 Spotify 的单曲链接或单曲嵌入代码。专辑、歌单和短链接请先打开，再复制歌曲网址。';
    $('error').hidden = false;
    return;
  }
  draft = {id, added:new Date().toISOString()};
  const saved = catalog.find(t => t.id === id);
  $('generate').hidden = true;
  $('result').hidden = false;
  $('preview').href = $('result-url').value = shareUrl(id);
  $('duplicate').hidden = !saved;
  $('publish').hidden = !!saved;
  $('generated').textContent = saved ? '《' + saved.title + '》的链接已生成。' : '链接已生成。正在核对歌名…';
  if (saved) return;
  request = new AbortController();
  const ctrl = request;
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const data = await loadTrack(id,ctrl.signal);
    if (request !== ctrl || draft?.id !== id) return;
    draft.cover = data.cover;
    if (!$('song-title').value) $('song-title').value = data.title.slice(0,160);
    $('generated').textContent = '《' + data.title + '》的链接已生成，可以直接分享。';
    prepareCommit();
  } catch {
    if (request !== ctrl || draft?.id !== id) return;
    $('generated').textContent = '未能核实这首歌。请先查看分享页，确认歌曲可以打开。收录时请手动填写歌名。';
  } finally {
    clearTimeout(timer);
  }
};

async function getCatalog() {
  const r = await fetch('./catalog.json',{cache:'no-cache', signal:AbortSignal.timeout(6000)});
  if (!r.ok) throw new Error('catalog');
  const data = await r.json();
  return data.filter(t => t && isId(t.id) && typeof t.title === 'string' && t.title.trim())
    .sort((a,b) => Date.parse(b.added) - Date.parse(a.added));
}

// Opening GitHub is not a successful write. Only confirm after Pages serves the song.
let poll;
function watchForSong(id) {
  clearInterval(poll);
  const until = Date.now() + 600000;
  const timer = poll = setInterval(async () => {
    if (Date.now() > until) return clearInterval(timer);
    if (document.hidden) return;
    let next;
    try { next = await getCatalog(); } catch { return; }
    if (timer !== poll || !next.some(t => t.id === id)) return;
    clearInterval(timer);
    catalog = next;
    showTrack(catalog[0]);
    $('library').hidden = false;
    renderList();
    if (draft?.id === id) {
      $('publish').hidden = true;
      $('duplicate').hidden = false;
      $('duplicate').textContent = '已收进公开歌单。之前复制的链接仍然有效。';
    }
    notify('公开歌单已更新');
  }, 15000);
}

async function start() {
  $('all').hidden = !single;
  $('add').hidden = single;
  if (requested !== null && !single) explain('分享链接里的歌曲编号无效，下面显示的是公开歌单。');
  try {
    catalog = await getCatalog();
  } catch {
    if (!single) explain('歌单暂时无法加载，请稍后刷新。你仍然可以生成单曲链接。');
  }
  if (single) {
    const saved = catalog.find(t => t.id === requested);
    if (saved) return showTrack(saved);
    $('title').textContent = '正在读取歌曲…';
    try {
      showTrack(await loadTrack(requested,AbortSignal.timeout(6500)));
    } catch {
      showTrack({id:requested});
      explain('暂时没有读到歌曲信息。请在 Spotify 或更多平台中核对这首歌。');
    }
  } else if (catalog.length) {
    showTrack(catalog[0]);
    $('library').hidden = false;
    renderList();
  } else {
    $('title').textContent = '听歌手记';
    $('featured-label').textContent = '我的歌单';
    $('artist').textContent = '点击“添加歌曲”，用 Spotify 单曲链接分享一首歌。';
  }
  if (!single && params.has('add')) $('add').click();
}
start();
