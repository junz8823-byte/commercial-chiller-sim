import * as THREE from 'three';

/**
 * 离屏 Canvas 生成 256×256 工业金属拉丝粗糙度微纹理（用于壳体、蜗壳、法兰与管道）
 * 调用方须在组件卸载时调用 texture.dispose() 释放显存。
 */
export function createBrushedMetalTextures(): {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;

  // 1. 拉丝粗糙度贴图（亮度越高越粗糙）
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');
  if (rCtx) {
    rCtx.fillStyle = '#888888';
    rCtx.fillRect(0, 0, size, size);
    let seed = 4219;
    for (let y = 0; y < size; y++) {
      seed = (seed * 16807) % 2147483647;
      const base = 115 + (seed % 52);
      rCtx.fillStyle = `rgb(${base},${base},${base})`;
      rCtx.fillRect(0, y, size, 1);

      // 细微横向拉丝划痕
      for (let k = 0; k < 4; k++) {
        seed = (seed * 16807) % 2147483647;
        const x = seed % size;
        const len = 24 + (seed % 96);
        const shade = 95 + (seed % 85);
        rCtx.fillStyle = `rgba(${shade},${shade},${shade},0.45)`;
        rCtx.fillRect(x, y, len, 1);
      }
    }
  }

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 2);
  roughnessMap.needsUpdate = true;

  // 2. 拉丝凹凸微纹理
  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');
  if (bCtx) {
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);
    let seed = 9187;
    for (let y = 0; y < size; y++) {
      seed = (seed * 16807) % 2147483647;
      const v = 104 + (seed % 48);
      bCtx.fillStyle = `rgb(${v},${v},${v})`;
      bCtx.fillRect(0, y, size, 1);
    }
  }

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 2);
  bumpMap.needsUpdate = true;

  return { roughnessMap, bumpMap };
}

/**
 * 离屏 Canvas 生成 512×512 Power-of-Two 浅灰工业环氧/混凝土地坪纹理
 * 调用方须在组件卸载时调用 texture.dispose() 释放显存。
 */
export function createIndustrialFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#4F5A66';
    ctx.fillRect(0, 0, size, size);

    const imageData = ctx.getImageData(0, 0, size, size);
    const data = imageData.data;
    let seed = 1337;
    for (let i = 0; i < data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const delta = ((seed & 0xff) / 255 - 0.5) * 14;
      data[i] = Math.min(255, Math.max(0, data[i] + delta));
      data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + delta));
      data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + delta));
    }
    ctx.putImageData(imageData, 0, 0);

    // 主分缝网格线
    ctx.strokeStyle = 'rgba(24, 32, 42, 0.42)';
    ctx.lineWidth = 2;
    const majorStep = size / 2;
    for (let p = 0; p <= size; p += majorStep) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    // 细工程参考分缝
    ctx.strokeStyle = 'rgba(30, 39, 50, 0.22)';
    ctx.lineWidth = 1;
    const minorStep = size / 4;
    for (let p = minorStep; p < size; p += minorStep) {
      if (p % majorStep === 0) continue;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(16, 16);
  texture.anisotropy = Math.min(16, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}

/**
 * 离屏 Canvas 生成 256×256 室内机房墙面微纹理（细腻吸音板/混凝土微噪 + 底部墙角柔和 AO）
 * 调用方须在组件卸载时调用 texture.dispose() 释放显存。
 */
export function createIndoorWallTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // 顶部清爽浅冷灰 -> 底部贴近墙裙的柔和暗角 AO
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0.0, '#8592A0');
    grad.addColorStop(0.75, '#7B8896');
    grad.addColorStop(1.0, '#5E6B78');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // 细腻哑光颗粒微噪
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    let seed = 6131;
    for (let i = 0; i < d.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const delta = ((seed & 0xff) / 255 - 0.5) * 10;
      d[i] = Math.min(255, Math.max(0, d[i] + delta));
      d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + delta));
      d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + delta));
    }
    ctx.putImageData(img, 0, 0);

    // 细微水平接缝装饰纹
    ctx.strokeStyle = 'rgba(42, 52, 64, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, size * 0.5);
    ctx.lineTo(size, size * 0.5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(4, 1);
  tex.needsUpdate = true;
  return tex;
}
