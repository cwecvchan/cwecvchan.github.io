import {drawCode} from './card.js?v=5';

const $ = id => document.getElementById(id);
const dialog = $('share-panel');
const art = $('art');
const send = $('share-song');
const font = '"DM Sans", "PingFang SC", "Microsoft YaHei", sans-serif';
let active;
let busy = false;
let previewURL;

function fitText(ctx, text, width, weight, max, min) {
  for (let size=max; size>=min; size-=2) {
    ctx.font = weight+' '+size+'px '+font;
    if (ctx.measureText(text).width<=width) return text;
  }
  const chars = Array.from(text);
  while (chars.length && ctx.measureText(chars.join('')+'…').width>width) chars.pop();
  return chars.join('')+'…';
}

function writeTitle(ctx, title, artist) {
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const first = fitText(ctx,title,940,650,82,52);
  const mid = artist ? 900 : 935;
  if (first===title) {
    ctx.fillText(title,540,mid);
  } else {
    const chars = Array.from(title);
    let split = Math.min(Math.ceil(chars.length/2),Array.from(first).length-1);
    const space = chars.slice(0,split+1).lastIndexOf(' ');
    if (space>split*.7) split=space;
    ctx.fillText(chars.slice(0,split).join('').trim(),540,mid-33);
    const second = fitText(ctx,chars.slice(split).join('').trim(),940,650,52,52);
    ctx.fillText(second,540,mid+31);
  }
  if (artist) {
    ctx.fillStyle = '#ffffffca';
    ctx.fillText(fitText(ctx,artist,920,500,44,34),540,1008);
  }
}

function background(ctx) {
  const style = getComputedStyle(document.documentElement);
  const hue = parseFloat(style.getPropertyValue('--hue')) || 0;
  const accent = parseFloat(style.getPropertyValue('--accent')) || 0;
  const sat = parseFloat(style.getPropertyValue('--sat')) || 30;
  ctx.fillStyle = 'hsl('+hue+','+sat*.46+'%,9%)';
  ctx.fillRect(0,0,1080,1350);
  for (const [x,y,r,h,s,l] of [[160,300,760,hue,sat*.79,44],[980,460,730,accent,sat*.67,37],[580,60,660,hue,sat*.35,64]]) {
    const glow = ctx.createRadialGradient(x,y,0,x,y,r);
    const tone = 'hsla('+h+','+s+'%,'+l+'%,';
    glow.addColorStop(0,tone+'.9)');
    glow.addColorStop(1,tone+'0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0,0,1080,1350);
  }
  ctx.lineWidth = 1.2;
  for (let i=0; i<34; i++) {
    ctx.strokeStyle = 'rgba(255,255,255,'+(.05+i*.005)+')';
    ctx.beginPath();
    ctx.moveTo(-10,280+i*6);
    ctx.bezierCurveTo(160,260+i*10,230,750-i*9,540,460);
    ctx.bezierCurveTo(825,190+i*8,900,660-i*11,1090,600-i*7);
    ctx.stroke();
  }
}

// Keep the image intact. The title, source and QR code occupy separate areas.
async function poster(item) {
  const qr = document.createElement('canvas');
  await Promise.all([drawCode(qr,item.link.url,188),document.fonts.ready,art.decode()]);
  if (active!==item || !art.naturalWidth || !art.crossOrigin) return null;
  const canvas = document.createElement('canvas');
  canvas.width=1080;
  canvas.height=1350;
  const ctx=canvas.getContext('2d');
  background(ctx);
  const scale=710/Math.max(art.naturalWidth,art.naturalHeight);
  const w=art.naturalWidth*scale, h=art.naturalHeight*scale;
  const x=(1080-w)/2, y=435-h/2;
  ctx.save();
  ctx.shadowColor = '#02040988';
  ctx.shadowBlur = 82;
  ctx.shadowOffsetY = 26;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x,y,w,h,20);
  else ctx.rect(x,y,w,h);
  ctx.fillStyle='#18202a';
  ctx.fill();
  ctx.clip();
  ctx.shadowColor='transparent';
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(art,x,y,w,h);
  ctx.restore();
  writeTitle(ctx,item.title,item.artist);
  ctx.fillStyle='#ffffff38';
  ctx.fillRect(88,1076,904,2);
  ctx.save();
  ctx.translate(90,1181);
  ctx.scale(2.6,2.6);
  ctx.fillStyle='#fff';
  ctx.beginPath();
  ctx.arc(12,12,12,0,Math.PI*2);
  ctx.fill();
  ctx.strokeStyle='#131a23';
  ctx.lineCap='round';
  for (const path of $('spotify').querySelectorAll('path')) {
    ctx.lineWidth=Number(path.getAttribute('stroke-width'));
    ctx.stroke(new Path2D(path.getAttribute('d')));
  }
  ctx.restore();
  ctx.textAlign='left';
  ctx.font='700 51px '+font;
  ctx.fillStyle='#fff';
  ctx.fillText('Spotify',169,1215);
  ctx.font='500 33px '+font;
  ctx.fillStyle='#ffffffcd';
  ctx.textAlign='right';
  ctx.fillText('扫码听歌',958-qr.width,1213);
  ctx.drawImage(qr,992-qr.width,1213-Math.floor(qr.height/2));
  return new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
}

function prepare(item) {
  if (!item.posterTask && item.cover) {
    item.posterTask=poster(item).then(blob=>{
      if (item!==active || !blob) return;
      const name=item.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').trim().slice(0,70);
      item.file=new File([blob],(name || 'music')+'.png',{type:'image/png'});
    }).catch(()=>{ /* The browser may allow display but block canvas export. */ });
  }
  return item.posterTask;
}

function canSend(data) {
  if (!navigator.share) return false;
  try {
    return navigator.canShare ? navigator.canShare(data) : !data.files;
  } catch { return false; }
}

// A URL and a full poster in one request can turn the poster into a tiny link
// thumbnail. Hand off exactly one kind of content per native share operation.
function payload(item, image=false) {
  const data=image ? (item.file && {files:[item.file]}) : {title:item.title,url:item.link.url};
  return data && canSend(data) ? data : null;
}

function clearPreview() {
  $('poster').removeAttribute('src');
  $('save-poster').removeAttribute('href');
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL=null;
}
dialog.addEventListener('close',clearPreview);

export async function openSharePanel(error='') {
  const item=active;
  if (!item) return;
  clearPreview();
  $('share-text').hidden=true;
  $('ordinary-hint').hidden=item.ready;
  $('prepare-card').href='/music/?add='+item.id;
  $('system-link').textContent=item.ready ? '分享链接' : '分享普通链接';
  $('copy-caption').textContent='复制歌名和链接';
  $('poster').hidden=$('save-poster').hidden=$('send-options').hidden=true;
  $('poster-info').textContent=item.link.title;
  $('poster-info').hidden=false;
  $('poster-status').textContent=item.cover ? '正在生成分享图…' : '';
  if (!dialog.open) dialog.showModal();
  await prepare(item);
  if (item!==active || !dialog.open) return;
  if (item.file) {
    previewURL=URL.createObjectURL(item.file);
    $('poster').src=$('save-poster').href=previewURL;
    $('poster').alt=item.link.title+' 的分享图';
    $('save-poster').download=item.file.name;
    $('poster-info').hidden=true;
    $('poster').hidden=$('save-poster').hidden=false;
  }
  $('system-link').hidden=!payload(item);
  $('system-share').hidden=!payload(item,true);
  $('send-options').hidden=$('system-link').hidden && $('system-share').hidden;
  $('poster-status').textContent=error || (item.file ? '' : '暂时无法生成带封面的图片，仍可分享歌名和链接。');
}

async function share(image=false) {
  if (!active || busy) return;
  const item=active;
  const data=payload(item,image);
  if (!data) return openSharePanel();
  busy=true;
  try {
    await navigator.share(data);
    if (dialog.open) dialog.close();
  } catch (e) {
    if (e.name!=='AbortError' && active===item) openSharePanel('系统分享暂时不可用，请保存图片或复制链接。');
  } finally { busy=false; }
}

send.onclick=()=>active?.ready ? share() : openSharePanel();
$('system-link').onclick=()=>share();
$('system-share').onclick=()=>share(true);
$('copy-caption').onclick=async()=>{
  const value=active.link.text+'\n'+active.link.url;
  try {
    await navigator.clipboard.writeText(value);
    $('copy-caption').textContent='已复制';
  } catch {
    const box=$('share-text');
    box.value=value;
    box.hidden=false;
    box.focus();
    box.select();
    $('poster-status').textContent='请手动复制选中的歌名和网址。';
  }
};

export function setShareTrack(track,url,ready) {
  const title=track.title || 'Spotify 单曲';
  const artist=track.artist || '';
  const text=title+(artist ? ' · '+artist : '');
  active={id:track.id,ready,title,artist,link:{title:text,text,url},cover:!!track.cover};
}
