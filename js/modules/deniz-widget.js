/** Atölye İhtiyaç için Deniz Sönmez kalp pişirme & pankek taklası widget'ı. */
import { el, mount, uid } from '../core/dom.js';

const TOOLTIP_METNI = 'Atölye için kalbini pişiren Deniz Sönmez';

const HEART = [
  '000111000111000',
  '001454101343100',
  '014665413443210',
  '146765444433221',
  '146655444333221',
  '135544443332221',
  '013444433322210',
  '001344333222100',
  '000133332221000',
  '000013322210000',
  '000001222100000',
  '000000121000000',
  '000000010000000',
];
const PAL = {
  '1': '#3d080c', // koyu dış hat
  '2': '#8e1319', // derin gölge
  '3': '#b71c1c', // koyu kırmızı
  '4': '#d92b2b', // ana kırmızı
  '5': '#f04e45', // sıcak parlak kırmızı
  '6': '#ff8a80', // kubbe ışığı
  '7': '#ffcdd2', // parlama noktası
};
const PAN_X = 126;
const PAN_Y = 124;
const FLAME_X = 126;
const FLAME_Y = 146;

// 3x5 mini pixel font for "of..."
const PX_OF = [
  '011001110000000',
  '100101000000000',
  '100101100000000',
  '100101000000000',
  '011001000101010',
];

export function mountDeniz(kutu) {
  const tipId = uid('deniz-tip');
  const tooltip = el('div', { class: 'gn-deniz__tooltip', id: tipId, role: 'tooltip' }, TOOLTIP_METNI);
  const bodyEl = el('img', {
    class: 'gn-deniz__sprite', src: 'assets/deniz-body.png',
    alt: TOOLTIP_METNI, width: '210', height: '199',
  });
  const sighBodyEl = el('img', {
    class: 'gn-deniz__sprite', src: 'assets/deniz-body-sigh.png',
    alt: '', 'aria-hidden': 'true', width: '210', height: '199', style: { opacity: '0' },
  });
  const panEl = el('img', {
    class: 'gn-deniz__pan', src: 'assets/deniz-pan.png',
    alt: '', 'aria-hidden': 'true', width: '210', height: '199',
  });
  const canvas = el('canvas', {
    class: 'gn-deniz__fx', width: '160', height: '152', 'aria-hidden': 'true',
  });

  const ipucuAcik = (v) => {
    if (v) widget.dataset.ipucu = 'acik';
    else delete widget.dataset.ipucu;
  };

  const widget = el('div', {
    class: 'gn-deniz', tabindex: '0', role: 'img',
    'aria-label': TOOLTIP_METNI, 'aria-describedby': tipId,
    on: {
      click: () => ipucuAcik(widget.dataset.ipucu !== 'acik'),
      keydown: (e) => {
        if (e.key === 'Escape') ipucuAcik(false);
        else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          ipucuAcik(widget.dataset.ipucu !== 'acik');
        }
      },
      blur: () => ipucuAcik(false),
    },
  }, tooltip, bodyEl, sighBodyEl, panEl, canvas);

  mount(kutu, widget);

  const disDokunus = (e) => {
    if (widget.dataset.ipucu === 'acik' && !widget.contains(e.target)) ipucuAcik(false);
  };
  document.addEventListener('pointerdown', disDokunus);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return () => {
      document.removeEventListener('pointerdown', disDokunus);
      widget.remove();
    };
  }
  ctx.imageSmoothingEnabled = false;

  function drawHeartLayer(cx, cy, scaleX, absY, flipY, mode) {
    const h = HEART.length;
    const w = HEART[0].length;
    for (let r = 0; r < h; r++) {
      const row = HEART[flipY ? (h - 1 - r) : r];
      const py = Math.round(cy + (r - h / 2) * absY);
      const pyNext = Math.round(cy + (r + 1 - h / 2) * absY);
      const ph = Math.max(1, pyNext - py);
      for (let c = 0; c < w; c++) {
        const ch = row[c];
        if (ch === '0') continue;
        const px = Math.round(cx + (c - w / 2) * scaleX);
        const pxNext = Math.round(cx + (c + 1 - w / 2) * scaleX);
        const pw = Math.max(1, pxNext - px);
        if (mode === 'outline') {
          ctx.fillStyle = '#36070b';
        } else if (mode === 'side') {
          ctx.fillStyle = (ch === '1') ? '#3d080c' : (c < w * 0.45 ? '#9c161c' : '#6e0e13');
        } else {
          if (flipY && ch === '7') ctx.fillStyle = '#ff8a80';
          else if (flipY && ch === '6') ctx.fillStyle = '#e53935';
          else if (flipY && ch === '5') ctx.fillStyle = '#c62828';
          else ctx.fillStyle = PAL[ch];
        }
        ctx.fillRect(px, py, pw, ph);
      }
    }
  }

  function drawHeart(cx, cy, scaleX, scaleY, flipY, thickness) {
    const absY = Math.abs(scaleY);
    const thick = Math.max(2, Math.round(thickness));
    // Kalp havada yan döndüğünde köşeli değil, yuvarlatılmış tombul 3D kenar çiz
    if (absY < 0.22) {
      const rw = Math.max(8, Math.round(HEART[0].length * scaleX));
      const x0 = Math.round(cx - rw / 2);
      const y0 = Math.round(cy - thick / 2);
      // Dış yuvarlak hat (üst ve alt satır 2px daha dar -> oval/yastık form)
      ctx.fillStyle = '#36070b';
      ctx.fillRect(x0 + 1, y0 - 1, rw - 2, 1);
      ctx.fillRect(x0 - 1, y0, rw + 2, thick);
      ctx.fillRect(x0 + 1, y0 + thick, rw - 2, 1);
      // Koyu alt gölge gövde
      ctx.fillStyle = '#8e1319';
      ctx.fillRect(x0, y0, rw, thick);
      // Yuvarlak parlak yan kubbe
      ctx.fillStyle = '#d92b2b';
      ctx.fillRect(x0 + 1, y0, Math.round(rw * 0.72), Math.max(1, thick - 1));
      ctx.fillStyle = '#ff8a80';
      ctx.fillRect(x0 + 2, y0, Math.round(rw * 0.35), 1);
      return;
    }
    // Yuvarlağımsı 3D kalınlık: aşağı indikçe hafifçe içeri daralan bombeli yan duvar
    for (let d = thick; d >= 1; d--) {
      const taper = 1 - (d / (thick + 2)) * 0.16;
      const yTaper = 1 - (d / (thick + 2)) * 0.10;
      drawHeartLayer(cx, cy + d * 0.85, scaleX * taper, absY * yTaper, flipY, d === thick ? 'outline' : 'side');
    }
    // Hacimli üst yüzey
    drawHeartLayer(cx, cy, scaleX, absY, flipY, 'top');
  }

  function drawClosedEyes(heavy) {
    // Sol göz (gerçek göz hizası: x=50..59, y=29..32)
    ctx.fillStyle = '#eab384';
    ctx.fillRect(50, 29, 9, 4);
    ctx.fillStyle = '#d99b6a';
    ctx.fillRect(50, 29, 9, 1);
    ctx.fillStyle = '#4a2818';
    ctx.fillRect(51, 31, 7, 1);
    if (heavy) {
      ctx.fillRect(50, 30, 1, 1);
      ctx.fillRect(58, 30, 1, 1);
    }
    // Sağ göz (gerçek göz hizası: x=64..72, y=30..33)
    ctx.fillStyle = '#eab384';
    ctx.fillRect(64, 30, 8, 4);
    ctx.fillStyle = '#d99b6a';
    ctx.fillRect(64, 30, 8, 1);
    ctx.fillStyle = '#4a2818';
    ctx.fillRect(65, 32, 6, 1);
    if (heavy) {
      ctx.fillRect(64, 31, 1, 1);
      ctx.fillRect(71, 31, 1, 1);
    }
  }

  function drawSigh(u) {
    // u: 0..1 arası süzülen "of..." + minik nefes buharı
    const a = Math.sin(u * Math.PI);
    if (a <= 0.05) return;
    const sx = Math.round(74 + u * 10);
    const sy = Math.round(45 - u * 11);
    // Minik nefes bulutu
    ctx.fillStyle = `rgba(241,232,220,${(a * 0.55).toFixed(2)})`;
    ctx.fillRect(sx - 5, sy + 4, 2, 1);
    ctx.fillRect(sx - 3, sy + 3, 2, 1);
    // Gölge + krem rengi pixel "of..."
    for (let r = 0; r < PX_OF.length; r++) {
      for (let c = 0; c < PX_OF[r].length; c++) {
        if (PX_OF[r][c] !== '1') continue;
        ctx.fillStyle = `rgba(43,31,22,${(a * 0.85).toFixed(2)})`;
        ctx.fillRect(sx + c + 1, sy + r + 1, 1, 1);
        ctx.fillStyle = `rgba(241,232,220,${(a * 0.95).toFixed(2)})`;
        ctx.fillRect(sx + c, sy + r, 1, 1);
      }
    }
  }

  function renderFrame(now) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const t = now / 1000;
    const p = (t % 2.25) / 2.25;

    // Buhar
    [{ ox: -11, phase: 0 }, { ox: 1, phase: 0.35 }, { ox: 12, phase: 0.7 }].forEach((w) => {
      const wp = (t * 0.45 + w.phase) % 1;
      const y = Math.round(PAN_Y - 10 - wp * 26);
      const x = Math.round(PAN_X + w.ox + Math.sin(wp * Math.PI * 3) * 2.5);
      const a = Math.sin(wp * Math.PI) * 0.42;
      ctx.fillStyle = `rgba(241,232,220,${a.toFixed(2)})`;
      ctx.fillRect(x, y, 2, 2);
      ctx.fillRect(x + 1, y - 2, 1, 2);
    });

    // Alev titreşimi
    const f = Math.floor(t * 14) % 3;
    ctx.fillStyle = f === 0 ? '#ffd54f' : '#ff9800';
    ctx.fillRect(FLAME_X - 4 + f, FLAME_Y - 2, 1, 1);
    ctx.fillRect(FLAME_X + 3 - f, FLAME_Y - 2, 1, 1);
    ctx.fillStyle = '#fff176';
    ctx.fillRect(FLAME_X + (f - 1), FLAME_Y - 3, 1, 1);

    let hx = PAN_X;
    let hy = PAN_Y;
    let sx = 1.28;
    let sy = 0.84;
    let flipY = false;
    let shadowA = 0.48;
    let shadowS = 1;
    let panDeg = 0;
    let thick = 3.5;

    if (p < 0.42) {
      hy = PAN_Y + Math.sin(t * 28) * 0.45;
      if (Math.floor(t * 10) % 2 === 0) {
        ctx.fillStyle = 'rgba(255,200,120,0.7)';
        ctx.fillRect(PAN_X - 12, PAN_Y - 3, 1, 1);
        ctx.fillRect(PAN_X + 12, PAN_Y - 1, 1, 1);
      }
    } else if (p < 0.50) {
      // Hazırlık: dirsekten hafif aşağı eğ
      const u = (p - 0.42) / 0.08;
      const ease = Math.sin(u * Math.PI * 0.5);
      panDeg = ease * 3.0;
      hy = PAN_Y + ease * 5.8;
      sx = 1.28 + ease * 0.09;
      sy = 0.84 - ease * 0.09;
      thick = 3.5 - ease * 0.5;
    } else if (p < 0.90) {
      // Dirsekten saf açısal savurma & havada 3D pankek taklası!
      const u = (p - 0.50) / 0.40;
      if (u < 0.22) {
        const k = u / 0.22;
        const s = Math.sin(k * Math.PI * 0.5);
        panDeg = 3.0 - s * 9.5; // +3.0 -> -6.5 deg (dirsekten saf açısal dönüş)
      } else if (u < 0.58) {
        const k = (u - 0.22) / 0.36;
        const s = 1 - Math.cos(k * Math.PI * 0.5);
        panDeg = -6.5 * (1 - s);
      }
      const arc = 4 * u * (1 - u);
      hy = PAN_Y - arc * 58;
      hx = PAN_X - Math.sin(u * Math.PI) * 3.5;
      const c = Math.cos(u * Math.PI * 2);
      sy = c * (0.84 + arc * 0.40);
      flipY = c < 0;
      sx = 1.28 + (1 - Math.abs(c)) * 0.08;
      thick = 3.0 + (1 - Math.abs(c)) * 2.0;
      shadowA = 0.48 * (1 - arc * 0.78);
      shadowS = 1 - arc * 0.48;
    } else {
      // Kalp tavaya düşünce dirsekten yakalama esnemesi
      const u = (p - 0.90) / 0.10;
      const bounce = Math.sin(u * Math.PI);
      panDeg = bounce * 2.2;
      sx = 1.28 + bounce * 0.20;
      sy = 0.84 - bounce * 0.16;
      hy = PAN_Y + bounce * 4.2;
      thick = 3.5 - bounce * 0.9;
      const sp = Math.round(u * 7);
      ctx.fillStyle = `rgba(255,190,90,${(1 - u).toFixed(2)})`;
      ctx.fillRect(PAN_X - 11 - sp, PAN_Y - 2 - Math.round(bounce * 4), 1, 1);
      ctx.fillRect(PAN_X + 11 + sp, PAN_Y - 2 - Math.round(bounce * 3), 1, 1);
      ctx.fillRect(PAN_X + 2, PAN_Y - 8 - sp, 1, 1);
    }

    if (panEl) {
      panEl.style.transform = `rotate(${panDeg.toFixed(2)}deg)`;
    }

    const panOffsetY = Math.sin(panDeg * Math.PI / 180) * 111;
    ctx.fillStyle = `rgba(0,0,0,${shadowA.toFixed(2)})`;
    const sw = Math.round(21 * shadowS);
    const sh = Math.round(6 * shadowS);
    ctx.fillRect(Math.round(PAN_X - sw / 2), Math.round(PAN_Y + 5 + panOffsetY - sh / 2), sw, sh);
    drawHeart(hx, hy, sx, sy, flipY, thick);

    // Döngü boyunca 1 kez hızlı doğal göz kırpma + oflarken gerçekçi aralanan dudaklar
    const m = (t % 4.5) / 4.5;
    if (m > 0.14 && m < 0.18) {
      drawClosedEyes(false);
    }
    if (sighBodyEl) {
      sighBodyEl.style.opacity = (m > 0.55 && m < 0.74) ? '1' : '0';
    }
    if (m > 0.55 && m < 0.80) {
      drawSigh((m - 0.55) / 0.25);
    }
  }

  const azHareket = window.matchMedia('(prefers-reduced-motion: reduce)');
  let rafId = 0;
  let gorunur = true;
  let temizlendi = false;

  const calisiyor = () => !temizlendi && !azHareket.matches && !document.hidden && gorunur;

  function render(now) {
    rafId = 0;
    if (!calisiyor()) return;
    if (!document.documentElement.classList.contains('kilitli')) renderFrame(now); // üstünde pencere varken çizme
    rafId = requestAnimationFrame(render);
  }

  function guncelle() {
    if (temizlendi) return;
    if (azHareket.matches) {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      renderFrame(0);
      return;
    }
    if (calisiyor()) {
      if (!rafId) rafId = requestAnimationFrame(render);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  document.addEventListener('visibilitychange', guncelle);
  azHareket.addEventListener('change', guncelle);

  let gozlemci = null;
  if ('IntersectionObserver' in window) {
    gozlemci = new IntersectionObserver((kayitlar) => {
      gorunur = kayitlar.some((k) => k.isIntersecting);
      guncelle();
    }, { threshold: 0.01 });
    gozlemci.observe(widget);
  }

  guncelle();

  return () => {
    temizlendi = true;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    document.removeEventListener('visibilitychange', guncelle);
    document.removeEventListener('pointerdown', disDokunus);
    azHareket.removeEventListener('change', guncelle);
    if (gozlemci) gozlemci.disconnect();
    widget.remove();
  };
}
