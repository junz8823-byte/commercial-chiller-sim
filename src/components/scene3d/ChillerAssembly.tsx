import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { ComponentId, SimulationTelemetry } from '../../types/simulation';
import { CHILLER_LAYOUT, MEDIA_COLORS, createChillerCurves } from './layout';
import { createBrushedMetalTextures } from './textures';
import { getLiveTelemetry } from '../../store/useSimulationStore';

export interface ChillerAssemblyProps {
  telemetry: SimulationTelemetry;
  running: boolean;
  xrayMode: boolean;
  selectedComponent: ComponentId | null;
  onSelectComponent: (id: ComponentId | null) => void;
  onHoverComponent?: (id: ComponentId | null) => void;
}

const SELECTION_EMISSIVE = new THREE.Color('#38BDF8');
const HOVER_EMISSIVE = new THREE.Color('#2B8CBE');
const SURGE_EMISSIVE = new THREE.Color('#EF4444');
const BLACK_COLOR = new THREE.Color('#000000');

/**
 * 换热器内部铜管束（使用 InstancedMesh 控制 DrawCall）
 */
function CopperTubeBundle({
  length,
  radius,
  rows,
  yOffset = 0,
}: {
  length: number;
  radius: number;
  rows: number;
  yOffset?: number;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const offsets = useMemo(() => {
    const pts: Array<[number, number]> = [];
    const spacing = (radius * 1.45) / rows;
    for (let r = -rows; r <= rows; r++) {
      for (let c = -rows; c <= rows; c++) {
        const y = r * spacing * 0.86 + yOffset;
        const z = (c + (r % 2 === 0 ? 0 : 0.5)) * spacing;
        const dist = Math.hypot(y - yOffset * 0.35, z);
        if (dist < radius * 0.72) {
          pts.push([y, z]);
        }
      }
    }
    return pts;
  }, [radius, rows, yOffset]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    offsets.forEach(([y, z], i) => {
      dummy.position.set(0, y, z);
      dummy.rotation.set(0, 0, Math.PI / 2);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [offsets]);

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, offsets.length]}>
      <cylinderGeometry args={[0.024, 0.024, length, 8]} />
      <meshStandardMaterial color="#B8733D" metalness={0.86} roughness={0.26} />
    </instancedMesh>
  );
}

/**
 * 拉丝不锈钢端盖螺栓圆环
 */
function FlangeBolts({
  x,
  radius,
  count = 12,
}: {
  x: number;
  radius: number;
  count?: number;
}) {
  const bolts = useMemo(() => {
    return Array.from({ length: count }, (_, i) => {
      const a = (i / count) * Math.PI * 2;
      return [Math.cos(a) * radius, Math.sin(a) * radius] as [number, number];
    });
  }, [count, radius]);

  return (
    <group position={[x, 0, 0]}>
      {bolts.map(([y, z], idx) => (
        <mesh key={idx} position={[0, y, z]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.022, 0.022, 0.09, 6]} />
          <meshStandardMaterial color="#A8B5C2" metalness={0.86} roughness={0.28} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * 蒸发器内部沸腾气泡（X-Ray 透视模式且运行时可见，InstancedMesh）
 */
function BoilingBubbles({
  visible,
}: {
  visible: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = 42;

  const seeds = useMemo(() => {
    return Array.from({ length: count }, (_, i) => {
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const s2 = Math.sin(i * 78.233) * 24634.6345;
      const s3 = Math.sin(i * 39.425) * 19384.2341;
      return {
        x: (s1 - Math.floor(s1) - 0.5) * 3.7,
        z: (s2 - Math.floor(s2) - 0.5) * 0.72,
        phase: s3 - Math.floor(s3),
        speed: 0.35 + (i % 5) * 0.09,
        scale: 0.018 + (i % 4) * 0.008,
      };
    });
  }, []);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const clockRef = useRef(0);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh || !visible) return;
    const live = getLiveTelemetry();
    if (live.plant.chillerActualRunning) {
      const loadFactor = Math.min(1.2, Math.max(0.2, live.coolingCapacityKw / 1400));
      clockRef.current += delta * (0.6 + loadFactor * 0.9);
    }
    const t = clockRef.current;
    for (let i = 0; i < count; i++) {
      const s = seeds[i];
      const prog = (s.phase + t * s.speed) % 1;
      const y = -0.42 + prog * 0.68;
      const wobble = Math.sin(t * 4 + i) * 0.025;
      dummy.position.set(s.x + wobble, y, s.z);
      const scale = s.scale * (0.6 + prog * 0.6);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  if (!visible) return null;

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]}>
      <sphereGeometry args={[1, 8, 8]} />
      <meshStandardMaterial
        color="#85C7E8"
        roughness={0.2}
        metalness={0.1}
        transparent
        opacity={0.7}
      />
    </instancedMesh>
  );
}

/**
 * 水冷离心式冷水机组工业级 PBR 3D 总成
 */
export function ChillerAssembly({
  telemetry,
  running,
  xrayMode,
  selectedComponent,
  onSelectComponent,
  onHoverComponent,
}: ChillerAssemblyProps) {
  const [hovered, setHovered] = useState<ComponentId | null>(null);

  const impellerRef = useRef<THREE.Group>(null);
  const voluteMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const motorMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const condenserMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const alarmLedMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const liquidSurfaceRef = useRef<THREE.Mesh>(null);

  // 程序化工业拉丝金属粗糙度与微凹凸贴图（卸载时严格 dispose）
  const brushedTextures = useMemo(() => createBrushedMetalTextures(), []);
  useEffect(() => {
    return () => {
      brushedTextures.roughnessMap.dispose();
      brushedTextures.bumpMap.dispose();
    };
  }, [brushedTextures]);

  useEffect(() => {
    document.body.style.cursor = hovered ? 'pointer' : 'auto';
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hovered]);

  const pipeGeometries = useMemo(() => {
    const curves = createChillerCurves();
    return {
      suction: new THREE.TubeGeometry(curves.suctionCurve, 40, 0.145, 18, false),
      discharge: new THREE.TubeGeometry(curves.dischargeCurve, 36, 0.125, 18, false),
      liquid: new THREE.TubeGeometry(curves.liquidCurve, 28, 0.058, 14, false),
      twoPhase: new THREE.TubeGeometry(curves.twoPhaseCurve, 28, 0.068, 14, false),
    };
  }, []);

  useEffect(() => {
    return () => {
      pipeGeometries.suction.dispose();
      pipeGeometries.discharge.dispose();
      pipeGeometries.liquid.dispose();
      pipeGeometries.twoPhase.dispose();
    };
  }, [pipeGeometries]);

  const motorFinAngles = useMemo(
    () => Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2),
    []
  );

  const impellerBladeAngles = useMemo(
    () => Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2),
    []
  );

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const live = getLiveTelemetry();
    const isRunning = live.plant.chillerActualRunning;

    // 1. 离心叶轮按 60fps 实时压缩机转速旋转
    if (impellerRef.current && isRunning && live.compressorRpm > 0) {
      const angularSpeed = (live.compressorRpm / 3000) * 14.0;
      impellerRef.current.rotation.x += delta * angularSpeed;
    }

    const pulse = 0.5 + 0.5 * Math.sin(t * 7.8);
    const compFault =
      live.isSurgeWarning || live.plant.faultComponentId === 'compressor';
    const condFault =
      live.plant.faultComponentId === 'condenser' ||
      live.plant.interlock.isHighPressureAlarm;

    // 2. 压缩机蜗壳与电机：故障/喘振时醒目红光脉冲高亮
    const applyFaultOrSelect = (
      mat: THREE.MeshStandardMaterial | null,
      isFault: boolean,
      compId: ComponentId
    ) => {
      if (!mat) return;
      if (isFault) {
        mat.emissive.copy(SURGE_EMISSIVE);
        mat.emissiveIntensity = 0.28 + pulse * 0.68;
      } else if (selectedComponent === compId) {
        mat.emissive.copy(SELECTION_EMISSIVE);
        mat.emissiveIntensity = 0.3;
      } else if (hovered === compId) {
        mat.emissive.copy(HOVER_EMISSIVE);
        mat.emissiveIntensity = 0.16;
      } else {
        mat.emissive.copy(BLACK_COLOR);
        mat.emissiveIntensity = 0;
      }
    };

    applyFaultOrSelect(voluteMatRef.current, compFault, 'compressor');
    applyFaultOrSelect(motorMatRef.current, compFault, 'compressor');
    applyFaultOrSelect(condenserMatRef.current, condFault, 'condenser');

    // 3. 本地电控柜告警红灯脉冲
    if (alarmLedMatRef.current) {
      const hasAlarm =
        compFault ||
        condFault ||
        live.plant.activeFault !== 'none' ||
        live.plant.interlock.tripReason !== 'none';
      if (hasAlarm) {
        alarmLedMatRef.current.emissiveIntensity = Math.sin(t * 9) > 0 ? 1.5 : 0.25;
      } else {
        alarmLedMatRef.current.emissiveIntensity = 0.05;
      }
    }

    // 4. 蒸发器底部液态冷媒液面微颤
    if (liquidSurfaceRef.current && isRunning) {
      liquidSurfaceRef.current.position.y = -0.14 + Math.sin(t * 3.8) * 0.008;
    }
  });

  const bindInteraction = (id: ComponentId) => ({
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      onSelectComponent(selectedComponent === id ? null : id);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setHovered(id);
      onHoverComponent?.(id);
    },
    onPointerOut: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setHovered((prev) => (prev === id ? null : prev));
      onHoverComponent?.(null);
    },
  });

  const getHighlightProps = (id: ComponentId) => {
    if (selectedComponent === id) {
      return { emissive: '#38BDF8', emissiveIntensity: 0.28 };
    }
    if (hovered === id) {
      return { emissive: '#2B8CBE', emissiveIntensity: 0.14 };
    }
    return { emissive: '#000000', emissiveIntensity: 0 };
  };

  const { evaporator, condenser, compressor, eev, controlPanel } = CHILLER_LAYOUT;

  return (
    <group position={[CHILLER_LAYOUT.chillerOffsetX, 0, 0]}>
      {/* ===================== 0. 主机浅灰混凝土设备基座（Equipment Pad） ===================== */}
      <group name="chiller-concrete-pad">
        <mesh position={[0, 0.045, 0]} castShadow receiveShadow>
          <boxGeometry args={[5.56, 0.09, 3.96]} />
          <meshStandardMaterial color="#727B85" roughness={0.86} metalness={0.05} />
        </mesh>
        <mesh position={[0, 0.095, 0]} receiveShadow>
          <boxGeometry args={[5.42, 0.02, 3.82]} />
          <meshStandardMaterial color="#838C96" roughness={0.82} metalness={0.06} />
        </mesh>
      </group>

      {/* ===================== 1. 工业铸铁重型底座框架 ===================== */}
      <group name="skid-base">
        {[-1.72, 1.72].map((z, idx) => (
          <mesh key={`long-${idx}`} position={[0, 0.21, z]} castShadow receiveShadow>
            <boxGeometry args={[5.15, 0.18, 0.18]} />
            <meshStandardMaterial color="#2E3742" metalness={0.62} roughness={0.52} />
          </mesh>
        ))}
        {[-2.45, -1.25, 0, 1.25, 2.45].map((x, idx) => (
          <mesh key={`cross-${idx}`} position={[x, 0.19, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.16, 0.14, 3.3]} />
            <meshStandardMaterial color="#2E3742" metalness={0.62} roughness={0.52} />
          </mesh>
        ))}
        {/* 四角橡胶/钢制减振垫脚（严丝合缝坐落于混凝土基座上） */}
        {[
          [-2.46, -1.72],
          [2.46, -1.72],
          [-2.46, 1.72],
          [2.46, 1.72],
        ].map(([x, z], idx) => (
          <mesh key={`foot-${idx}`} position={[x, 0.115, z]} castShadow receiveShadow>
            <boxGeometry args={[0.26, 0.04, 0.26]} />
            <meshStandardMaterial color="#C89B2B" metalness={0.35} roughness={0.58} />
          </mesh>
        ))}

        {/* 蒸发器与冷凝器鞍座支架 */}
        {[-1.45, 1.45].map((x, ix) =>
          [evaporator.center[2], condenser.center[2]].map((z, iz) => (
            <mesh
              key={`saddle-${ix}-${iz}`}
              position={[x, 0.45, z]}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[0.22, 0.42, 1.05]} />
              <meshStandardMaterial color="#37414E" metalness={0.65} roughness={0.48} />
            </mesh>
          ))
        )}
      </group>

      {/* ===================== 2. 卧式满液式蒸发器 (Evaporator) ===================== */}
      <group
        name="evaporator"
        position={evaporator.center}
        {...bindInteraction('evaporator')}
      >
        {/* 深钢蓝灰工业烤漆保温壳体（配拉丝微纹理） */}
        <mesh rotation={[0, 0, Math.PI / 2]} castShadow={!xrayMode} receiveShadow>
          <cylinderGeometry
            args={[evaporator.radius, evaporator.radius, evaporator.length, 36]}
          />
          <meshStandardMaterial
            color="#33485E"
            metalness={0.48}
            roughness={0.38}
            roughnessMap={brushedTextures.roughnessMap}
            bumpMap={brushedTextures.bumpMap}
            bumpScale={0.008}
            transparent={xrayMode}
            opacity={xrayMode ? 0.22 : 1}
            depthWrite={!xrayMode}
            {...getHighlightProps('evaporator')}
          />
        </mesh>

        {/* 拉丝不锈钢箍带 */}
        {[-1.4, -0.45, 0.45, 1.4].map((x, idx) => (
          <mesh key={`band-e-${idx}`} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry
              args={[evaporator.radius + 0.015, evaporator.radius + 0.015, 0.05, 36]}
            />
            <meshStandardMaterial
              color="#9AA7B5"
              metalness={0.84}
              roughness={0.28}
              transparent={xrayMode}
              opacity={xrayMode ? 0.35 : 1}
            />
          </mesh>
        ))}

        {/* 两端拉丝不锈钢法兰盘与螺栓 */}
        {[-evaporator.length / 2, evaporator.length / 2].map((x, idx) => (
          <group key={`flange-e-${idx}`}>
            <mesh position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry
                args={[evaporator.radius + 0.08, evaporator.radius + 0.08, 0.07, 32]}
              />
              <meshStandardMaterial
                color="#9AA7B5"
                metalness={0.84}
                roughness={0.28}
                {...getHighlightProps('evaporator')}
              />
            </mesh>
            <FlangeBolts x={x} radius={evaporator.radius + 0.045} />
          </group>
        ))}

        {/* 左右水室端盖（深钢蓝灰烤漆） */}
        {[-1, 1].map((dir) => (
          <group
            key={`wb-e-${dir}`}
            position={[dir * (evaporator.length / 2 + evaporator.waterboxLength / 2), 0, 0]}
          >
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry
                args={[
                  evaporator.radius - 0.02,
                  evaporator.radius - 0.02,
                  evaporator.waterboxLength,
                  32,
                ]}
              />
              <meshStandardMaterial
                color="#2A3E52"
                metalness={0.52}
                roughness={0.38}
                {...getHighlightProps('evaporator')}
              />
            </mesh>
            <mesh
              position={[dir * (evaporator.waterboxLength / 2), 0, 0]}
              scale={[0.38, 1, 1]}
              castShadow
            >
              <sphereGeometry args={[evaporator.radius - 0.02, 24, 16]} />
              <meshStandardMaterial
                color="#9AA7B5"
                metalness={0.82}
                roughness={0.3}
                {...getHighlightProps('evaporator')}
              />
            </mesh>
          </group>
        ))}

        {/* 顶部吸气除雾罩 */}
        <mesh position={[-1.35, evaporator.radius - 0.04, 0]} castShadow>
          <cylinderGeometry args={[0.24, 0.28, 0.24, 24]} />
          <meshStandardMaterial
            color="#3B536B"
            metalness={0.5}
            roughness={0.36}
            {...getHighlightProps('evaporator')}
          />
        </mesh>

        {/* 内部铜管换热束 + 折流板 + 底部液态冷媒池 */}
        <CopperTubeBundle
          length={evaporator.length - 0.12}
          radius={0.52}
          rows={3}
          yOffset={-0.06}
        />
        {[-1.2, -0.4, 0.4, 1.2].map((x, idx) => (
          <mesh key={`baffle-e-${idx}`} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.53, 0.53, 0.018, 24]} />
            <meshStandardMaterial
              color="#9AA7B5"
              metalness={0.78}
              roughness={0.32}
              transparent
              opacity={xrayMode ? 0.45 : 0.0}
            />
          </mesh>
        ))}

        <mesh
          ref={liquidSurfaceRef}
          position={[0, -0.14, 0]}
          rotation={[0, 0, Math.PI / 2]}
        >
          <cylinderGeometry
            args={[
              evaporator.radius - 0.05,
              evaporator.radius - 0.05,
              evaporator.length - 0.1,
              24,
              1,
              false,
              Math.PI * 0.55,
              Math.PI * 0.9,
            ]}
          />
          <meshStandardMaterial
            color={MEDIA_COLORS.chw}
            transparent
            opacity={xrayMode ? 0.4 : 0.0}
            roughness={0.2}
            metalness={0.12}
            side={THREE.DoubleSide}
          />
        </mesh>

        <BoilingBubbles visible={xrayMode} />
      </group>

      {/* ===================== 3. 卧式壳管式冷凝器 (Condenser) ===================== */}
      <group
        name="condenser"
        position={condenser.center}
        {...bindInteraction('condenser')}
      >
        {/* 工业烤漆主壳体（配拉丝微纹理 + 冷凝器结垢红光脉冲联动） */}
        <mesh rotation={[0, 0, Math.PI / 2]} castShadow={!xrayMode} receiveShadow>
          <cylinderGeometry
            args={[condenser.radius, condenser.radius, condenser.length, 36]}
          />
          <meshStandardMaterial
            ref={condenserMatRef}
            color="#294563"
            metalness={0.48}
            roughness={0.38}
            roughnessMap={brushedTextures.roughnessMap}
            bumpMap={brushedTextures.bumpMap}
            bumpScale={0.008}
            transparent={xrayMode}
            opacity={xrayMode ? 0.22 : 1}
            depthWrite={!xrayMode}
          />
        </mesh>

        {/* 拉丝不锈钢加强箍 */}
        {[-1.4, -0.45, 0.45, 1.4].map((x, idx) => (
          <mesh key={`band-c-${idx}`} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry
              args={[condenser.radius + 0.015, condenser.radius + 0.015, 0.045, 36]}
            />
            <meshStandardMaterial
              color="#9AA7B5"
              metalness={0.84}
              roughness={0.28}
              transparent={xrayMode}
              opacity={xrayMode ? 0.35 : 1}
            />
          </mesh>
        ))}

        {/* 两端拉丝不锈钢法兰盘与螺栓 */}
        {[-condenser.length / 2, condenser.length / 2].map((x, idx) => (
          <group key={`flange-c-${idx}`}>
            <mesh position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry
                args={[condenser.radius + 0.08, condenser.radius + 0.08, 0.07, 32]}
              />
              <meshStandardMaterial
                color="#9AA7B5"
                metalness={0.84}
                roughness={0.28}
                {...getHighlightProps('condenser')}
              />
            </mesh>
            <FlangeBolts x={x} radius={condenser.radius + 0.045} />
          </group>
        ))}

        {/* 左右水室端盖 */}
        {[-1, 1].map((dir) => (
          <group
            key={`wb-c-${dir}`}
            position={[dir * (condenser.length / 2 + condenser.waterboxLength / 2), 0, 0]}
          >
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry
                args={[
                  condenser.radius - 0.02,
                  condenser.radius - 0.02,
                  condenser.waterboxLength,
                  32,
                ]}
              />
              <meshStandardMaterial
                color="#223A54"
                metalness={0.54}
                roughness={0.38}
                {...getHighlightProps('condenser')}
              />
            </mesh>
            <mesh
              position={[dir * (condenser.waterboxLength / 2), 0, 0]}
              scale={[0.38, 1, 1]}
              castShadow
            >
              <sphereGeometry args={[condenser.radius - 0.02, 24, 16]} />
              <meshStandardMaterial
                color="#9AA7B5"
                metalness={0.82}
                roughness={0.3}
                {...getHighlightProps('condenser')}
              />
            </mesh>
          </group>
        ))}

        {/* 顶部排气入口稳压罩 */}
        <mesh position={[-0.35, condenser.radius - 0.02, 0]} castShadow>
          <cylinderGeometry args={[0.2, 0.24, 0.2, 24]} />
          <meshStandardMaterial
            color="#355678"
            metalness={0.52}
            roughness={0.36}
            {...getHighlightProps('condenser')}
          />
        </mesh>

        {/* 内部铜管束 + 底部过冷液槽 */}
        <CopperTubeBundle
          length={condenser.length - 0.12}
          radius={0.48}
          rows={3}
          yOffset={0.04}
        />
        <mesh position={[0, -0.34, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry
            args={[
              condenser.radius - 0.08,
              condenser.radius - 0.08,
              condenser.length - 0.16,
              20,
              1,
              false,
              Math.PI * 0.72,
              Math.PI * 0.56,
            ]}
          />
          <meshStandardMaterial
            color={MEDIA_COLORS.liquidRefrig}
            transparent
            opacity={xrayMode ? 0.42 : 0}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* ===================== 4. 顶部离心式压缩机 (Compressor) ===================== */}
      <group name="compressor" {...bindInteraction('compressor')}>
        {/* 压缩机支撑龙门立柱 */}
        {[
          [-0.35, 1.82, 0.55],
          [-0.35, 1.82, -0.55],
          [1.05, 1.82, 0.55],
          [1.05, 1.82, -0.55],
        ].map(([x, y, z], idx) => (
          <mesh
            key={`strut-${idx}`}
            position={[x, y, z]}
            rotation={[z > 0 ? 0.34 : -0.34, 0, 0]}
            castShadow
          >
            <boxGeometry args={[0.14, 1.05, 0.14]} />
            <meshStandardMaterial color="#2E3742" metalness={0.62} roughness={0.52} />
          </mesh>
        ))}

        {/* 压缩机底座托板 */}
        <mesh position={[0.32, 2.04, 0.05]} castShadow>
          <boxGeometry args={[2.15, 0.1, 0.88]} />
          <meshStandardMaterial color="#2E3742" metalness={0.65} roughness={0.48} />
        </mesh>

        {/* 蜗壳主体 (Volute Casing，拉丝金属微纹理 + 喘振红光脉冲) */}
        <group position={compressor.voluteCenter}>
          <mesh rotation={[0, Math.PI / 2, 0]} castShadow={!xrayMode}>
            <torusGeometry args={[0.42, 0.17, 24, 36]} />
            <meshStandardMaterial
              ref={voluteMatRef}
              color="#33485E"
              metalness={0.56}
              roughness={0.34}
              roughnessMap={brushedTextures.roughnessMap}
              bumpMap={brushedTextures.bumpMap}
              bumpScale={0.008}
              transparent={xrayMode}
              opacity={xrayMode ? 0.28 : 1}
              depthWrite={!xrayMode}
            />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.42, 0.42, 0.26, 32]} />
            <meshStandardMaterial
              color="#2A3F54"
              metalness={0.55}
              roughness={0.34}
              transparent
              opacity={xrayMode ? 0.16 : 0.94}
              depthWrite={!xrayMode}
              {...getHighlightProps('compressor')}
            />
          </mesh>
          {/* 拉丝不锈钢前视窗环 */}
          <mesh position={[-0.14, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.32, 0.025, 12, 32]} />
            <meshStandardMaterial color="#9AA7B5" metalness={0.86} roughness={0.26} />
          </mesh>

          {/* 内部高速多叶片不锈钢离心叶轮 */}
          <group ref={impellerRef}>
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.075, 0.13, 0.28, 18]} />
              <meshStandardMaterial color="#C5CFD8" metalness={0.9} roughness={0.2} />
            </mesh>
            <mesh position={[0.06, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.34, 0.34, 0.028, 28]} />
              <meshStandardMaterial color="#9AA7B5" metalness={0.86} roughness={0.24} />
            </mesh>
            {impellerBladeAngles.map((angle, idx) => (
              <group key={`blade-${idx}`} rotation={[angle, 0, 0]}>
                <mesh position={[0, 0.2, 0.03]} rotation={[0.38, 0.28, 0]}>
                  <boxGeometry args={[0.13, 0.22, 0.018]} />
                  <meshStandardMaterial
                    color="#DCE3EA"
                    metalness={0.9}
                    roughness={0.18}
                  />
                </mesh>
              </group>
            ))}
          </group>
        </group>

        {/* 进口导叶段 (IGV Section) */}
        <group position={compressor.igvCenter}>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.23, 0.26, 0.36, 24]} />
            <meshStandardMaterial
              color="#9AA7B5"
              metalness={0.82}
              roughness={0.3}
              {...getHighlightProps('compressor')}
            />
          </mesh>
          <mesh position={[0, 0.32, 0]} castShadow>
            <boxGeometry args={[0.22, 0.18, 0.2]} />
            <meshStandardMaterial
              color="#2E3742"
              metalness={0.62}
              roughness={0.5}
              {...getHighlightProps('compressor')}
            />
          </mesh>
          <mesh position={[0, 0.22, 0]}>
            <cylinderGeometry args={[0.035, 0.035, 0.14, 12]} />
            <meshStandardMaterial color="#C89B2B" metalness={0.72} roughness={0.32} />
          </mesh>
        </group>

        {/* 铸铁驱动电机（带 16 片径向散热肋片 + 喘振故障红光脉冲） */}
        <group position={compressor.motorCenter}>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.38, 0.38, 1.38, 28]} />
            <meshStandardMaterial
              ref={motorMatRef}
              color="#2E3742"
              metalness={0.64}
              roughness={0.48}
              roughnessMap={brushedTextures.roughnessMap}
            />
          </mesh>
          {motorFinAngles.map((angle, idx) => (
            <mesh
              key={`fin-${idx}`}
              position={[0, Math.cos(angle) * 0.4, Math.sin(angle) * 0.4]}
              rotation={[angle, 0, 0]}
              castShadow
            >
              <boxGeometry args={[1.18, 0.06, 0.022]} />
              <meshStandardMaterial
                color="#3E4A59"
                metalness={0.66}
                roughness={0.44}
                {...getHighlightProps('compressor')}
              />
            </mesh>
          ))}
          <mesh position={[-0.86, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.24, 0.32, 0.36, 20]} />
            <meshStandardMaterial color="#9AA7B5" metalness={0.82} roughness={0.3} />
          </mesh>
          <mesh position={[0.76, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.35, 0.38, 0.22, 24]} />
            <meshStandardMaterial color="#252D36" metalness={0.64} roughness={0.5} />
          </mesh>
          <mesh position={[0.1, 0.46, 0]} castShadow>
            <boxGeometry args={[0.34, 0.18, 0.28]} />
            <meshStandardMaterial
              color="#37414E"
              metalness={0.62}
              roughness={0.48}
              {...getHighlightProps('compressor')}
            />
          </mesh>
        </group>

        {/* 低饱和工业烤漆吸气立管 */}
        <mesh geometry={pipeGeometries.suction} castShadow>
          <meshStandardMaterial
            color={MEDIA_COLORS.suctionVapor}
            metalness={0.54}
            roughness={0.38}
            transparent={xrayMode}
            opacity={xrayMode ? 0.36 : 1}
            {...getHighlightProps('compressor')}
          />
        </mesh>

        {/* 低饱和工业烤漆排气立管 */}
        <mesh geometry={pipeGeometries.discharge} castShadow>
          <meshStandardMaterial
            color={MEDIA_COLORS.dischargeGas}
            metalness={0.56}
            roughness={0.36}
            transparent={xrayMode}
            opacity={xrayMode ? 0.36 : 1}
            {...getHighlightProps('compressor')}
          />
        </mesh>
      </group>

      {/* ===================== 5. 电子膨胀阀与节流管路 (EEV) ===================== */}
      <group name="eev" {...bindInteraction('eev')}>
        <mesh geometry={pipeGeometries.liquid} castShadow>
          <meshStandardMaterial
            color={MEDIA_COLORS.liquidRefrig}
            metalness={0.62}
            roughness={0.34}
            transparent={xrayMode}
            opacity={xrayMode ? 0.42 : 1}
            {...getHighlightProps('eev')}
          />
        </mesh>
        <mesh geometry={pipeGeometries.twoPhase} castShadow>
          <meshStandardMaterial
            color={MEDIA_COLORS.twoPhaseRefrig}
            metalness={0.56}
            roughness={0.38}
            transparent={xrayMode}
            opacity={xrayMode ? 0.42 : 1}
            {...getHighlightProps('eev')}
          />
        </mesh>

        <group position={eev.center}>
          <mesh castShadow>
            <boxGeometry args={[0.24, 0.2, 0.28]} />
            <meshStandardMaterial
              color="#B8934A"
              metalness={0.82}
              roughness={0.28}
              {...getHighlightProps('eev')}
            />
          </mesh>
          <mesh position={[0, 0.24, 0]} castShadow>
            <cylinderGeometry args={[0.1, 0.1, 0.28, 20]} />
            <meshStandardMaterial
              color="#2E3742"
              metalness={0.66}
              roughness={0.44}
              {...getHighlightProps('eev')}
            />
          </mesh>
          <mesh position={[0, 0.39, 0]}>
            <cylinderGeometry args={[0.075, 0.075, 0.04, 16]} />
            <meshStandardMaterial color="#9AA7B5" metalness={0.82} roughness={0.3} />
          </mesh>
          <mesh position={[0.13, 0, -0.06]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.045, 0.045, 0.03, 16]} />
            <meshStandardMaterial
              color={MEDIA_COLORS.liquidRefrig}
              metalness={0.35}
              roughness={0.18}
            />
          </mesh>
        </group>
      </group>

      {/* ===================== 6. 冷冻水接管回路 (CHW Loop) ===================== */}
      <group name="chw_loop" {...bindInteraction('chw_loop')}>
        {[0.8, 1.3].map((y, idx) => (
          <group key={`chw-pipe-${idx}`} position={[2.92, y, evaporator.center[2]]}>
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.115, 0.115, 1.08, 20]} />
              <meshStandardMaterial
                color={MEDIA_COLORS.chw}
                metalness={0.54}
                roughness={0.38}
                transparent={xrayMode}
                opacity={xrayMode ? 0.45 : 1}
                {...getHighlightProps('chw_loop')}
              />
            </mesh>
            <mesh position={[0.52, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.175, 0.175, 0.05, 20]} />
              <meshStandardMaterial
                color="#9AA7B5"
                metalness={0.84}
                roughness={0.28}
                {...getHighlightProps('chw_loop')}
              />
            </mesh>
          </group>
        ))}
      </group>

      {/* ===================== 7. 冷却水接管回路 (CW Loop) ===================== */}
      <group name="cw_loop" {...bindInteraction('cw_loop')}>
        {[0.8, 1.3].map((y, idx) => (
          <group key={`cw-pipe-${idx}`} position={[2.92, y, condenser.center[2]]}>
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.115, 0.115, 1.08, 20]} />
              <meshStandardMaterial
                color={idx === 0 ? MEDIA_COLORS.cwIn : MEDIA_COLORS.cwOut}
                metalness={0.54}
                roughness={0.38}
                transparent={xrayMode}
                opacity={xrayMode ? 0.45 : 1}
                {...getHighlightProps('cw_loop')}
              />
            </mesh>
            <mesh position={[0.52, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.175, 0.175, 0.05, 20]} />
              <meshStandardMaterial
                color="#9AA7B5"
                metalness={0.84}
                roughness={0.28}
                {...getHighlightProps('cw_loop')}
              />
            </mesh>
          </group>
        ))}
      </group>

      {/* ===================== 8. 本地工业电控柜 (Local Control Panel) ===================== */}
      <group position={controlPanel.center} rotation={[0, 0.28, 0]}>
        <mesh position={[0, -0.68, 0]} castShadow>
          <boxGeometry args={[0.14, 1.04, 0.14]} />
          <meshStandardMaterial color="#2E3742" metalness={0.66} roughness={0.46} />
        </mesh>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.72, 0.92, 0.28]} />
          <meshStandardMaterial color="#3A4552" metalness={0.48} roughness={0.44} />
        </mesh>
        <mesh position={[0, 0, 0.142]}>
          <boxGeometry args={[0.64, 0.84, 0.015]} />
          <meshStandardMaterial color="#18202A" metalness={0.4} roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.14, 0.152]}>
          <planeGeometry args={[0.52, 0.34]} />
          <meshStandardMaterial
            color="#10293D"
            emissive={running ? '#1E5B85' : '#161D26'}
            emissiveIntensity={running ? 0.45 : 0.08}
            roughness={0.22}
          />
        </mesh>
        {/* 运行绿灯 */}
        <mesh position={[-0.18, -0.14, 0.158]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.032, 0.032, 0.025, 16]} />
          <meshStandardMaterial
            color="#10B981"
            emissive="#10B981"
            emissiveIntensity={running && !telemetry.isSurgeWarning ? 1.2 : 0.08}
          />
        </mesh>
        {/* 告警红灯 */}
        <mesh position={[-0.04, -0.14, 0.158]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.032, 0.032, 0.025, 16]} />
          <meshStandardMaterial
            ref={alarmLedMatRef}
            color="#EF4444"
            emissive="#EF4444"
            emissiveIntensity={telemetry.isSurgeWarning ? 1.3 : 0.05}
          />
        </mesh>
        {/* 急停按钮 */}
        <group position={[0.16, -0.14, 0.155]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.055, 0.055, 0.015, 16]} />
            <meshStandardMaterial color="#D4A528" roughness={0.45} />
          </mesh>
          <mesh position={[0, 0, 0.025]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.036, 0.03, 0.035, 16]} />
            <meshStandardMaterial color="#C83232" roughness={0.38} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
