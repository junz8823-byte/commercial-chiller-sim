import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { SimulationTelemetry } from '../../types/simulation';
import { MEDIA_COLORS, createChillerCurves } from './layout';
import { getLiveTelemetry } from '../../store/useSimulationStore';

export interface FlowParticlesProps {
  telemetry: SimulationTelemetry;
  running: boolean;
  xrayMode: boolean;
}

type StreamKind = 'chw' | 'cw' | 'discharge' | 'liquid' | 'twoPhase' | 'suction';

interface ParticleSpec {
  stream: StreamKind;
  phase: number;
  radialOffset: THREE.Vector3;
  size: number;
}

const STREAM_COUNTS: Record<StreamKind, number> = {
  chw: 42,
  cw: 48,
  discharge: 18,
  liquid: 14,
  twoPhase: 16,
  suction: 20,
};

const TOTAL_PARTICLES =
  STREAM_COUNTS.chw +
  STREAM_COUNTS.cw +
  STREAM_COUNTS.discharge +
  STREAM_COUNTS.liquid +
  STREAM_COUNTS.twoPhase +
  STREAM_COUNTS.suction;

/**
 * 基于单 DrawCall InstancedMesh 的 60fps 全机房闭环切向流动箭头粒子
 * - 锥体沿管路切线方向对齐，优雅指示介质流向与流速
 * - 冷冻水 / 冷却水 / 冷媒回路独立绑定流量，断流或停机时立即静止
 */
export function FlowParticles({ xrayMode }: FlowParticlesProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const curves = useMemo(() => createChillerCurves(), []);

  // 沿 +Z 方向对齐的精致流向锥体几何体（卸载时严格 dispose）
  const arrowGeometry = useMemo(() => {
    const geom = new THREE.ConeGeometry(0.95, 2.8, 7);
    geom.rotateX(Math.PI / 2);
    return geom;
  }, []);

  useEffect(() => {
    return () => {
      arrowGeometry.dispose();
    };
  }, [arrowGeometry]);

  const particles = useMemo<ParticleSpec[]>(() => {
    const list: ParticleSpec[] = [];
    const addStream = (stream: StreamKind, count: number, spread: number, size: number) => {
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 6;
        const r = spread * ((i % 3) * 0.35 + 0.15);
        list.push({
          stream,
          phase: i / count,
          radialOffset: new THREE.Vector3(0, Math.cos(angle) * r, Math.sin(angle) * r),
          size,
        });
      }
    };

    addStream('chw', STREAM_COUNTS.chw, 0.025, 0.044);
    addStream('cw', STREAM_COUNTS.cw, 0.025, 0.044);
    addStream('discharge', STREAM_COUNTS.discharge, 0.024, 0.05);
    addStream('liquid', STREAM_COUNTS.liquid, 0.014, 0.036);
    addStream('twoPhase', STREAM_COUNTS.twoPhase, 0.018, 0.04);
    addStream('suction', STREAM_COUNTS.suction, 0.026, 0.05);
    return list;
  }, []);

  // 复用临时向量与低饱和工业色对象，零每帧 GC
  const scratch = useMemo(
    () => ({
      dummy: new THREE.Object3D(),
      pos: new THREE.Vector3(),
      nextPos: new THREE.Vector3(),
      color: new THREE.Color(),
      cChw: new THREE.Color('#7AC0E8'),
      cCwIn: new THREE.Color('#64BDB0'),
      cCwOut: new THREE.Color('#DDA074'),
      cDischarge: new THREE.Color('#E38B5C'),
      cLiquid: new THREE.Color('#D9A959'),
      cTwoPhase: new THREE.Color('#80B1CC'),
      cSuction: new THREE.Color(MEDIA_COLORS.suctionVapor).offsetHSL(0, 0, 0.14),
      cIdle: new THREE.Color('#64748B'),
    }),
    []
  );

  const progressRef = useRef<Record<StreamKind, number>>({
    chw: 0,
    cw: 0,
    discharge: 0,
    liquid: 0,
    twoPhase: 0,
    suction: 0,
  });

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const dt = Math.min(delta, 0.05);
    const live = getLiveTelemetry();

    const hasChwFlow = live.chwFlowLs >= 1.0;
    const hasCwFlow = live.cwFlowLs >= 1.0;
    const hasRefrigFlow = live.plant.chillerActualRunning && live.refrigerantMassFlowKgs > 0.05;

    if (hasChwFlow) {
      const chwSpeed = Math.min(0.45, Math.max(0.05, (live.chwFlowLs / 168) * 0.22));
      progressRef.current.chw = (progressRef.current.chw + dt * chwSpeed) % 1;
    }

    if (hasCwFlow) {
      const cwSpeed = Math.min(0.45, Math.max(0.05, (live.cwFlowLs / 205) * 0.2));
      progressRef.current.cw = (progressRef.current.cw + dt * cwSpeed) % 1;
    }

    if (hasRefrigFlow) {
      const refSpeed = Math.min(
        0.75,
        Math.max(0.09, (live.refrigerantMassFlowKgs / 18) * 0.34)
      );
      progressRef.current.discharge = (progressRef.current.discharge + dt * refSpeed * 1.25) % 1;
      progressRef.current.liquid = (progressRef.current.liquid + dt * refSpeed * 0.85) % 1;
      progressRef.current.twoPhase = (progressRef.current.twoPhase + dt * refSpeed * 1.1) % 1;
      progressRef.current.suction = (progressRef.current.suction + dt * refSpeed * 1.05) % 1;
    }

    const { dummy, pos, nextPos, color } = scratch;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const t = (p.phase + progressRef.current[p.stream]) % 1;
      const tNext = Math.min(0.999, t + 0.012);

      let curve: THREE.CatmullRomCurve3;
      let isInsideShell = false;
      let streamActive = hasRefrigFlow;

      switch (p.stream) {
        case 'chw':
          curve = curves.chwCurve;
          isInsideShell = t > 0.28 && t < 0.72;
          streamActive = hasChwFlow;
          color.copy(hasChwFlow ? scratch.cChw : scratch.cIdle);
          break;
        case 'cw': {
          curve = curves.cwCurve;
          isInsideShell = t > 0.37 && t < 0.64;
          streamActive = hasCwFlow;
          if (!hasCwFlow) {
            color.copy(scratch.cIdle);
          } else {
            // 屋顶下回水立管青绿 -> 冷凝器吸热渐变 -> 垂直上供水立管暖灰橙
            const heatRatio = THREE.MathUtils.clamp((t - 0.42) / 0.24, 0, 1);
            color.copy(scratch.cCwIn).lerp(scratch.cCwOut, heatRatio);
          }
          break;
        }
        case 'discharge':
          curve = curves.worldDischargeCurve;
          color.copy(hasRefrigFlow ? scratch.cDischarge : scratch.cIdle);
          break;
        case 'liquid':
          curve = curves.worldLiquidCurve;
          color.copy(hasRefrigFlow ? scratch.cLiquid : scratch.cIdle);
          break;
        case 'twoPhase':
          curve = curves.worldTwoPhaseCurve;
          color.copy(hasRefrigFlow ? scratch.cTwoPhase : scratch.cIdle);
          break;
        case 'suction':
          curve = curves.worldSuctionCurve;
          if (hasRefrigFlow) {
            color.copy(scratch.cTwoPhase).lerp(scratch.cSuction, t);
          } else {
            color.copy(scratch.cIdle);
          }
          break;
      }

      curve.getPointAt(t, pos);
      curve.getPointAt(tNext, nextPos);
      pos.add(p.radialOffset);
      nextPos.add(p.radialOffset);

      const visibleScale =
        isInsideShell && !xrayMode
          ? 0.0001
          : streamActive
            ? p.size
            : p.size * 0.6;

      dummy.position.copy(pos);
      dummy.lookAt(nextPos);
      dummy.scale.setScalar(visibleScale);
      dummy.updateMatrix();

      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[arrowGeometry, undefined, TOTAL_PARTICLES]}
      frustumCulled={false}
    >
      <meshBasicMaterial color="#ffffff" transparent opacity={0.82} />
    </instancedMesh>
  );
}
