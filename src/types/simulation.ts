/**
 * 商业制冷机房（主机 + 水泵 + 电动阀 + 冷却塔）完整闭环仿真全局共享类型契约
 * 所有子模块（热力学引擎、3D 机房场景、2D P&ID/压焓图、HMI 界面）均须严格对齐本文件接口。
 */

export type ComponentId =
  | 'compressor'
  | 'condenser'
  | 'eev'
  | 'evaporator'
  | 'chw_loop'
  | 'cw_loop'
  | 'chw_pump'
  | 'cw_pump'
  | 'cooling_tower'
  | 'valves';

export type ControlMode = 'auto' | 'manual';
export type ViewMode = 'split' | '3d' | '2d';
export type CameraPreset = 'overview' | 'chiller' | 'pumps' | 'tower';
export type PlantAutoAction = 'run' | 'stop';
export type FaultMode = 'none' | 'surge' | 'condenser_fouling' | 'tower_fan_fault';

export type RefrigerantPhase =
  | 'vapor'
  | 'superheated'
  | 'liquid'
  | 'subcooled'
  | 'two-phase';

export interface CycleStatePoint {
  id: 1 | 2 | 3 | 4;
  label: string;
  pressureKpa: number; // 绝对压力 kPa
  tempC: number; // 温度 °C
  enthalpyKjKg: number; // 比焓 kJ/kg
  quality: number | null; // 两相干度 0~1（单相为 null）
  phase: RefrigerantPhase;
}

export interface SaturationDomePoint {
  tempC: number;
  pressureKpa: number;
  hfKjKg: number; // 饱和液比焓 kJ/kg
  hgKjKg: number; // 饱和气比焓 kJ/kg
}

export interface ValveState {
  commandOpen: boolean;
  positionPct: number; // 0~100%
  isOpen: boolean; // >= 95% 开到位
  isClosed: boolean; // <= 5% 关到位
}

export interface PumpState {
  commandRun: boolean;
  running: boolean;
  freqHz: number; // 0 或 30~50 Hz
  flowLs: number; // L/s
  headM: number; // 扬程 m
  powerKw: number; // 轴/输入功率 kW
}

export interface CoolingTowerState {
  commandRun: boolean;
  running: boolean;
  fanFreqHz: number; // 0~50 Hz
  fanPowerKw: number; // 风机功率 kW
  approachC: number; // 冷幅 Approach = cwInTempC - outdoorWetBulbC
  rangeC: number; // 温差 Range = cwOutTempC - cwInTempC
  heatRejectionKw: number; // 冷却塔实时散热量 kW
}

export type PlantSequencePhase =
  | 'idle'
  | 'starting_valves'
  | 'starting_pumps'
  | 'verifying_flow'
  | 'starting_tower'
  | 'starting_chiller'
  | 'running'
  | 'stopping_chiller'
  | 'stopping_tower'
  | 'stopping_pumps'
  | 'stopping_valves'
  | 'tripped';

export type ProtectionTripReason =
  | 'none'
  | 'chw_no_flow'
  | 'cw_no_flow'
  | 'high_pressure';

export interface InterlockStatus {
  chwFlowSwitchClosed: boolean;
  cwFlowSwitchClosed: boolean;
  flowStableSec: number; // 双水流开关连续闭合秒数（>= 3.0s 满足联锁）
  flowConfirmed: boolean;
  canStartChiller: boolean;
  missingConditions: string[]; // 缺失的开机联锁前置条件
  chillerStartBlockedReason: string | null; // 手动点启主机被拦截原因
  tripReason: ProtectionTripReason;
  tripMessage: string | null;
  isHighPressureAlarm: boolean;
}

export interface PlantTelemetry {
  sequencePhase: PlantSequencePhase;
  sequenceLabel: string;
  sequenceStepIndex: number;
  sequenceStepTotal: number;
  outdoorWetBulbC: number;
  chwValve: ValveState;
  cwValve: ValveState;
  chwPump: PumpState;
  cwPump: PumpState;
  coolingTower: CoolingTowerState;
  interlock: InterlockStatus;
  totalPlantPowerKw: number; // 主机 + CHWP + CWP + CT 风机总功耗 kW
  plantCop: number; // 整机房综合能效 Plant COP
  chillerActualRunning: boolean; // 经联锁与保护校验后的主机实际运行状态
  // 故障演练联动状态
  activeFault: FaultMode;
  faultLabel: string | null;
  faultComponentId: ComponentId | null;
  condenserFoulingFactor: number; // 0 = 清洁，0.65 = 严重结垢
}

export interface SimulationControls {
  running: boolean; // 手动模式下为主机启停指令；自动模式下随自动启停时序联动
  controlMode: ControlMode;
  plantAutoAction: PlantAutoAction; // 自动模式一键开机/一键停机指令
  buildingLoadPct: number; // 建筑冷负荷 20~110%
  chwSetpointC: number; // 冷冻水出水设定 5~12°C
  outdoorWetBulbC: number; // 室外湿球温度 15~30°C
  /** @deprecated 仅保留给旧单机单元测试覆写冷却水进水温度，UI 与闭环模式不直接设定 */
  cwInletTempC?: number;
  manualIgvPct: number; // 手动导叶开度 15~100%
  manualFreqHz: number; // 手动压缩机频率 30~60Hz
  // 手动模式（Manual Override）外围设备独立手操控制
  manualChwValveOpen: boolean;
  manualCwValveOpen: boolean;
  manualChwPumpRun: boolean;
  manualChwPumpFreqHz: number; // 30~50Hz
  manualCwPumpRun: boolean;
  manualCwPumpFreqHz: number; // 30~50Hz
  manualTowerFanRun: boolean;
  manualTowerFanFreqHz: number; // 0~50Hz
  activeFault?: FaultMode; // 故障演练注入模式（缺省为 'none'）
  simSpeed: 1 | 2 | 5; // 仿真时间倍率
}

export interface SimulationTelemetry {
  timestampSec: number;
  evapTempC: number;
  evapPressureKpa: number;
  condTempC: number;
  condPressureKpa: number;
  superheatC: number;
  subcoolingC: number;
  chwInTempC: number;
  chwOutTempC: number;
  chwFlowLs: number;
  cwInTempC: number;
  cwOutTempC: number;
  cwFlowLs: number;
  coolingCapacityKw: number;
  coolingCapacityRt: number;
  compressorPowerKw: number;
  condenserHeatKw: number;
  cop: number;
  refrigerantMassFlowKgs: number;
  igvOpeningPct: number;
  compressorFreqHz: number;
  compressorRpm: number;
  eevOpeningPct: number;
  pressureRatio: number;
  isentropicEfficiency: number;
  surgeMarginPct: number; // 喘振裕度 %（< 15% 告警）
  isSurgeWarning: boolean;
  points: [CycleStatePoint, CycleStatePoint, CycleStatePoint, CycleStatePoint];
  plant: PlantTelemetry;
}

export interface SolverInternalState {
  telemetry: SimulationTelemetry;
  pidIntegral: number;
  lastError: number;
  sequencePhase: PlantSequencePhase;
  phaseTimerSec: number;
  flowStableSec: number;
  tripReason: ProtectionTripReason;
  tripMessage: string | null;
}

export interface HistorySample {
  timestampSec: number;
  cop: number;
  plantCop: number;
  coolingCapacityRt: number;
  compressorPowerKw: number;
  totalPlantPowerKw: number;
  chwOutTempC: number;
  evapPressureKpa: number;
  condPressureKpa: number;
}

export const DEFAULT_CONTROLS: SimulationControls = {
  running: true,
  controlMode: 'auto',
  plantAutoAction: 'run',
  buildingLoadPct: 80,
  chwSetpointC: 7.0,
  outdoorWetBulbC: 25.5,
  manualIgvPct: 75,
  manualFreqHz: 50,
  manualChwValveOpen: true,
  manualCwValveOpen: true,
  manualChwPumpRun: true,
  manualChwPumpFreqHz: 46,
  manualCwPumpRun: true,
  manualCwPumpFreqHz: 46,
  manualTowerFanRun: true,
  manualTowerFanFreqHz: 42,
  activeFault: 'none',
  simSpeed: 1,
};
