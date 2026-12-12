import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  ComponentId,
  PumpState,
  SimulationTelemetry,
  ValveState,
} from '../../types/simulation';
import { CHILLER_LAYOUT, MEDIA_COLORS, createChillerCurves } from './layout';
import { createBrushedMetalTextures, createIndoorWallTexture } from './textures';
import { getLiveTelemetry } from '../../store/useSimulationStore';

export interface PlantEquipmentProps {
  telemetry: SimulationTelemetry;
  xrayMode: boolean;
  selectedComponent: ComponentId | null;
  onSelectComponent: (id: ComponentId | null) => void;
  onHoverComponent?: (id: ComponentId | null) => void;
}

const FAULT_EMISSIVE = new THREE.Color('#EF4444');
const SELECT_EMISSIVE = new THREE.Color('#38BDF8');
const HOVER_EMISSIVE = new THREE.Color('#2B8CBE');
const BLACK_COLOR = new THREE.Color('#000000');

/**
 * 方案 A 左右分开错层建筑结构：
 * - 左侧主区：三面半剖切敞顶室内制冷机房（后墙/左墙/右穿管隔墙 + 防撞墙裙 + 新风百叶 + 电缆桥架 + 首层安全黄线）
 * - 右侧独立区：实心现代商业裙楼（深石板灰铝板幕墙分缝 + 屋面防水层 + 女儿墙与双层金属护栏 + 室外爬梯 + 外墙立管支架）
 */
function SplitPlantArchitecture() {
  const { indoorRoom, podium, risers, chillerOffsetX } = CHILLER_LAYOUT;
  const { centerX: rX, centerZ: rZ, width: rW, depth: rD, wallHeight: wH, rightWallX } = indoorRoom;
  const { centerX: pX, centerZ: pZ, width: pW, depth: pD, roofY, leftWallX } = podium;

  const rHalfW = rW / 2;
  const rHalfD = rD / 2;
  const pHalfW = pW / 2;
  const pHalfD = pD / 2;
  const wallThick = 0.22;
  const wainscotH = 1.05;
  const upperWallH = wH - wainscotH;

  // 墙板竖向分缝坐标
  const rearSeamsX = [-3.0, -1.5, 0.0, 1.5, 3.0, 4.5];
  const sideSeamsZ = [-2.4, -1.2, 0.0, 1.2, 2.4];

  // 裙楼外立面爬梯横档
  const podiumLadderRungs = Array.from({ length: 9 }, (_, i) => 0.35 + i * 0.32);

  // 室内机房墙面微纹理 + 工业三防 LED 灯条（单 InstancedMesh，卸载严格 dispose）
  const wallTexture = useMemo(() => createIndoorWallTexture(), []);
  const ledStripGeom = useMemo(() => new THREE.BoxGeometry(1.55, 0.065, 0.075), []);
  const ledStripMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#FFF6E5',
        emissive: '#FFE9C4',
        emissiveIntensity: 1.35,
        roughness: 0.3,
      }),
    []
  );
  const ledStripsRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const mesh = ledStripsRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    // 4 根后墙上方三防 LED 灯条 + 2 根左侧墙上方三防 LED 灯条
    const strips: Array<{ pos: [number, number, number]; rotY: number }> = [
      { pos: [-2.4, 3.18, rZ - rHalfD + 0.16], rotY: 0 },
      { pos: [-0.2, 3.18, rZ - rHalfD + 0.16], rotY: 0 },
      { pos: [2.0, 3.18, rZ - rHalfD + 0.16], rotY: 0 },
      { pos: [4.2, 3.18, rZ - rHalfD + 0.16], rotY: 0 },
      { pos: [rX - rHalfW + 0.16, 3.18, -1.55], rotY: Math.PI / 2 },
      { pos: [rX - rHalfW + 0.16, 3.18, 1.45], rotY: Math.PI / 2 },
    ];
    for (let i = 0; i < strips.length; i++) {
      dummy.position.set(...strips[i].pos);
      dummy.rotation.set(0, strips[i].rotY, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [rX, rZ, rHalfW, rHalfD]);

  useEffect(() => {
    return () => {
      wallTexture.dispose();
      ledStripGeom.dispose();
      ledStripMat.dispose();
    };
  }, [wallTexture, ledStripGeom, ledStripMat]);

  return (
    <group name="split-plant-architecture">
      {/* ===================== 1. 左侧室内机房黄色安全检修通道标线 ===================== */}
      <group position={[0, 0.008, 0]}>
        {/* 主机安全框外圈黄线（随 chillerOffsetX 居中） */}
        <mesh position={[chillerOffsetX, 0, 2.24]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[5.96, 0.075]} />
          <meshStandardMaterial color="#D9A31E" roughness={0.65} metalness={0.05} />
        </mesh>
        <mesh position={[chillerOffsetX, 0, -2.24]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[5.96, 0.075]} />
          <meshStandardMaterial color="#D9A31E" roughness={0.65} metalness={0.05} />
        </mesh>
        <mesh position={[chillerOffsetX - 2.98, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.075, 4.55]} />
          <meshStandardMaterial color="#D9A31E" roughness={0.65} metalness={0.05} />
        </mesh>
        <mesh position={[chillerOffsetX + 2.98, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.075, 4.55]} />
          <meshStandardMaterial color="#D9A31E" roughness={0.65} metalness={0.05} />
        </mesh>

        {/* 宽敞检修通道右边界线与斑马提示短条 */}
        <mesh position={[3.15, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.075, 5.7]} />
          <meshStandardMaterial color="#D9A31E" roughness={0.65} metalness={0.05} />
        </mesh>
        {[-2.2, -1.4, -0.6, 0.2, 1.0, 1.8, 2.6].map((z, idx) => (
          <mesh key={`aisle-${idx}`} position={[2.58, 0, z]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.48, 0.065]} />
            <meshStandardMaterial color="#D9A31E" roughness={0.65} metalness={0.05} />
          </mesh>
        ))}

        {/* 水泵机组区外圈安全黄线 */}
        <mesh position={[4.38, 0, 2.88]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[2.52, 0.075]} />
          <meshStandardMaterial color="#D9A31E" roughness={0.65} metalness={0.05} />
        </mesh>
        <mesh position={[4.38, 0, -2.88]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[2.52, 0.075]} />
          <meshStandardMaterial color="#D9A31E" roughness={0.65} metalness={0.05} />
        </mesh>
        <mesh position={[5.62, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.075, 5.82]} />
          <meshStandardMaterial color="#D9A31E" roughness={0.65} metalness={0.05} />
        </mesh>
      </group>

      {/* ===================== 2. 左侧三面半剖切敞顶室内机房围墙（正面与顶面完全敞开） ===================== */}
      <group name="indoor-cutaway-walls">
        {/* 后墙 (z = -3.65) */}
        <group position={[rX, 0, rZ - rHalfD]}>
          <mesh position={[0, wainscotH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[rW + wallThick, wainscotH, wallThick]} />
            <meshStandardMaterial color="#323C47" roughness={0.76} metalness={0.14} />
          </mesh>
          <mesh position={[0, wainscotH + upperWallH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[rW + wallThick, upperWallH, wallThick]} />
            <meshStandardMaterial map={wallTexture} roughness={0.76} metalness={0.08} />
          </mesh>
          {/* 顶部金属压顶收边 */}
          <mesh position={[0, wH + 0.035, 0]}>
            <boxGeometry args={[rW + wallThick + 0.06, 0.07, wallThick + 0.08]} />
            <meshStandardMaterial color="#9AA7B5" metalness={0.78} roughness={0.3} />
          </mesh>
          {/* 吸音墙板竖向分缝线 */}
          {rearSeamsX.map((x, idx) => (
            <mesh key={`rs-${idx}`} position={[x - rX, wainscotH + upperWallH / 2, wallThick / 2 + 0.006]}>
              <boxGeometry args={[0.02, upperWallH - 0.06, 0.012]} />
              <meshStandardMaterial color="#4B5663" roughness={0.7} />
            </mesh>
          ))}
          {/* 工业新风百叶窗（嵌入后墙左侧） */}
          <group position={[-2.6, 2.15, wallThick / 2 + 0.02]}>
            <mesh>
              <boxGeometry args={[2.1, 0.95, 0.05]} />
              <meshStandardMaterial color="#3A4552" metalness={0.62} roughness={0.44} />
            </mesh>
            {[-0.32, -0.16, 0, 0.16, 0.32].map((ly, li) => (
              <mesh key={`fa-${li}`} position={[0, ly, 0.025]} rotation={[0.4, 0, 0]}>
                <boxGeometry args={[1.94, 0.08, 0.02]} />
                <meshStandardMaterial color="#586675" metalness={0.65} roughness={0.4} />
              </mesh>
            ))}
          </group>
          {/* 后墙水平金属电缆桥架 */}
          <mesh position={[0.4, 2.82, wallThick / 2 + 0.14]} castShadow>
            <boxGeometry args={[8.8, 0.09, 0.24]} />
            <meshStandardMaterial color="#8E9BA8" metalness={0.76} roughness={0.34} />
          </mesh>
          {/* 后墙简约安全警示标牌（配电/高压冷媒提示） */}
          <group position={[1.45, 1.72, wallThick / 2 + 0.014]}>
            <mesh>
              <boxGeometry args={[0.62, 0.42, 0.016]} />
              <meshStandardMaterial color="#232C36" roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.13, 0.01]}>
              <boxGeometry args={[0.56, 0.1, 0.008]} />
              <meshStandardMaterial color="#D9A31E" roughness={0.5} />
            </mesh>
          </group>
          <group position={[3.35, 1.72, wallThick / 2 + 0.014]}>
            <mesh>
              <boxGeometry args={[0.62, 0.42, 0.016]} />
              <meshStandardMaterial color="#232C36" roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.13, 0.01]}>
              <boxGeometry args={[0.56, 0.1, 0.008]} />
              <meshStandardMaterial color="#4A8CB8" roughness={0.5} />
            </mesh>
          </group>
        </group>

        {/* 左侧墙 (x = -4.45) */}
        <group position={[rX - rHalfW, 0, rZ]}>
          <mesh position={[0, wainscotH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[wallThick, wainscotH, rD]} />
            <meshStandardMaterial color="#323C47" roughness={0.76} metalness={0.14} />
          </mesh>
          <mesh position={[0, wainscotH + upperWallH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[wallThick, upperWallH, rD]} />
            <meshStandardMaterial map={wallTexture} roughness={0.76} metalness={0.08} />
          </mesh>
          <mesh position={[0, wH + 0.035, 0]}>
            <boxGeometry args={[wallThick + 0.08, 0.07, rD + 0.08]} />
            <meshStandardMaterial color="#9AA7B5" metalness={0.78} roughness={0.3} />
          </mesh>
          {sideSeamsZ.map((z, idx) => (
            <mesh key={`ls-${idx}`} position={[wallThick / 2 + 0.006, wainscotH + upperWallH / 2, z]}>
              <boxGeometry args={[0.012, upperWallH - 0.06, 0.02]} />
              <meshStandardMaterial color="#4B5663" roughness={0.7} />
            </mesh>
          ))}
        </group>

        {/* 右侧穿管隔墙 (x = +5.85) */}
        <group position={[rightWallX, 0, rZ]}>
          <mesh position={[0, wainscotH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[wallThick, wainscotH, rD]} />
            <meshStandardMaterial color="#323C47" roughness={0.76} metalness={0.14} />
          </mesh>
          <mesh position={[0, wainscotH + upperWallH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[wallThick, upperWallH, rD]} />
            <meshStandardMaterial map={wallTexture} roughness={0.76} metalness={0.08} />
          </mesh>
          <mesh position={[0, wH + 0.035, 0]}>
            <boxGeometry args={[wallThick + 0.08, 0.07, rD + 0.08]} />
            <meshStandardMaterial color="#9AA7B5" metalness={0.78} roughness={0.3} />
          </mesh>
          {sideSeamsZ.map((z, idx) => (
            <mesh key={`rrs-${idx}`} position={[-wallThick / 2 - 0.006, wainscotH + upperWallH / 2, z]}>
              <boxGeometry args={[0.012, upperWallH - 0.06, 0.02]} />
              <meshStandardMaterial color="#4B5663" roughness={0.7} />
            </mesh>
          ))}
        </group>

        {/* 室内后墙与左墙上方 6 组工业三防 LED 灯带（单 InstancedMesh，零实时光源开销） */}
        <instancedMesh
          ref={ledStripsRef}
          args={[ledStripGeom, ledStripMat, 6]}
          frustumCulled={false}
        />

        {/* 右侧隔墙 2 个不锈钢止水穿墙套管（冷却供水 y=1.30 / 冷却回水 y=0.58） */}
        {[
          [rightWallX, 1.3, risers.supplyHot[2]],
          [rightWallX, 0.58, risers.returnCold[2]],
        ].map(([x, y, z], idx) => (
          <group key={`wall-sleeve-${idx}`} position={[x, y, z]}>
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.165, 0.165, wallThick + 0.14, 18]} />
              <meshStandardMaterial color="#9AA7B5" metalness={0.84} roughness={0.28} />
            </mesh>
          </group>
        ))}
      </group>

      {/* ===================== 3. 右侧独立实心现代商业裙楼（落地不悬空，屋面 Y = 2.85） ===================== */}
      <group name="commercial-podium" position={[pX, 0, pZ]}>
        {/* 实心裙楼主体（深石板灰铝板幕墙基体） */}
        <mesh position={[0, roofY / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[pW, roofY, pD]} />
          <meshStandardMaterial color="#2B3644" metalness={0.42} roughness={0.48} />
        </mesh>

        {/* 前立面与左立面铝板幕墙分缝线条 */}
        {[-1.5, 0, 1.5].map((x, idx) => (
          <mesh key={`pf-v-${idx}`} position={[x, roofY / 2, pHalfD + 0.012]}>
            <boxGeometry args={[0.035, roofY - 0.04, 0.02]} />
            <meshStandardMaterial color="#1A222C" roughness={0.6} />
          </mesh>
        ))}
        {[0.95, 1.9].map((y, idx) => (
          <group key={`pf-h-${idx}`}>
            <mesh position={[0, y, pHalfD + 0.012]}>
              <boxGeometry args={[pW, 0.035, 0.02]} />
              <meshStandardMaterial color="#1A222C" roughness={0.6} />
            </mesh>
            <mesh position={[-pHalfW - 0.012, y, 0]}>
              <boxGeometry args={[0.02, 0.035, pD]} />
              <meshStandardMaterial color="#1A222C" roughness={0.6} />
            </mesh>
          </group>
        ))}

        {/* 前立面嵌入式工业排风百叶格栅 */}
        <group position={[-0.75, 1.45, pHalfD + 0.02]}>
          <mesh>
            <boxGeometry args={[1.35, 0.82, 0.04]} />
            <meshStandardMaterial color="#1E2732" metalness={0.55} roughness={0.48} />
          </mesh>
          {[-0.26, -0.13, 0, 0.13, 0.26].map((ly, li) => (
            <mesh key={`plv-${li}`} position={[0, ly, 0.022]} rotation={[0.42, 0, 0]}>
              <boxGeometry args={[1.22, 0.07, 0.018]} />
              <meshStandardMaterial color="#4D5B6B" metalness={0.62} roughness={0.42} />
            </mesh>
          ))}
        </group>

        {/* 屋面浅灰防水层 */}
        <mesh position={[0, roofY + 0.01, 0]} receiveShadow>
          <boxGeometry args={[pW - 0.24, 0.02, pD - 0.24]} />
          <meshStandardMaterial color="#86919C" roughness={0.8} metalness={0.08} />
        </mesh>

        {/* 屋面四周 0.38m 高浅灰混凝土女儿墙（Parapet） */}
        <group position={[0, roofY + 0.19, 0]}>
          <mesh position={[0, 0, pHalfD - 0.09]} castShadow receiveShadow>
            <boxGeometry args={[pW, 0.38, 0.18]} />
            <meshStandardMaterial color="#96A0AB" roughness={0.78} metalness={0.08} />
          </mesh>
          <mesh position={[0, 0, -pHalfD + 0.09]} castShadow receiveShadow>
            <boxGeometry args={[pW, 0.38, 0.18]} />
            <meshStandardMaterial color="#96A0AB" roughness={0.78} metalness={0.08} />
          </mesh>
          <mesh position={[-pHalfW + 0.09, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.18, 0.38, pD - 0.36]} />
            <meshStandardMaterial color="#96A0AB" roughness={0.78} metalness={0.08} />
          </mesh>
          <mesh position={[pHalfW - 0.09, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.18, 0.38, pD - 0.36]} />
            <meshStandardMaterial color="#96A0AB" roughness={0.78} metalness={0.08} />
          </mesh>
        </group>

        {/* 女儿墙顶部双层金属安全护栏 */}
        <group position={[0, roofY + 0.38, 0]}>
          {[
            [-pHalfW + 0.09, -pHalfD + 0.09],
            [0, -pHalfD + 0.09],
            [pHalfW - 0.09, -pHalfD + 0.09],
            [-pHalfW + 0.09, pHalfD - 0.09],
            [0, pHalfD - 0.09],
            [pHalfW - 0.09, pHalfD - 0.09],
            [-pHalfW + 0.09, 0],
            [pHalfW - 0.09, 0],
          ].map(([x, z], idx) => (
            <mesh key={`pp-${idx}`} position={[x, 0.35, z]}>
              <cylinderGeometry args={[0.02, 0.02, 0.7, 8]} />
              <meshStandardMaterial color="#A6B2BE" metalness={0.8} roughness={0.32} />
            </mesh>
          ))}
          {[0.34, 0.68].map((h, hi) => (
            <group key={`pb-${hi}`} position={[0, h, 0]}>
              <mesh position={[0, 0, pHalfD - 0.09]}>
                <boxGeometry args={[pW - 0.16, 0.028, 0.028]} />
                <meshStandardMaterial color="#B0BCC8" metalness={0.82} roughness={0.3} />
              </mesh>
              <mesh position={[0, 0, -pHalfD + 0.09]}>
                <boxGeometry args={[pW - 0.16, 0.028, 0.028]} />
                <meshStandardMaterial color="#B0BCC8" metalness={0.82} roughness={0.3} />
              </mesh>
              <mesh position={[-pHalfW + 0.09, 0, 0]}>
                <boxGeometry args={[0.028, 0.028, pD - 0.16]} />
                <meshStandardMaterial color="#B0BCC8" metalness={0.82} roughness={0.3} />
              </mesh>
              <mesh position={[pHalfW - 0.09, 0, 0]}>
                <boxGeometry args={[0.028, 0.028, pD - 0.16]} />
                <meshStandardMaterial color="#B0BCC8" metalness={0.82} roughness={0.3} />
              </mesh>
            </group>
          ))}
        </group>

        {/* 裙楼前墙室外钢制检修爬梯（地面直达屋顶女儿墙） */}
        <group position={[1.45, 0, pHalfD + 0.09]}>
          {[-0.2, 0.2].map((x, idx) => (
            <mesh key={`plad-s-${idx}`} position={[x, (roofY + 0.45) / 2, 0]} castShadow>
              <cylinderGeometry args={[0.02, 0.02, roofY + 0.45, 8]} />
              <meshStandardMaterial color="#9AA7B5" metalness={0.82} roughness={0.32} />
            </mesh>
          ))}
          {podiumLadderRungs.map((y, idx) => (
            <mesh key={`plad-r-${idx}`} position={[0, y, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.014, 0.014, 0.4, 8]} />
              <meshStandardMaterial color="#B0BCC8" metalness={0.82} roughness={0.3} />
            </mesh>
          ))}
        </group>
      </group>

      {/* ===================== 4. 裙楼左侧外墙室外立管钢支架（管卡固定） ===================== */}
      {[1.6, 2.75, 4.15].map((y, idx) => (
        <mesh key={`riser-br-${idx}`} position={[leftWallX - 0.16, y, -1.3]} castShadow>
          <boxGeometry args={[0.36, 0.07, 1.35]} />
          <meshStandardMaterial color="#586675" metalness={0.75} roughness={0.38} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * 工业圆形压力表（表颈 + 不锈钢表壳 + 白表盘 + 指针）
 */
function PressureGauge({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.06, 0]}>
        <cylinderGeometry args={[0.014, 0.014, 0.12, 8]} />
        <meshStandardMaterial color="#9AA7B5" metalness={0.85} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.16, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.068, 0.068, 0.032, 18]} />
        <meshStandardMaterial color="#9AA7B5" metalness={0.86} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.16, 0.017]}>
        <circleGeometry args={[0.056, 18]} />
        <meshStandardMaterial color="#E6EDF3" roughness={0.5} metalness={0.05} />
      </mesh>
      <mesh position={[0.012, 0.172, 0.019]} rotation={[0, 0, -0.65]}>
        <boxGeometry args={[0.008, 0.044, 0.004]} />
        <meshStandardMaterial color="#1E293B" roughness={0.4} />
      </mesh>
    </group>
  );
}

/**
 * 电动隔离蝶阀（CHW-V1 / CW-V1）
 */
function MotorizedButterflyValve({
  position,
  valve,
  valveKey,
  accentColor,
  highlightProps,
  onClick,
  onPointerOver,
  onPointerOut,
}: {
  position: [number, number, number];
  valve: ValveState;
  valveKey: 'chw' | 'cw';
  accentColor: string;
  highlightProps: { emissive: string; emissiveIntensity: number };
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onPointerOver: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut: (e: ThreeEvent<PointerEvent>) => void;
}) {
  const indicatorRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (!indicatorRef.current) return;
    const live = getLiveTelemetry();
    const liveValve = valveKey === 'chw' ? live.plant.chwValve : live.plant.cwValve;
    const targetAngle = (Math.max(0, Math.min(100, liveValve.positionPct)) / 100) * (Math.PI / 2);
    indicatorRef.current.rotation.y = THREE.MathUtils.lerp(
      indicatorRef.current.rotation.y,
      targetAngle,
      Math.min(1, delta * 12)
    );
  });

  const statusColor = valve.isOpen
    ? '#10B981'
    : valve.isClosed
      ? '#EF4444'
      : '#F59E0B';

  return (
    <group
      position={position}
      onClick={onClick}
      onPointerOver={onPointerOver}
      onPointerOut={onPointerOut}
    >
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.17, 0.17, 0.14, 18]} />
        <meshStandardMaterial
          color="#9AA7B5"
          metalness={0.82}
          roughness={0.3}
          {...highlightProps}
        />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.195, 0.195, 0.04, 18]} />
        <meshStandardMaterial color={accentColor} metalness={0.55} roughness={0.38} />
      </mesh>

      <mesh position={[0, 0.2, 0]} castShadow>
        <cylinderGeometry args={[0.04, 0.05, 0.18, 12]} />
        <meshStandardMaterial color="#9AA7B5" metalness={0.84} roughness={0.28} />
      </mesh>

      <mesh position={[0, 0.36, 0]} castShadow>
        <boxGeometry args={[0.24, 0.2, 0.22]} />
        <meshStandardMaterial
          color="#2E3742"
          metalness={0.62}
          roughness={0.5}
          {...highlightProps}
        />
      </mesh>

      <group ref={indicatorRef} position={[0, 0.48, 0]}>
        <mesh>
          <cylinderGeometry args={[0.065, 0.065, 0.03, 14]} />
          <meshStandardMaterial color="#9AA7B5" metalness={0.82} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.025, 0]}>
          <boxGeometry args={[0.04, 0.025, 0.22]} />
          <meshStandardMaterial color={statusColor} metalness={0.35} roughness={0.4} />
        </mesh>
      </group>

      <mesh position={[0, 0.36, 0.115]}>
        <sphereGeometry args={[0.026, 10, 10]} />
        <meshStandardMaterial
          color={statusColor}
          emissive={statusColor}
          emissiveIntensity={1.1}
        />
      </mesh>
    </group>
  );
}

/**
 * 卧式变频离心水泵组（CHWP / CWP）
 */
function CentrifugalPumpUnit({
  position,
  pump,
  pumpKey,
  voluteColor,
  roughnessMap,
  highlightProps,
  onClick,
  onPointerOver,
  onPointerOut,
}: {
  position: [number, number, number];
  pump: PumpState;
  pumpKey: 'chw' | 'cw';
  voluteColor: string;
  roughnessMap: THREE.Texture;
  highlightProps: { emissive: string; emissiveIntensity: number };
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onPointerOver: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut: (e: ThreeEvent<PointerEvent>) => void;
}) {
  const shaftRef = useRef<THREE.Group>(null);
  const finAngles = useMemo(
    () => Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2),
    []
  );
  const flangeBolts = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return [Math.cos(a) * 0.135, Math.sin(a) * 0.135] as [number, number];
      }),
    []
  );

  useFrame((_, delta) => {
    const live = getLiveTelemetry();
    const livePump = pumpKey === 'chw' ? live.plant.chwPump : live.plant.cwPump;
    if (shaftRef.current && livePump.running && livePump.freqHz > 0.5) {
      const speed = (livePump.freqHz / 50) * 16.0;
      shaftRef.current.rotation.x += delta * speed;
    }
  });

  const ledColor = pump.running ? '#10B981' : '#64748B';

  return (
    <group
      position={position}
      onClick={onClick}
      onPointerOver={onPointerOver}
      onPointerOut={onPointerOut}
    >
      {/* 浅灰倒角混凝土减振基座 */}
      <mesh position={[0, 0.065, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.52, 0.13, 0.92]} />
        <meshStandardMaterial color="#757E88" metalness={0.05} roughness={0.86} />
      </mesh>
      <mesh position={[0, 0.138, 0]} receiveShadow>
        <boxGeometry args={[1.42, 0.02, 0.82]} />
        <meshStandardMaterial color="#868F99" metalness={0.06} roughness={0.82} />
      </mesh>

      {/* 四角橡胶减振垫 */}
      {[
        [-0.5, -0.22],
        [0.5, -0.22],
        [-0.5, 0.22],
        [0.5, 0.22],
      ].map(([x, z], idx) => (
        <mesh key={`iso-${idx}`} position={[x, 0.16, z]}>
          <boxGeometry args={[0.14, 0.03, 0.12]} />
          <meshStandardMaterial color="#1F262E" roughness={0.9} metalness={0.05} />
        </mesh>
      ))}

      {/* 深灰铸铁公共底座 */}
      <mesh position={[0, 0.21, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.18, 0.085, 0.58]} />
        <meshStandardMaterial color="#2E3742" metalness={0.62} roughness={0.52} />
      </mesh>

      {/* 泵体蜗壳 */}
      <group position={[-0.32, 0.55, 0]}>
        <mesh rotation={[0, Math.PI / 2, 0]} castShadow>
          <torusGeometry args={[0.2, 0.095, 14, 24]} />
          <meshStandardMaterial
            color={voluteColor}
            metalness={0.54}
            roughness={0.36}
            roughnessMap={roughnessMap}
            {...highlightProps}
          />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.22, 0.22, 0.16, 20]} />
          <meshStandardMaterial
            color={voluteColor}
            metalness={0.54}
            roughness={0.36}
            roughnessMap={roughnessMap}
            {...highlightProps}
          />
        </mesh>

        {/* 进口带螺栓大法兰 */}
        <group position={[-0.14, 0, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.165, 0.165, 0.04, 20]} />
            <meshStandardMaterial color="#9AA7B5" metalness={0.84} roughness={0.28} />
          </mesh>
          {flangeBolts.map(([y, z], idx) => (
            <mesh key={`sb-${idx}`} position={[0, y, z]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.012, 0.012, 0.065, 6]} />
              <meshStandardMaterial color="#C0CBD6" metalness={0.86} roughness={0.26} />
            </mesh>
          ))}
        </group>

        {/* 出口垂直法兰 + 圆形压力表 */}
        <mesh position={[0, 0.23, 0]} castShadow>
          <cylinderGeometry args={[0.095, 0.095, 0.2, 16]} />
          <meshStandardMaterial color={voluteColor} metalness={0.54} roughness={0.36} />
        </mesh>
        <group position={[0, 0.31, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.16, 0.16, 0.038, 20]} />
            <meshStandardMaterial color="#9AA7B5" metalness={0.84} roughness={0.28} />
          </mesh>
          {flangeBolts.map(([x, z], idx) => (
            <mesh key={`db-${idx}`} position={[x, 0, z]}>
              <cylinderGeometry args={[0.012, 0.012, 0.06, 6]} />
              <meshStandardMaterial color="#C0CBD6" metalness={0.86} roughness={0.26} />
            </mesh>
          ))}
        </group>
        <PressureGauge position={[0.09, 0.32, 0.06]} />
      </group>

      {/* 可视化旋转联轴器 */}
      <group ref={shaftRef} position={[-0.08, 0.55, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.055, 0.055, 0.24, 12]} />
          <meshStandardMaterial color="#B8C4D0" metalness={0.88} roughness={0.22} />
        </mesh>
        <mesh>
          <boxGeometry args={[0.09, 0.15, 0.025]} />
          <meshStandardMaterial color="#C89B2B" metalness={0.62} roughness={0.36} />
        </mesh>
        <mesh>
          <boxGeometry args={[0.09, 0.025, 0.15]} />
          <meshStandardMaterial color="#C89B2B" metalness={0.62} roughness={0.36} />
        </mesh>
      </group>

      <mesh position={[-0.08, 0.55, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.11, 0.11, 0.22, 16, 1, true]} />
        <meshStandardMaterial
          color="#C89B2B"
          transparent
          opacity={0.3}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* 铸铁变频驱动电机 */}
      <group position={[0.28, 0.55, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.2, 0.2, 0.58, 20]} />
          <meshStandardMaterial
            color="#2E3742"
            metalness={0.62}
            roughness={0.5}
            roughnessMap={roughnessMap}
            {...highlightProps}
          />
        </mesh>
        {finAngles.map((angle, idx) => (
          <mesh
            key={`pfin-${idx}`}
            position={[0, Math.cos(angle) * 0.212, Math.sin(angle) * 0.212]}
            rotation={[angle, 0, 0]}
          >
            <boxGeometry args={[0.48, 0.034, 0.015]} />
            <meshStandardMaterial color="#3E4A59" metalness={0.66} roughness={0.44} />
          </mesh>
        ))}
        <mesh position={[0, 0.24, 0]} castShadow>
          <boxGeometry args={[0.18, 0.1, 0.16]} />
          <meshStandardMaterial color="#252D36" metalness={0.62} roughness={0.48} />
        </mesh>
        <mesh position={[0, 0.305, 0]}>
          <sphereGeometry args={[0.028, 10, 10]} />
          <meshStandardMaterial
            color={ledColor}
            emissive={ledColor}
            emissiveIntensity={pump.running ? 1.15 : 0.08}
          />
        </mesh>
      </group>
    </group>
  );
}

/**
 * 屋顶冷却塔顶部上升散热水雾粒子（单 InstancedMesh，风机停转时平滑消失）
 */
function TowerMistParticles() {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = 34;

  const seeds = useMemo(() => {
    return Array.from({ length: count }, (_, i) => {
      const a = (i / count) * Math.PI * 2 * 3.1;
      const r = 0.18 + ((i * 37) % 100) / 145;
      return {
        angle: a,
        radius: r,
        phase: i / count,
        speed: 0.32 + (i % 5) * 0.06,
      };
    });
  }, []);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const clockRef = useRef(0);
  const visibilityRef = useRef(0);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(delta, 0.05);
    const { coolingTower } = getLiveTelemetry().plant;
    const fanRunning = coolingTower.running;
    const fanFreqHz = coolingTower.fanFreqHz;
    const heatRejectionKw = coolingTower.heatRejectionKw;

    const active = fanRunning && fanFreqHz > 1;
    const targetVis = active ? Math.min(1, 0.4 + (fanFreqHz / 50) * 0.6) : 0;
    visibilityRef.current = THREE.MathUtils.lerp(visibilityRef.current, targetVis, dt * 4);

    if (active) {
      const speedMul = 0.45 + (fanFreqHz / 50) * 1.1;
      clockRef.current += dt * speedMul;
    }

    const vis = visibilityRef.current;
    const heatScale = 0.8 + Math.min(0.45, heatRejectionKw / 3600);
    const t = clockRef.current;

    for (let i = 0; i < count; i++) {
      const s = seeds[i];
      if (vis < 0.02) {
        dummy.position.set(0, 3.92, 0);
        dummy.scale.setScalar(0.0001);
      } else {
        const prog = (s.phase + t * s.speed) % 1;
        const y = 3.92 + prog * 2.05;
        const spread = s.radius * (0.85 + prog * 1.15);
        const swirl = s.angle + prog * 1.6;
        const envelope = Math.sin(prog * Math.PI);
        const scale = (0.13 + prog * 0.22) * envelope * vis * heatScale;

        dummy.position.set(Math.cos(swirl) * spread, y, Math.sin(swirl) * spread);
        dummy.scale.setScalar(Math.max(0.0001, scale));
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
      <sphereGeometry args={[1, 8, 8]} />
      <meshBasicMaterial color="#DCE6F0" transparent opacity={0.26} depthWrite={false} />
    </instancedMesh>
  );
}

/**
 * 屋顶冷却塔内部淋水雨滴粒子（单 InstancedMesh，冷却水断流时立即静止隐藏）
 */
function TowerRainParticles() {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = 36;

  const seeds = useMemo(() => {
    return Array.from({ length: count }, (_, i) => {
      const gx = ((i % 6) - 2.5) * 0.34;
      const gz = (Math.floor(i / 6) - 2.5) * 0.34;
      return {
        x: gx,
        z: gz,
        phase: ((i * 19) % 36) / 36,
        speed: 0.75 + (i % 4) * 0.15,
      };
    });
  }, []);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const clockRef = useRef(0);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(delta, 0.05);
    const cwFlowLs = getLiveTelemetry().cwFlowLs;
    const hasFlow = cwFlowLs > 1;
    if (hasFlow) {
      clockRef.current += dt * (0.6 + (cwFlowLs / 205) * 0.9);
    }

    const t = clockRef.current;
    for (let i = 0; i < count; i++) {
      const s = seeds[i];
      if (!hasFlow) {
        dummy.scale.setScalar(0.0001);
      } else {
        const prog = (s.phase + t * s.speed) % 1;
        const y = 2.68 - prog * 1.96;
        dummy.position.set(s.x, y, s.z);
        dummy.scale.set(0.016, 0.072, 0.016);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
      <sphereGeometry args={[1, 6, 6]} />
      <meshBasicMaterial color="#67B8B0" transparent opacity={0.68} />
    </instancedMesh>
  );
}

/**
 * 双层商业制冷机房外围 3D 设备与建筑结构总成
 */
export function PlantEquipment({
  telemetry,
  xrayMode,
  selectedComponent,
  onSelectComponent,
  onHoverComponent,
}: PlantEquipmentProps) {
  const [hovered, setHovered] = useState<ComponentId | null>(null);
  const fanRef = useRef<THREE.Group>(null);
  const towerShellMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const towerShroudMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const brushedTextures = useMemo(() => createBrushedMetalTextures(), []);
  useEffect(() => {
    return () => {
      brushedTextures.roughnessMap.dispose();
      brushedTextures.bumpMap.dispose();
    };
  }, [brushedTextures]);

  useEffect(() => {
    if (hovered) {
      document.body.style.cursor = 'pointer';
    }
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hovered]);

  const pipeGeometries = useMemo(() => {
    const curves = createChillerCurves();
    return {
      chwReturn: new THREE.TubeGeometry(curves.chwReturnPipe, 38, 0.095, 14, false),
      chwSupply: new THREE.TubeGeometry(curves.chwSupplyPipe, 32, 0.095, 14, false),
      cwSupply: new THREE.TubeGeometry(curves.cwSupplyPipe, 56, 0.098, 14, false),
      cwReturn: new THREE.TubeGeometry(curves.cwReturnPipe, 56, 0.098, 14, false),
    };
  }, []);

  useEffect(() => {
    return () => {
      pipeGeometries.chwReturn.dispose();
      pipeGeometries.chwSupply.dispose();
      pipeGeometries.cwSupply.dispose();
      pipeGeometries.cwReturn.dispose();
    };
  }, [pipeGeometries]);

  const fanBladeAngles = useMemo(
    () => Array.from({ length: 6 }, (_, i) => (i / 6) * Math.PI * 2),
    []
  );

  const ladderRungs = useMemo(
    () => Array.from({ length: 10 }, (_, i) => 0.45 + i * 0.29),
    []
  );

  // 屋顶冷却塔 6 叶轴流风机 60fps 旋转 + 冷却塔风机故障红光脉冲高亮
  useFrame((state, delta) => {
    const live = getLiveTelemetry();
    const tower = live.plant.coolingTower;
    if (fanRef.current && tower.running && tower.fanFreqHz > 0.5) {
      const speed = (tower.fanFreqHz / 50) * 12.5;
      fanRef.current.rotation.y += delta * speed;
    }

    const towerFault = live.plant.faultComponentId === 'cooling_tower';
    const pulse = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 7.8);

    const updateTowerMat = (mat: THREE.MeshStandardMaterial | null) => {
      if (!mat) return;
      if (towerFault) {
        mat.emissive.copy(FAULT_EMISSIVE);
        mat.emissiveIntensity = 0.3 + pulse * 0.65;
      } else if (selectedComponent === 'cooling_tower') {
        mat.emissive.copy(SELECT_EMISSIVE);
        mat.emissiveIntensity = 0.26;
      } else if (hovered === 'cooling_tower') {
        mat.emissive.copy(HOVER_EMISSIVE);
        mat.emissiveIntensity = 0.14;
      } else {
        mat.emissive.copy(BLACK_COLOR);
        mat.emissiveIntensity = 0;
      }
    };

    updateTowerMat(towerShellMatRef.current);
    updateTowerMat(towerShroudMatRef.current);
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
      return { emissive: '#38BDF8', emissiveIntensity: 0.26 };
    }
    if (hovered === id) {
      return { emissive: '#2B8CBE', emissiveIntensity: 0.14 };
    }
    return { emissive: '#000000', emissiveIntensity: 0 };
  };

  const { plant } = telemetry;
  const { valves, pumps, chwHeader, coolingTower } = CHILLER_LAYOUT;
  const chwActive = telemetry.chwFlowLs > 1;
  const cwActive = telemetry.cwFlowLs > 1;

  return (
    <group name="plant-equipment">
      {/* ===================== 0. 方案 A 左右分开错层建筑结构 ===================== */}
      <SplitPlantArchitecture />

      {/* ===================== 1. 电动隔离蝶阀（CHW-V1 / CW-V1） ===================== */}
      <MotorizedButterflyValve
        position={valves.chw}
        valve={plant.chwValve}
        valveKey="chw"
        accentColor={MEDIA_COLORS.chw}
        highlightProps={getHighlightProps('valves')}
        {...bindInteraction('valves')}
      />
      <MotorizedButterflyValve
        position={valves.cw}
        valve={plant.cwValve}
        valveKey="cw"
        accentColor={MEDIA_COLORS.cwIn}
        highlightProps={getHighlightProps('valves')}
        {...bindInteraction('valves')}
      />

      {/* ===================== 2. 冷冻/冷却变频水泵组（CHWP / CWP） ===================== */}
      <CentrifugalPumpUnit
        position={pumps.chw}
        pump={plant.chwPump}
        pumpKey="chw"
        voluteColor={MEDIA_COLORS.chw}
        roughnessMap={brushedTextures.roughnessMap}
        highlightProps={getHighlightProps('chw_pump')}
        {...bindInteraction('chw_pump')}
      />
      <CentrifugalPumpUnit
        position={pumps.cw}
        pump={plant.cwPump}
        pumpKey="cw"
        voluteColor={MEDIA_COLORS.cwIn}
        roughnessMap={brushedTextures.roughnessMap}
        highlightProps={getHighlightProps('cw_pump')}
        {...bindInteraction('cw_pump')}
      />

      {/* ===================== 3. 首层冷冻水闭环管路与分集水器 ===================== */}
      <group name="chw-plant-piping" {...bindInteraction('chw_loop')}>
        <mesh geometry={pipeGeometries.chwReturn} castShadow>
          <meshStandardMaterial
            color={chwActive ? '#3D78A1' : '#53606E'}
            metalness={0.58}
            roughness={0.38}
            roughnessMap={brushedTextures.roughnessMap}
            transparent={xrayMode}
            opacity={xrayMode ? 0.45 : 1}
            {...getHighlightProps('chw_loop')}
          />
        </mesh>
        <mesh geometry={pipeGeometries.chwSupply} castShadow>
          <meshStandardMaterial
            color={chwActive ? MEDIA_COLORS.chw : '#53606E'}
            metalness={0.58}
            roughness={0.36}
            roughnessMap={brushedTextures.roughnessMap}
            transparent={xrayMode}
            opacity={xrayMode ? 0.45 : 1}
            {...getHighlightProps('chw_loop')}
          />
        </mesh>
        <group position={chwHeader.center}>
          <mesh position={[0, 0.94, 0]} castShadow>
            <cylinderGeometry args={[0.16, 0.16, 1.88, 18]} />
            <meshStandardMaterial
              color="#33485E"
              metalness={0.56}
              roughness={0.38}
              roughnessMap={brushedTextures.roughnessMap}
              {...getHighlightProps('chw_loop')}
            />
          </mesh>
          <mesh position={[0, 0.06, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.62, 0.12, 0.62]} />
            <meshStandardMaterial color="#757E88" metalness={0.05} roughness={0.86} />
          </mesh>
        </group>
      </group>

      {/* ===================== 4. 双层垂直冷却水立管（穿板供回水管路） ===================== */}
      <group name="cw-plant-piping" {...bindInteraction('cw_loop')}>
        <mesh geometry={pipeGeometries.cwSupply} castShadow>
          <meshStandardMaterial
            color={cwActive ? MEDIA_COLORS.cwIn : '#53606E'}
            metalness={0.58}
            roughness={0.38}
            roughnessMap={brushedTextures.roughnessMap}
            transparent={xrayMode}
            opacity={xrayMode ? 0.45 : 1}
            {...getHighlightProps('cw_loop')}
          />
        </mesh>
        <mesh geometry={pipeGeometries.cwReturn} castShadow>
          <meshStandardMaterial
            color={cwActive ? MEDIA_COLORS.cwOut : '#53606E'}
            metalness={0.58}
            roughness={0.36}
            roughnessMap={brushedTextures.roughnessMap}
            transparent={xrayMode}
            opacity={xrayMode ? 0.45 : 1}
            {...getHighlightProps('cw_loop')}
          />
        </mesh>
      </group>

      {/* ===================== 5. 屋顶逆流式冷却塔平台（CT-01，Y = 2.85 起） ===================== */}
      <group
        name="cooling-tower"
        position={coolingTower.center}
        {...bindInteraction('cooling_tower')}
      >
        {/* 屋顶倒角混凝土减振台座 */}
        <mesh position={[0, 0.075, 0]} castShadow receiveShadow>
          <boxGeometry args={[3.2, 0.15, 3.2]} />
          <meshStandardMaterial color="#727B85" metalness={0.05} roughness={0.86} />
        </mesh>
        <mesh position={[0, 0.16, 0]} receiveShadow>
          <boxGeometry args={[3.02, 0.025, 3.02]} />
          <meshStandardMaterial color="#858E98" metalness={0.06} roughness={0.82} />
        </mesh>

        {/* 底部集水盘 */}
        <mesh position={[0, 0.46, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.56, 0.58, 2.56]} />
          <meshStandardMaterial
            color="#B8C2CC"
            metalness={0.32}
            roughness={0.44}
            {...getHighlightProps('cooling_tower')}
          />
        </mesh>
        <mesh position={[0, 0.72, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[2.32, 2.32]} />
          <meshStandardMaterial
            color={MEDIA_COLORS.cwIn}
            transparent
            opacity={0.76}
            roughness={0.2}
          />
        </mesh>

        {/* 外侧结构钢立柱与横梁 */}
        {[
          [-1.26, -1.26],
          [1.26, -1.26],
          [-1.26, 1.26],
          [1.26, 1.26],
        ].map(([x, z], idx) => (
          <mesh key={`ct-col-${idx}`} position={[x, 1.94, z]} castShadow>
            <boxGeometry args={[0.11, 2.48, 0.11]} />
            <meshStandardMaterial color="#4E5A68" metalness={0.72} roughness={0.42} />
          </mesh>
        ))}

        {[
          [0, 1.66, 1.26, 2.58, 0.08, 0.08],
          [0, 1.66, -1.26, 2.58, 0.08, 0.08],
          [1.26, 1.66, 0, 0.08, 0.08, 2.58],
          [-1.26, 1.66, 0, 0.08, 0.08, 2.58],
        ].map(([x, y, z, w, h, d], idx) => (
          <mesh key={`ct-beam-${idx}`} position={[x, y, z]} castShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color="#4E5A68" metalness={0.72} roughness={0.42} />
          </mesh>
        ))}

        {/* X 型外侧斜撑 */}
        {[1.27, -1.27].map((z, idx) => (
          <group key={`ct-brace-${idx}`} position={[0, 2.42, z]}>
            <mesh rotation={[0, 0, 0.52]}>
              <boxGeometry args={[2.68, 0.045, 0.04]} />
              <meshStandardMaterial color="#5A6775" metalness={0.74} roughness={0.4} />
            </mesh>
            <mesh rotation={[0, 0, -0.52]}>
              <boxGeometry args={[2.68, 0.045, 0.04]} />
              <meshStandardMaterial color="#5A6775" metalness={0.74} roughness={0.4} />
            </mesh>
          </group>
        ))}

        {/* 5 层深灰倾斜进风百叶栅格 */}
        {[0.88, 1.04, 1.2, 1.36, 1.52].map((y, idx) => (
          <group key={`louver-${idx}`} position={[0, y, 0]}>
            <mesh position={[0, 0, 1.24]} rotation={[0.46, 0, 0]}>
              <boxGeometry args={[2.36, 0.08, 0.028]} />
              <meshStandardMaterial color="#3A4552" metalness={0.55} roughness={0.48} />
            </mesh>
            <mesh position={[0, 0, -1.24]} rotation={[-0.46, 0, 0]}>
              <boxGeometry args={[2.36, 0.08, 0.028]} />
              <meshStandardMaterial color="#3A4552" metalness={0.55} roughness={0.48} />
            </mesh>
            <mesh position={[1.24, 0, 0]} rotation={[0, 0, -0.46]}>
              <boxGeometry args={[0.028, 0.08, 2.36]} />
              <meshStandardMaterial color="#3A4552" metalness={0.55} roughness={0.48} />
            </mesh>
            <mesh position={[-1.24, 0, 0]} rotation={[0, 0, 0.46]}>
              <boxGeometry args={[0.028, 0.08, 2.36]} />
              <meshStandardMaterial color="#3A4552" metalness={0.55} roughness={0.48} />
            </mesh>
          </group>
        ))}

        {/* 上部工业浅灰/米白金属外壳（故障时红光脉冲高亮） */}
        <mesh position={[0, 2.42, 0]} castShadow={!xrayMode} receiveShadow>
          <boxGeometry args={[2.46, 1.46, 2.46]} />
          <meshStandardMaterial
            ref={towerShellMatRef}
            color="#CFD6DE"
            metalness={0.28}
            roughness={0.42}
            transparent={xrayMode}
            opacity={xrayMode ? 0.24 : 0.98}
            depthWrite={!xrayMode}
          />
        </mesh>

        {/* 内部 PVC 蜂窝填料层 */}
        <mesh position={[0, 2.04, 0]}>
          <boxGeometry args={[2.16, 0.68, 2.16]} />
          <meshStandardMaterial
            color="#2B5B58"
            metalness={0.18}
            roughness={0.86}
            transparent
            opacity={xrayMode ? 0.6 : 0.92}
          />
        </mesh>

        {/* 顶部布水喷淋横管 */}
        <mesh position={[0, 2.76, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.075, 0.075, 2.1, 12]} />
          <meshStandardMaterial color={MEDIA_COLORS.cwOut} metalness={0.52} roughness={0.36} />
        </mesh>

        {/* 顶部检修平台盖板 */}
        <mesh position={[0, 3.18, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.64, 0.1, 2.64]} />
          <meshStandardMaterial
            color="#DCE2E8"
            metalness={0.3}
            roughness={0.44}
            {...getHighlightProps('cooling_tower')}
          />
        </mesh>

        {/* 塔顶四周检修安全护栏 */}
        <group position={[0, 3.23, 0]}>
          {[
            [-1.26, -1.26],
            [0, -1.26],
            [1.26, -1.26],
            [-1.26, 1.26],
            [0, 1.26],
            [1.26, 1.26],
            [-1.26, 0],
            [1.26, 0],
          ].map(([x, z], idx) => (
            <mesh key={`rail-post-${idx}`} position={[x, 0.34, z]}>
              <cylinderGeometry args={[0.02, 0.02, 0.68, 8]} />
              <meshStandardMaterial color="#9AA7B5" metalness={0.8} roughness={0.32} />
            </mesh>
          ))}
          {[0.34, 0.66].map((h, hi) => (
            <group key={`rail-bar-${hi}`} position={[0, h, 0]}>
              <mesh position={[0, 0, 1.26]}>
                <boxGeometry args={[2.56, 0.026, 0.026]} />
                <meshStandardMaterial color="#9AA7B5" metalness={0.8} roughness={0.32} />
              </mesh>
              <mesh position={[0, 0, -1.26]}>
                <boxGeometry args={[2.56, 0.026, 0.026]} />
                <meshStandardMaterial color="#9AA7B5" metalness={0.8} roughness={0.32} />
              </mesh>
              <mesh position={[1.26, 0, 0]}>
                <boxGeometry args={[0.026, 0.026, 2.56]} />
                <meshStandardMaterial color="#9AA7B5" metalness={0.8} roughness={0.32} />
              </mesh>
              <mesh position={[-1.26, 0, 0]}>
                <boxGeometry args={[0.026, 0.026, 2.56]} />
                <meshStandardMaterial color="#9AA7B5" metalness={0.8} roughness={0.32} />
              </mesh>
            </group>
          ))}
        </group>

        {/* 前右侧工业检修爬梯 */}
        <group position={[0.78, 0, 1.34]}>
          {[-0.18, 0.18].map((x, idx) => (
            <mesh key={`lad-side-${idx}`} position={[x, 1.75, 0]} castShadow>
              <cylinderGeometry args={[0.02, 0.02, 3.16, 8]} />
              <meshStandardMaterial color="#8E9BA8" metalness={0.82} roughness={0.32} />
            </mesh>
          ))}
          {ladderRungs.map((y, idx) => (
            <mesh key={`lad-rung-${idx}`} position={[0, y, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.014, 0.014, 0.36, 8]} />
              <meshStandardMaterial color="#A6B2BE" metalness={0.82} roughness={0.3} />
            </mesh>
          ))}
        </group>

        {/* 顶部镀锌钢风筒/风机护罩（故障时同步红光脉冲高亮） */}
        <mesh position={[0, 3.58, 0]} castShadow>
          <cylinderGeometry args={[1.06, 0.96, 0.72, 28, 1, true]} />
          <meshStandardMaterial
            ref={towerShroudMatRef}
            color="#A6B2BE"
            metalness={0.78}
            roughness={0.3}
            roughnessMap={brushedTextures.roughnessMap}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh position={[0, 3.93, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.06, 0.032, 10, 28]} />
          <meshStandardMaterial color="#C0CBD6" metalness={0.84} roughness={0.26} />
        </mesh>
        <mesh position={[0, 3.91, 0]}>
          <boxGeometry args={[2.08, 0.022, 0.028]} />
          <meshStandardMaterial color="#8E9BA8" metalness={0.8} roughness={0.32} />
        </mesh>
        <mesh position={[0, 3.91, 0]}>
          <boxGeometry args={[0.028, 0.022, 2.08]} />
          <meshStandardMaterial color="#8E9BA8" metalness={0.8} roughness={0.32} />
        </mesh>

        {/* 顶部 6 叶排风轴流风机 */}
        <group ref={fanRef} position={[0, 3.56, 0]}>
          <mesh>
            <cylinderGeometry args={[0.18, 0.2, 0.22, 16]} />
            <meshStandardMaterial color="#9AA7B5" metalness={0.84} roughness={0.26} />
          </mesh>
          {fanBladeAngles.map((angle, idx) => (
            <group key={`ct-blade-${idx}`} rotation={[0, angle, 0]}>
              <mesh position={[0.52, 0, 0]} rotation={[0.32, 0, 0]}>
                <boxGeometry args={[0.78, 0.025, 0.16]} />
                <meshStandardMaterial color="#DCE3EA" metalness={0.82} roughness={0.24} />
              </mesh>
            </group>
          ))}
        </group>

        {/* 冷却塔顶部水雾与内部淋水雨滴 */}
        <TowerMistParticles />
        <TowerRainParticles />
      </group>
    </group>
  );
}
