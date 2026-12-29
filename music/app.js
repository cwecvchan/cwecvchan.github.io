import {previewPublication, base, home, hasPreview, previewUrl, readCard, rememberCard} from './previews.js?v=7';
import {openCard} from './card.js?v=5';
import {setShareTrack,openSharePanel} from './share.js?v=7';
import {setCover, drawRipple} from './ambience.js';
import {isId, parseTrack, coverUrl, loadTrack, publication, serviceId} from './track-data.js?v=7';
import {destinations, platforms as services, searches, localHelper, instantUrl, sharedIds, validLinks, identify} from './platforms.js?v=4';
import {discover, stored} from './lookup.js?v=4';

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
const shareUrl = id => instantUrl(home,{id});
// The legacy service is still available for Spotify metadata. Shared URLs stay on GitHub Pages.
const metadataOrigin = 'https://music-link-cwe.neon-lily-2872.chatgpt.site';

async function sharedTrack(id) {
  // Spotify oEmbed omits the artist. Use the same public metadata as the link
  // preview, with the existing lookup as a fallback during a service outage.
  try {
    const response=await fetch(metadataOrigin+'/info/'+id,{
      credentials:'omit', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(4200)
    });
    if (response.ok) {
      const item=await response.json();
      if (item.id===id && typeof item.title==='string' && item.title && coverUrl(item.cover)) {
        const data={title:item.title,cover:item.cover};
        for (const key of ['artist','album']) if (typeof item[key]==='string' && item[key]) data[key]=item[key];
        return data;
      }
    }
  } catch {}
  return loadTrack(id,AbortSignal.timeout(6000));
}
const songlink = id => 'https://song.link/s/' + id;
const spotify = id => 'https://open.spotify.com/track/' + id;
const params = new URLSearchParams(location.search);
// The published page is also the player. Sharing the browser address keeps its preview.
let embedded;
try { embedded=JSON.parse(document.querySelector('meta[name="music-track"]')?.content || 'null'); } catch {}
const requested = isId(embedded?.id) ? embedded.id : params.get('t');
const single = isId(requested);
document.documentElement.classList.add(single ? 'single' : 'home');
drawRipple($('ripple'));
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
async function copy(id, url = shareUrl(id)) {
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
  const card = node('button','button glass wide');
  card.id = 'open-card';
  card.setAttribute('aria-haspopup','dialog');
  card.append(icon('qr'),'二维码与 NFC');
  card.onclick = () => showCard(track);
  const poster = node('button','button glass wide');
  poster.id = 'open-poster';
  poster.setAttribute('aria-haspopup','dialog');
  poster.append(icon('send'),'查看分享图');
  poster.onclick = () => openSharePanel();
  const body = [poster,card];
  const related = node('div','related');
  const {ototoy} = track.releases || {};
  if (/^\d{1,12}#title-\d{1,14}$/.test(ototoy))
    related.append(link('https://ototoy.jp/_/default/p/'+ototoy,'OTOTOY 购买页 ↗','chip'));
  if (related.children.length) body.push(related);
  body.push(matcher(track.id, 160));
  const a = link(songlink(track.id), '打开 Songlink 完整列表', 'text-link');
  const tip = node('p','hint');
  tip.append(a, '。同一录音可能收录在不同专辑中，可播放范围由平台决定。');
  body.push(tip);
  if (track.title) {
    const links = node('div','services');
    const q = encodeURIComponent([track.title, track.artist].filter(Boolean).join(' '));
    const known = new Set(destinations(track).map(d=>d.key));
    for (const [key,search] of Object.entries(searches)) {
      if (!known.has(key)) links.append(service(key,search(q),'搜索'));
    }
    if (links.childElementCount) body.push(node('p','hint','以下平台还没匹配到单曲，可以按歌名搜索。'),links);
  }
  options('更多平台', ...body);
}
$('about').onclick = () => {
  const p = node('p','hint','分享页只提供平台链接。网页会用 Spotify 歌曲编号、歌名和歌手查询公开目录，推荐语仅在你收录歌曲时随文件提交给 GitHub。');
  const extra = node('p','hint','网页通过 Jina Reader 查询 Songlink、网易云音乐、QQ 音乐和 Deezer 的公开信息，也会查询 Apple 和 FLO 的歌曲目录。匹配结果在本机缓存七天。未发布的歌曲可通过听歌手记的预览服务查询 Spotify 公开资料。单独发布预览会把歌名、艺人、封面地址和平台编号保存到公开的 GitHub 仓库，不含推荐语。二维码在当前设备生成。');
  const published = node('p','hint','收录后，GitHub 会再查询公开曲库，包括 Deezer 和 MusicBrainz。直达链接可能对应同一录音的其他发行版本。标为“搜索”的按钮打开搜索结果。');
  const list=node('p','hint');
  for (const [name,url] of [['Songlink','https://odesli.co/'],['Jina Reader','https://jina.ai/reader/'],['MusicBrainz','https://musicbrainz.org/']]) {
    list.append(link(url,name,'text-link'),'　');
  }
  options('平台匹配与数据来源',p,extra,published,list);
};
function service(key,url,tag='') {
  const [label,logo] = services[key];
  const el = link(url, '', 'service');
  el.append(icon(logo,'logo'),node('span','platform-name',label));
  if (tag) {
    el.append(node('span','tag',tag));
    if (tag==='搜索') {
      el.title = '在 ' + label + ' 搜索这首歌';
      el.classList.add('search-service');
    }
  } else el.append(icon('out'));
  return el;
}
$('more-services').onclick = () => morePlatforms(current);
function platforms(track) {
  const box = $('services');
  const direct = destinations(track);
  $('direct-count').textContent = direct.length+' 个直达';
  const elements = direct.map(({key,url})=>service(key,url,track.editions?.[key]));
  // Only show a separately verified, single-song release. It is not a track ID.
  const edition = track.releases?.qobuz;
  if (!direct.some(d=>d.key==='qobuz') && /^[a-z0-9-]{1,100}\/[a-z0-9]{13}$/.test(edition)) {
    const entry=service('qobuz','https://www.qobuz.com/us-en/album/'+edition,'单曲版');
    entry.title = '在 Qobuz 打开这首歌的单曲发行页';
    entry.dataset.release = 'single';
    elements.push(entry);
  }
  if (track.title) {
    const q = encodeURIComponent([track.title,track.artist].filter(Boolean).join(' '));
    for (const [key,search] of Object.entries(searches)) {
      if (!direct.some(d=>d.key===key) && (direct.length<=6 || key==='qq' || key==='netease')) {
        elements.push(service(key,search(q),'搜索'));
      }
    }
  }
  // Favour complete rows when the number of matched services varies by track.
  const n = elements.length;
  box.dataset.columns = n <= 4 ? n : [5,6,9].includes(n) ? 3 : 4;
  box.replaceChildren(...elements);
  $('matches').replaceChildren();
  // On single pages, keep the third-party widget inside More Platforms.
  if (!single && direct.length<3) $('matches').append(matcher(track.id, 68));
  $('listening').hidden = false;
}

function explain(text) {
  $('notice').hidden = !text;
  $('notice').textContent = text;
}
function showTrack(track) {
  current = track;
  $('title').textContent = track.title || 'Spotify 单曲';
  $('title').classList.toggle('long', (track.title || '').length > 20);
  document.title = $('title').textContent + (track.artist ? ' · ' + track.artist : '') + (single ? '' : '｜听歌手记');
  $('artist').replaceChildren();
  if (track.artist) $('artist').append(node('strong','',track.artist));
  if (track.album) $('artist').append(node('span','',track.album));
  $('note').hidden = !track.note;
  $('note').textContent = track.note || '';
  $('sleeve').href = spotify(track.id);
  setCover($('art'), coverUrl(track.cover));
  const url = previewUrl(track);
  const description = [track.artist,track.album].filter(Boolean).join(' · ') || track.title || '选择音乐平台收听';
  // Also refresh the current document for in-browser share menus.
  for (const [key,value] of Object.entries({title:$('title').textContent,description,url,image:coverUrl(track.cover)})) {
    document.querySelector('meta[property="og:'+key+'"]').content = value;
  }
  document.querySelector('meta[name="description"]').content = description;
  setShareTrack(track,url,hasPreview(track));
  platforms(track);
}
function currentUrl(track) {
  return track.preview ? shareUrl(track.id) : previewUrl(track);
}
function showCard(track) {
  openCard(track,currentUrl(track),catalog.some(t=>t.id===track.id));
}
$('share').onclick = () => copy(current.id,previewUrl(current));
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
  share.onclick = () => copy(track.id,previewUrl(track));
  item.append(open,share);
  return item;
}
function renderList() {
  document.querySelector('.library-link').hidden = false;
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
function manualPlatforms() {
  const field = $('more-urls');
  const values = {};
  let message = '';
  for (const [index,line] of field.value.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const entry = Object.entries(identify(line.trim()))[0];
    if (!entry) {
      message = '第 '+(index+1)+' 行不是支持的单曲网址，请修改或删除。';
      break;
    }
    const [key,value] = entry;
    if (['apple','youtube','netease','qq'].includes(key)) {
      message = '请把第 '+(index+1)+' 行的网址填入上方的 '+services[key][0]+' 栏。';
      break;
    }
    if (values[key] && values[key]!==value) {
      message = services[key][0]+' 出现了两个不同的网址，请只保留一个。';
      break;
    }
    values[key]=value;
  }
  field.setCustomValidity(message);
  $('url-report').classList.toggle('invalid',!!message);
  const names = Object.keys(values).map(k=>services[k][0]);
  $('url-report').textContent = message || (names.length ? '已识别 '+names.join('、')+'。请打开上方的平台链接核对歌曲。' : '');
  return values;
}
function prepareCommit() {
  $('write').removeAttribute('href');
  $('filename').value = $('contents').value = '';
  if (!draft || !$('song-title').value.trim()) return;
  const manual = manualPlatforms();
  if (!$('more-urls').validity.valid) return;
  const extras = {};
  for (const name of ['apple','youtube','netease','qq']) {
    const field = $('song-' + name);
    extras[name] = serviceId(name, field.value);
    const invalid = field.value && !extras[name];
    field.setCustomValidity(invalid ? '请粘贴这个平台的单曲链接，或留空。' : '');
    if (invalid) return;
  }
  const {url, path, content} = publication({
    ...draft, auto:validLinks(draft.links), manual, ...extras, title:$('song-title').value, artist:$('song-artist').value, note:$('song-note').value
  });
  $('write').href = url;
  $('filename').value = path;
  $('contents').value = content;
}
$('publish').addEventListener('input', () => {
  prepareCommit();
  if (draft && !$('publish').hidden) prepareCard();
});
$('extra').addEventListener('input',()=>updatePreview(draft,$('generated').classList.contains('busy')));
$('write').onclick = event => {
  prepareCommit();
  if (!$('write').hasAttribute('href')) {
    event.preventDefault();
    if (!$('song-title').value.trim()) {
      $('song-title').value = '';
      $('song-title').reportValidity();
    } else {
      $('extra').open = true;
      $('extra').querySelector('input:invalid,textarea:invalid')?.reportValidity();
    }
    return;
  }
  watchForSong(draft.id);
};
document.querySelectorAll('input[readonly],textarea[readonly]').forEach(el => el.onclick = () => el.select());
$('copy-result').onclick = () => copy(draft.id, $('result-url').value);
$('result-card').onclick = () => {
  if (!draft) return;
  const saved = catalog.some(t=>t.id===draft.id);
  openCard(draft,$('result-card').dataset.url,saved);
};
// A preview is a public file, separate from a playlist entry. Only the owner can commit it.
let cardPoll;
let cardDraft;
function prepareCard() {
  const button=$('publish-card');
  const ready=hasPreview(draft);
  const pending=$('generated').classList.contains('busy');
  $('copy-label').textContent=ready ? '复制链接' : '复制普通链接';
  $('copy-result').classList.toggle('primary',ready);
  $('copy-result').classList.toggle('glass',!ready);
  $('card-publication').hidden=ready || pending;
  button.hidden=$('publication-help').hidden=true;
  button.removeAttribute('href');
  if (ready || pending || !cardDraft) return;
  const status=$('publication-status');
  status.textContent=cardPoll ? '正在等 GitHub 发布预览。请在 GitHub 确认提交，然后回到这里。' :
    '普通链接可以直接收听。要让微信读取歌名和封面，请先发布这首歌的预览。';
  try {
    const file=previewPublication({...cardDraft,title:$('song-title').value,artist:$('song-artist').value});
    button.href=file.url;
    button.hidden=$('publication-help').hidden=false;
  } catch (e) { status.textContent=e.message; }
}
function stopCardPoll() {
  if (!cardPoll) return;
  clearInterval(cardPoll.timer);
  document.removeEventListener('visibilitychange',cardPoll.check);
  window.removeEventListener('focus',cardPoll.check);
  cardPoll=null;
}
$('publish-card').onclick = event => {
  if (!draft || !$('publish-card').hasAttribute('href')) return event.preventDefault();
  stopCardPoll();
  const id=draft.id;
  const watching=cardPoll={until:Date.now()+600000};
  const check=watching.check=async()=>{
    if (watching!==cardPoll || document.hidden || watching.busy) return;
    if (Date.now()>watching.until) {
      stopCardPoll();
      $('publication-status').textContent='还没有检测到新页面。请确认 GitHub 已经提交，稍后再粘贴一次歌曲链接。';
      return;
    }
    watching.busy=true;
    const card=await readCard(id,true);
    watching.busy=false;
    if (!card || watching!==cardPoll || draft?.id!==id) return;
    stopCardPoll();
    updatePreview(card);
    $('generated').textContent='《'+card.title+'》的预览已发布，可以复制链接分享了。';
    notify('GitHub 单曲预览已发布');
  };
  document.addEventListener('visibilitychange',check);
  window.addEventListener('focus',check);
  watching.timer=setInterval(check,12000);
  prepareCard();
};
let debounce;
let autoArtist = '';
function resetDraft() {
  stopCardPoll();
  cardDraft=null;
  clearTimeout(debounce);
  request?.abort();
  request = draft = null;
  autoArtist = '';
  $('url-report').textContent = '';
  $('result').hidden = $('error').hidden = true;
  $('generate').hidden = false;
  $('retry-row').hidden = true;
  for (const block of $('result').querySelectorAll('details')) block.open = false;
  for (const field of $('publish').querySelectorAll('input,textarea')) {
    field.value = '';
    field.setCustomValidity('');
  }
}
function updatePreview(track, pending=false, saved=false) {
  if (!draft || track.id!==draft.id) return;
  Object.assign(draft,track);
  const links={...draft.links};
  if (!saved) for (const key of ['apple','youtube','qq','netease']) {
    const manual=serviceId(key,$('song-'+key).value);
    if (manual) links[key]=manual;
  }
  if (!saved) Object.assign(links,manualPlatforms());
  $('result-card').disabled = pending;
  const preview={...draft,links};
  $('result-url').value = previewUrl(saved ? track : preview);
  $('preview').href = $('result-url').value;
  $('result-card').dataset.url = saved ? shareUrl(track.id) : $('preview').href;
  cardDraft=preview;
  const direct=destinations(preview);
  $('found').replaceChildren(...direct.map(d=>{
    const a=link(d.url,'','chip');
    a.append(icon(d.logo,'logo'),d.name,icon('out'));
    return a;
  }));
  if (draft.title && !$('song-title').value) $('song-title').value=draft.title.slice(0,160);
  if (draft.artist && (!$('song-artist').value || $('song-artist').value===autoArtist)) {
    autoArtist=$('song-artist').value=draft.artist.slice(0,100);
  }
  const name = draft.title ? '《'+draft.title+'》' : '分享链接';
  $('generated').textContent = pending ? '正在匹配其他平台，完成后复制可带上更多链接…' :
    hasPreview(draft) ? '《'+draft.title+'》已发布，链接带有歌名和封面。' :
    !draft.title ? '请先查看分享页，确认歌曲可以打开。' :
    direct.length===1 ? name+'的链接已生成。暂未匹配到其他平台，收录后会自动补查。' :
    name+'已匹配 '+direct.length+' 个平台。';
  $('generated').classList.toggle('busy',pending);
  $('retry-row').hidden = saved || pending;
  prepareCard();
  if (!saved) prepareCommit();
}
async function generate(refresh=false) {
  const id=parseTrack($('source').value);
  if (!id) {
    $('error').textContent='请粘贴 Spotify 单曲链接或嵌入代码。若是短链接，请先打开再复制单曲网址。';
    $('error').hidden=false;
    return;
  }
  clearTimeout(debounce);
  request?.abort();
  const ctrl=request=new AbortController();
  draft=refresh && draft?.id===id ? draft : {id,added:new Date().toISOString()};
  $('generate').hidden=$('error').hidden=true;
  $('result').hidden=false;
  const saved=catalog.find(t=>t.id===id);
  $('duplicate').hidden=!saved;
  $('publish').hidden=!!saved;
  if (saved) return updatePreview(saved,false,true);
  updatePreview(draft,true);
  const existing=await readCard(id,refresh);
  if (request!==ctrl) return;
  if (existing && !refresh) return updatePreview(existing);
  const artist=refresh ? $('song-artist').value.trim() : '';
  try {
    const result=await discover(id,ctrl.signal,t=>{
      if (request===ctrl) updatePreview(t,true);
    }, refresh,artist!==autoArtist ? artist : '');
    if (request!==ctrl) return;
    if (!result.artist || !coverUrl(result.cover)) {
      const info=await sharedTrack(id).catch(()=>null);
      if (info) Object.assign(result,info);
    }
    if (existing) result.links={...existing.links,...result.links};
    if (request===ctrl) updatePreview(result);
  } catch {
    const info=await sharedTrack(id).catch(()=>null);
    if (request===ctrl) updatePreview({...draft,...info});
  }
}
$('source').addEventListener('input',()=>{
  resetDraft();
  if (parseTrack($('source').value)) debounce=setTimeout(()=>generate(),230);
});
$('add').onclick=()=>{ $('editor').showModal(); $('source').focus(); $('source').select(); };
$('form').onsubmit=e=>{e.preventDefault(); generate();};
$('retry').onclick=()=>generate(true);

async function metadataFile(path) {
  const response=await fetch(new URL(path,base),{cache:'no-cache',credentials:'omit',signal:AbortSignal.timeout(4500)});
  if (!response.ok) throw Error('missing catalog');
  return response.json();
}
function enriched(track, extra={}) {
  const links={...validLinks(track.auto),...validLinks(extra.links),...validLinks(track.links)};
  return {...track,artist:track.artist || extra.artist,album:track.album || extra.album,links,checked:!!extra.source};
}

async function getCatalog(songId) {
  // A tag for a saved track can request that record without fetching the full library.
  const records = songId && !localHelper
    ? metadataFile('./tracks/'+songId+'.json').then(track=>{
        if (track?.id!==songId || !track.title) throw Error('missing track');
        return [track];
      }).catch(()=>metadataFile('./catalog.json'))
    : metadataFile('./catalog.json');
  const [data, matches]=await Promise.all([records,metadataFile('./matches.json').catch(()=>({}))]);
  const list=data.filter(t=>t && isId(t.id) && typeof t.title==='string' && t.title.trim());
  let resolved=matches;
  if (list.some(t=>!matches[t.id])) {
    const raw='https://raw.githubusercontent.com/cwecvchan/cwecvchan.github.io/main/music/matches.json';
    resolved=await metadataFile(raw).catch(()=>matches);
  }
  return list.map(t=>enriched(t,resolved[t.id])).sort((a,b)=>Date.parse(b.added)-Date.parse(a.added));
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
    const saved=next.find(t=>t.id===id);
    if (timer !== poll || !saved) return;
    if (saved.checked) clearInterval(timer);
    else if (catalog.some(t=>t.id===id)) return;
    catalog = next;
    showTrack(catalog[0]);
    $('library').hidden = false;
    renderList();
    if (draft?.id === id) {
      stopCardPoll();
      $('publish').hidden = true;
      $('duplicate').hidden = false;
      updatePreview(saved,false,true);
      $('duplicate').textContent = saved.checked ? '已收进公开歌单。之前复制的链接仍然有效。' : '歌曲已收录，GitHub 正在补查其他平台。';
    }
    notify('公开歌单已更新');
  }, 15000);
}

async function start() {
  if (single && !embedded) $('title').textContent = '正在读取歌曲…';
  $('all').hidden = !single;
  $('add').hidden = single;
  if (requested !== null && !single) explain('分享链接里的歌曲编号无效，下面显示的是公开歌单。');
  if (single && embedded?.id===requested) {
    if (embedded.preview) {
      catalog=[enriched(embedded)];
      showTrack(catalog[0]);
      const matches=await metadataFile('./matches.json').catch(()=>({}));
      if (matches[requested]) {
        catalog=[enriched(embedded,matches[requested])];
        showTrack(catalog[0]);
      }
    } else {
      const card=rememberCard(embedded,requested);
      if (card) showTrack({...card,links:{...card.links,...sharedIds(location.hash)}});
    }
    if (current) {
      if (params.has('card')) showCard(current);
      return;
    }
  }
  try {
    catalog = await getCatalog(single && !location.hash ? requested : null);
  } catch {
    if (!single) explain('歌单暂时无法加载，请稍后刷新。你仍然可以生成单曲链接。');
  }
  if (single) {
    const saved = catalog.find(t => t.id === requested);
    if (saved) {
      showTrack(saved);
      if (params.has('card')) showCard(saved);
      return;
    }
    const ids=sharedIds(location.hash);
    const published=await readCard(requested);
    if (published) {
      showTrack({...published,links:{...published.links,...ids}});
      if (params.has('card')) showCard(current);
      return;
    }
    const cached=stored(requested);
    let t={id:requested,links:{...cached?.links,...ids}};
    try {
      if (Object.keys(t.links).length) {
        t={...cached,...t,...await sharedTrack(requested)};
        showTrack(t);
      } else {
        t=await discover(requested,AbortSignal.timeout(20000),partial=>{
          t=partial;
          if (!current && t.title) showTrack(t);
        });
        showTrack(t);
      }
    } catch {
      showTrack(t);
      if (!t.title) explain('暂时没有读到歌曲信息。请在 Spotify 或更多平台中核对这首歌。');
    }
    if (!t.artist && !Object.keys(ids).length) {
      try {
        const info=await sharedTrack(requested);
        showTrack({...t,...info});
        explain('');
      } catch { /* Keep the working Spotify destination. */ }
    }
    if (params.has('card') && current) showCard(current);
  } else if (catalog.length) {
    showTrack(catalog[0]);
    $('library').hidden = false;
    renderList();
    if (location.hash === '#library') $('library').scrollIntoView();
  } else {
    $('title').textContent = '听歌手记';
    $('artist').textContent = '点击“添加歌曲”，用 Spotify 单曲链接分享一首歌。';
  }
  if (!single && params.has('add')) {
    $('add').click();
    const id=params.get('add');
    if (isId(id)) {
      $('source').value=spotify(id);
      generate();
    }
  }
}
start();
