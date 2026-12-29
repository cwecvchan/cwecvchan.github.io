// Sample a small colour histogram locally. The original artwork stays untouched.
const root = document.documentElement;
const theme = document.querySelector('meta[name="theme-color"]');

function palette(img) {
  const canvas = document.createElement('canvas');
  const side = canvas.width = canvas.height = 36;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, side, side);
  const pixels = ctx.getImageData(0, 0, side, side).data;
  const hues = new Float32Array(36);
  let colour = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r,g,b] = pixels.subarray(i, i + 3);
    const max = Math.max(r,g,b), min = Math.min(r,g,b);
    const chroma = max - min;
    if (chroma < 12 || pixels[i+3] < 128) continue;
    const angle = max === r ? (g-b)/chroma : max === g ? (b-r)/chroma + 2 : (r-g)/chroma + 4;
    const sector = Math.round((angle+6)*6) % 36;
    colour += chroma;
    // Also count neighbouring hues to prevent a single bright detail taking over.
    const weight = Math.sqrt(chroma);
    hues[sector] += weight;
    hues[(sector+1)%36] += weight*.63;
    hues[(sector+35)%36] += weight*.63;
  }
  const strength = Math.min(1, colour / (side * side * 56));
  const primary = hues.indexOf(Math.max(...hues));
  let secondary = primary;
  for (let i = 0; i < 36; i++) {
    const diff = Math.abs(primary-i);
    if (diff < 4 || diff > 32 || hues[i] < hues[primary]*.2) continue;
    if (secondary === primary || hues[i] > hues[secondary]) secondary = i;
  }
  const hue = strength > .06 ? primary*10 : 214;
  return {
    hue,
    accent: secondary === primary ? hue+27 : secondary*10,
    saturation: Math.round(9 + 61 * Math.sqrt(strength))
  };
}

function applyPalette({hue=204, accent=232, saturation=29}={}) {
  root.style.setProperty('--hue',hue);
  root.style.setProperty('--accent',accent);
  root.style.setProperty('--sat',saturation+'%');
  theme.content = 'hsl('+hue+' '+Math.round(saturation*.57)+'% 14%)';
}

export function setCover(img, src) {
  if (src && img.getAttribute('src') === src) return;
  img.hidden = true;
  img.removeAttribute('src');
  applyPalette();
  if (!src) return;
  img.onload = () => {
    img.hidden = false;
    if (img.crossOrigin) {
      try { applyPalette(palette(img)); } catch { /* Canvas readback can be disabled. */ }
    }
  };
  img.onerror = () => {
    img.hidden = true;
    // Some CDNs allow display but not cross-origin pixel access.
    if (img.crossOrigin) {
      img.removeAttribute('crossorigin');
      img.src = src;
    }
  };
  img.crossOrigin = 'anonymous';
  img.src = src;
}

// A fan of fine curves flows through the space on either side of the cover.
export function drawRipple(svg) {
  const ns = 'http://www.w3.org/2000/svg';
  const lines = document.createDocumentFragment();
  for (let i=0; i<=34; i++) {
    const t = i/34;
    const p = document.createElementNS(ns,'path');
    p.setAttribute('d', [
      'M -20', 244-132*t,
      'C 154', 36+166*t, 319, 124+246*t, 526, 247-40*t,
      'S 737', 161-201*t, 912, 256-70*t,
      'S 1198', 360-344*t, 1358, 181-51*t,
      'S 1574', 131+263*t, 1620, 149+171*t
    ].join(' '));
    p.setAttribute('opacity', (.18 + .7 * t*t).toFixed(3));
    lines.append(p);
  }
  svg.replaceChildren(lines);
}
