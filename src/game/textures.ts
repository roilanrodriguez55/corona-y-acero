import * as THREE from 'three';
import type { TeamId } from '../../shared/types';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  {
    srgb = true,
    repeatX = 1,
    repeatY = 1,
    maxAniso = 4,
  }: { srgb?: boolean; repeatX?: number; repeatY?: number; maxAniso?: number } = {},
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextureSet {
  terrainGrass: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  castleStone: THREE.CanvasTexture;
  castleStoneBump: THREE.CanvasTexture;
  woodPlank: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  hammeredSteel: THREE.CanvasTexture;
  steelBump: THREE.CanvasTexture;
  chainmail: THREE.CanvasTexture;
  chainmailBump: THREE.CanvasTexture;
  leather: THREE.CanvasTexture;
  leatherBump: THREE.CanvasTexture;
  clothWeave: THREE.CanvasTexture;
  horseCoatBay: THREE.CanvasTexture;
  horseCoatBlack: THREE.CanvasTexture;
  hayStraw: THREE.CanvasTexture;
  pineBranch: THREE.CanvasTexture;
  oakLeaves: THREE.CanvasTexture;
  grassTuft: THREE.CanvasTexture;
  shieldValoria: THREE.CanvasTexture;
  shieldCarmesi: THREE.CanvasTexture;
  bannerValoria: THREE.CanvasTexture;
  bannerCarmesi: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAniso: number): ProceduralTextureSet {
  // 1. Meadow grass + dirt + wildflower variation + matching bump
  const [gCanvas, gCtx] = makeCanvas(512, 512);
  const [gbCanvas, gbCtx] = makeCanvas(512, 512);
  gCtx.fillStyle = '#5c723d';
  gCtx.fillRect(0, 0, 512, 512);
  gbCtx.fillStyle = '#808080';
  gbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4800; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 1 + Math.random() * 7;
    const pick = Math.random();
    if (pick < 0.4) {
      gCtx.fillStyle = 'rgba(110, 134, 65, 0.34)';
      gbCtx.fillStyle = 'rgba(180, 180, 180, 0.25)';
    } else if (pick < 0.72) {
      gCtx.fillStyle = 'rgba(66, 86, 42, 0.34)';
      gbCtx.fillStyle = 'rgba(70, 70, 70, 0.28)';
    } else if (pick < 0.88) {
      gCtx.fillStyle = 'rgba(142, 130, 78, 0.24)';
      gbCtx.fillStyle = 'rgba(145, 145, 145, 0.22)';
    } else {
      gCtx.fillStyle = 'rgba(104, 84, 56, 0.24)';
      gbCtx.fillStyle = 'rgba(55, 55, 55, 0.26)';
    }
    gCtx.beginPath();
    gCtx.arc(x, y, r, 0, Math.PI * 2);
    gCtx.fill();
    gbCtx.beginPath();
    gbCtx.arc(x, y, r, 0, Math.PI * 2);
    gbCtx.fill();
  }
  // Fine blades + clover specks
  gCtx.lineWidth = 1.1;
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    gCtx.strokeStyle = Math.random() < 0.5 ? 'rgba(136, 158, 82, 0.3)' : 'rgba(62, 78, 36, 0.3)';
    gCtx.beginPath();
    gCtx.moveTo(x, y);
    gCtx.lineTo(x + (Math.random() - 0.5) * 5, y - 5 - Math.random() * 6);
    gCtx.stroke();
    gbCtx.strokeStyle = 'rgba(210, 210, 210, 0.25)';
    gbCtx.beginPath();
    gbCtx.moveTo(x, y);
    gbCtx.lineTo(x + (Math.random() - 0.5) * 4, y - 5);
    gbCtx.stroke();
  }
  const terrainGrass = finalizeTexture(gCanvas, { srgb: true, repeatX: 22, repeatY: 22, maxAniso });
  const terrainBump = finalizeTexture(gbCanvas, { srgb: false, repeatX: 22, repeatY: 22, maxAniso });

  // 2. Weathered limestone ashlar blocks + deep mortar bump map
  const [sCanvas, sCtx] = makeCanvas(512, 512);
  const [sbCanvas, sbCtx] = makeCanvas(512, 512);
  sCtx.fillStyle = '#5c574d';
  sCtx.fillRect(0, 0, 512, 512);
  sbCtx.fillStyle = '#282828';
  sbCtx.fillRect(0, 0, 512, 512);
  const rows = 8;
  const bh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : 64;
    for (let x = -64; x < 576; x += 128) {
      const shade = 140 + Math.floor((Math.random() - 0.5) * 34);
      const bx = x + offset + 3;
      const by = r * bh + 3;
      const bw = 122;
      const h = bh - 6;
      sCtx.fillStyle = `rgb(${shade}, ${shade - 8}, ${shade - 20})`;
      sCtx.fillRect(bx, by, bw, h);
      sbCtx.fillStyle = `rgb(${165 + Math.floor(Math.random() * 55)},${165 + Math.floor(Math.random() * 55)},${165 + Math.floor(Math.random() * 55)})`;
      sbCtx.fillRect(bx + 2, by + 2, bw - 4, h - 4);
      // Stone pitting & moss streaks
      for (let p = 0; p < 38; p++) {
        const px = bx + Math.random() * bw;
        const py = by + Math.random() * h;
        const pr = 1 + Math.random() * 4;
        const dark = Math.random() < 0.6;
        sCtx.fillStyle = dark ? 'rgba(65,60,50,0.22)' : 'rgba(218,210,194,0.16)';
        sCtx.beginPath();
        sCtx.arc(px, py, pr, 0, Math.PI * 2);
        sCtx.fill();
        sbCtx.fillStyle = dark ? 'rgba(60,60,60,0.35)' : 'rgba(230,230,230,0.25)';
        sbCtx.beginPath();
        sbCtx.arc(px, py, pr, 0, Math.PI * 2);
        sbCtx.fill();
      }
      if (Math.random() < 0.45) {
        sCtx.fillStyle = 'rgba(72, 92, 48, 0.28)';
        sCtx.fillRect(bx + Math.random() * 40, by + h - 14, 24 + Math.random() * 34, 12);
      }
    }
  }
  const castleStone = finalizeTexture(sCanvas, { srgb: true, repeatX: 2, repeatY: 2, maxAniso });
  const castleStoneBump = finalizeTexture(sbCanvas, { srgb: false, repeatX: 2, repeatY: 2, maxAniso });

  // 3. Aged oak timber planks + grain bump
  const [wCanvas, wCtx] = makeCanvas(512, 512);
  const [wbCanvas, wbCtx] = makeCanvas(512, 512);
  wCtx.fillStyle = '#4e3522';
  wCtx.fillRect(0, 0, 512, 512);
  wbCtx.fillStyle = '#555555';
  wbCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6; i++) {
    const y = i * 85;
    const tone = 82 + Math.floor((Math.random() - 0.5) * 22);
    wCtx.fillStyle = `rgb(${tone + 18}, ${tone - 3}, ${tone - 26})`;
    wCtx.fillRect(0, y + 2, 512, 81);
    wbCtx.fillStyle = '#b4b4b4';
    wbCtx.fillRect(0, y + 3, 512, 79);
    for (let g = 0; g < 40; g++) {
      const gy = y + Math.random() * 82;
      wCtx.strokeStyle = `rgba(34, 21, 12, ${0.14 + Math.random() * 0.24})`;
      wbCtx.strokeStyle = `rgba(45, 45, 45, ${0.28 + Math.random() * 0.3})`;
      wCtx.lineWidth = 1.2;
      wbCtx.lineWidth = 1.2;
      const drawCurve = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(170, gy + (Math.random() - 0.5) * 14, 340, gy + (Math.random() - 0.5) * 14, 512, gy);
        ctx.stroke();
      };
      drawCurve(wCtx);
      drawCurve(wbCtx);
    }
  }
  const woodPlank = finalizeTexture(wCanvas, { srgb: true, maxAniso });
  const woodBump = finalizeTexture(wbCanvas, { srgb: false, maxAniso });

  // 4. Tree bark (deep vertical fissures + lichen hints)
  const [bkCanvas, bkCtx] = makeCanvas(256, 512);
  const [bkbCanvas, bkbCtx] = makeCanvas(256, 512);
  bkCtx.fillStyle = '#473425';
  bkCtx.fillRect(0, 0, 256, 512);
  bkbCtx.fillStyle = '#888888';
  bkbCtx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 180; i++) {
    const x = Math.random() * 256;
    const w = 2 + Math.random() * 7;
    const dark = Math.random() < 0.65;
    bkCtx.fillStyle = dark ? 'rgba(30, 20, 14, 0.58)' : 'rgba(105, 84, 62, 0.42)';
    bkbCtx.fillStyle = dark ? 'rgba(30, 30, 30, 0.7)' : 'rgba(215, 215, 215, 0.5)';
    bkCtx.fillRect(x, 0, w, 512);
    bkbCtx.fillRect(x, 0, w, 512);
  }
  for (let i = 0; i < 45; i++) {
    bkCtx.fillStyle = 'rgba(84, 102, 62, 0.25)';
    bkCtx.beginPath();
    bkCtx.ellipse(Math.random() * 256, Math.random() * 512, 8 + Math.random() * 14, 16 + Math.random() * 28, 0, 0, Math.PI * 2);
    bkCtx.fill();
  }
  const bark = finalizeTexture(bkCanvas, { srgb: true, repeatX: 1, repeatY: 2, maxAniso });
  const barkBump = finalizeTexture(bkbCanvas, { srgb: false, repeatX: 1, repeatY: 2, maxAniso });

  // 5. Hammered medieval steel + scratches + bump
  const [mCanvas, mCtx] = makeCanvas(256, 256);
  const [mbCanvas, mbCtx] = makeCanvas(256, 256);
  mCtx.fillStyle = '#aeb6bf';
  mCtx.fillRect(0, 0, 256, 256);
  mbCtx.fillStyle = '#909090';
  mbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 700; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const rad = 2 + Math.random() * 8;
    const lum = 152 + Math.floor((Math.random() - 0.5) * 58);
    mCtx.fillStyle = `rgba(${lum}, ${lum + 4}, ${lum + 8}, 0.24)`;
    mCtx.beginPath();
    mCtx.arc(x, y, rad, 0, Math.PI * 2);
    mCtx.fill();
    const bl = 90 + Math.floor(Math.random() * 120);
    mbCtx.fillStyle = `rgba(${bl},${bl},${bl},0.28)`;
    mbCtx.beginPath();
    mbCtx.arc(x, y, rad * 0.85, 0, Math.PI * 2);
    mbCtx.fill();
  }
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const len = 10 + Math.random() * 35;
    const a = Math.random() * Math.PI;
    mCtx.strokeStyle = 'rgba(235, 240, 248, 0.22)';
    mCtx.beginPath();
    mCtx.moveTo(x, y);
    mCtx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    mCtx.stroke();
    mbCtx.strokeStyle = 'rgba(30, 30, 30, 0.35)';
    mbCtx.beginPath();
    mbCtx.moveTo(x, y);
    mbCtx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    mbCtx.stroke();
  }
  const hammeredSteel = finalizeTexture(mCanvas, { srgb: true, maxAniso });
  const steelBump = finalizeTexture(mbCanvas, { srgb: false, maxAniso });

  // 6. Riveted Chainmail rings + bump
  const [cmCanvas, cmCtx] = makeCanvas(128, 128);
  const [cmbCanvas, cmbCtx] = makeCanvas(128, 128);
  cmCtx.fillStyle = '#33363b';
  cmCtx.fillRect(0, 0, 128, 128);
  cmbCtx.fillStyle = '#1a1a1a';
  cmbCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 140; y += 10) {
    const shift = ((y / 10) % 2) * 6;
    for (let x = -6; x < 140; x += 12) {
      cmCtx.strokeStyle = '#9aa1a8';
      cmCtx.lineWidth = 2.4;
      cmCtx.beginPath();
      cmCtx.arc(x + shift, y, 5, 0, Math.PI * 2);
      cmCtx.stroke();
      cmbCtx.strokeStyle = '#dcdcdc';
      cmbCtx.lineWidth = 2.6;
      cmbCtx.beginPath();
      cmbCtx.arc(x + shift, y, 5, 0, Math.PI * 2);
      cmbCtx.stroke();
    }
  }
  const chainmail = finalizeTexture(cmCanvas, { srgb: true, repeatX: 3, repeatY: 3, maxAniso });
  const chainmailBump = finalizeTexture(cmbCanvas, { srgb: false, repeatX: 3, repeatY: 3, maxAniso });

  // 7. Worn pebbled leather + bump
  const [lCanvas, lCtx] = makeCanvas(256, 256);
  const [lbCanvas, lbCtx] = makeCanvas(256, 256);
  lCtx.fillStyle = '#4e331e';
  lCtx.fillRect(0, 0, 256, 256);
  lbCtx.fillStyle = '#707070';
  lbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 1 + Math.random() * 3.5;
    lCtx.fillStyle = Math.random() < 0.5 ? 'rgba(98, 66, 38, 0.25)' : 'rgba(34, 20, 10, 0.28)';
    lCtx.beginPath();
    lCtx.arc(x, y, r, 0, Math.PI * 2);
    lCtx.fill();
    lbCtx.fillStyle = Math.random() < 0.5 ? 'rgba(190,190,190,0.3)' : 'rgba(40,40,40,0.3)';
    lbCtx.beginPath();
    lbCtx.arc(x, y, r, 0, Math.PI * 2);
    lbCtx.fill();
  }
  const leather = finalizeTexture(lCanvas, { srgb: true, maxAniso });
  const leatherBump = finalizeTexture(lbCanvas, { srgb: false, maxAniso });

  // 8. Woven medieval linen/wool cloth bump
  const [clCanvas, clCtx] = makeCanvas(128, 128);
  clCtx.fillStyle = '#808080';
  clCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    clCtx.fillStyle = y % 8 === 0 ? 'rgba(210,210,210,0.32)' : 'rgba(50,50,50,0.28)';
    clCtx.fillRect(0, y, 128, 2);
  }
  for (let x = 0; x < 128; x += 4) {
    clCtx.fillStyle = x % 8 === 0 ? 'rgba(200,200,200,0.24)' : 'rgba(45,45,45,0.24)';
    clCtx.fillRect(x, 0, 2, 128);
  }
  const clothWeave = finalizeTexture(clCanvas, { srgb: false, repeatX: 3, repeatY: 3, maxAniso });

  // 9. Horse coats (muscular sheen streaks & subtle dapples)
  const makeHorseCoat = (baseHex: string, lightHex: string, darkHex: string) => {
    const [hc, hctx] = makeCanvas(256, 256);
    hctx.fillStyle = baseHex;
    hctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1200; i++) {
      hctx.strokeStyle = Math.random() < 0.5 ? lightHex : darkHex;
      hctx.lineWidth = 1.2;
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      hctx.beginPath();
      hctx.moveTo(x, y);
      hctx.lineTo(x + 8 + Math.random() * 14, y + (Math.random() - 0.5) * 4);
      hctx.stroke();
    }
    return finalizeTexture(hc, { srgb: true, maxAniso });
  };
  const horseCoatBay = makeHorseCoat('#6b4125', 'rgba(138, 92, 54, 0.25)', 'rgba(44, 24, 12, 0.28)');
  const horseCoatBlack = makeHorseCoat('#262321', 'rgba(72, 68, 66, 0.25)', 'rgba(12, 11, 10, 0.35)');

  // 10. Golden hay straw texture
  const [hyCanvas, hyCtx] = makeCanvas(256, 256);
  hyCtx.fillStyle = '#b49446';
  hyCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    hyCtx.strokeStyle = Math.random() < 0.5 ? '#d8ba68' : '#7a6024';
    hyCtx.lineWidth = 1.6;
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const a = (Math.random() - 0.5) * 0.45;
    hyCtx.beginPath();
    hyCtx.moveTo(x, y);
    hyCtx.lineTo(x + Math.cos(a) * 32, y + Math.sin(a) * 32);
    hyCtx.stroke();
  }
  const hayStraw = finalizeTexture(hyCanvas, { srgb: true, maxAniso });

  // 11. Realistic Pine Branch cluster texture (transparent alphaTest card!)
  const [pbCanvas, pbCtx] = makeCanvas(256, 256);
  pbCtx.clearRect(0, 0, 256, 256);
  // Central twig
  pbCtx.strokeStyle = '#3d2a1b';
  pbCtx.lineWidth = 5;
  pbCtx.beginPath();
  pbCtx.moveTo(128, 245);
  pbCtx.lineTo(128, 30);
  pbCtx.stroke();
  // Radiating needle sprays
  for (let i = 0; i < 420; i++) {
    const t = Math.random();
    const cy = 225 - t * 190;
    const spread = (1 - t * 0.65) * 105;
    const side = Math.random() < 0.5 ? -1 : 1;
    const len = (0.35 + Math.random() * 0.65) * spread;
    const angle = side * (0.35 + Math.random() * 0.9);
    const tone = Math.random();
    pbCtx.strokeStyle =
      tone < 0.35 ? '#233b22' : tone < 0.72 ? '#31522b' : '#4a6b35';
    pbCtx.lineWidth = 2.6 + Math.random() * 2;
    pbCtx.beginPath();
    pbCtx.moveTo(128, cy);
    pbCtx.lineTo(128 + Math.sin(angle) * len, cy - Math.cos(angle) * (len * 0.42));
    pbCtx.stroke();
  }
  const pineBranch = finalizeTexture(pbCanvas, { srgb: true, maxAniso });

  // 12. Oak foliage leaf cluster (alphaTest card!)
  const [okCanvas, okCtx] = makeCanvas(256, 256);
  okCtx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 210; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.pow(Math.random(), 0.65) * 102;
    const lx = 128 + Math.cos(a) * r;
    const ly = 128 + Math.sin(a) * r;
    const pick = Math.random();
    okCtx.fillStyle =
      pick < 0.3 ? '#2c4722' : pick < 0.68 ? '#42662b' : pick < 0.9 ? '#5e8234' : '#79993c';
    okCtx.save();
    okCtx.translate(lx, ly);
    okCtx.rotate(Math.random() * Math.PI * 2);
    okCtx.beginPath();
    okCtx.ellipse(0, 0, 12 + Math.random() * 8, 7 + Math.random() * 5, 0, 0, Math.PI * 2);
    okCtx.fill();
    okCtx.restore();
  }
  const oakLeaves = finalizeTexture(okCanvas, { srgb: true, maxAniso });

  // 13. Wild grass tuft billboard texture
  const [gtCanvas, gtCtx] = makeCanvas(128, 128);
  gtCtx.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 22; i++) {
    const bx = 22 + Math.random() * 84;
    const tipX = bx + (Math.random() - 0.5) * 34;
    const tipY = 10 + Math.random() * 48;
    gtCtx.strokeStyle = Math.random() < 0.45 ? '#587032' : Math.random() < 0.8 ? '#7b9142' : '#a8a052';
    gtCtx.lineWidth = 3.2 + Math.random() * 2;
    gtCtx.beginPath();
    gtCtx.moveTo(bx, 128);
    gtCtx.quadraticCurveTo((bx + tipX) * 0.5, 86, tipX, tipY);
    gtCtx.stroke();
  }
  const grassTuft = finalizeTexture(gtCanvas, { srgb: true, maxAniso });

  // 14. Heraldic battle-worn shields with rivets & sword scratches
  const shieldValoria = makeShieldTexture('valoria', maxAniso);
  const shieldCarmesi = makeShieldTexture('carmesi', maxAniso);
  const bannerValoria = makeBannerTexture('valoria', maxAniso);
  const bannerCarmesi = makeBannerTexture('carmesi', maxAniso);

  // 15. Soft radial contact shadow
  const [csCanvas, csCtx] = makeCanvas(128, 128);
  const grad = csCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(18, 16, 12, 0.62)');
  grad.addColorStop(0.55, 'rgba(18, 16, 12, 0.25)');
  grad.addColorStop(1, 'rgba(18, 16, 12, 0)');
  csCtx.fillStyle = grad;
  csCtx.fillRect(0, 0, 128, 128);
  const contactShadow = finalizeTexture(csCanvas, { srgb: true, maxAniso: 1 });

  return {
    terrainGrass,
    terrainBump,
    castleStone,
    castleStoneBump,
    woodPlank,
    woodBump,
    bark,
    barkBump,
    hammeredSteel,
    steelBump,
    chainmail,
    chainmailBump,
    leather,
    leatherBump,
    clothWeave,
    horseCoatBay,
    horseCoatBlack,
    hayStraw,
    pineBranch,
    oakLeaves,
    grassTuft,
    shieldValoria,
    shieldCarmesi,
    bannerValoria,
    bannerCarmesi,
    contactShadow,
    dispose() {
      terrainGrass.dispose();
      terrainBump.dispose();
      castleStone.dispose();
      castleStoneBump.dispose();
      woodPlank.dispose();
      woodBump.dispose();
      bark.dispose();
      barkBump.dispose();
      hammeredSteel.dispose();
      steelBump.dispose();
      chainmail.dispose();
      chainmailBump.dispose();
      leather.dispose();
      leatherBump.dispose();
      clothWeave.dispose();
      horseCoatBay.dispose();
      horseCoatBlack.dispose();
      hayStraw.dispose();
      pineBranch.dispose();
      oakLeaves.dispose();
      grassTuft.dispose();
      shieldValoria.dispose();
      shieldCarmesi.dispose();
      bannerValoria.dispose();
      bannerCarmesi.dispose();
      contactShadow.dispose();
    },
  };
}

function makeShieldTexture(team: TeamId, maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const bg = team === 'valoria' ? '#1c3769' : '#74191c';
  const accent = team === 'valoria' ? '#dcb455' : '#e0d6c5';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle plank seams + weathered wood grain
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(i * 42, 0, 2, 256);
  }
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.05)';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 16, 2);
  }

  // Heraldic emblem
  ctx.fillStyle = accent;
  if (team === 'valoria') {
    ctx.beginPath();
    ctx.moveTo(0, 156);
    ctx.lineTo(128, 86);
    ctx.lineTo(256, 156);
    ctx.lineTo(256, 198);
    ctx.lineTo(128, 128);
    ctx.lineTo(0, 198);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#6c5019';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Crown crest
    ctx.beginPath();
    ctx.moveTo(90, 72);
    ctx.lineTo(96, 40);
    ctx.lineTo(116, 56);
    ctx.lineTo(128, 30);
    ctx.lineTo(140, 56);
    ctx.lineTo(160, 40);
    ctx.lineTo(166, 72);
    ctx.closePath();
    ctx.fill();
  } else {
    // Templar-style flared iron/ivory cross
    ctx.fillRect(106, 0, 44, 256);
    ctx.fillRect(0, 106, 256, 44);
    ctx.strokeStyle = '#2d1c18';
    ctx.lineWidth = 6;
    ctx.strokeRect(106, 0, 44, 256);
    ctx.strokeRect(0, 106, 256, 44);
  }

  // Battle scratches
  ctx.strokeStyle = 'rgba(220,210,195,0.34)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const sx = 30 + Math.random() * 190;
    const sy = 30 + Math.random() * 190;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + (Math.random() - 0.5) * 48, sy + (Math.random() - 0.5) * 38);
    ctx.stroke();
  }

  // Iron rim + brass/steel rivets
  ctx.strokeStyle = '#40454c';
  ctx.lineWidth = 18;
  ctx.strokeRect(0, 0, 256, 256);
  ctx.fillStyle = '#c8ced6';
  for (let i = 24; i <= 232; i += 34) {
    for (const [rx, ry] of [
      [i, 10],
      [i, 246],
      [10, i],
      [246, i],
    ]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Edge vignette darkening
  const vig = ctx.createRadialGradient(128, 128, 70, 128, 128, 180);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, 256, 256);

  return finalizeTexture(c, { srgb: true, maxAniso });
}

function makeBannerTexture(team: TeamId, maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 256);
  const bg = team === 'valoria' ? '#1c3b73' : '#7b1d1d';
  const accent = team === 'valoria' ? '#dfb658' : '#e0d6c6';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 14, 256);
  ctx.fillRect(114, 0, 14, 256);
  if (team === 'valoria') {
    ctx.beginPath();
    ctx.moveTo(64, 52);
    ctx.lineTo(96, 94);
    ctx.lineTo(64, 136);
    ctx.lineTo(32, 94);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(58, 136, 12, 74);
  } else {
    ctx.fillRect(52, 48, 24, 150);
    ctx.fillRect(22, 92, 84, 24);
  }
  // Subtle grime gradient at bottom
  const g = ctx.createLinearGradient(0, 160, 0, 256);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(20,16,12,0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 160, 128, 96);
  return finalizeTexture(c, { srgb: true, maxAniso });
}
