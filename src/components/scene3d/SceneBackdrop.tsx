import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CHILLER_LAYOUT } from './layout';
import { createIndustrialFloorTexture } from './textures';
import { getLiveTelemetry } from '../../store/useSimulationStore';

export interface SceneBackdropProps {
  lowPowerMode: boolean;
}

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uLowPower;
uniform vec3 uSunDir;
uniform vec3 uZenithColor;
uniform vec3 uMidColor;
uniform vec3 uHorizonColor;
uniform vec3 uGlowColor;
uniform vec3 uCloudColor;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbmClouds(vec2 uv) {
  float v = 0.0;
  float amp = 0.55;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += amp * noise2D(uv);
    uv = rot * uv * 2.05 + vec2(1.7, 3.2);
    amp *= 0.48;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float h = clamp(dir.y, -0.25, 1.0);

  // 三段式天空垂直渐变（地平线 -> 中天 -> 天顶）
  vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, max(h, 0.0)));
  col = mix(col, uZenithColor, smoothstep(0.22, 0.82, max(h, 0.0)));

  // 地平线以下收暗避免穿帮
  col = mix(col, vec3(0.045, 0.075, 0.115), smoothstep(0.0, -0.2, h));

  // 右侧/主光侧低空柔和暖暮光散射晕
  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float horizonMask = smoothstep(0.46, -0.04, h) * smoothstep(-0.18, 0.02, h);
  float glowWide = pow(sunDot, 3.2) * 0.42 + pow(sunDot, 10.0) * 0.36;
  col += uGlowColor * glowWide * horizonMask;

  // 轻量程序化暮云（节能模式下跳过噪声计算）
  if (uLowPower < 0.5 && h > 0.025) {
    vec2 cloudUv = dir.xz / (h + 0.24) * 1.15 + vec2(uTime * 0.008, -uTime * 0.004);
    float n = fbmClouds(cloudUv);
    float cloudMask = smoothstep(0.52, 0.82, n) * smoothstep(0.025, 0.16, h) * smoothstep(0.85, 0.3, h);
    float cloudLit = 0.65 + 0.35 * pow(sunDot, 2.0);
    col = mix(col, uCloudColor * cloudLit, cloudMask * 0.34);
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

// 三段气候色板常量（供 useFrame 零 GC 复用插值）
const CLIMATE_PALETTE = {
  // 15°C 低温过渡季（清爽冷蓝）
  cool: {
    zenith: new THREE.Color('#07111F'),
    mid: new THREE.Color('#122740'),
    horizon: new THREE.Color('#1E3F5C'),
    glow: new THREE.Color('#3E7398'),
    cloud: new THREE.Color('#BDD6EC'),
    fog: new THREE.Color('#152A40'),
    fogNear: 38,
    fogFar: 82,
  },
  // 23°C 标准蓝调暮光
  mid: {
    zenith: new THREE.Color('#091322'),
    mid: new THREE.Color('#14263D'),
    horizon: new THREE.Color('#253F5A'),
    glow: new THREE.Color('#A8724B'),
    cloud: new THREE.Color('#CEBEB2'),
    fog: new THREE.Color('#1A2B3F'),
    fogNear: 34,
    fogFar: 76,
  },
  // 30°C 夏季高温高湿（暖紫深蓝 + 浓郁琥珀晚霞 + 闷热暖灰蓝雾）
  hot: {
    zenith: new THREE.Color('#151A2C'),
    mid: new THREE.Color('#25293E'),
    horizon: new THREE.Color('#3B3E52'),
    glow: new THREE.Color('#C97848'),
    cloud: new THREE.Color('#DFB699'),
    fog: new THREE.Color('#292E3E'),
    fogNear: 28,
    fogFar: 66,
  },
} as const;

function lerpTriColor(
  out: THREE.Color,
  c0: THREE.Color,
  c1: THREE.Color,
  c2: THREE.Color,
  t: number
) {
  if (t <= 0.5) {
    out.copy(c0).lerp(c1, t * 2);
  } else {
    out.copy(c1).lerp(c2, (t - 0.5) * 2);
  }
}

/**
 * 离屏 Canvas 生成 512×512 CBD 写字楼幕墙亮窗 emissiveMap
 */
function createSkylineWindowTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#030508';
    ctx.fillRect(0, 0, size, size);

    const cols = 16;
    const rows = 32;
    const cellW = size / cols;
    const cellH = size / rows;

    let seed = 88421;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let r = 0; r < rows; r++) {
      // 按楼层模拟办公区亮灯率（部分整层/半层办公亮灯更像真实 CBD）
      const floorActivity = rand() < 0.25 ? 0.52 : 0.16;
      for (let c = 0; c < cols; c++) {
        if (rand() > floorActivity) continue;
        const tone = rand();
        if (tone < 0.58) {
          ctx.fillStyle = '#F5C77E'; // 暖黄办公灯
        } else if (tone < 0.9) {
          ctx.fillStyle = '#E6DCC5'; // 暖白办公灯
        } else {
          ctx.fillStyle = '#9BC7E8'; // 极少量淡青白冷光
        }
        const alpha = 0.45 + rand() * 0.45;
        ctx.globalAlpha = alpha;
        ctx.fillRect(c * cellW + 4, r * cellH + 3, cellW - 8, cellH - 7);
      }
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 离屏 Canvas 生成 1024×1024 智慧园区室外广场 + 沥青环路 + 路缘石 + 绿化带边界贴图
 * 映射于 96m×96m 室外地面（中心 [3.5, 0, 0]）
 */
function createCampusGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // 世界坐标 (wx, wz) -> Canvas 像素坐标（平面宽 96m，中心 wx=3.5, wz=0）
  const toPxX = (wx: number) => ((wx - 3.5) / 96 + 0.5) * size;
  const toPxY = (wz: number) => (wz / 96 + 0.5) * size;
  const toLen = (m: number) => (m / 96) * size;

  if (ctx) {
    // 1. 远景深石板蓝灰园区铺装底色
    ctx.fillStyle = '#1B2735';
    ctx.fillRect(0, 0, size, size);

    // 细腻广场铺装网格
    ctx.strokeStyle = 'rgba(11, 17, 25, 0.42)';
    ctx.lineWidth = 1;
    const gridStep = toLen(2.4);
    for (let p = 0; p < size; p += gridStep) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    // 2. 建筑周边核心铺装广场（室内机房 + 裙楼共享浅石板台地）
    const padX = toPxX(-6.0);
    const padY = toPxY(-5.2);
    const padW = toLen(20.0);
    const padH = toLen(10.4);
    ctx.fillStyle = '#253344';
    ctx.fillRect(padX, padY, padW, padH);
    ctx.strokeStyle = '#4B5B6E';
    ctx.lineWidth = 3;
    ctx.strokeRect(padX, padY, padW, padH);

    // 3. 外围深色沥青车行环路（围绕核心广场四侧，宽 4.2m）
    const roadInnerX = toPxX(-6.8);
    const roadInnerY = toPxY(-6.0);
    const roadInnerW = toLen(21.6);
    const roadInnerH = toLen(12.0);
    const roadWidth = toLen(4.2);

    ctx.strokeStyle = '#141B24';
    ctx.lineWidth = roadWidth;
    ctx.strokeRect(
      roadInnerX - roadWidth / 2,
      roadInnerY - roadWidth / 2,
      roadInnerW + roadWidth,
      roadInnerH + roadWidth
    );

    // 4. 环路内外双侧浅灰路缘石边线
    ctx.strokeStyle = '#4A5869';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(roadInnerX, roadInnerY, roadInnerW, roadInnerH);
    ctx.strokeRect(
      roadInnerX - roadWidth,
      roadInnerY - roadWidth,
      roadInnerW + roadWidth * 2,
      roadInnerH + roadWidth * 2
    );

    // 5. 车行环路中心淡色虚线标线
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 200, 214, 0.28)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 10]);
    ctx.strokeRect(
      roadInnerX - roadWidth / 2,
      roadInnerY - roadWidth / 2,
      roadInnerW + roadWidth,
      roadInnerH + roadWidth
    );
    ctx.restore();

    // 6. 前侧人行横道斑马线（位于机房入口正前方）
    ctx.fillStyle = 'rgba(195, 208, 222, 0.25)';
    const crossStartX = toPxX(1.2);
    const crossY = toPxY(6.4);
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(crossStartX + i * toLen(0.65), crossY, toLen(0.32), toLen(3.3));
    }

    // 7. 环路外侧低饱和暗绿绿化带底槽
    ctx.strokeStyle = '#192924';
    ctx.lineWidth = toLen(1.8);
    const greenOff = roadWidth + toLen(1.2);
    ctx.strokeRect(
      roadInnerX - greenOff,
      roadInnerY - greenOff,
      roadInnerW + greenOff * 2,
      roadInnerH + greenOff * 2
    );
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 方案 2：蓝调暮光 CBD 智慧园区三层景深 + 室外湿球温度气候联动
 */
export function SceneBackdrop({ lowPowerMode }: SceneBackdropProps) {
  const { gl, scene } = useThree();
  const skylineRef = useRef<THREE.InstancedMesh>(null);
  const beaconsRef = useRef<THREE.InstancedMesh>(null);
  const hedgesRef = useRef<THREE.InstancedMesh>(null);
  const polesRef = useRef<THREE.InstancedMesh>(null);
  const lampsRef = useRef<THREE.InstancedMesh>(null);

  // 1. 程序化气候联动暮光天空 ShaderMaterial（卸载严格 dispose）
  const skyGeom = useMemo(() => new THREE.SphereGeometry(88, 32, 24), []);
  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: SKY_FRAGMENT_SHADER,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTime: { value: 0 },
          uLowPower: { value: 0 },
          uSunDir: { value: new THREE.Vector3(0.68, 0.14, -0.72).normalize() },
          uZenithColor: { value: CLIMATE_PALETTE.mid.zenith.clone() },
          uMidColor: { value: CLIMATE_PALETTE.mid.mid.clone() },
          uHorizonColor: { value: CLIMATE_PALETTE.mid.horizon.clone() },
          uGlowColor: { value: CLIMATE_PALETTE.mid.glow.clone() },
          uCloudColor: { value: CLIMATE_PALETTE.mid.cloud.clone() },
        },
      }),
    []
  );

  // 2. 室内环氧地坪 + 室外智慧园区环路广场 + CBD 亮窗贴图
  const indoorFloorTex = useMemo(() => {
    const tex = createIndustrialFloorTexture(gl.capabilities.getMaxAnisotropy());
    tex.repeat.set(5, 3.6);
    return tex;
  }, [gl]);

  const outdoorPlazaTex = useMemo(
    () => createCampusGroundTexture(gl.capabilities.getMaxAnisotropy()),
    [gl]
  );

  const windowEmissiveTex = useMemo(() => createSkylineWindowTexture(), []);

  // 3. 36 栋 CBD 天际线 + 10 栋最高楼顶红色航空微灯
  const skylineGeom = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const skylineMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#142131',
        roughness: 0.78,
        metalness: 0.25,
        emissive: '#ffffff',
        emissiveMap: windowEmissiveTex,
        emissiveIntensity: 0.72,
      }),
    [windowEmissiveTex]
  );

  const beaconGeom = useMemo(() => new THREE.SphereGeometry(0.18, 8, 8), []);
  const beaconMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#EF4444',
        emissive: '#EF4444',
        emissiveIntensity: 2.0,
        toneMapped: false,
      }),
    []
  );

  // 4. 中景低矮建筑风绿化灌木带 + 6 盏园区暖光路灯几何与材质
  const hedgeGeom = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const hedgeMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.9,
        metalness: 0.04,
      }),
    []
  );

  const poleGeom = useMemo(() => new THREE.CylinderGeometry(0.055, 0.075, 4.1, 8), []);
  const poleMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#2A3440',
        metalness: 0.72,
        roughness: 0.42,
      }),
    []
  );

  const lampGeom = useMemo(() => new THREE.BoxGeometry(0.46, 0.09, 0.2), []);
  const lampMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#FFE8C2',
        emissive: '#FFD699',
        emissiveIntensity: 1.5,
      }),
    []
  );

  // 生成 36 栋天际线数据与最高 10 栋航标灯位置
  const { buildings, beaconPositions } = useMemo(() => {
    const count = 36;
    const list: Array<{ x: number; z: number; w: number; h: number; d: number; rotY: number }> = [];
    let seed = 2026;
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const angle = Math.PI * 0.92 + t * Math.PI * 1.16;
      const radius = 35 + nextRand() * 22;
      const x = 3.5 + Math.cos(angle) * radius;
      const z = -2 + Math.sin(angle) * radius;
      const w = 3.2 + nextRand() * 5.2;
      const d = 3.0 + nextRand() * 4.8;
      const h = 8.0 + nextRand() * 25.0;
      const rotY = (nextRand() - 0.5) * 0.35;
      list.push({ x, z, w, h, d, rotY });
    }

    const tallest = [...list].sort((a, b) => b.h - a.h).slice(0, 10);
    const beacons = tallest.map((b) => [b.x, b.h + 0.12, b.z] as [number, number, number]);

    return { buildings: list, beaconPositions: beacons };
  }, []);

  // 低矮几何灌木带布局（环路外侧，绝不遮挡主机与裙楼）
  const hedges = useMemo(
    () => [
      // 后侧绿化带
      { x: -4.2, z: -11.3, w: 3.4, h: 0.62, d: 1.15, dark: true },
      { x: 0.2, z: -11.3, w: 4.1, h: 0.54, d: 1.1, dark: false },
      { x: 5.0, z: -11.3, w: 3.8, h: 0.68, d: 1.2, dark: true },
      { x: 10.2, z: -11.3, w: 4.2, h: 0.58, d: 1.15, dark: false },
      { x: 14.8, z: -11.1, w: 3.0, h: 0.64, d: 1.1, dark: true },
      // 左侧绿化带
      { x: -12.1, z: -6.8, w: 1.15, h: 0.6, d: 3.6, dark: false },
      { x: -12.1, z: -2.0, w: 1.2, h: 0.52, d: 4.0, dark: true },
      { x: -12.1, z: 3.2, w: 1.15, h: 0.66, d: 3.8, dark: false },
      { x: -12.1, z: 7.8, w: 1.2, h: 0.56, d: 3.2, dark: true },
      // 右侧绿化带
      { x: 20.1, z: -6.5, w: 1.2, h: 0.62, d: 3.8, dark: true },
      { x: 20.1, z: -1.6, w: 1.15, h: 0.55, d: 3.6, dark: false },
      { x: 20.1, z: 3.4, w: 1.2, h: 0.68, d: 4.0, dark: true },
      { x: 20.1, z: 8.0, w: 1.15, h: 0.52, d: 3.2, dark: false },
      // 前侧远端低矮绿篱（避开中央入口人行横道）
      { x: -7.5, z: 11.3, w: 4.0, h: 0.48, d: 1.1, dark: true },
      { x: -2.5, z: 11.3, w: 3.4, h: 0.44, d: 1.05, dark: false },
      { x: 8.6, z: 11.3, w: 4.2, h: 0.46, d: 1.1, dark: false },
      { x: 14.2, z: 11.3, w: 3.8, h: 0.52, d: 1.15, dark: true },
      // 机房外侧广场拐角低矮点缀绿篱
      { x: -5.4, z: 4.45, w: 1.8, h: 0.46, d: 0.72, dark: false },
      { x: 13.1, z: 4.45, w: 2.0, h: 0.46, d: 0.72, dark: true },
    ],
    []
  );

  // 6 盏园区暖光路灯位置（分布于环路两侧，绝不挡住主机与冷却塔视线）
  const streetLights = useMemo(
    () => [
      { x: -6.6, z: 5.7, rotY: 0 },
      { x: 6.4, z: 5.7, rotY: 0 },
      { x: 14.4, z: 5.7, rotY: 0 },
      { x: -6.6, z: -5.8, rotY: Math.PI },
      { x: 6.4, z: -5.8, rotY: Math.PI },
      { x: 14.4, z: -5.8, rotY: Math.PI },
    ],
    []
  );

  // 填充各 InstancedMesh 矩阵
  useEffect(() => {
    const dummy = new THREE.Object3D();

    if (skylineRef.current) {
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        dummy.position.set(b.x, b.h / 2 - 0.1, b.z);
        dummy.rotation.set(0, b.rotY, 0);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();
        skylineRef.current.setMatrixAt(i, dummy.matrix);
      }
      skylineRef.current.instanceMatrix.needsUpdate = true;
    }

    if (beaconsRef.current) {
      for (let i = 0; i < beaconPositions.length; i++) {
        const [x, y, z] = beaconPositions[i];
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        beaconsRef.current.setMatrixAt(i, dummy.matrix);
      }
      beaconsRef.current.instanceMatrix.needsUpdate = true;
    }

    if (hedgesRef.current) {
      const cDark = new THREE.Color('#263D34');
      const cLight = new THREE.Color('#2E4A3E');
      for (let i = 0; i < hedges.length; i++) {
        const h = hedges[i];
        dummy.position.set(h.x, h.h / 2, h.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(h.w, h.h, h.d);
        dummy.updateMatrix();
        hedgesRef.current.setMatrixAt(i, dummy.matrix);
        hedgesRef.current.setColorAt(i, h.dark ? cDark : cLight);
      }
      hedgesRef.current.instanceMatrix.needsUpdate = true;
      if (hedgesRef.current.instanceColor) {
        hedgesRef.current.instanceColor.needsUpdate = true;
      }
    }

    if (polesRef.current && lampsRef.current) {
      for (let i = 0; i < streetLights.length; i++) {
        const sl = streetLights[i];
        dummy.position.set(sl.x, 2.05, sl.z);
        dummy.rotation.set(0, sl.rotY, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        polesRef.current.setMatrixAt(i, dummy.matrix);

        const armDir = sl.rotY === 0 ? 0.24 : -0.24;
        dummy.position.set(sl.x, 4.12, sl.z + armDir);
        dummy.rotation.set(0, sl.rotY, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        lampsRef.current.setMatrixAt(i, dummy.matrix);
      }
      polesRef.current.instanceMatrix.needsUpdate = true;
      lampsRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [buildings, beaconPositions, hedges, streetLights, lowPowerMode]);

  // 同步节能模式至 Shader 与窗格自发光强度
  useEffect(() => {
    skyMaterial.uniforms.uLowPower.value = lowPowerMode ? 1.0 : 0.0;
    skylineMat.emissiveIntensity = lowPowerMode ? 0.24 : 0.72;
  }, [lowPowerMode, skyMaterial, skylineMat]);

  // 实时室外湿球温度气候联动（零 GC 复用平滑插值）
  const climateRef = useRef(0.5);
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    skyMaterial.uniforms.uTime.value = state.clock.elapsedTime;

    const wetBulb = getLiveTelemetry().plant.outdoorWetBulbC;
    const targetT = THREE.MathUtils.clamp((wetBulb - 15) / 15, 0, 1);
    climateRef.current = THREE.MathUtils.lerp(climateRef.current, targetT, Math.min(1, dt * 3.5));
    const t = climateRef.current;

    const { cool, mid, hot } = CLIMATE_PALETTE;
    lerpTriColor(skyMaterial.uniforms.uZenithColor.value, cool.zenith, mid.zenith, hot.zenith, t);
    lerpTriColor(skyMaterial.uniforms.uMidColor.value, cool.mid, mid.mid, hot.mid, t);
    lerpTriColor(skyMaterial.uniforms.uHorizonColor.value, cool.horizon, mid.horizon, hot.horizon, t);
    lerpTriColor(skyMaterial.uniforms.uGlowColor.value, cool.glow, mid.glow, hot.glow, t);
    lerpTriColor(skyMaterial.uniforms.uCloudColor.value, cool.cloud, mid.cloud, hot.cloud, t);

    // 同步平滑更新远景雾颜色与距离
    if (scene.fog instanceof THREE.Fog) {
      lerpTriColor(scene.fog.color, cool.fog, mid.fog, hot.fog, t);
      const near =
        t <= 0.5
          ? THREE.MathUtils.lerp(cool.fogNear, mid.fogNear, t * 2)
          : THREE.MathUtils.lerp(mid.fogNear, hot.fogNear, (t - 0.5) * 2);
      const far =
        t <= 0.5
          ? THREE.MathUtils.lerp(cool.fogFar, mid.fogFar, t * 2)
          : THREE.MathUtils.lerp(mid.fogFar, hot.fogFar, (t - 0.5) * 2);
      scene.fog.near = near;
      scene.fog.far = far;
    }
  });

  // 卸载时 100% 严格释放全部纹理、Shader、几何体与材质
  useEffect(() => {
    return () => {
      skyGeom.dispose();
      skyMaterial.dispose();
      indoorFloorTex.dispose();
      outdoorPlazaTex.dispose();
      windowEmissiveTex.dispose();
      skylineGeom.dispose();
      skylineMat.dispose();
      beaconGeom.dispose();
      beaconMat.dispose();
      hedgeGeom.dispose();
      hedgeMat.dispose();
      poleGeom.dispose();
      poleMat.dispose();
      lampGeom.dispose();
      lampMat.dispose();
    };
  }, [
    skyGeom,
    skyMaterial,
    indoorFloorTex,
    outdoorPlazaTex,
    windowEmissiveTex,
    skylineGeom,
    skylineMat,
    beaconGeom,
    beaconMat,
    hedgeGeom,
    hedgeMat,
    poleGeom,
    poleMat,
    lampGeom,
    lampMat,
  ]);

  const { indoorRoom } = CHILLER_LAYOUT;

  return (
    <group name="scene-backdrop">
      {/* 1. 远景：程序化湿球气候联动暮光天空穹顶 */}
      <mesh position={[3, 4, 0]} geometry={skyGeom} material={skyMaterial} />

      {/* 2. 远景：36 栋带亮窗 emissiveMap 的 CBD 天际线（0 新增 DC） */}
      <instancedMesh
        ref={skylineRef}
        args={[skylineGeom, skylineMat, buildings.length]}
        frustumCulled={false}
      />

      {/* 最高 10 栋楼顶红色航空障碍微灯（节能模式下隐藏） */}
      {!lowPowerMode && (
        <instancedMesh
          ref={beaconsRef}
          args={[beaconGeom, beaconMat, beaconPositions.length]}
          frustumCulled={false}
        />
      )}

      {/* 3. 中景：室外智慧园区环路广场地面 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[3.5, -0.008, 0]} receiveShadow>
        <planeGeometry args={[96, 96]} />
        <meshStandardMaterial map={outdoorPlazaTex} roughness={0.88} metalness={0.06} />
      </mesh>

      {/* 中景低矮建筑风绿化灌木带 + 6 盏极简暖光园区路灯（节能模式下隐藏） */}
      {!lowPowerMode && (
        <>
          <instancedMesh
            ref={hedgesRef}
            args={[hedgeGeom, hedgeMat, hedges.length]}
            castShadow
            receiveShadow
            frustumCulled={false}
          />
          <instancedMesh
            ref={polesRef}
            args={[poleGeom, poleMat, streetLights.length]}
            castShadow
            frustumCulled={false}
          />
          <instancedMesh
            ref={lampsRef}
            args={[lampGeom, lampMat, streetLights.length]}
            frustumCulled={false}
          />
        </>
      )}

      {/* 4. 近景：左侧室内制冷机房浅灰环氧混凝土地坪 */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[indoorRoom.centerX, 0.001, indoorRoom.centerZ]}
        receiveShadow
      >
        <planeGeometry args={[indoorRoom.width, indoorRoom.depth]} />
        <meshStandardMaterial map={indoorFloorTex} roughness={0.8} metalness={0.08} />
      </mesh>
    </group>
  );
}
