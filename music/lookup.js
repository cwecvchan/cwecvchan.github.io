import {loadTrack, isId} from './track-data.js?v=2';
import {identify, validLinks, localHelper} from './platforms.js';

const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const compact = v => typeof v === 'string' && v.length <= 160 ? v.trim() : '';
const within = (a,b,n=3) => !a || !b || Math.abs(a-b)<=n;
const cachedKey = id => 'music:match:1:' + id;
const age = 7 * 86400000;

export function stored(id) {
  try {
    const item = JSON.parse(localStorage.getItem(cachedKey(id)));
    if (item && Date.now()-item.time < age && item.id === id) {
      return {id,artist:compact(item.artist),title:compact(item.title),cover:item.cover,links:validLinks(item.links)};
    }
  } catch {}
  return null;
}

async function json(url,signal,headers={}) {
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort',cancel,{once:true});
  const timer = setTimeout(cancel,localHelper ? 64000 : 12000);
  try {
    const response = await fetch(url,{signal:ctrl.signal,headers,credentials:'omit',referrerPolicy:'no-referrer'});
    if (!response.ok) throw Error('HTTP '+response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',cancel);
  }
}

// Only fixed public catalog URLs are requested. Never forward notes, account data or share parameters.
async function metadata(url,signal) {
  const {data} = await json('https://r.jina.ai/'+url,signal,{Accept:'application/json'});
  if (data?.httpStatus!==200 || typeof data.content!=='string' || data.content.length>250000) return {};
  return JSON.parse(data.content);
}
export function songResult(track, info) {
  if (!info || !Array.isArray(info.links)) return {};
  const same = info.links.some(url=>typeof url === 'string' && url.split('?')[0] === 'https://open.spotify.com/track/'+track.id);
  if (!same) return {};
  const title = String(info.title || '');
  const pos = title.lastIndexOf(' by ');
  if (pos < 1 || norm(track.title) !== norm(title.slice(0,pos))) return {};
  const artist = compact(title.slice(pos+4));
  if (!artist) return {};
  const links = {};
  for (const url of info.links.slice(0,60)) Object.assign(links,identify(url));
  return {artist,links};
}
async function songLinks(track,signal) {
  const url='https://song.link/s/'+track.id;
  const {data}=await json('https://r.jina.ai/'+url,signal,{'Accept':'application/json','X-Return-Format':'html'});
  if (data?.httpStatus!==200 || typeof data.html!=='string' || data.html.length>500000) return {};
  // Extract href text only. Never mount remote HTML or request any referenced media.
  const links=Array.from(data.html.matchAll(/<a\b[^>]*?\bhref=["'](https:\/\/[^"'<> ]{1,450})["']/gi),m=>m[1].replaceAll('&amp;','&'));
  return songResult(track,{title:data.title,links});
}
function pick(candidates) {
  const sorted = candidates.filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  if (!sorted.length || sorted[0].score===sorted[1]?.score && sorted[0].id!==sorted[1]?.id) return;
  return sorted[0];
}
function score(t,title,artists,duration,album) {
  if (!norm(t.artist) || !norm(t.title) || norm(title)!==norm(t.title) || !within(t.duration,duration)) return 0;
  const full = norm(artists.join(' '))===norm(t.artist);
  const timed = duration && t.duration && within(t.duration,duration,1.5);
  if (!full && !(timed && norm(artists[0])===norm(t.artist))) return 0;
  const same = t.album && norm(album)===norm(t.album);
  if (t.album && album && !same && !(timed && norm(title)===norm(album))) return 0;
  return 1+(same?16:0)+(full?8:0)+(timed?4:0);
}
export function chineseMatch(t, service, data) {
  const rows = service==='qq' ? data?.data?.song?.itemlist : data?.result?.songs;
  if (!Array.isArray(rows)) return {};
  const scores = rows.slice(0,20).map(s => {
    const isQQ = service==='qq';
    const artists = isQQ ? String(s.singer || '').split('/') : (s.artists || []).map(x=>x.name);
    return {id:String(isQQ ? s.mid : s.id),score:score(t,s.name,artists,s.duration/1000,s.album?.name)};
  });
  return validLinks({[service]:pick(scores)?.id});
}
export function appleMatch(t, rows) {
  const candidates = rows.filter(s=>s.kind==='song').map(s=>{
    const seconds=s.trackTimeMillis/1000;
    const album=s.collectionName?.replace(/ - (Single|EP)$/,'');
    return {id:String(s.trackId),album,duration:seconds,score:score(t,s.trackName,[s.artistName],seconds,album)};
  });
  const chosen=pick(candidates);
  if (chosen) return chosen;
  const exact=candidates.filter(c=>c.score>0);
  // Some stores have two listings of the same album with the same recording.
  if (exact.length>1 && exact[0].duration && exact[0].album &&
      exact.every(c=>norm(c.album)===norm(exact[0].album) && c.duration===exact[0].duration)) return exact[0];
}

export async function discover(id, signal, report=()=>{}, refresh=false, inputArtist='') {
  if (!isId(id)) throw TypeError('无效的 Spotify 歌曲编号');
  const cached = stored(id);
  if (!refresh && !localHelper && cached?.artist && cached.links.qq && cached.links.netease) return cached;
  const base = await loadTrack(id,signal).catch(()=>null);
  signal.throwIfAborted();
  let t = {...cached,...base,id,links:{...cached?.links}};
  const emit = ()=>{ signal.throwIfAborted(); report({...t,links:{...t.links}}); };
  if (t.title) emit();
  if (localHelper) {
    const item = await json('./api/match?t='+id,signal,{'X-Music-Journal':'1'}).catch(()=>null);
    if (item?.id===id && item.title) {
      t = {...t,title:compact(item.title),cover:item.cover,artist:compact(item.artist),album:compact(item.album),links:validLinks(item.links)};
      emit();
      if (t.artist && !inputArtist) return t;
    }
  }
  if (!t.title) throw Error('歌曲信息暂时不可用');
  if (!inputArtist && (!t.artist || refresh)) {
    const detail = await songLinks(t,signal).catch(()=>({}));
    if (detail.artist) {
      t.artist = detail.artist;
      Object.assign(t.links,detail.links);
    }
  }
  if (inputArtist && norm(inputArtist)!==norm(t.artist)) {
    t.artist=compact(inputArtist);
    t.links={};
  }
  emit();
  if (t.artist) {
    const term=encodeURIComponent(t.title+' '+t.artist);
    const query = encodeURIComponent(t.title);
    const qq = 'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?format=json&key='+query;
    const ne = 'https://music.163.com/api/search/suggest/web?s='+query;
    const tasks = [
      json('https://itunes.apple.com/search?term='+term+'&entity=song&limit=18',signal),
      (async()=>{
        if (!t.links.deezer) return;
        const d=await metadata('https://api.deezer.com/track/'+t.links.deezer,signal);
        if (String(d.id)===t.links.deezer && norm(d.title)===norm(t.title) && d.duration>0 && d.duration<43200) {
          t.duration=Number(d.duration);
          t.album=compact(d.album?.title);
        }
      })(),
      ...[['qq',qq],['netease',ne]].filter(([k])=>!t.links[k] || refresh).map(async ([k,url])=>{
        const data=await metadata(url,signal);
        Object.assign(t.links,chineseMatch(t,k,data));
        emit();
        return [k,data];
      })
    ];
    const done=await Promise.allSettled(tasks);
    // Use the linked recording's album and duration to break ties in Apple search.
    if (done[0].status==='fulfilled' && Array.isArray(done[0].value?.results)) {
      const match = appleMatch(t,done[0].value.results);
      if (match) {
        t.duration=match.duration;
        t.album=match.album;
        if (!t.links.apple) Object.assign(t.links,validLinks({apple:match.id}));
      }
    }
    // A late duration may rule out a namesake or confirm alternate credits.
    for (const task of done.slice(2)) {
      if (task.status==='fulfilled') {
        const key=task.value[0];
        delete t.links[key];
        Object.assign(t.links,chineseMatch(t,...task.value));
      }
    }
  }
  signal.throwIfAborted();
  if (t.artist && !inputArtist) {
    try { localStorage.setItem(cachedKey(id),JSON.stringify({...t,time:Date.now()})); } catch {}
  }
  return t;
}
