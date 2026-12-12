import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { AlertTriangle, Camera, Leaf, RotateCcw, Sparkles } from 'lucide-react';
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
  onWebGLFallback?: () => void;
}

const PRESET_ORDER: CameraPreset[] = ['overview', 'chiller', 'pumps', 'tower'];

interface WebGLErrorBoundaryProps {
  children: ReactNode;
  onFallback?: () => void;
  onRetry: () => void;
}

interface WebGLErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * 轻量 WebGL 异常隔离边界：捕获 WebGL 初始化或运行期崩溃并呈现工业降级卡片
 */
class WebGLErrorBoundary extends Component<
  WebGLErrorBoundaryProps,
  WebGLErrorBoundaryState
> {
  override state: WebGLErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): WebGLErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'WebGL 渲染上下文初始化失败',
    };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // 已由状态降级 UI 接管展示
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onRetry();
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-full w-full items-center justify-center bg-[#101C2B] p-6">
        <div className="w-full max-w-md rounded-lg border border-[#273647] bg-[#161D26] p-5 text-[#E6EDF3]">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F59E0B]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>3D WebGL 渲染引擎暂时不可用</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#8B9BB0]">
            当前浏览器或显卡上下文遇到渲染异常，可切换至 2D 工艺组态视图继续完整操控仿真，或尝试重新加载 3D 视口。
          </p>
          <div className="mt-2.5 rounded border border-[#263241] bg-[#0F141A] px-2.5 py-1.5 font-mono text-[11px] text-[#9EB0C5] break-all">
            {this.state.errorMessage}
          </div>
          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="rounded-md border border-[#324154] bg-[#1C2530] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition-colors hover:border-[#475C75] hover:bg-[#24303F]"
            >
              重试 3D
            </button>
            {this.props.onFallback && (
              <button
                type="button"
                onClick={this.props.onFallback}
                className="rounded-md border border-[#38BDF8]/50 bg-[#1B3147] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition-colors hover:bg-[#23405C]"
              >
                切换 2D 工艺图
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

/**
 * 监听 WebGL 上下文丢失与自动恢复，卸载时严格解绑事件
 */
function WebGLContextMonitor({
  onContextLostChange,
}: {
  onContextLostChange: (lost: boolean) => void;
}) {
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const canvas = gl.domElement;
    const handleLost = (e: Event) => {
      e.preventDefault();
      onContextLostChange(true);
    };
    const handleRestored = () => {
      onContextLostChange(false);
    };

    canvas.addEventListener('webglcontextlost', handleLost, false);
    canvas.addEventListener('webglcontextrestored', handleRestored, false);

    return () => {
      canvas.removeEventListener('webglcontextlost', handleLost, false);
      canvas.removeEventListener('webglcontextrestored', handleRestored, false);
    };
  }, [gl, onContextLostChange]);

  return null;
}

/**
 * 相机轨道控制、单侧抽屉偏心校正（setViewOffset）与多视角平滑插值控制器
 * - 通过 camera.setViewOffset 将 3D 主体精确居中于左右抽屉之间的可见净宽
 * - 支持窄视口（visibleWidth < 1120）全景温和拉远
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

  // 使用 PerspectiveCamera.setViewOffset 消除单侧收放抽屉时的构图偏心
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    if (size.width <= 0 || size.height <= 0) return;

    const offsetX = -(leftInset - rightInset) / 2;
    if (Math.abs(offsetX) < 0.5) {
      camera.clearViewOffset();
    } else {
      camera.setViewOffset(
        size.width,
        size.height,
        offsetX,
        0,
        size.width,
        size.height
      );
    }
    camera.updateProjectionMatrix();

    return () => {
      camera.clearViewOffset();
      camera.updateProjectionMatrix();
    };
  }, [camera, size.width, size.height, leftInset, rightInset]);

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
 * 方案 A 蓝调黄昏工业建筑 PBR 环境（支持低配机节能画质模式）
 */
function ShowroomEnvironment({ lowPowerMode }: { lowPowerMode: boolean }) {
  const { indoorRoom, coolingTower } = CHILLER_LAYOUT;

  return (
    <>
      <color attach="background" args={['#101C2B']} />
      <fog attach="fog" args={['#18293D', 34, 76]} />

      {/* 纯本地工业厂房环境反射（零外部 CDN HDR） */}
      <Environment resolution={lowPowerMode ? 128 : 256} frames={1} environmentIntensity={0.85}>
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

      {/* 2. 暖白主方向光（节能模式关闭实时方向阴影降低 GPU 负载） */}
      <directionalLight
        position={[14, 18, 12]}
        intensity={1.65}
        color="#FFF7ED"
        castShadow={!lowPowerMode}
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

      {/* 蓝调暮光 CBD 智慧园区三层景深 + 室外湿球气候联动 */}
      <SceneBackdrop lowPowerMode={lowPowerMode} />

      {/* 高画质模式下启用室内机房与右侧裙楼屋顶双接触阴影 */}
      {!lowPowerMode && (
        <>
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
          <ContactShadows
            position={[
              coolingTower.center[0],
              coolingTower.center[1] + 0.006,
              coolingTower.center[2],
            ]}
            opacity={0.38}
            scale={6.2}
            blur={1.6}
            far={4.5}
            resolution={256}
            frames={1}
            color="#090D12"
          />
        </>
      )}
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
  onWebGLFallback,
}: ChillerScene3DProps) {
  const [activePreset, setActivePreset] = useState<CameraPreset>('overview');
  const [transitionNonce, setTransitionNonce] = useState(0);
  const [hoveredComponent, setHoveredComponent] = useState<ComponentId | null>(null);
  const [lowPowerMode, setLowPowerMode] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [canvasRetryKey, setCanvasRetryKey] = useState(0);

  const handleSelectPreset = useCallback((preset: CameraPreset) => {
    setActivePreset(preset);
    setTransitionNonce((n) => n + 1);
  }, []);

  const handleResetView = useCallback(() => {
    setActivePreset('overview');
    setTransitionNonce((n) => n + 1);
  }, []);

  const handleRetryCanvas = useCallback(() => {
    setContextLost(false);
    setCanvasRetryKey((k) => k + 1);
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
      <WebGLErrorBoundary onFallback={onWebGLFallback} onRetry={handleRetryCanvas}>
        <Canvas
          key={canvasRetryKey}
          shadows={lowPowerMode ? false : 'percentage'}
          dpr={lowPowerMode ? 1 : [1, 2]}
          camera={{
            position: CHILLER_LAYOUT.camera.position,
            fov: 40,
            near: 0.1,
            far: 160,
          }}
          gl={{
            antialias: !lowPowerMode,
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.08,
          }}
          onPointerMissed={() => onSelectComponent(null)}
        >
          <WebGLContextMonitor onContextLostChange={setContextLost} />
          <ShowroomEnvironment lowPowerMode={lowPowerMode} />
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
      </WebGLErrorBoundary>

      {/* WebGL 上下文丢失恢复提示浮层 */}
      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0D1520]/85 backdrop-blur-sm">
          <div className="rounded-lg border border-[#273647] bg-[#161D26] px-5 py-4 text-center text-[#E6EDF3]">
            <div className="flex items-center justify-center gap-2 text-sm font-semibold text-[#F59E0B]">
              <AlertTriangle className="h-4 w-4" />
              <span>WebGL 渲染上下文已暂停，正在等待恢复…</span>
            </div>
            <div className="mt-3 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleRetryCanvas}
                className="rounded-md border border-[#324154] bg-[#1C2530] px-3 py-1 text-xs font-medium text-[#E6EDF3] hover:bg-[#24303F]"
              >
                重建 3D 视口
              </button>
              {onWebGLFallback && (
                <button
                  type="button"
                  onClick={onWebGLFallback}
                  className="rounded-md border border-[#38BDF8]/50 bg-[#1B3147] px-3 py-1 text-xs font-medium text-[#E6EDF3] hover:bg-[#23405C]"
                >
                  切换 2D 工艺图
                </button>
              )}
            </div>
          </div>
        </div>
      )}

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

      {/* 底部居中悬浮视角胶囊 Dock（含低配机画质/节能切换，精准居中于左右抽屉之间） */}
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
          <span className="mx-0.5 h-3.5 w-px bg-[#273647]" />
          <button
            type="button"
            onClick={() => setLowPowerMode((v) => !v)}
            title={
              lowPowerMode
                ? '当前：节能画质（DPR=1，关闭实时阴影）。点击切换高画质'
                : '当前：高画质 PBR 阴影。低配机可点击切换节能模式'
            }
            className={[
              'flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors',
              lowPowerMode
                ? 'bg-[#16302A] text-[#6EE7B7] ring-1 ring-[#10B981]/50'
                : 'text-[#8B9BB0] hover:bg-[#1A2533] hover:text-[#E6EDF3]',
            ].join(' ')}
          >
            {lowPowerMode ? (
              <Leaf className="h-3 w-3 text-[#10B981]" />
            ) : (
              <Sparkles className="h-3 w-3 text-[#7EA0C0]" />
            )}
            <span>{lowPowerMode ? '节能' : '高画质'}</span>
          </button>
        </div>
      </div>

      {/* 左下安全区：精简 2×2 低饱和管路介质色标 */}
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
