import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { ComponentId, SimulationTelemetry } from '../../types/simulation';
import { CHILLER_LAYOUT, MEDIA_COLORS } from './layout';

export interface FloatingCalloutsProps {
  telemetry: SimulationTelemetry;
  showCallouts: boolean;
  selectedComponent: ComponentId | null;
  hoveredComponent?: ComponentId | null;
  onSelectComponent: (id: ComponentId | null) => void;
  onHoverComponent?: (id: ComponentId | null) => void;
}

interface CalloutItem {
  id: ComponentId;
  code: string;
  anchor: [number, number, number];
  badgePos: [number, number, number];
  cardPos: [number, number, number];
  dotColor: string;
  title: string;
  primary: string;
  secondary: string;
  alert: boolean;
}

interface RegisteredSprite {
  id: string;
  priority: number;
  anchor: THREE.Vector3;
  labelPos: THREE.Vector3;
  sprite: THREE.Sprite | null;
  material: THREE.SpriteMaterial | null;
  opacity: number;
}

const BADGE_W = 200;
const BADGE_H = 68;
const BADGE_SCALE: [number, number, number] = [0.88, (0.88 * BADGE_H) / BADGE_W, 1];

const RISER_W = 240;
const RISER_H = 64;
const RISER_SCALE: [number, number, number] = [1.05, (1.05 * RISER_H) / RISER_W, 1];

const CARD_W = 480;
const CARD_H = 192;
const CARD_SCALE: [number, number, number] = [1.82, (1.82 * CARD_H) / CARD_W, 1];

const REDRAW_THROTTLE_MS = 200;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawMiniBadge(
  ctx: CanvasRenderingContext2D,
  opts: { code: string; dotColor: string; alert: boolean }
) {
  ctx.clearRect(0, 0, BADGE_W, BADGE_H);

  drawRoundedRect(ctx, 6, 6, BADGE_W - 12, BADGE_H - 12, 26);
  ctx.fillStyle = opts.alert ? 'rgba(42, 16, 20, 0.92)' : 'rgba(22, 29, 38, 0.90)';
  ctx.fill();

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = opts.alert ? '#EF4444' : '#324154';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(34, BADGE_H / 2, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = opts.dotColor;
  ctx.fill();

  ctx.fillStyle = '#E6EDF3';
  ctx.font = '700 28px "Cascadia Mono", "Consolas", ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(opts.code, 54, BADGE_H / 2 + 1);
}

function drawRiserTag(
  ctx: CanvasRenderingContext2D,
  opts: { label: string; color: string }
) {
  ctx.clearRect(0, 0, RISER_W, RISER_H);
  drawRoundedRect(ctx, 5, 5, RISER_W - 10, RISER_H - 10, 14);
  ctx.fillStyle = 'rgba(22, 29, 38, 0.88)';
  ctx.fill();

  ctx.lineWidth = 2.2;
  ctx.strokeStyle = opts.color;
  ctx.stroke();

  ctx.fillStyle = '#E6EDF3';
  ctx.font = '600 26px "Segoe UI", "Microsoft YaHei", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(opts.label, RISER_W / 2, RISER_H / 2 + 1);
  ctx.textAlign = 'start';
}

function drawDetailCard(
  ctx: CanvasRenderingContext2D,
  opts: {
    code: string;
    title: string;
    primary: string;
    secondary: string;
    dotColor: string;
    alert: boolean;
  }
) {
  ctx.clearRect(0, 0, CARD_W, CARD_H);

  const pad = 8;
  const w = CARD_W - pad * 2;
  const h = CARD_H - pad * 2;

  drawRoundedRect(ctx, pad, pad, w, h, 14);
  ctx.fillStyle = opts.alert ? 'rgba(34, 16, 20, 0.94)' : 'rgba(22, 29, 38, 0.94)';
  ctx.fill();

  ctx.lineWidth = 3;
  ctx.strokeStyle = opts.alert ? '#EF4444' : '#38BDF8';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(pad + 18, pad + 58);
  ctx.lineTo(pad + w - 18, pad + 58);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#263241';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(pad + 28, pad + 32, 7.5, 0, Math.PI * 2);
  ctx.fillStyle = opts.dotColor;
  ctx.fill();

  ctx.fillStyle = opts.alert ? '#FCA5A5' : '#E6EDF3';
  ctx.font = '600 24px "Segoe UI", "Microsoft YaHei", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${opts.code} · ${opts.title}`, pad + 46, pad + 33);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 36px "Cascadia Mono", "Consolas", ui-monospace, monospace';
  ctx.fillText(opts.primary, pad + 20, pad + 98);

  ctx.fillStyle = '#8B9BB0';
  ctx.font = '500 23px "Cascadia Mono", "Consolas", ui-monospace, monospace';
  ctx.fillText(opts.secondary, pad + 20, pad + 144);
}

/**
 * 垂直冷却水立管流向指示原生 Sprite 标牌（↑ 冷却供水 / ↓ 冷却回水）
 */
function RiserFlowSprite({
  id,
  label,
  color,
  position,
  registryRef,
}: {
  id: string;
  label: string;
  color: string;
  position: [number, number, number];
  registryRef: React.MutableRefObject<Map<string, RegisteredSprite>>;
}) {
  const spriteRef = useRef<THREE.Sprite>(null);
  const matRef = useRef<THREE.SpriteMaterial>(null);

  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = RISER_W;
    canvas.height = RISER_H;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawRiserTag(ctx, { label, color });
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }, [label, color]);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  useEffect(() => {
    const map = registryRef.current;
    map.set(id, {
      id,
      priority: 1,
      anchor: new THREE.Vector3(position[0] + 0.82, position[1], position[2]),
      labelPos: new THREE.Vector3(...position),
      sprite: spriteRef.current,
      material: matRef.current,
      opacity: 1,
    });
    return () => {
      map.delete(id);
    };
  }, [id, position, registryRef]);

  return (
    <sprite ref={spriteRef} position={position} scale={RISER_SCALE} renderOrder={8}>
      <spriteMaterial
        ref={matRef}
        map={texture}
        transparent
        depthWrite={false}
        toneMapped={false}
      />
    </sprite>
  );
}

/**
 * 单个原生 Three.js Sprite + CanvasTexture 设备徽标 / 展开数据卡
 */
function DeviceCalloutSprite({
  item,
  expanded,
  onSelect,
  onHover,
  registryRef,
}: {
  item: CalloutItem;
  expanded: boolean;
  onSelect: (id: ComponentId) => void;
  onHover: (id: ComponentId | null) => void;
  registryRef: React.MutableRefObject<Map<string, RegisteredSprite>>;
}) {
  const spriteRef = useRef<THREE.Sprite>(null);
  const matRef = useRef<THREE.SpriteMaterial>(null);

  const resources = useMemo(() => {
    const badgeCanvas = document.createElement('canvas');
    badgeCanvas.width = BADGE_W;
    badgeCanvas.height = BADGE_H;
    const badgeCtx = badgeCanvas.getContext('2d');
    const badgeTex = new THREE.CanvasTexture(badgeCanvas);
    badgeTex.colorSpace = THREE.SRGBColorSpace;
    badgeTex.minFilter = THREE.LinearFilter;
    badgeTex.magFilter = THREE.LinearFilter;
    badgeTex.generateMipmaps = false;

    const cardCanvas = document.createElement('canvas');
    cardCanvas.width = CARD_W;
    cardCanvas.height = CARD_H;
    const cardCtx = cardCanvas.getContext('2d');
    const cardTex = new THREE.CanvasTexture(cardCanvas);
    cardTex.colorSpace = THREE.SRGBColorSpace;
    cardTex.minFilter = THREE.LinearFilter;
    cardTex.magFilter = THREE.LinearFilter;
    cardTex.generateMipmaps = false;

    return { badgeCtx, badgeTex, cardCtx, cardTex };
  }, []);

  const lastDrawTimeRef = useRef(0);
  const lastSignatureRef = useRef('');
  const lastExpandedRef = useRef<boolean | null>(null);
  const pendingTimerRef = useRef<number | null>(null);
  const latestPayloadRef = useRef({
    code: item.code,
    title: item.title,
    primary: item.primary,
    secondary: item.secondary,
    dotColor: item.dotColor,
    alert: item.alert,
    expanded,
    signature: '',
  });

  useEffect(() => {
    return () => {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
      }
      resources.badgeTex.dispose();
      resources.cardTex.dispose();
    };
  }, [resources]);

  const pos = expanded ? item.cardPos : item.badgePos;

  // 注册至共享遮挡检测表
  useEffect(() => {
    const map = registryRef.current;
    map.set(item.id, {
      id: item.id,
      priority: expanded ? 10 : item.alert ? 5 : 2,
      anchor: new THREE.Vector3(...item.anchor),
      labelPos: new THREE.Vector3(...pos),
      sprite: spriteRef.current,
      material: matRef.current,
      opacity: 1,
    });
    return () => {
      map.delete(item.id);
    };
  }, [item.id, item.anchor, pos, expanded, item.alert, registryRef]);

  const signature = expanded
    ? `E|${item.code}|${item.title}|${item.primary}|${item.secondary}|${item.dotColor}|${item.alert ? 1 : 0}`
    : `M|${item.code}|${item.dotColor}|${item.alert ? 1 : 0}`;

  useEffect(() => {
    latestPayloadRef.current = {
      code: item.code,
      title: item.title,
      primary: item.primary,
      secondary: item.secondary,
      dotColor: item.dotColor,
      alert: item.alert,
      expanded,
      signature,
    };

    if (signature === lastSignatureRef.current) return;

    const paint = () => {
      const p = latestPayloadRef.current;
      if (p.expanded) {
        if (resources.cardCtx) {
          drawDetailCard(resources.cardCtx, p);
          resources.cardTex.needsUpdate = true;
        }
      } else if (resources.badgeCtx) {
        drawMiniBadge(resources.badgeCtx, p);
        resources.badgeTex.needsUpdate = true;
      }
      lastDrawTimeRef.current = performance.now();
      lastSignatureRef.current = p.signature;
      lastExpandedRef.current = p.expanded;
    };

    const elapsed = performance.now() - lastDrawTimeRef.current;
    const modeChanged = lastExpandedRef.current !== expanded;

    if (lastDrawTimeRef.current === 0 || modeChanged || elapsed >= REDRAW_THROTTLE_MS) {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      paint();
    } else if (pendingTimerRef.current === null) {
      pendingTimerRef.current = window.setTimeout(() => {
        pendingTimerRef.current = null;
        paint();
      }, REDRAW_THROTTLE_MS - elapsed);
    }
  }, [
    resources,
    signature,
    expanded,
    item.code,
    item.title,
    item.primary,
    item.secondary,
    item.dotColor,
    item.alert,
  ]);

  const midY = (item.anchor[1] + pos[1]) / 2;
  const lineH = Math.max(0.05, Math.abs(pos[1] - item.anchor[1]));

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelect(item.id);
  };

  return (
    <group>
      <mesh position={item.anchor}>
        <sphereGeometry args={[0.036, 8, 8]} />
        <meshBasicMaterial color={item.dotColor} />
      </mesh>
      <mesh position={[item.anchor[0], midY, item.anchor[2]]}>
        <cylinderGeometry args={[0.006, 0.006, lineH, 6]} />
        <meshBasicMaterial color={item.dotColor} transparent opacity={0.38} />
      </mesh>
      <sprite
        ref={spriteRef}
        position={pos}
        scale={expanded ? CARD_SCALE : BADGE_SCALE}
        renderOrder={expanded ? 20 : 10}
        onClick={handleClick}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHover(item.id);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'auto';
          onHover(null);
        }}
      >
        <spriteMaterial
          ref={matRef}
          map={expanded ? resources.cardTex : resources.badgeTex}
          transparent
          depthWrite={false}
          depthTest={!expanded}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}

function resolveChillerCardContent(
  activeSubId: ComponentId | null,
  telemetry: SimulationTelemetry
) {
  const { plant } = telemetry;
  const isTripped = plant.interlock.tripReason !== 'none';

  if (activeSubId === 'evaporator') {
    return {
      title: '蒸发器',
      primary: `${telemetry.evapPressureKpa.toFixed(0)} kPa`,
      secondary: `饱和 ${telemetry.evapTempC.toFixed(1)} °C · 过热 ${telemetry.superheatC.toFixed(1)} K`,
      alert: false,
    };
  }
  if (activeSubId === 'condenser') {
    const isFouling = plant.faultComponentId === 'condenser';
    return {
      title: isFouling
        ? '冷凝器 · 结垢恶化'
        : plant.interlock.isHighPressureAlarm
          ? '冷凝器 · 高压'
          : '冷凝器',
      primary: `${telemetry.condPressureKpa.toFixed(0)} kPa`,
      secondary: `饱和 ${telemetry.condTempC.toFixed(1)} °C · 过冷 ${telemetry.subcoolingC.toFixed(1)} K`,
      alert: isFouling || plant.interlock.isHighPressureAlarm,
    };
  }
  if (activeSubId === 'eev') {
    return {
      title: '电子膨胀阀',
      primary: `开度 ${telemetry.eevOpeningPct.toFixed(1)}%`,
      secondary: `冷媒流量 ${telemetry.refrigerantMassFlowKgs.toFixed(2)} kg/s`,
      alert: false,
    };
  }
  return {
    title: isTripped
      ? '离心主机 · 跳机'
      : telemetry.isSurgeWarning || plant.faultComponentId === 'compressor'
        ? '离心主机 · 喘振'
        : '离心主机',
    primary: `${Math.round(telemetry.compressorRpm)} RPM`,
    secondary: `COP ${telemetry.cop.toFixed(2)} · IGV ${telemetry.igvOpeningPct.toFixed(0)}%`,
    alert: isTripped || telemetry.isSurgeWarning || plant.faultComponentId === 'compressor',
  };
}

/**
 * 3D 空间设备徽标、垂直立管流向标牌与 Raycaster 真实遮挡检测（纯原生 Sprite，零 Html）
 */
export function FloatingCallouts({
  telemetry,
  showCallouts,
  selectedComponent,
  hoveredComponent = null,
  onSelectComponent,
  onHoverComponent,
}: FloatingCalloutsProps) {
  const { camera, scene } = useThree();
  const registryRef = useRef<Map<string, RegisteredSprite>>(new Map());
  const frameCounterRef = useRef(0);

  // 复用 Raycaster、实心遮挡物缓存数组与临时向量，零每帧 GC 分配
  const occludeScratch = useMemo(
    () => ({
      raycaster: new THREE.Raycaster(),
      dir: new THREE.Vector3(),
      ndc: new THREE.Vector3(),
      hits: [] as THREE.Intersection[],
      occluders: [] as THREE.Mesh[],
      placedNdc: [] as Array<{ x: number; y: number; radiusX: number; radiusY: number }>,
      sorted: [] as RegisteredSprite[],
    }),
    []
  );

  // 每 3 帧执行一次 Raycaster 实景遮挡检测 + 屏幕投影防重叠（平滑插值透明度）
  useFrame((_, delta) => {
    if (!showCallouts) return;
    frameCounterRef.current = (frameCounterRef.current + 1) % 3;
    const doRaycast = frameCounterRef.current === 0;
    const dt = Math.min(delta, 0.05);

    const { raycaster, dir, ndc, hits, occluders, placedNdc, sorted } = occludeScratch;
    raycaster.camera = camera;

    // 仅收集实心不透明 Mesh 作为遮挡检测目标，彻底跳过 Sprite / Line / InstancedMesh / 半透明楼板
    if (doRaycast) {
      occluders.length = 0;
      scene.traverse((obj) => {
        if (
          !obj.visible ||
          obj.type !== 'Mesh' ||
          obj instanceof THREE.InstancedMesh
        ) {
          return;
        }
        const mesh = obj as THREE.Mesh;
        const mat = mesh.material;
        if (Array.isArray(mat)) return;
        if (mat.transparent && mat.opacity < 0.85) return;
        occluders.push(mesh);
      });
    }

    sorted.length = 0;
    registryRef.current.forEach((entry) => {
      sorted.push(entry);
    });
    // 高优先级（展开卡 / 告警）优先占据屏幕位置
    sorted.sort((a, b) => b.priority - a.priority);
    placedNdc.length = 0;

    for (let i = 0; i < sorted.length; i++) {
      const entry = sorted[i];
      if (!entry.sprite || !entry.material) continue;

      let targetOpacity = 1.0;

      // 1. 屏幕投影与视锥裁切防重叠
      ndc.copy(entry.labelPos).project(camera);
      const offScreen =
        ndc.z < -1 || ndc.z > 1 || Math.abs(ndc.x) > 0.96 || Math.abs(ndc.y) > 0.92;
      if (offScreen) {
        targetOpacity = 0.0;
      } else {
        const isCard = entry.priority >= 10;
        const rx = isCard ? 0.22 : 0.11;
        const ry = isCard ? 0.14 : 0.075;

        let overlaps = false;
        for (let j = 0; j < placedNdc.length; j++) {
          const p = placedNdc[j];
          if (Math.abs(ndc.x - p.x) < rx + p.radiusX && Math.abs(ndc.y - p.y) < ry + p.radiusY) {
            overlaps = true;
            break;
          }
        }

        if (overlaps && !isCard) {
          targetOpacity = 0.0;
        } else {
          // 2. Raycaster 3D 实心 Mesh 遮挡检测（已跳过 Sprite/Line/透明楼板，零异常）
          if (doRaycast && !isCard && occluders.length > 0) {
            dir.copy(entry.anchor).sub(camera.position);
            const dist = dir.length();
            if (dist > 0.2) {
              dir.divideScalar(dist);
              raycaster.set(camera.position, dir);
              raycaster.far = Math.max(0.1, dist - 0.55);
              hits.length = 0;
              raycaster.intersectObjects(occluders, false, hits);
              if (hits.length > 0) {
                targetOpacity = 0.0;
              }
            }
          }

          if (targetOpacity > 0.1) {
            placedNdc.push({ x: ndc.x, y: ndc.y, radiusX: rx, radiusY: ry });
          }
        }
      }

      entry.opacity = THREE.MathUtils.lerp(entry.opacity, targetOpacity, Math.min(1, dt * 10));
      entry.material.opacity = entry.opacity;
      entry.sprite.visible = entry.opacity > 0.04;
    }
  });

  if (!showCallouts) return null;

  const { plant } = telemetry;
  const { coolingTower, pumps, valves, risers, chillerOffsetX } = CHILLER_LAYOUT;
  const chwDeltaT = Math.max(0, telemetry.chwInTempC - telemetry.chwOutTempC);
  const activeFocus = hoveredComponent ?? selectedComponent;

  const expandedKey: ComponentId | null =
    activeFocus === 'evaporator' ||
    activeFocus === 'condenser' ||
    activeFocus === 'eev' ||
    activeFocus === 'compressor'
      ? 'compressor'
      : activeFocus === 'chw_loop'
        ? 'chw_pump'
        : activeFocus === 'cw_loop'
          ? 'cw_pump'
          : activeFocus;

  const chillerCard = resolveChillerCardContent(activeFocus, telemetry);
  const valveOk = plant.chwValve.isOpen && plant.cwValve.isOpen;
  const towerFault = plant.faultComponentId === 'cooling_tower';

  const items: CalloutItem[] = [
    {
      id: 'compressor',
      code: 'CH-01',
      anchor: [0.25 + chillerOffsetX, 3.02, 0.05],
      badgePos: [0.25 + chillerOffsetX, 3.44, 0.05],
      cardPos: [0.25 + chillerOffsetX, 3.62, 0.05],
      dotColor: chillerCard.alert
        ? '#EF4444'
        : plant.chillerActualRunning
          ? '#10B981'
          : '#64748B',
      title: chillerCard.title,
      primary: chillerCard.primary,
      secondary: chillerCard.secondary,
      alert: chillerCard.alert,
    },
    {
      id: 'valves',
      code: 'V-01',
      anchor: [valves.chw[0], valves.chw[1] + 0.48, valves.chw[2]],
      badgePos: [valves.chw[0], valves.chw[1] + 0.92, valves.chw[2]],
      cardPos: [valves.chw[0], valves.chw[1] + 1.24, valves.chw[2]],
      dotColor: valveOk ? '#10B981' : '#F59E0B',
      title: '电动蝶阀组',
      primary: `CHW ${plant.chwValve.positionPct.toFixed(0)}% · CW ${plant.cwValve.positionPct.toFixed(0)}%`,
      secondary:
        plant.interlock.chwFlowSwitchClosed && plant.interlock.cwFlowSwitchClosed
          ? '双水流开关已闭合'
          : '水流联锁未满足',
      alert:
        plant.interlock.tripReason === 'chw_no_flow' ||
        plant.interlock.tripReason === 'cw_no_flow',
    },
    {
      id: 'chw_pump',
      code: 'CHWP',
      anchor: [pumps.chw[0], 0.88, pumps.chw[2]],
      badgePos: [pumps.chw[0], 1.38, pumps.chw[2]],
      cardPos: [pumps.chw[0], 1.74, pumps.chw[2]],
      dotColor: plant.chwPump.running ? '#38BDF8' : '#64748B',
      title: '冷冻水泵',
      primary: `${plant.chwPump.freqHz.toFixed(0)} Hz · ${telemetry.chwFlowLs.toFixed(0)} L/s`,
      secondary: `${telemetry.chwInTempC.toFixed(1)}→${telemetry.chwOutTempC.toFixed(1)} °C (ΔT ${chwDeltaT.toFixed(1)})`,
      alert: plant.interlock.tripReason === 'chw_no_flow',
    },
    {
      id: 'cw_pump',
      code: 'CWP',
      anchor: [pumps.cw[0], 0.88, pumps.cw[2]],
      badgePos: [pumps.cw[0], 1.38, pumps.cw[2]],
      cardPos: [pumps.cw[0], 1.74, pumps.cw[2]],
      dotColor: plant.cwPump.running ? '#10B981' : '#64748B',
      title: '冷却水泵',
      primary: `${plant.cwPump.freqHz.toFixed(0)} Hz · ${telemetry.cwFlowLs.toFixed(0)} L/s`,
      secondary: `供 ${telemetry.cwInTempC.toFixed(1)} °C · 功 ${plant.cwPump.powerKw.toFixed(1)} kW`,
      alert: plant.interlock.tripReason === 'cw_no_flow',
    },
    {
      id: 'cooling_tower',
      code: 'CT-01',
      anchor: [coolingTower.center[0], coolingTower.center[1] + 3.25, coolingTower.center[2] + 1.1],
      badgePos: [coolingTower.center[0], coolingTower.center[1] + 3.62, coolingTower.center[2] + 1.15],
      cardPos: [coolingTower.center[0], coolingTower.center[1] + 3.78, coolingTower.center[2] + 1.15],
      dotColor: towerFault
        ? '#EF4444'
        : plant.coolingTower.running
          ? '#10B981'
          : '#64748B',
      title: towerFault ? '屋顶冷却塔 · 风机故障' : '屋顶冷却塔',
      primary: `${plant.coolingTower.fanFreqHz.toFixed(0)} Hz · 出水 ${telemetry.cwInTempC.toFixed(1)} °C`,
      secondary: `湿球 ${plant.outdoorWetBulbC.toFixed(1)} °C · 冷幅 ${plant.coolingTower.approachC.toFixed(1)} °C`,
      alert: towerFault || plant.interlock.isHighPressureAlarm,
    },
  ];

  return (
    <group name="floating-callouts">
      {items.map((item) => (
        <DeviceCalloutSprite
          key={item.id}
          item={item}
          expanded={expandedKey === item.id}
          onSelect={(id) => onSelectComponent(selectedComponent === id ? null : id)}
          onHover={(id) => onHoverComponent?.(id)}
          registryRef={registryRef}
        />
      ))}

      {/* 室外裙楼外墙爬升立管流向指示标牌（居中于室外管廊，不靠边缘不裁切） */}
      <RiserFlowSprite
        id="riser-supply"
        label="↑ 冷却供水"
        color={MEDIA_COLORS.cwOut}
        position={[risers.supplyHot[0] - 0.15, 4.15, risers.supplyHot[2] + 0.55]}
        registryRef={registryRef}
      />
      <RiserFlowSprite
        id="riser-return"
        label="↓ 冷却回水"
        color={MEDIA_COLORS.cwIn}
        position={[risers.returnCold[0] - 0.15, 2.35, risers.returnCold[2] + 0.55]}
        registryRef={registryRef}
      />
    </group>
  );
}
