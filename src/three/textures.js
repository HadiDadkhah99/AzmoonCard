import * as THREE from 'three';

const textureCache = new Map();
const canvasCache = new Map();
let maxAnisotropy = 1;

export function setMaxAnisotropy(val) {
  maxAnisotropy = Math.max(1, val || 1);
}

export function getSignCanvas(signKey) {
  if (!canvasCache.has(signKey)) {
    getSignTexture(signKey);
  }
  return canvasCache.get(signKey);
}

function finalizeColorTexture(canvas, repeatX = 1, repeatY = 1, clampS = false) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = clampS ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

export function getContactShadowTexture() {
  if (textureCache.has('contact_shadow')) return textureCache.get('contact_shadow');
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(2, 6, 23, 0.58)');
  grad.addColorStop(0.55, 'rgba(2, 6, 23, 0.28)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  textureCache.set('contact_shadow', tex);
  return tex;
}

export function getRoadTexture(lineType = 'dashed', lanes = 2, repeatY = 2) {
  const rep = Math.max(1, Math.round(repeatY));
  const key = `road_${lineType}_${lanes}_r${rep}_v3`;
  if (textureCache.has(key)) return textureCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // آسفالت کاملاً یکدست و تمیز بدون گرادیانت، بدون نویز و بدون رد لاستیک
  ctx.fillStyle = '#2b313c';
  ctx.fillRect(0, 0, 512, 512);

  // خط سفید حاشیه جاده (شانه جاده)
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(14, 0, 8, 512);
  ctx.fillRect(490, 0, 8, 512);

  // خط‌کشی میانی و خطوط لاین‌ها
  if (lanes >= 4) {
    ctx.fillStyle = '#facc15';
    ctx.fillRect(250, 0, 5, 512);
    ctx.fillRect(258, 0, 5, 512);

    ctx.fillStyle = '#f1f5f9';
    for (let y = 24; y < 512; y += 128) {
      ctx.fillRect(136, y, 7, 72);
      ctx.fillRect(370, y, 7, 72);
    }
  } else {
    if (lineType === 'double_solid') {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(247, 0, 6, 512);
      ctx.fillRect(259, 0, 6, 512);
    } else if (lineType === 'solid') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(252, 0, 8, 512);
    } else if (lineType === 'solid_and_dashed') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(246, 0, 7, 512);
      for (let y = 24; y < 512; y += 128) {
        ctx.fillRect(260, y, 7, 72);
      }
    } else {
      ctx.fillStyle = '#f8fafc';
      for (let y = 24; y < 512; y += 128) {
        ctx.fillRect(252, y, 8, 72);
      }
    }
  }

  const tex = finalizeColorTexture(canvas, 1, rep, true);
  textureCache.set(key, tex);
  return tex;
}

export function getCrosswalkTexture() {
  if (textureCache.has('crosswalk_v2')) return textureCache.get('crosswalk_v2');
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 256);

  // فقط خط ایست و خطوط عابر پیاده روی پس‌زمینه شفاف تا روی آسفالت مرز تیره نیندازد
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(18, 226, 476, 16);
  for (let x = 28; x < 484; x += 56) {
    ctx.fillRect(x, 36, 32, 168);
  }
  const tex = finalizeColorTexture(canvas);
  textureCache.set('crosswalk_v2', tex);
  return tex;
}

// =========================================================================
// رسم گرافیک تابلوهای استاندارد راهنمایی و رانندگی ایران (512x512)
// =========================================================================
const RED = '#d61f26';
const BLUE = '#1d4ed8';
const DARK = '#111827';
const WHITE = '#ffffff';
const AMBER = '#f59e0b';
const GREEN = '#16a34a';

function drawArrow(ctx, x1, y1, x2, y2, width = 26, head = 54, color = DARK) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2 - Math.cos(angle) * head * 0.55, y2 - Math.sin(angle) * head * 0.55);
  ctx.stroke();

  ctx.translate(x2, y2);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-head, -head * 0.62);
  ctx.lineTo(-head, head * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawMiniCar(ctx, cx, cy, scale = 1, color = DARK) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.fillStyle = color;
  // Body
  ctx.beginPath();
  ctx.roundRect(-48, -16, 96, 36, 8);
  ctx.fill();
  // Cabin
  ctx.beginPath();
  ctx.moveTo(-34, -14);
  ctx.lineTo(-22, -40);
  ctx.lineTo(22, -40);
  ctx.lineTo(34, -14);
  ctx.closePath();
  ctx.fill();
  // Windshield
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.moveTo(-26, -15);
  ctx.lineTo(-17, -33);
  ctx.lineTo(17, -33);
  ctx.lineTo(26, -15);
  ctx.closePath();
  ctx.fill();
  // Wheels
  ctx.fillStyle = color;
  ctx.fillRect(-38, 18, 18, 14);
  ctx.fillRect(20, 18, 18, 14);
  // Headlights
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.arc(-30, 2, 7, 0, Math.PI * 2);
  ctx.arc(30, 2, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRedCircleFrame(ctx) {
  ctx.fillStyle = WHITE;
  ctx.fillRect(0, 0, 512, 512);
  ctx.beginPath();
  ctx.arc(256, 256, 236, 0, Math.PI * 2);
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.lineWidth = 46;
  ctx.strokeStyle = RED;
  ctx.stroke();
}

function drawBlueCircleFrame(ctx) {
  ctx.fillStyle = WHITE;
  ctx.fillRect(0, 0, 512, 512);
  ctx.beginPath();
  ctx.arc(256, 256, 240, 0, Math.PI * 2);
  ctx.fillStyle = BLUE;
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = WHITE;
  ctx.stroke();
}

function drawTriangleFrame(ctx, inverted = false) {
  ctx.fillStyle = WHITE;
  ctx.fillRect(0, 0, 512, 512);
  ctx.save();
  ctx.beginPath();
  if (!inverted) {
    ctx.moveTo(256, 36);
    ctx.lineTo(478, 444);
    ctx.lineTo(34, 444);
  } else {
    ctx.moveTo(256, 476);
    ctx.lineTo(478, 68);
    ctx.lineTo(34, 68);
  }
  ctx.closePath();
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 44;
  ctx.strokeStyle = RED;
  ctx.stroke();
  ctx.restore();
}

function drawSlash(ctx, color = RED) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 34;
  ctx.beginPath();
  ctx.moveTo(108, 108);
  ctx.lineTo(404, 404);
  ctx.stroke();
  ctx.restore();
}

export function getSignTexture(signKey) {
  const key = `sign_${signKey}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  switch (signKey) {
    case 'stop': {
      ctx.fillStyle = RED;
      ctx.fillRect(0, 0, 512, 512);
      // White octagonal border
      ctx.beginPath();
      const r = 232;
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 8) + (i * Math.PI) / 4;
        const x = 256 + Math.cos(a) * r;
        const y = 256 + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.lineWidth = 18;
      ctx.strokeStyle = WHITE;
      ctx.stroke();

      ctx.fillStyle = WHITE;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 124px Vazirmatn, Tahoma, sans-serif';
      ctx.fillText('ایست', 256, 200);
      ctx.font = 'bold 76px Arial, sans-serif';
      ctx.fillText('STOP', 256, 336);
      break;
    }

    case 'yield': {
      drawTriangleFrame(ctx, true);
      break;
    }

    case 'no_entry': {
      ctx.fillStyle = RED;
      ctx.fillRect(0, 0, 512, 512);
      ctx.beginPath();
      ctx.arc(256, 256, 240, 0, Math.PI * 2);
      ctx.fillStyle = RED;
      ctx.fill();
      ctx.fillStyle = WHITE;
      ctx.fillRect(88, 220, 336, 72);
      break;
    }

    case 'no_vehicles': {
      drawRedCircleFrame(ctx);
      break;
    }

    case 'no_motor_vehicles': {
      drawRedCircleFrame(ctx);
      drawMiniCar(ctx, 256, 178, 1.0, DARK);
      // Motorcycle silhouette below
      ctx.fillStyle = DARK;
      ctx.beginPath();
      ctx.arc(204, 336, 26, 0, Math.PI * 2);
      ctx.arc(308, 336, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 14;
      ctx.strokeStyle = DARK;
      ctx.beginPath();
      ctx.moveTo(204, 336);
      ctx.lineTo(246, 290);
      ctx.lineTo(290, 290);
      ctx.lineTo(308, 336);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(262, 260, 16, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'no_left_turn': {
      drawRedCircleFrame(ctx);
      ctx.strokeStyle = DARK;
      ctx.lineWidth = 34;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(316, 360);
      ctx.lineTo(316, 224);
      ctx.quadraticCurveTo(316, 180, 266, 180);
      ctx.lineTo(175, 180);
      ctx.stroke();
      drawArrow(ctx, 220, 180, 145, 180, 34, 58, DARK);
      drawSlash(ctx);
      break;
    }

    case 'no_right_turn': {
      drawRedCircleFrame(ctx);
      ctx.strokeStyle = DARK;
      ctx.lineWidth = 34;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(196, 360);
      ctx.lineTo(196, 224);
      ctx.quadraticCurveTo(196, 180, 246, 180);
      ctx.lineTo(336, 180);
      ctx.stroke();
      drawArrow(ctx, 292, 180, 367, 180, 34, 58, DARK);
      drawSlash(ctx);
      break;
    }

    case 'no_uturn': {
      drawRedCircleFrame(ctx);
      ctx.strokeStyle = DARK;
      ctx.lineWidth = 32;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(316, 362);
      ctx.lineTo(316, 210);
      ctx.arc(256, 210, 60, 0, Math.PI, true);
      ctx.lineTo(196, 308);
      ctx.stroke();
      drawArrow(ctx, 196, 260, 196, 346, 32, 52, DARK);
      drawSlash(ctx);
      break;
    }

    case 'no_overtaking': {
      drawRedCircleFrame(ctx);
      drawMiniCar(ctx, 186, 256, 0.95, RED);
      drawMiniCar(ctx, 326, 256, 0.95, DARK);
      break;
    }

    case 'no_truck_overtaking': {
      drawRedCircleFrame(ctx);
      // Red truck on left
      ctx.fillStyle = RED;
      ctx.fillRect(132, 200, 96, 86);
      ctx.fillRect(142, 286, 24, 22);
      ctx.fillRect(194, 286, 24, 22);
      drawMiniCar(ctx, 330, 264, 0.92, DARK);
      break;
    }

    case 'speed_60':
    case 'speed_30': {
      drawRedCircleFrame(ctx);
      ctx.fillStyle = DARK;
      ctx.font = 'bold 190px Vazirmatn, Tahoma, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(signKey === 'speed_60' ? '۶۰' : '۳۰', 256, 270);
      break;
    }

    case 'min_speed_50': {
      drawBlueCircleFrame(ctx);
      ctx.fillStyle = WHITE;
      ctx.font = 'bold 190px Vazirmatn, Tahoma, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('۵۰', 256, 270);
      break;
    }

    case 'no_parking': {
      drawBlueCircleFrame(ctx);
      ctx.beginPath();
      ctx.arc(256, 256, 216, 0, Math.PI * 2);
      ctx.lineWidth = 44;
      ctx.strokeStyle = RED;
      ctx.stroke();
      drawSlash(ctx, RED);
      break;
    }

    case 'no_stopping': {
      drawBlueCircleFrame(ctx);
      ctx.beginPath();
      ctx.arc(256, 256, 216, 0, Math.PI * 2);
      ctx.lineWidth = 44;
      ctx.strokeStyle = RED;
      ctx.stroke();
      drawSlash(ctx, RED);
      ctx.save();
      ctx.strokeStyle = RED;
      ctx.lineWidth = 34;
      ctx.beginPath();
      ctx.moveTo(404, 108);
      ctx.lineTo(108, 404);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'no_horn': {
      drawRedCircleFrame(ctx);
      ctx.fillStyle = DARK;
      ctx.beginPath();
      ctx.moveTo(150, 240);
      ctx.lineTo(290, 240);
      ctx.lineTo(356, 196);
      ctx.lineTo(356, 316);
      ctx.lineTo(290, 272);
      ctx.lineTo(150, 272);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(150, 256, 22, 0, Math.PI * 2);
      ctx.fill();
      drawSlash(ctx);
      break;
    }

    case 'one_way': {
      ctx.fillStyle = BLUE;
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = WHITE;
      ctx.lineWidth = 18;
      ctx.strokeRect(24, 24, 464, 464);
      drawArrow(ctx, 256, 400, 256, 108, 56, 98, WHITE);
      break;
    }

    case 'mandatory_right': {
      drawBlueCircleFrame(ctx);
      drawArrow(ctx, 160, 160, 356, 356, 42, 76, WHITE);
      break;
    }

    case 'roundabout_sign': {
      drawBlueCircleFrame(ctx);
      ctx.strokeStyle = WHITE;
      ctx.lineWidth = 28;
      for (let i = 0; i < 3; i++) {
        const start = i * ((Math.PI * 2) / 3) + 0.25;
        const end = start + 1.35;
        ctx.beginPath();
        ctx.arc(256, 256, 112, start, end);
        ctx.stroke();
        const ax = 256 + Math.cos(end) * 112;
        const ay = 256 + Math.sin(end) * 112;
        const tx = ax - Math.sin(end) * 32;
        const ty = ay + Math.cos(end) * 32;
        drawArrow(ctx, ax, ay, tx, ty, 20, 44, WHITE);
      }
      break;
    }

    case 'warn_roundabout': {
      drawTriangleFrame(ctx, false);
      ctx.strokeStyle = DARK;
      ctx.lineWidth = 18;
      for (let i = 0; i < 3; i++) {
        const start = i * ((Math.PI * 2) / 3) + 0.3;
        const end = start + 1.25;
        ctx.beginPath();
        ctx.arc(256, 310, 62, start, end);
        ctx.stroke();
        const ax = 256 + Math.cos(end) * 62;
        const ay = 310 + Math.sin(end) * 62;
        const tx = ax - Math.sin(end) * 20;
        const ty = ay + Math.cos(end) * 20;
        drawArrow(ctx, ax, ay, tx, ty, 12, 28, DARK);
      }
      break;
    }

    case 'warn_intersection': {
      drawTriangleFrame(ctx, false);
      ctx.fillStyle = DARK;
      ctx.fillRect(238, 204, 36, 176);
      ctx.fillRect(168, 274, 176, 36);
      break;
    }

    case 'warn_slippery': {
      drawTriangleFrame(ctx, false);
      drawMiniCar(ctx, 256, 264, 0.72, DARK);
      ctx.strokeStyle = DARK;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(208, 304);
      ctx.bezierCurveTo(186, 340, 260, 360, 224, 398);
      ctx.moveTo(292, 304);
      ctx.bezierCurveTo(270, 340, 340, 360, 304, 398);
      ctx.stroke();
      break;
    }

    case 'warn_pedestrian': {
      drawTriangleFrame(ctx, false);
      ctx.fillStyle = DARK;
      // Head
      ctx.beginPath();
      ctx.arc(252, 212, 18, 0, Math.PI * 2);
      ctx.fill();
      // Torso & limbs
      ctx.lineWidth = 20;
      ctx.lineCap = 'round';
      ctx.strokeStyle = DARK;
      ctx.beginPath();
      ctx.moveTo(252, 232);
      ctx.lineTo(252, 304);
      ctx.moveTo(252, 250);
      ctx.lineTo(212, 288);
      ctx.moveTo(252, 250);
      ctx.lineTo(294, 284);
      ctx.moveTo(252, 304);
      ctx.lineTo(220, 376);
      ctx.moveTo(252, 304);
      ctx.lineTo(288, 376);
      ctx.stroke();
      // Zebra stripes at feet
      for (let x = 152; x <= 332; x += 48) {
        ctx.fillRect(x, 386, 28, 16);
      }
      break;
    }

    case 'warn_school': {
      drawTriangleFrame(ctx, false);
      ctx.fillStyle = DARK;
      ctx.strokeStyle = DARK;
      ctx.lineCap = 'round';
      // Child 1
      ctx.beginPath();
      ctx.arc(224, 236, 16, 0, Math.PI * 2);
      ctx.arc(290, 254, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(224, 256);
      ctx.lineTo(224, 326);
      ctx.lineTo(202, 386);
      ctx.moveTo(224, 326);
      ctx.lineTo(246, 386);
      ctx.moveTo(224, 276);
      ctx.lineTo(258, 296);
      // Child 2
      ctx.moveTo(290, 272);
      ctx.lineTo(290, 330);
      ctx.lineTo(272, 386);
      ctx.moveTo(290, 330);
      ctx.lineTo(310, 386);
      ctx.stroke();
      break;
    }

    case 'warn_bump': {
      drawTriangleFrame(ctx, false);
      ctx.fillStyle = DARK;
      ctx.fillRect(136, 356, 240, 20);
      ctx.beginPath();
      ctx.arc(256, 356, 68, Math.PI, 0);
      ctx.fill();
      break;
    }

    case 'warn_curve_right': {
      drawTriangleFrame(ctx, false);
      ctx.strokeStyle = DARK;
      ctx.lineWidth = 30;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(212, 392);
      ctx.lineTo(212, 280);
      ctx.lineTo(306, 224);
      ctx.stroke();
      drawArrow(ctx, 256, 254, 324, 214, 26, 46, DARK);
      break;
    }

    case 'warn_two_way': {
      drawTriangleFrame(ctx, false);
      drawArrow(ctx, 212, 376, 212, 210, 22, 42, DARK);
      drawArrow(ctx, 300, 210, 300, 376, 22, 42, DARK);
      break;
    }

    case 'warn_narrow': {
      drawTriangleFrame(ctx, false);
      ctx.strokeStyle = DARK;
      ctx.lineWidth = 24;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(174, 392);
      ctx.lineTo(174, 310);
      ctx.lineTo(216, 260);
      ctx.lineTo(216, 196);
      ctx.moveTo(338, 392);
      ctx.lineTo(338, 310);
      ctx.lineTo(296, 260);
      ctx.lineTo(296, 196);
      ctx.stroke();
      break;
    }

    case 'warn_falling_rocks': {
      drawTriangleFrame(ctx, false);
      ctx.fillStyle = DARK;
      ctx.beginPath();
      ctx.moveTo(376, 396);
      ctx.lineTo(376, 220);
      ctx.lineTo(308, 286);
      ctx.lineTo(270, 396);
      ctx.closePath();
      ctx.fill();
      // Falling rocks
      ctx.beginPath();
      ctx.arc(240, 290, 14, 0, Math.PI * 2);
      ctx.arc(210, 336, 18, 0, Math.PI * 2);
      ctx.arc(250, 364, 13, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'warn_traffic_light': {
      drawTriangleFrame(ctx, false);
      ctx.fillStyle = DARK;
      ctx.beginPath();
      ctx.roundRect(216, 188, 80, 198, 16);
      ctx.fill();
      const cols = [RED, AMBER, GREEN];
      cols.forEach((c, idx) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(256, 228 + idx * 58, 20, 0, Math.PI * 2);
        ctx.fill();
      });
      break;
    }

    case 'warn_railway': {
      drawTriangleFrame(ctx, false);
      ctx.fillStyle = DARK;
      ctx.fillRect(172, 288, 168, 56);
      ctx.fillRect(272, 238, 68, 56);
      ctx.fillRect(184, 244, 26, 48);
      ctx.beginPath();
      ctx.arc(204, 356, 20, 0, Math.PI * 2);
      ctx.arc(256, 356, 20, 0, Math.PI * 2);
      ctx.arc(308, 356, 20, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'end_speed_limit':
    default: {
      ctx.fillStyle = WHITE;
      ctx.fillRect(0, 0, 512, 512);
      ctx.beginPath();
      ctx.arc(256, 256, 236, 0, Math.PI * 2);
      ctx.lineWidth = 14;
      ctx.strokeStyle = DARK;
      ctx.stroke();
      ctx.strokeStyle = DARK;
      ctx.lineWidth = 16;
      for (let offset = -36; offset <= 36; offset += 18) {
        ctx.beginPath();
        ctx.moveTo(116 + offset, 396 + offset * 0.5);
        ctx.lineTo(396 + offset * 0.5, 116 + offset);
        ctx.stroke();
      }
      break;
    }
  }

  canvasCache.set(signKey, canvas);
  const tex = finalizeColorTexture(canvas);
  textureCache.set(key, tex);
  return tex;
}
