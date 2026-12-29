// Share only the first-party song URL. QR generation runs on this device.
const $ = id => document.getElementById(id);
const dialog = $('card');
const status = $('card-status');
const write = $('write-tag');
const canWrite = window.isSecureContext && typeof window.NDEFReader === 'function';
let operation;
let generation = 0;

function cancelWrite() {
  operation?.abort();
  operation = null;
  write.textContent = '写入空白 NFC 标签';
}
dialog.addEventListener('close', () => {
  generation++;
  cancelWrite();
  $('save-code').removeAttribute('href');
  $('code').hidden = true;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && operation) {
    cancelWrite();
    status.textContent = '页面已切到后台，写入已取消。';
  }
});

async function writeTag(url) {
  if (operation) {
    cancelWrite();
    status.textContent = '已取消写入。';
    return;
  }
  const controller = operation = new AbortController();
  write.textContent = '取消写入';
  status.textContent = '请让手机背面靠近一枚空白 NFC 标签，并保持不动。';
  const timeout = setTimeout(() => {
    if (operation !== controller) return;
    cancelWrite();
    status.textContent = '未在 30 秒内写入，请重新尝试。';
  }, 30000);
  try {
    const reader = new NDEFReader();
    await reader.write({records:[{recordType:'url', data:url}]},
      {overwrite:false, signal:controller.signal});
    if (operation === controller) status.textContent = '网址已写入。请移开手机，再感应一次检查分享页。';
  } catch (error) {
    if (operation !== controller) return;
    status.textContent = error.name === 'NotAllowedError'
      ? '请允许浏览器使用 NFC，并确认标签为空。此页面不会覆盖已有内容。'
      : '写入失败。请检查 NFC 是否开启、标签是否可写，以及剩余容量是否足够。';
  } finally {
    clearTimeout(timeout);
    if (operation === controller) cancelWrite();
  }
}

export async function drawCode(canvas,url,size) {
  const {qrcodegen} = await import('./qrcodegen.js');
  const code = qrcodegen.QrCode.encodeText(url,qrcodegen.QrCode.Ecc.MEDIUM);
  const margin = 4;
  const units = code.size + margin * 2;
  const scale = Math.max(1,Math.round(size / units));
  canvas.height = canvas.width = units * scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = '#111924';
  for (let y=0; y<code.size; y++) for (let x=0; x<code.size; x++) {
    if (code.getModule(x,y)) ctx.fillRect((x+margin)*scale,(y+margin)*scale,scale,scale);
  }
}

async function makeCode(url, token) {
  const canvas = document.createElement('canvas');
  await drawCode(canvas,url,1050);
  if (!dialog.open || generation !== token) return;
  $('code').height = $('code').width = canvas.width;
  $('code').getContext('2d').drawImage(canvas,0,0);
  $('save-code').href = canvas.toDataURL('image/png');
  $('save-code').hidden = $('code').hidden = false;
}

export function openCard(track, url, saved) {
  const token = ++generation;
  const title = track.title || 'Spotify 单曲';
  $('card-song').textContent = title + (track.artist ? ' · '+track.artist : '');
  $('card-url').value = url;
  $('card-copy').textContent = '复制网址';
  $('card-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      if (token === generation) $('card-copy').textContent = '已复制';
    } catch {
      if (token !== generation) return;
      $('card-url').focus();
      $('card-url').select();
      status.textContent = '已选中网址，请手动复制。';
    }
  };
  const bytes = new TextEncoder().encode(url).length;
  $('card-guide').textContent = saved
    ? '这是固定网址（'+bytes+' 字节）。以后补充音乐平台时，无需重印二维码或重写标签。'
    : '这首歌尚未收录，当前网址占 '+bytes+' 字节。建议先收进公开歌单，再把较短的固定网址写入标签。';
  $('nfc-guide').textContent = canWrite
    ? '仅写入空白标签。点击下方按钮后，再将标签贴近手机。'
    : '此浏览器不支持直接写入。请复制网址，在手机的 NFC 写入工具中选择「网址 / URL」，粘贴后写入空白标签。';
  write.hidden = !canWrite;
  write.onclick = canWrite ? () => writeTag(url) : null;
  status.textContent = '';
  $('save-code').hidden = $('code').hidden = true;
  $('save-code').download = 'music-'+track.id+'.png';
  dialog.showModal();
  makeCode(url,token).catch(() => {
    if (generation === token && !operation) status.textContent = '暂时无法生成二维码，仍可复制网址。';
  });
}
