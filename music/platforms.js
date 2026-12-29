import {serviceId, isId} from './track-data.js?v=4';

// A shared link contains identifiers, never arbitrary destination URLs.
export const platforms = {
  spotify:['Spotify','spotify',/^[a-zA-Z0-9]{22}$/,v=>'https://open.spotify.com/track/'+v],
  netease:['网易云音乐','netease',/^[1-9]\d{0,14}$/,v=>'https://music.163.com/song?id='+v],
  qq:['QQ 音乐','qq',/^[A-Za-z0-9]{14}$/,v=>'https://y.qq.com/n/ryqq_v2/songDetail/'+v],
  apple:['Apple Music','apple',/^\d{5,14}$/,v=>'https://music.apple.com/us/song/'+v],
  youtube:['YouTube Music','yt',/^[\w-]{11}$/,v=>'https://music.youtube.com/watch?v='+v],
  amazon:['Amazon Music','amazon',/^(?:jp|[A-Z0-9]{10})\.[A-Z0-9]{10}$/,v=>v.startsWith('jp.')
    ? 'https://music.amazon.co.jp/tracks/'+v.slice(3)
    : 'https://music.amazon.com/albums/'+v.split('.')[0]+'?trackAsin='+v.split('.')[1]],
  tidal:['TIDAL','tidal',/^\d{1,14}$/,v=>'https://tidal.com/track/'+v],
  deezer:['Deezer','deezer',/^\d{1,14}$/,v=>'https://www.deezer.com/track/'+v],
  awa:['AWA','awa',/^[a-f0-9]{12,32}$/,v=>'https://s.awa.fm/track/'+v],
  anghami:['Anghami','anghami',/^\d{1,15}$/,v=>'https://play.anghami.com/song/'+v],
  pandora:['Pandora','pandora',/^TR:?[A-Za-z0-9]{4,28}$/,v=>'https://www.pandora.com/'+v],
  bugs:['Bugs!','bugs',/^\d{1,15}$/,v=>'https://music.bugs.co.kr/track/'+v],
  qobuz:['Qobuz','qobuz',/^\d{1,15}$/,v=>'https://open.qobuz.com/track/'+v],
  soundcloud:['SoundCloud','soundcloud',/^[\w-]{1,80}\/[\w-]{1,160}$/,v=>'https://soundcloud.com/'+v],
  kkbox:['KKBOX','kkbox',/^[\w-][\w.-]{4,99}$/,v=>'https://www.kkbox.com/tw/tc/song/'+v],
  yandex:['Yandex Music','yandex',/^[1-9]\d{0,14}$/,v=>'https://music.yandex.ru/track/'+v],
  boomplay:['Boomplay','boomplay',/^[1-9]\d{0,14}$/,v=>'https://www.boomplay.com/songs/'+v],
  melon:['Melon','melon',/^[1-9]\d{0,14}$/,v=>'https://www.melon.com/song/detail.htm?songId='+v],
  genie:['Genie','genie',/^[1-9]\d{0,14}$/,v=>'https://www.genie.co.kr/detail/songInfo?xgnm='+v],
  vibe:['NAVER VIBE','vibe',/^[1-9]\d{0,14}$/,v=>'https://vibe.naver.com/track/'+v],
  flo:['FLO','flo',/^[1-9]\d{0,14}$/,v=>'https://m.music-flo.com/detail/track/'+v]
};
export const searches = {
  netease:q=>'https://music.163.com/#/search/m/?s='+q+'&type=1',
  qq:q=>'https://y.qq.com/n/ryqq_v2/search?w='+q,
  apple:q=>'https://music.apple.com/search?term='+q,
  youtube:q=>'https://music.youtube.com/search?q='+q
};
export const localHelper = typeof location !== 'undefined' && location.hostname === '127.0.0.1';
const keys = Object.keys(platforms).slice(1);
// Append new codes only. Older printed QR codes and tags must continue to work.
const codes = ['n','q','a','y','m','t','d','w','g','p','b','z','s','k','r','o','l','e','v','f'];

export function validLinks(data) {
  const out = {};
  for (const key of keys) {
    const v = data?.[key];
    if (typeof v === 'string' && platforms[key][2].test(v)) out[key]=v;
  }
  return out;
}
export function destinations(track) {
  const result = {spotify:track.id,...validLinks(track.links),...validLinks(track)};
  return Object.entries(platforms).filter(([k])=>result[k]).map(([k,[name,logo,,build]])=>
    ({key:k,name,logo,url:build(result[k])}));
}
export function identify(raw) {
  if (typeof raw !== 'string' || raw.length>2048 || /[\x00-\x20\\\x7F]/.test(raw)) return {};
  for (const name of ['apple','youtube','qq','netease']) {
    const id = serviceId(name,raw);
    if (id) return {[name]:id};
  }
  let u;
  try { u = new URL(raw); } catch {return {};}
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return {};
  const h = u.hostname.replace(/^www\./,'');
  const path = u.pathname.replace(/\/$/,'');
  const tail = path.split('/').pop();
  const param = key => u.searchParams.getAll(key).length===1 ? u.searchParams.get(key) : '';
  if (h === 'music.yandex.ru' && /^\/(?:album\/[1-9]\d{0,14}\/)?track\/\d+$/.test(path)) return validLinks({yandex:tail});
  if (h === 'boomplay.com' && /^\/songs\/\d+$/.test(path)) return validLinks({boomplay:tail});
  if (h === 'melon.com' && path==='/song/detail.htm') return validLinks({melon:param('songId')});
  if (h === 'genie.co.kr' && path==='/detail/songInfo') return validLinks({genie:param('xgnm')});
  if (h === 'vibe.naver.com' && /^\/track\/\d+$/.test(path)) return validLinks({vibe:tail});
  if (h === 'm.music-flo.com' || h === 'music-flo.com') {
    const match = /^\/detail\/track\/(\d+)(?:\/details)?$/.exec(path);
    return validLinks({flo:match?.[1]});
  }
  if (h === 'music.amazon.com' && /^\/albums\/[A-Z0-9]{10}$/.test(path)) {
    return validLinks({amazon:tail+'.'+param('trackAsin')});
  }
  if (h === 'music.amazon.co.jp' && path.startsWith('/tracks/')) return validLinks({amazon:'jp.'+tail});
  if (/^(?:listen\.)?tidal\.com$/.test(h) && /^\/(?:browse\/)?(?:album\/\d+\/)?track\/\d+$/.test(path)) return validLinks({tidal:tail});
  if (h === 'deezer.com' && /^\/(?:\w{2}\/)?track\/\d+$/.test(path)) return validLinks({deezer:tail});
  if (h === 'pandora.com' && (path.startsWith('/artist/') || path.startsWith('/TR'))) return validLinks({pandora:tail});
  if (h === 'soundcloud.com') return validLinks({soundcloud:path.slice(1)});
  if (h === 's.awa.fm' && path.startsWith('/track/')) return validLinks({awa:tail});
  if (h === 'music.bugs.co.kr' && path.startsWith('/track/')) return validLinks({bugs:tail});
  if (h === 'open.qobuz.com' && path.startsWith('/track/')) return validLinks({qobuz:tail});
  if (h === 'play.anghami.com' && path.startsWith('/song/')) return validLinks({anghami:tail});
  if (h === 'kkbox.com' && path.includes('/song/')) return validLinks({kkbox:tail});
  return {};
}

export function instantUrl(base, track) {
  if (!isId(track.id)) throw new TypeError('无效的歌曲编号');
  const url = new URL('./?t='+track.id,base);
  const ids = validLinks(track.links);
  const hash = new URLSearchParams();
  keys.forEach((k,i)=>{ if (ids[k]) hash.set(codes[i],ids[k]); });
  if (hash.size) url.hash = hash.toString();
  return url.href;
}
export function sharedIds(hash) {
  const data = new URLSearchParams(hash.slice(1,900));
  return validLinks(Object.fromEntries(keys.map((k,i)=>[k,data.get(codes[i])])));
}
