import * as THREE from 'three';
import type { CameraPreset } from '../../types/simulation';

/**
 * 方案 A：左右分开错层建筑布局基准坐标（单位：米，地面 y = 0）
 * - 左侧主区：半剖切敞顶室内制冷机房（X ∈ [-4.45, +5.85]，Z ∈ [-3.65, +3.65]）
 * - 右侧独立区：现代商业裙楼与室外屋顶冷却塔平台（X ∈ [+7.40, +12.20]，屋面 Y = 2.85）
 */
export const CHILLER_LAYOUT = {
  // 主机整体 X 偏移（将离心主机居中于左侧室内机房左半区，右侧留出宽敞检修通道）
  chillerOffsetX: -0.95,

  // 左侧半剖切敞顶室内机房
  indoorRoom: {
    centerX: 0.7,
    centerZ: 0.0,
    width: 10.3, // x ∈ [-4.45, +5.85]
    depth: 7.3, // z ∈ [-3.65, +3.65]
    wallHeight: 3.5,
    rightWallX: 5.85,
  },

  // 右侧独立实心商业裙楼
  podium: {
    centerX: 9.8,
    centerZ: -0.6,
    width: 4.8, // x ∈ [+7.40, +12.20]
    depth: 5.8, // z ∈ [-3.50, +2.30]
    roofY: 2.85,
    leftWallX: 7.4,
  },

  // 蒸发器（主机局部坐标，世界 X = 0 + chillerOffsetX）
  evaporator: {
    center: [0, 1.05, 1.05] as [number, number, number],
    radius: 0.62,
    length: 4.2,
    waterboxLength: 0.34,
  },
  // 冷凝器（主机局部坐标）
  condenser: {
    center: [0, 1.05, -1.05] as [number, number, number],
    radius: 0.58,
    length: 4.2,
    waterboxLength: 0.34,
  },
  // 离心式压缩机（主机局部坐标）
  compressor: {
    voluteCenter: [-0.35, 2.55, 0.05] as [number, number, number],
    igvCenter: [-0.78, 2.55, 0.05] as [number, number, number],
    motorCenter: [0.92, 2.55, 0.05] as [number, number, number],
  },
  // 电子膨胀阀（主机局部坐标）
  eev: {
    center: [0.68, 0.64, 0.0] as [number, number, number],
  },
  // 本地电控柜（主机局部坐标）
  controlPanel: {
    center: [-2.18, 1.28, 1.92] as [number, number, number],
  },

  // 电动隔离蝶阀（世界坐标，紧接主机右侧进水法兰 x = -0.95 + 3.45 = 2.50）
  valves: {
    chw: [2.5, 0.8, 1.05] as [number, number, number],
    cw: [2.5, 0.8, -1.05] as [number, number, number],
  },
  // 冷冻/冷却变频水泵组（世界坐标，室内右侧泵区）
  pumps: {
    chw: [4.05, 0, 1.65] as [number, number, number],
    cw: [4.05, 0, -1.65] as [number, number, number],
  },
  // 建筑冷冻水分/集水器立管（世界坐标，室内右前侧）
  chwHeader: {
    center: [5.15, 0, 2.55] as [number, number, number],
  },
  // 室外裙楼左侧外墙垂直冷却水爬升立管（X = 7.12，位于机房右墙 5.85 与裙楼左墙 7.40 之间的室外管廊）
  risers: {
    supplyHot: [7.12, 0, -0.85] as [number, number, number], // 冷凝器 -> 穿墙 -> 外墙爬升 -> 屋顶 CT 顶
    returnCold: [7.12, 0, -1.75] as [number, number, number], // 屋顶 CT 底 -> 外墙垂直下降 -> 穿墙 -> CWP
  },
  // 右侧裙楼室外屋顶冷却塔（世界坐标，Y = 2.85 起）
  coolingTower: {
    center: [9.8, 2.85, -0.6] as [number, number, number],
    width: 2.5,
    depth: 2.5,
    height: 3.95,
  },

  // 默认相机（16:9 黄金比例左右错层全景，兼顾左右抽屉居中安全视野）
  camera: {
    position: [4.4, 7.2, 18.6] as [number, number, number],
    target: [3.8, 2.15, -0.4] as [number, number, number],
  },
} as const;

/**
 * 3D 视口 4 组快捷视角预设
 */
export const CAMERA_PRESETS: Record<
  CameraPreset,
  {
    label: string;
    position: [number, number, number];
    target: [number, number, number];
  }
> = {
  overview: {
    label: '机房全景',
    position: [4.4, 7.2, 18.6],
    target: [3.8, 2.15, -0.4],
  },
  chiller: {
    label: '聚焦主机',
    position: [3.4, 3.1, 5.8],
    target: [-0.95, 1.38, 0.1],
  },
  pumps: {
    label: '聚焦水泵机组',
    position: [4.6, 3.0, 5.2],
    target: [3.55, 0.88, 0.15],
  },
  tower: {
    label: '聚焦冷却塔',
    position: [13.4, 8.8, 5.6],
    target: [9.8, 4.9, -0.6],
  },
};

/**
 * 低饱和工业标准管路介质色标
 */
export const MEDIA_COLORS = {
  chw: '#4A8CB8', // 冷冻水（低饱和冰蓝）
  cwIn: '#3D9488', // 冷却水回水/进主机（低饱和工业青绿）
  cwOut: '#B8784E', // 冷却水供水/上冷却塔（低饱和暖灰橙）
  dischargeGas: '#C96A3B', // 高压高温排气（工业暖橙）
  liquidRefrig: '#B5843A', // 高压液态冷媒（哑光琥珀）
  twoPhaseRefrig: '#5A89A3', // 低压两相冷媒（工业蓝青）
  suctionVapor: '#4E8A9E', // 低压吸气冷媒（低饱和青蓝）
} as const;

/**
 * 构造主机局部冷媒管路与跨区世界坐标水路三维样条路径
 * - suctionCurve / dischargeCurve / liquidCurve / twoPhaseCurve 为主机局部坐标（供 ChillerAssembly 内管路使用）
 * - worldSuctionCurve / worldDischargeCurve / worldLiquidCurve / worldTwoPhaseCurve 为世界坐标（供 FlowParticles 使用）
 */
export function createChillerCurves() {
  const ox = CHILLER_LAYOUT.chillerOffsetX; // -0.95
  const roofY = CHILLER_LAYOUT.podium.roofY; // 2.85

  const shiftPoints = (pts: THREE.Vector3[], dx: number) =>
    pts.map((p) => new THREE.Vector3(p.x + dx, p.y, p.z));

  const suctionPts = [
    new THREE.Vector3(-1.35, 1.62, 1.05),
    new THREE.Vector3(-1.35, 2.28, 1.05),
    new THREE.Vector3(-1.32, 2.55, 0.52),
    new THREE.Vector3(-1.18, 2.55, 0.05),
    new THREE.Vector3(-0.92, 2.55, 0.05),
  ];
  const dischargePts = [
    new THREE.Vector3(-0.35, 2.98, -0.05),
    new THREE.Vector3(-0.35, 3.12, -0.62),
    new THREE.Vector3(-0.35, 2.58, -1.05),
    new THREE.Vector3(-0.35, 1.62, -1.05),
  ];
  const liquidPts = [
    new THREE.Vector3(0.68, 0.48, -1.05),
    new THREE.Vector3(0.68, 0.42, -0.62),
    new THREE.Vector3(0.68, 0.56, -0.18),
    new THREE.Vector3(0.68, 0.62, -0.06),
  ];
  const twoPhasePts = [
    new THREE.Vector3(0.68, 0.62, 0.06),
    new THREE.Vector3(0.68, 0.54, 0.35),
    new THREE.Vector3(0.68, 0.42, 0.72),
    new THREE.Vector3(0.68, 0.46, 1.05),
  ];

  // 主机局部冷媒曲线（用于 ChillerAssembly 内部）
  const suctionCurve = new THREE.CatmullRomCurve3(suctionPts);
  const dischargeCurve = new THREE.CatmullRomCurve3(dischargePts);
  const liquidCurve = new THREE.CatmullRomCurve3(liquidPts);
  const twoPhaseCurve = new THREE.CatmullRomCurve3(twoPhasePts);

  // 世界坐标冷媒曲线（用于 FlowParticles）
  const worldSuctionCurve = new THREE.CatmullRomCurve3(shiftPoints(suctionPts, ox));
  const worldDischargeCurve = new THREE.CatmullRomCurve3(shiftPoints(dischargePts, ox));
  const worldLiquidCurve = new THREE.CatmullRomCurve3(shiftPoints(liquidPts, ox));
  const worldTwoPhaseCurve = new THREE.CatmullRomCurve3(shiftPoints(twoPhasePts, ox));

  // 5. 室内冷冻水回水管：分集水器 -> CHWP -> CHW-V1 -> 蒸发器进水
  const chwReturnPipe = new THREE.CatmullRomCurve3([
    new THREE.Vector3(5.15, 0.58, 2.55),
    new THREE.Vector3(4.85, 0.58, 2.05),
    new THREE.Vector3(4.48, 0.58, 1.65),
    new THREE.Vector3(3.78, 0.8, 1.65),
    new THREE.Vector3(3.15, 0.8, 1.05),
    new THREE.Vector3(2.5, 0.8, 1.05),
  ]);

  // 6. 室内冷冻水供水管：蒸发器出水 -> 分集水器
  const chwSupplyPipe = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.5, 1.3, 1.05),
    new THREE.Vector3(3.95, 1.3, 1.05),
    new THREE.Vector3(4.75, 1.3, 1.95),
    new THREE.Vector3(5.15, 1.3, 2.55),
  ]);

  // 7. 室内冷冻水完整闭环粒子路径
  const chwCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(5.15, 0.58, 2.55),
    new THREE.Vector3(4.48, 0.58, 1.65),
    new THREE.Vector3(3.78, 0.8, 1.65),
    new THREE.Vector3(2.5, 0.8, 1.05),
    new THREE.Vector3(1.43, 0.8, 1.05),
    new THREE.Vector3(-0.95, 0.82, 1.05),
    new THREE.Vector3(-3.17, 0.9, 1.05),
    new THREE.Vector3(-3.17, 1.24, 1.05),
    new THREE.Vector3(-0.95, 1.28, 1.05),
    new THREE.Vector3(1.43, 1.3, 1.05),
    new THREE.Vector3(3.95, 1.3, 1.05),
    new THREE.Vector3(5.15, 1.3, 2.55),
  ]);

  // 8. 跨区冷却水回水管（青绿低温：右侧裙楼屋顶 CT 底部集水盘 -> 左侧外墙垂直下降 -> 穿右隔墙套管 -> 室内 CWP -> CW-V1 -> 冷凝器进水）
  const cwSupplyPipe = new THREE.CatmullRomCurve3([
    new THREE.Vector3(8.52, roofY + 0.52, -1.55),
    new THREE.Vector3(7.32, roofY + 0.52, -1.75),
    new THREE.Vector3(7.12, roofY + 0.25, -1.75),
    new THREE.Vector3(7.12, 1.75, -1.75),
    new THREE.Vector3(7.12, 0.72, -1.75),
    new THREE.Vector3(6.85, 0.58, -1.75),
    new THREE.Vector3(5.85, 0.58, -1.75), // 穿过右隔墙套管
    new THREE.Vector3(4.52, 0.58, -1.65),
    new THREE.Vector3(3.78, 0.8, -1.65),
    new THREE.Vector3(3.15, 0.8, -1.05),
    new THREE.Vector3(2.5, 0.8, -1.05),
  ]);

  // 9. 跨区冷却水供水管（暖灰橙高温：室内冷凝器出水 -> 水平穿右隔墙套管 -> 室外裙楼外墙垂直爬升 -> 屋顶 CT 顶部布水口）
  const cwReturnPipe = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.5, 1.3, -1.05),
    new THREE.Vector3(4.5, 1.3, -0.95),
    new THREE.Vector3(5.85, 1.3, -0.85), // 穿过右隔墙套管
    new THREE.Vector3(6.92, 1.3, -0.85),
    new THREE.Vector3(7.12, 1.55, -0.85),
    new THREE.Vector3(7.12, 3.6, -0.85),
    new THREE.Vector3(7.12, roofY + 2.55, -0.85),
    new THREE.Vector3(7.35, roofY + 2.76, -0.7),
    new THREE.Vector3(8.56, roofY + 2.76, -0.6),
  ]);

  // 10. 跨区冷却水完整闭环粒子路径
  const cwCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(8.52, roofY + 0.52, -1.55),
    new THREE.Vector3(7.12, roofY + 0.25, -1.75),
    new THREE.Vector3(7.12, 1.75, -1.75),
    new THREE.Vector3(7.12, 0.65, -1.75),
    new THREE.Vector3(5.85, 0.58, -1.75),
    new THREE.Vector3(4.52, 0.58, -1.65),
    new THREE.Vector3(3.78, 0.8, -1.65),
    new THREE.Vector3(2.5, 0.8, -1.05),
    new THREE.Vector3(1.43, 0.8, -1.05),
    new THREE.Vector3(-0.95, 0.84, -1.05),
    new THREE.Vector3(-3.17, 0.92, -1.05),
    new THREE.Vector3(-3.17, 1.22, -1.05),
    new THREE.Vector3(-0.95, 1.26, -1.05),
    new THREE.Vector3(1.43, 1.3, -1.05),
    new THREE.Vector3(4.5, 1.3, -0.95),
    new THREE.Vector3(5.85, 1.3, -0.85),
    new THREE.Vector3(7.12, 1.55, -0.85),
    new THREE.Vector3(7.12, 3.6, -0.85),
    new THREE.Vector3(7.12, roofY + 2.55, -0.85),
    new THREE.Vector3(8.56, roofY + 2.76, -0.6),
  ]);

  return {
    suctionCurve,
    dischargeCurve,
    liquidCurve,
    twoPhaseCurve,
    worldSuctionCurve,
    worldDischargeCurve,
    worldLiquidCurve,
    worldTwoPhaseCurve,
    chwReturnPipe,
    chwSupplyPipe,
    chwCurve,
    cwSupplyPipe,
    cwReturnPipe,
    cwCurve,
  };
}
