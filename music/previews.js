import {githubFile, isId, coverUrl} from './track-data.js?v=7';
import {validLinks, instantUrl, localHelper} from './platforms.js?v=4';

// 只构造预览需要的公开字段。预览和歌单使用不同的目录及 Jekyll 字段。
export function previewPublication({id, title, artist, cover, album, links}) {
  if (!isId(id)) throw new TypeError('Spotify 歌曲编号无效。');
  if (typeof title !== 'string' || !title.trim()) throw new TypeError('请填写歌名。');
  if (!coverUrl(cover)) throw new TypeError('没有取得 Spotify 封面，请重新匹配后再发布预览。');
  const card = {id, title: title.trim(), cover, links: validLinks(links)};
  if (typeof artist === 'string' && artist.trim()) card.artist = artist.trim();
  if (typeof album === 'string' && album.trim()) card.album = album.trim();
  return githubFile(card, 'previews', 'card', 'p');
}

export const base = new URL('./',import.meta.url);
export const home = localHelper ? 'https://cwecvchan.github.io/music/' : base.href;
const cards = new Map();

export function hasPreview(track) {
  return !!track.preview || cards.has(track.id);
}

export function previewUrl(track) {
  if (track.preview) return new URL('s/'+track.id+'/',home).href;
  const card = cards.get(track.id);
  if (!card) return instantUrl(home,track);
  const page = new URL('p/'+track.id+'/',home);
  // A published page already has its links. Keep only later additions or corrections in the fragment.
  const delta = Object.fromEntries(Object.entries(validLinks(track.links)).filter(([k,v])=>v!==card.links[k]));
  page.hash = new URL(instantUrl(home,{id:track.id,links:delta})).hash;
  return page.href;
}

export function rememberCard(item, id) {
  if (!isId(id) || item?.id!==id || !coverUrl(item.cover) || typeof item.title!=='string' || !item.title.trim()) return null;
  const card = {id,title:item.title,cover:item.cover,links:validLinks(item.links)};
  for (const key of ['artist','album']) if (typeof item[key]==='string') card[key]=item[key];
  cards.set(id,card);
  return card;
}

export async function readCard(id, fresh=false) {
  if (!isId(id)) return null;
  if (cards.has(id)) return cards.get(id);
  const url=new URL('previews/'+id+'.json',home);
  // GitHub Pages may cache a missing file while a deployment is still building.
  url.searchParams.set('v',fresh ? Date.now() : Math.floor(Date.now()/60000));
  try {
    const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(3600)});
    if (!res.ok) return null;
    const data=await res.json();
    if (fresh) {
      const page=new URL('p/'+id+'/',home);
      page.searchParams.set('v',Date.now());
      const check=await fetch(page,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(4000)});
      if (!check.ok) return null;
      const html=await check.text();
      if (!html.includes('name="music-track"') || !html.includes('property="og:image"') || !html.includes('/p/'+id+'/')) return null;
    }
    return rememberCard(data,id);
  } catch { return null; }
}
