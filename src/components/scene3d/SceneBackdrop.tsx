import { useEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CHILLER_LAYOUT } from './layout';
import { createIndustrialFloorTexture } from './textures';

/**
 * 方案 A：蓝调黄昏建筑实景背景
 * - 蓝调渐变天空穹顶（离屏 Canvas 纹理，卸载严格 dispose）
 * - 远景低调商业楼宇天际线剪影（单 InstancedMesh，36 栋建筑）
 * - 内外分区地面：左侧室内机房浅灰环氧混凝土地坪 + 外部深石板蓝灰园区广场铺装
 */
export function SceneBackdrop() {
  const { gl } = useThree();
  const skylineRef = useRef<THREE.InstancedMesh>(null);

  // 1. 蓝调黄昏渐变天空穹顶纹理（卸载严格 dispose）
  const skyTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0.0, '#09111B'); // 天顶深午夜蓝
      grad.addColorStop(0.32, '#132338'); // 中天蓝调
      grad.addColorStop(0.52, '#243D58'); // 地平线柔和蓝调暮光
      grad.addColorStop(0.62, '#162536'); // 地平线以下收暗
      grad.addColorStop(1.0, '#0C141E');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 32, 512);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  // 2. 室内机房浅灰环氧混凝土地坪纹理（卸载严格 dispose）
  const indoorFloorTex = useMemo(() => {
    const tex = createIndustrialFloorTexture(gl.capabilities.getMaxAnisotropy());
    tex.repeat.set(5, 3.6);
    return tex;
  }, [gl]);

  // 3. 室外园区铺装广场纹理（卸载严格 dispose）
  const outdoorPlazaTex = useMemo(() => {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#1C2836';
      ctx.fillRect(0, 0, size, size);

      // 细微石板噪点
      const img = ctx.getImageData(0, 0, size, size);
      const d = img.data;
      let seed = 7919;
      for (let i = 0; i < d.length; i += 4) {
        seed = (seed * 16807) % 2147483647;
        const delta = ((seed & 0xff) / 255 - 0.5) * 8;
        d[i] = Math.min(255, Math.max(0, d[i] + delta));
        d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + delta));
        d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + delta));
      }
      ctx.putImageData(img, 0, 0);

      // 大尺度园区广场铺装分缝
      ctx.strokeStyle = 'rgba(12, 18, 26, 0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, size - 2, size - 2);
      ctx.beginPath();
      ctx.moveTo(size / 2, 0);
      ctx.lineTo(size / 2, size);
      ctx.moveTo(0, size / 2);
      ctx.lineTo(size, size / 2);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(24, 24);
    tex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
    return tex;
  }, [gl]);

  // 4. 远景商业楼宇天际线（单 InstancedMesh，36 栋错落剪影）
  const skylineGeom = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const skylineMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#162333',
        roughness: 0.85,
        metalness: 0.15,
      }),
    []
  );

  const buildings = useMemo(() => {
    const count = 36;
    const list: Array<{ x: number; z: number; w: number; h: number; d: number; rotY: number }> = [];
    let seed = 2026;
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      // 分布在后方与左右两侧弧形天际线（避开正面相机视线）
      const t = i / (count - 1);
      const angle = Math.PI * 0.92 + t * Math.PI * 1.16; // 约 165° ~ 375°（覆盖左后、正后、右后）
      const radius = 34 + nextRand() * 22;
      const x = 3.5 + Math.cos(angle) * radius;
      const z = -2 + Math.sin(angle) * radius;
      const w = 3.2 + nextRand() * 5.2;
      const d = 3.0 + nextRand() * 4.8;
      const h = 7.5 + nextRand() * 24.0;
      const rotY = (nextRand() - 0.5) * 0.35;
      list.push({ x, z, w, h, d, rotY });
    }
    return list;
  }, []);

  useEffect(() => {
    const mesh = skylineRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      dummy.position.set(b.x, b.h / 2 - 0.1, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [buildings]);

  // 卸载时严格释放全部纹理、几何体与材质
  useEffect(() => {
    return () => {
      skyTexture.dispose();
      indoorFloorTex.dispose();
      outdoorPlazaTex.dispose();
      skylineGeom.dispose();
      skylineMat.dispose();
    };
  }, [skyTexture, indoorFloorTex, outdoorPlazaTex, skylineGeom, skylineMat]);

  const { indoorRoom } = CHILLER_LAYOUT;

  return (
    <group name="scene-backdrop">
      {/* 蓝调黄昏渐变天空穹顶 */}
      <mesh position={[3, 4, 0]}>
        <sphereGeometry args={[86, 32, 24]} />
        <meshBasicMaterial map={skyTexture} side={THREE.BackSide} depthWrite={false} fog={false} />
      </mesh>

      {/* 远景商业天际线剪影（单 InstancedMesh） */}
      <instancedMesh
        ref={skylineRef}
        args={[skylineGeom, skylineMat, buildings.length]}
        frustumCulled={false}
      />

      {/* 室外园区深石板蓝灰广场地面 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[3.5, -0.008, 0]} receiveShadow>
        <planeGeometry args={[120, 120]} />
        <meshStandardMaterial map={outdoorPlazaTex} roughness={0.88} metalness={0.06} />
      </mesh>

      {/* 左侧室内制冷机房浅灰环氧混凝土地坪（精确铺设在机房围墙范围内） */}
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
