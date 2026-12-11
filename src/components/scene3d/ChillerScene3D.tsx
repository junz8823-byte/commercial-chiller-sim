import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { Camera, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import type {
  CameraPreset,
  ComponentId,
  SimulationTelemetry,
} from '../../types/simulation';
import { ChillerAssembly } from './ChillerAssembly';
import { PlantEquipment } from './PlantEquipment';
import { FlowParticles } from './FlowParticles';
import { FloatingCallouts } from './FloatingCallouts';
import { SceneBackdrop } from './SceneBackdrop';
import { CAMERA_PRESETS, CHILLER_LAYOUT, MEDIA_COLORS } from './layout';

export interface ChillerScene3DProps {
  telemetry: SimulationTelemetry;
  running: boolean;
  xrayMode: boolean;
  showCallouts: boolean;
  selectedComponent: ComponentId | null;
  onSelectComponent: (id: ComponentId | null) => void;
  hudInsets?: { left?: number; right?: number; bottom?: number };
}

const PRESET_ORDER: CameraPreset[] = ['overview', 'chiller', 'pumps', 'tower'];

/**
 * 相机轨道控制与多视角平滑插值控制器
 * - 支持窄视口（如 1366×768 双抽屉展开）全景自动拉远，确保左右分区建筑完整落在安全视区内
 * - 用户拖拽/滚轮（onStart）立即终止插值，彻底避免抢镜
 */
function CameraController({
  preset,
  transitionNonce,
  leftInset,
  rightInset,
}: {
  preset: CameraPreset;
  transitionNonce: number;
  leftInset: number;
  rightInset: number;
}) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, size } = useThree();
  const isTransitioningRef = useRef(false);
  const hasInitializedRef = useRef(false);
  const targetPosRef = useRef(new THREE.Vector3(...CAMERA_PRESETS.overview.position));
  const targetLookRef = useRef(new THREE.Vector3(...CAMERA_PRESETS.overview.target));

  const visibleWidth = Math.max(480, size.width - leftInset - rightInset);
  const overviewScale =
    visibleWidth < 1120 ? THREE.MathUtils.clamp(1120 / visibleWidth, 1, 1.38) : 1;

  useEffect(() => {
    const cfg = CAMERA_PRESETS[preset];
    targetLookRef.current.set(...cfg.target);
    targetPosRef.current.set(...cfg.position);

    if (preset === 'overview' && overviewScale > 1) {
      targetPosRef.current
        .sub(targetLookRef.current)
        .multiplyScalar(overviewScale)
        .add(targetLookRef.current);
    }

    // 首次挂载时立即套用自适应全景距，避免 1366×768 首帧出现右侧遮挡或跳变
    if (!hasInitializedRef.current) {
      hasInitializedRef.current = true;
      if (preset === 'overview' && overviewScale > 1) {
        camera.position.copy(targetPosRef.current);
        if (controlsRef.current) {
          controlsRef.current.target.copy(targetLookRef.current);
          controlsRef.current.update();
        }
      }
      return;
    }

    isTransitioningRef.current = true;
  }, [preset, transitionNonce, overviewScale, camera]);

  useFrame((_, delta) => {
    if (!isTransitioningRef.current || !controlsRef.current) return;
    const step = Math.min(1, delta * 6.5);
    camera.position.lerp(targetPosRef.current, step);
    controlsRef.current.target.lerp(targetLookRef.current, step);
    controlsRef.current.update();

    if (
      camera.position.distanceTo(targetPosRef.current) < 0.03 &&
      controlsRef.current.target.distanceTo(targetLookRef.current) < 0.03
    ) {
      camera.position.copy(targetPosRef.current);
      controlsRef.current.target.copy(targetLookRef.current);
      controlsRef.current.update();
      isTransitioningRef.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      target={CHILLER_LAYOUT.camera.target}
      enableDamping
      dampingFactor={0.07}
      minDistance={3.2}
      maxDistance={32.0}
      maxPolarAngle={Math.PI / 2 - 0.04}
      minPolarAngle={0.12}
      onStart={() => {
        isTransitioningRef.current = false;
      }}
    />
  );
}

/**
 * 方案 A 蓝调黄昏工业建筑 PBR 环境：
 * - 纯本地 Environment + Lightformer 灯带阵列（零外部 HDR CDN）
 * - 3 盏克制灯光 + 远景蓝调雾 + SceneBackdrop 蓝调天空穹顶/天际线/内外分区地面
 * - 双 ContactShadows（室内机房 + 右侧裙楼屋顶）
 */
function ShowroomEnvironment() {
  const { indoorRoom, coolingTower } = CHILLER_LAYOUT;

  return (
    <>
      <color attach="background" args={['#101C2B']} />
      <fog attach="fog" args={['#18293D', 34, 76]} />

      {/* 纯本地工业厂房环境反射（零外部 CDN HDR） */}
      <Environment resolution={256} frames={1} environmentIntensity={0.85}>
        <Lightformer
          form="rect"
          intensity={2.4}
          color="#F4F8FC"
          position={[0, 14, 3]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[16, 3.5, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.0}
          color="#E4EFFA"
          position={[9, 14, -2]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[12, 3.5, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.35}
          color="#FFF3E4"
          position={[18, 7, 10]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[12, 6, 1]}
        />
        <Lightformer
          form="ring"
          intensity={1.25}
          color="#7CB4E0"
          position={[-12, 8, -10]}
          rotation={[0, Math.PI / 4, 0]}
          scale={9}
        />
        <Lightformer
          form="rect"
          intensity={0.55}
          color="#465668"
          position={[4, -4, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[28, 20, 1]}
        />
      </Environment>

      {/* 1. 冷暖平衡蓝调半球光 */}
      <hemisphereLight args={['#CFE0F5', '#2B3848', 0.65]} />

      {/* 2. 暖白主方向光（紧贴左右分区建筑边界的 2048×2048 阴影视锥） */}
      <directionalLight
        position={[14, 18, 12]}
        intensity={1.65}
        color="#FFF7ED"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={2}
        shadow-camera-far={48}
        shadow-camera-left={-9}
        shadow-camera-right={17}
        shadow-camera-top={12}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />

      {/* 3. 蓝调冷色轮廓补光 */}
      <directionalLight position={[-8, 9, -11]} intensity={0.75} color="#8CC0E8" />

      {/* 蓝调黄昏天空穹顶 + 远景商业天际线 + 内外分区地面 */}
      <SceneBackdrop />

      {/* 室内机房柔和接触阴影 */}
      <ContactShadows
        position={[indoorRoom.centerX, 0.006, indoorRoom.centerZ]}
        opacity={0.42}
        scale={16}
        blur={1.8}
        far={4.8}
        resolution={512}
        frames={1}
        color="#090D12"
      />

      {/* 右侧裙楼屋顶冷却塔平台柔和接触阴影 */}
      <ContactShadows
        position={[coolingTower.center[0], coolingTower.center[1] + 0.006, coolingTower.center[2]]}
        opacity={0.38}
        scale={6.2}
        blur={1.6}
        far={4.5}
        resolution={256}
        frames={1}
        color="#090D12"
      />
    </>
  );
}

/**
 * 方案 A：左右分开错层商业制冷机房主 3D 场景组件
 */
export function ChillerScene3D({
  telemetry,
  running,
  xrayMode,
  showCallouts,
  selectedComponent,
  onSelectComponent,
  hudInsets,
}: ChillerScene3DProps) {
  const [activePreset, setActivePreset] = useState<CameraPreset>('overview');
  const [transitionNonce, setTransitionNonce] = useState(0);
  const [hoveredComponent, setHoveredComponent] = useState<ComponentId | null>(null);

  const handleSelectPreset = useCallback((preset: CameraPreset) => {
    setActivePreset(preset);
    setTransitionNonce((n) => n + 1);
  }, []);

  const handleResetView = useCallback(() => {
    setActivePreset('overview');
    setTransitionNonce((n) => n + 1);
  }, []);

  const { interlock, activeFault } = telemetry.plant;
  const hasAlarm =
    activeFault !== 'none' ||
    interlock.tripReason !== 'none' ||
    interlock.isHighPressureAlarm ||
    telemetry.isSurgeWarning;

  const leftInset = hudInsets?.left ?? 12;
  const rightInset = hudInsets?.right ?? 12;
  const bottomInset = hudInsets?.bottom ?? 12;

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#101C2B] select-none"
      onDoubleClick={handleResetView}
    >
      <Canvas
        shadows="percentage"
        dpr={[1, 2]}
        camera={{
          position: CHILLER_LAYOUT.camera.position,
          fov: 40,
          near: 0.1,
          far: 160,
        }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        onPointerMissed={() => onSelectComponent(null)}
      >
        <ShowroomEnvironment />
        <CameraController
          preset={activePreset}
          transitionNonce={transitionNonce}
          leftInset={leftInset}
          rightInset={rightInset}
        />

        <ChillerAssembly
          telemetry={telemetry}
          running={running}
          xrayMode={xrayMode}
          selectedComponent={selectedComponent}
          onSelectComponent={onSelectComponent}
          onHoverComponent={setHoveredComponent}
        />

        <PlantEquipment
          telemetry={telemetry}
          xrayMode={xrayMode}
          selectedComponent={selectedComponent}
          onSelectComponent={onSelectComponent}
          onHoverComponent={setHoveredComponent}
        />

        <FlowParticles
          telemetry={telemetry}
          running={running}
          xrayMode={xrayMode}
        />

        <FloatingCallouts
          telemetry={telemetry}
          showCallouts={showCallouts}
          selectedComponent={selectedComponent}
          hoveredComponent={hoveredComponent}
          onSelectComponent={onSelectComponent}
          onHoverComponent={setHoveredComponent}
        />
      </Canvas>

      {/* 右上角：微小运行/告警状态点（自动避让右侧抽屉） */}
      <div
        className="pointer-events-none absolute top-3 flex items-center transition-[right] duration-200"
        style={{ right: `${rightInset + 12}px` }}
      >
        <div
          title={
            hasAlarm
              ? '存在故障/告警或保护跳机（详见顶栏状态条）'
              : running
                ? '主机运行中'
                : '主机待机'
          }
          className="flex h-7 items-center gap-1.5 rounded-full border border-[#273647]/90 bg-[#111822]/85 px-2.5 text-[11px] font-medium text-[#9EB0C5] backdrop-blur-md"
        >
          <span
            className={[
              'h-2 w-2 rounded-full',
              hasAlarm
                ? 'bg-[#EF4444] animate-pulse'
                : running
                  ? 'bg-[#10B981]'
                  : 'bg-[#64748B]',
            ].join(' ')}
          />
          <span className="hidden sm:inline">
            {hasAlarm ? '告警' : running ? '运行中' : '待机'}
          </span>
        </div>
      </div>

      {/* 底部居中悬浮视角胶囊 Dock（精准居中于左右抽屉之间、紧贴底部抽屉上方 12px） */}
      <div
        className="pointer-events-none absolute flex justify-center transition-all duration-200"
        style={{
          left: `${leftInset}px`,
          right: `${rightInset}px`,
          bottom: `${bottomInset + 12}px`,
        }}
      >
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-[#273647]/90 bg-[#111822]/90 px-1.5 py-1 shadow-lg shadow-black/30 backdrop-blur-md">
          <span className="hidden items-center px-1.5 text-[10px] font-medium text-[#8B9BB0] md:flex">
            <Camera className="mr-1 h-3 w-3 text-[#7EA0C0]" />
            视角
          </span>
          {PRESET_ORDER.map((preset) => {
            const isActive = activePreset === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className={[
                  'rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors',
                  isActive
                    ? 'bg-[#1E3247] text-[#E6EDF3] ring-1 ring-[#38BDF8]/65'
                    : 'text-[#8B9BB0] hover:bg-[#1A2533] hover:text-[#E6EDF3]',
                ].join(' ')}
              >
                {CAMERA_PRESETS[preset].label}
              </button>
            );
          })}
          <span className="mx-0.5 h-3.5 w-px bg-[#273647]" />
          <button
            type="button"
            onClick={handleResetView}
            title="重置至全景视角（亦可双击画布）"
            className="flex h-6 w-6 items-center justify-center rounded-full text-[#8B9BB0] transition-colors hover:bg-[#1A2533] hover:text-[#E6EDF3]"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* 左下安全区：精简 2×2 低饱和管路介质色标（自动避让左侧与底部抽屉，绝不与居中视角胶囊重叠） */}
      <div
        className="pointer-events-none absolute hidden rounded-lg border border-[#273647]/85 bg-[#111822]/82 px-2.5 py-1.5 text-[10px] text-[#8B9BB0] backdrop-blur-md xl:grid xl:grid-cols-2 xl:gap-x-3 xl:gap-y-0.5 transition-all duration-200"
        style={{
          left: `${leftInset + 12}px`,
          bottom: `${bottomInset + 12}px`,
        }}
      >
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span
            className="h-1.5 w-2 rounded-full"
            style={{ backgroundColor: MEDIA_COLORS.chw }}
          />
          冷冻水
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span
            className="h-1.5 w-2.5 rounded-full"
            style={{
              background: `linear-gradient(90deg, ${MEDIA_COLORS.cwIn}, ${MEDIA_COLORS.cwOut})`,
            }}
          />
          冷却水
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span
            className="h-1.5 w-2.5 rounded-full"
            style={{
              background: `linear-gradient(90deg, ${MEDIA_COLORS.dischargeGas}, ${MEDIA_COLORS.liquidRefrig})`,
            }}
          />
          高压气/液
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span
            className="h-1.5 w-2.5 rounded-full"
            style={{
              background: `linear-gradient(90deg, ${MEDIA_COLORS.twoPhaseRefrig}, ${MEDIA_COLORS.suctionVapor})`,
            }}
          />
          两相/吸气
        </span>
      </div>
    </div>
  );
}
