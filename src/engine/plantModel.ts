import type {
  ComponentId,
  CoolingTowerState,
  FaultMode,
  InterlockStatus,
  PlantSequencePhase,
  ProtectionTripReason,
  PumpState,
  SimulationControls,
  ValveState,
} from '../types/simulation';

/** 水的定压比热容 kJ/(kg·K) */
export const WATER_CP_KJ_KG_K = 4.186;

/** 冷冻水泵 CHWP 额定参数 (50Hz) */
export const CHWP_RATED_FREQ_HZ = 50.0;
export const CHWP_RATED_FLOW_LS = 168.03;
export const CHWP_RATED_HEAD_M = 32.0;
export const CHWP_RATED_POWER_KW = 62.0;
export const CHW_FLOW_SWITCH_THRESHOLD_LS = 35.0;

/** 冷却水泵 CWP 额定参数 (50Hz) */
export const CWP_RATED_FREQ_HZ = 50.0;
export const CWP_RATED_FLOW_LS = 205.0;
export const CWP_RATED_HEAD_M = 28.0;
export const CWP_RATED_POWER_KW = 66.0;
export const CW_FLOW_SWITCH_THRESHOLD_LS = 45.0;

/** 逆流式冷却塔 CT 额定参数 (50Hz) */
export const TOWER_RATED_FREQ_HZ = 50.0;
export const TOWER_RATED_FAN_POWER_KW = 30.0;
/** 冷却塔设计散热系数 UA [kW/K]（满负荷 4100kW、进塔 34.8°C / 湿球 25.5°C -> ΔT=9.3K） */
const TOWER_DESIGN_UA_KW_PER_K = 441.0;
/** 冷却水池及管路等效热容 [kJ/K]（约 14s 满流量水容积热容） */
const CW_LOOP_THERMAL_CAP_KJ_PER_K = CWP_RATED_FLOW_LS * WATER_CP_KJ_KG_K * 14.0;

/** 联锁与保护阈值 */
export const FLOW_CONFIRM_DURATION_SEC = 3.0;
export const HIGH_PRESSURE_ALARM_KPA = 1350.0;
export const HIGH_PRESSURE_TRIP_KPA = 1450.0;
const VALVE_STROKE_RATE_PCT_PER_SEC = 50.0; // 2.0s 全行程
const TAU_PUMP_FREQ_SEC = 0.8;
const TAU_FAN_FREQ_SEC = 1.0;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function lag(current: number, target: number, dtSec: number, tauSec: number): number {
  if (!Number.isFinite(current)) return target;
  if (tauSec <= 0 || dtSec <= 0) return target;
  const alpha = 1 - Math.exp(-dtSec / tauSec);
  return current + alpha * (target - current);
}

/**
 * 电动隔离蝶阀状态更新（线性行程 2s 全开/全关）
 */
export function stepValve(prev: ValveState, commandOpen: boolean, dtSec: number): ValveState {
  const target = commandOpen ? 100 : 0;
  const maxStep = VALVE_STROKE_RATE_PCT_PER_SEC * Math.max(0, dtSec);
  const diff = target - prev.positionPct;
  const nextPos =
    Math.abs(diff) <= maxStep
      ? target
      : prev.positionPct + Math.sign(diff) * maxStep;
  const positionPct = clamp(nextPos, 0, 100);

  return {
    commandOpen,
    positionPct,
    isOpen: positionPct >= 95,
    isClosed: positionPct <= 5,
  };
}

/**
 * 蝶阀流通系数（<=5% 关到位时流量归零）
 */
function valveFlowTransmission(positionPct: number): number {
  if (positionPct <= 5) return 0;
  return Math.pow(clamp((positionPct - 5) / 95, 0, 1), 0.7);
}

/**
 * 变频水泵物理模型（泵相似律：Q ∝ f/50, H ∝ (f/50)^2, P ∝ (f/50)^3；关阀闷泵流量≈0）
 */
export function stepPump(
  prev: PumpState,
  commandRun: boolean,
  targetFreqHz: number,
  valve: ValveState,
  ratedFlowLs: number,
  ratedHeadM: number,
  ratedPowerKw: number,
  dtSec: number,
): PumpState {
  const safeTargetFreq = commandRun ? clamp(targetFreqHz, 30, 50) : 0;
  let freqHz = lag(prev.freqHz, safeTargetFreq, dtSec, TAU_PUMP_FREQ_SEC);
  if (!commandRun && freqHz < 0.3) {
    freqHz = 0;
  }

  const running = freqHz >= 1.0;
  const ratio = freqHz / 50.0;
  const transmission = valveFlowTransmission(valve.positionPct);

  const flowLs = running ? ratedFlowLs * ratio * transmission : 0;
  const headM = running ? ratedHeadM * ratio * ratio : 0;
  // 阀全开时严格遵循立方律；关阀闷泵时轴功率回落至约 35% 闭死功率
  const powerKw = running
    ? ratedPowerKw * Math.pow(ratio, 3) * (0.35 + 0.65 * transmission)
    : 0;

  return {
    commandRun,
    running,
    freqHz,
    flowLs,
    headM,
    powerKw,
  };
}

/**
 * 故障演练模式元数据映射
 */
export function getFaultMeta(activeFault: FaultMode): {
  activeFault: FaultMode;
  faultLabel: string | null;
  faultComponentId: ComponentId | null;
  condenserFoulingFactor: number;
} {
  switch (activeFault) {
    case 'surge':
      return {
        activeFault: 'surge',
        faultLabel: '故障演练：压缩机喘振告警',
        faultComponentId: 'compressor',
        condenserFoulingFactor: 0,
      };
    case 'condenser_fouling':
      return {
        activeFault: 'condenser_fouling',
        faultLabel: '故障演练：冷凝器传热管结垢',
        faultComponentId: 'condenser',
        condenserFoulingFactor: 0.65,
      };
    case 'tower_fan_fault':
      return {
        activeFault: 'tower_fan_fault',
        faultLabel: '故障演练：屋顶冷却塔风机故障',
        faultComponentId: 'cooling_tower',
        condenserFoulingFactor: 0,
      };
    case 'none':
    default:
      return {
        activeFault: 'none',
        faultLabel: null,
        faultComponentId: null,
        condenserFoulingFactor: 0,
      };
  }
}

/**
 * 逆流式冷却塔模型：基于湿球温度、风机频率与冷却水流量的真实蒸发散热热平衡
 */
export function stepCoolingTower(
  prevTower: CoolingTowerState,
  commandRun: boolean,
  targetFanFreqHz: number,
  outdoorWetBulbC: number,
  cwInTempCPrev: number,
  cwOutTempCPrev: number,
  cwFlowLs: number,
  condenserHeatKw: number,
  overrideCwInletTempC: number | undefined,
  dtSec: number,
  isFanFault = false,
): {
  coolingTower: CoolingTowerState;
  nextCwInTempC: number;
} {
  let fanFreqHz: number;
  let running: boolean;
  let effectiveCommandRun: boolean;

  if (isFanFault) {
    // 屋顶冷却塔风机失电卡停故障：无论自动还是手动均强制 0Hz 停转
    fanFreqHz = 0;
    running = false;
    effectiveCommandRun = false;
  } else {
    effectiveCommandRun = commandRun;
    const safeTargetFreq = commandRun ? clamp(targetFanFreqHz, 0, 50) : 0;
    fanFreqHz = lag(prevTower.fanFreqHz, safeTargetFreq, dtSec, TAU_FAN_FREQ_SEC);
    if (!commandRun && fanFreqHz < 0.3) {
      fanFreqHz = 0;
    }
    running = fanFreqHz >= 0.5;
  }

  const fanRatio = clamp(fanFreqHz / TOWER_RATED_FREQ_HZ, 0, 1);
  const fanPowerKw = running ? TOWER_RATED_FAN_POWER_KW * Math.pow(fanRatio, 3) : 0;

  // 风机停机时仅保留 ~8% 自然通风对流散热
  const airEffectiveness = 0.08 + 0.92 * Math.pow(fanRatio, 0.85);
  const waterFactor =
    cwFlowLs > 1 ? Math.pow(clamp(cwFlowLs / CWP_RATED_FLOW_LS, 0, 1.15), 0.6) : 0;

  const drivingTempDiff = Math.max(0, cwOutTempCPrev - outdoorWetBulbC);
  const rawRejectionKw =
    TOWER_DESIGN_UA_KW_PER_K * airEffectiveness * waterFactor * drivingTempDiff;
  // 冷却水出塔温度物理上无法低于湿球温度 + 1.0°C
  const maxPhysicalRejectionKw =
    cwFlowLs > 1
      ? cwFlowLs * WATER_CP_KJ_KG_K * Math.max(0, cwOutTempCPrev - (outdoorWetBulbC + 1.0))
      : 0;
  const heatRejectionKw = Math.min(rawRejectionKw, maxPhysicalRejectionKw);

  let nextCwInTempC: number;
  if (overrideCwInletTempC !== undefined && Number.isFinite(overrideCwInletTempC)) {
    // 兼容旧单机单元测试直接指定冷却水进水温度
    nextCwInTempC = lag(cwInTempCPrev, clamp(overrideCwInletTempC, 15, 48), dtSec, 4.0);
  } else if (cwFlowLs < 5 && condenserHeatKw < 1) {
    // 停机无循环时冷却水池缓慢趋近室外湿球 + 2°C
    nextCwInTempC = lag(cwInTempCPrev, outdoorWetBulbC + 2.0, dtSec, 25.0);
  } else {
    const dTemp = ((condenserHeatKw - heatRejectionKw) / CW_LOOP_THERMAL_CAP_KJ_PER_K) * dtSec;
    nextCwInTempC = clamp(cwInTempCPrev + dTemp, outdoorWetBulbC + 1.0, 56.0);
  }

  const approachC = Math.max(0, nextCwInTempC - outdoorWetBulbC);
  const rangeC = Math.max(0, cwOutTempCPrev - nextCwInTempC);

  return {
    coolingTower: {
      commandRun: effectiveCommandRun,
      running,
      fanFreqHz,
      fanPowerKw,
      approachC,
      rangeC,
      heatRejectionKw,
    },
    nextCwInTempC,
  };
}

/**
 * 计算自动模式下水泵与冷却塔风机的联动目标频率
 */
export function computeAutoPeripheralFreqs(
  buildingLoadPct: number,
  outdoorWetBulbC: number,
): {
  chwPumpFreqHz: number;
  cwPumpFreqHz: number;
  towerFanFreqHz: number;
} {
  const loadFrac = clamp(buildingLoadPct / 100, 0.2, 1.1);
  const wbFactor = clamp((outdoorWetBulbC - 20) / 10, 0, 1);
  return {
    chwPumpFreqHz: clamp(32 + loadFrac * 18, 30, 50),
    cwPumpFreqHz: clamp(32 + loadFrac * 18, 30, 50),
    towerFanFreqHz: clamp(22 + loadFrac * 24 + wbFactor * 6, 20, 50),
  };
}

/**
 * 时序阶段中文文案与进度索引映射
 */
export function getSequencePhaseMeta(phase: PlantSequencePhase): {
  label: string;
  stepIndex: number;
  stepTotal: number;
} {
  switch (phase) {
    case 'idle':
      return { label: '机房待机', stepIndex: 0, stepTotal: 5 };
    case 'starting_valves':
      return { label: '开机 1/5：开启双电动蝶阀', stepIndex: 1, stepTotal: 5 };
    case 'starting_pumps':
      return { label: '开机 2/5：启动冷冻/冷却水泵', stepIndex: 2, stepTotal: 5 };
    case 'verifying_flow':
      return { label: '开机 3/5：校验双水流开关稳流 (3s)', stepIndex: 3, stepTotal: 5 };
    case 'starting_tower':
      return { label: '开机 4/5：启动冷却塔风机', stepIndex: 4, stepTotal: 5 };
    case 'starting_chiller':
      return { label: '开机 5/5：启动离心制冷主机', stepIndex: 5, stepTotal: 5 };
    case 'running':
      return { label: '机房闭环运行中', stepIndex: 5, stepTotal: 5 };
    case 'stopping_chiller':
      return { label: '停机 1/4：离心主机卸载停机', stepIndex: 1, stepTotal: 4 };
    case 'stopping_tower':
      return { label: '停机 2/4：延时停止冷却塔风机', stepIndex: 2, stepTotal: 4 };
    case 'stopping_pumps':
      return { label: '停机 3/4：延时停止双变频水泵', stepIndex: 3, stepTotal: 4 };
    case 'stopping_valves':
      return { label: '停机 4/4：关闭冷冻/冷却电动阀', stepIndex: 4, stepTotal: 4 };
    case 'tripped':
      return { label: '保护跳机锁定（需复位）', stepIndex: 0, stepTotal: 5 };
  }
}

export interface PeripheralCommands {
  chwValveOpen: boolean;
  cwValveOpen: boolean;
  chwPumpRun: boolean;
  chwPumpFreqHz: number;
  cwPumpRun: boolean;
  cwPumpFreqHz: number;
  towerFanRun: boolean;
  towerFanFreqHz: number;
  chillerRequested: boolean;
}

/**
 * 根据控制模式与当前时序阶段决定各外围设备的控制指令
 */
export function resolvePeripheralCommands(
  controls: SimulationControls,
  phase: PlantSequencePhase,
): PeripheralCommands {
  const autoFreqs = computeAutoPeripheralFreqs(controls.buildingLoadPct, controls.outdoorWetBulbC);

  if (controls.controlMode === 'manual') {
    return {
      chwValveOpen: controls.manualChwValveOpen,
      cwValveOpen: controls.manualCwValveOpen,
      chwPumpRun: controls.manualChwPumpRun,
      chwPumpFreqHz: clamp(controls.manualChwPumpFreqHz, 30, 50),
      cwPumpRun: controls.manualCwPumpRun,
      cwPumpFreqHz: clamp(controls.manualCwPumpFreqHz, 30, 50),
      towerFanRun: controls.manualTowerFanRun,
      towerFanFreqHz: clamp(controls.manualTowerFanFreqHz, 0, 50),
      chillerRequested: controls.running,
    };
  }

  // 自动模式根据当前时序阶段输出各设备指令
  switch (phase) {
    case 'idle':
    case 'stopping_valves':
      return {
        chwValveOpen: false,
        cwValveOpen: false,
        chwPumpRun: false,
        chwPumpFreqHz: 0,
        cwPumpRun: false,
        cwPumpFreqHz: 0,
        towerFanRun: false,
        towerFanFreqHz: 0,
        chillerRequested: false,
      };
    case 'starting_valves':
    case 'stopping_pumps':
      return {
        chwValveOpen: true,
        cwValveOpen: true,
        chwPumpRun: false,
        chwPumpFreqHz: 0,
        cwPumpRun: false,
        cwPumpFreqHz: 0,
        towerFanRun: false,
        towerFanFreqHz: 0,
        chillerRequested: false,
      };
    case 'starting_pumps':
    case 'verifying_flow':
    case 'stopping_tower':
      return {
        chwValveOpen: true,
        cwValveOpen: true,
        chwPumpRun: true,
        chwPumpFreqHz: Math.max(40, autoFreqs.chwPumpFreqHz),
        cwPumpRun: true,
        cwPumpFreqHz: Math.max(40, autoFreqs.cwPumpFreqHz),
        towerFanRun: false,
        towerFanFreqHz: 0,
        chillerRequested: false,
      };
    case 'starting_tower':
    case 'stopping_chiller':
    case 'tripped':
      return {
        chwValveOpen: true,
        cwValveOpen: true,
        chwPumpRun: true,
        chwPumpFreqHz: autoFreqs.chwPumpFreqHz,
        cwPumpRun: true,
        cwPumpFreqHz: autoFreqs.cwPumpFreqHz,
        towerFanRun: true,
        towerFanFreqHz: Math.max(35, autoFreqs.towerFanFreqHz),
        chillerRequested: false,
      };
    case 'starting_chiller':
    case 'running':
      return {
        chwValveOpen: true,
        cwValveOpen: true,
        chwPumpRun: true,
        chwPumpFreqHz: autoFreqs.chwPumpFreqHz,
        cwPumpRun: true,
        cwPumpFreqHz: autoFreqs.cwPumpFreqHz,
        towerFanRun: true,
        towerFanFreqHz: autoFreqs.towerFanFreqHz,
        chillerRequested: true,
      };
  }
}

/**
 * 评估机房联锁前置条件、稳流计时、开机拦截与运行中保护跳机
 */
export function evaluateInterlockAndSequence(params: {
  controls: SimulationControls;
  prevPhase: PlantSequencePhase;
  prevPhaseTimerSec: number;
  prevFlowStableSec: number;
  prevTripReason: ProtectionTripReason;
  prevTripMessage: string | null;
  wasChillerRunning: boolean;
  compressorFreqHz: number;
  condPressureKpa: number;
  chwValve: ValveState;
  cwValve: ValveState;
  chwPump: PumpState;
  cwPump: PumpState;
  coolingTower: CoolingTowerState;
  dtSec: number;
}): {
  nextPhase: PlantSequencePhase;
  nextPhaseTimerSec: number;
  nextFlowStableSec: number;
  tripReason: ProtectionTripReason;
  tripMessage: string | null;
  chillerActualRunning: boolean;
  interlock: InterlockStatus;
} {
  const {
    controls,
    prevPhase,
    prevPhaseTimerSec,
    prevFlowStableSec,
    wasChillerRunning,
    compressorFreqHz,
    condPressureKpa,
    chwValve,
    cwValve,
    chwPump,
    cwPump,
    coolingTower,
    dtSec,
  } = params;

  let tripReason = params.prevTripReason;
  let tripMessage = params.prevTripMessage;

  // 允许在停机指令下复位跳机状态
  if (tripReason !== 'none' && !controls.running && controls.plantAutoAction === 'stop') {
    tripReason = 'none';
    tripMessage = null;
  }

  // 双水流开关检测与 3.0s 稳流计时
  const chwFlowSwitchClosed = chwPump.flowLs >= CHW_FLOW_SWITCH_THRESHOLD_LS;
  const cwFlowSwitchClosed = cwPump.flowLs >= CW_FLOW_SWITCH_THRESHOLD_LS;
  const nextFlowStableSec =
    chwFlowSwitchClosed && cwFlowSwitchClosed
      ? Math.min(999, prevFlowStableSec + dtSec)
      : 0;
  const flowConfirmed = nextFlowStableSec >= FLOW_CONFIRM_DURATION_SEC;

  // 逐项检查主机开机联锁前置条件
  const missingConditions: string[] = [];
  if (!chwValve.isOpen) missingConditions.push('冷冻电动阀 CHW-V1 未开到位');
  if (!cwValve.isOpen) missingConditions.push('冷却电动阀 CW-V1 未开到位');
  if (!chwPump.running) missingConditions.push('冷冻水泵 CHWP 未运行');
  if (!cwPump.running) missingConditions.push('冷却水泵 CWP 未运行');
  if (!chwFlowSwitchClosed) missingConditions.push('冷冻水流开关 CHW-FS 断开');
  if (!cwFlowSwitchClosed) missingConditions.push('冷却水流开关 CW-FS 断开');
  if (chwFlowSwitchClosed && cwFlowSwitchClosed && !flowConfirmed) {
    missingConditions.push(
      `双水流稳流计时中 (${nextFlowStableSec.toFixed(1)}/${FLOW_CONFIRM_DURATION_SEC.toFixed(1)}s)`,
    );
  }
  if (controls.activeFault === 'tower_fan_fault') {
    missingConditions.push('屋顶冷却塔风机故障停转');
  } else if (!coolingTower.running || coolingTower.fanFreqHz < 10) {
    missingConditions.push('冷却塔风机 CT 未运行或频率 < 10Hz');
  }

  // 运行中异常保护跳机（断流 / 冷凝高压）
  if (wasChillerRunning && tripReason === 'none') {
    if (!chwFlowSwitchClosed) {
      tripReason = 'chw_no_flow';
      tripMessage = '冷冻水断流保护跳机：CHW-FS 水流开关断开，主机已紧急停机';
    } else if (!cwFlowSwitchClosed) {
      tripReason = 'cw_no_flow';
      tripMessage = '冷却水断流保护跳机：CW-FS 水流开关断开，主机已紧急停机';
    } else if (condPressureKpa >= HIGH_PRESSURE_TRIP_KPA) {
      tripReason = 'high_pressure';
      tripMessage = `冷凝高压保护跳机：冷凝压力达 ${condPressureKpa.toFixed(0)} kPa (≥ ${HIGH_PRESSURE_TRIP_KPA} kPa)`;
    }
  }

  const canStartChiller = missingConditions.length === 0 && tripReason === 'none';
  const isHighPressureAlarm =
    condPressureKpa >= HIGH_PRESSURE_ALARM_KPA || tripReason === 'high_pressure';

  // 状态机推进
  let nextPhase: PlantSequencePhase = prevPhase;
  let nextPhaseTimerSec = prevPhaseTimerSec + dtSec;
  let chillerActualRunning = false;
  let chillerStartBlockedReason: string | null = null;

  if (tripReason !== 'none') {
    nextPhase = 'tripped';
    nextPhaseTimerSec = 0;
    chillerActualRunning = false;
    if (controls.running) {
      chillerStartBlockedReason = tripMessage ?? '机组保护跳机锁定，请先复位故障';
    }
  } else if (controls.controlMode === 'manual') {
    if (controls.running) {
      if (wasChillerRunning) {
        chillerActualRunning = true;
        nextPhase = 'running';
      } else if (canStartChiller) {
        chillerActualRunning = true;
        nextPhase = 'running';
      } else {
        chillerActualRunning = false;
        nextPhase = 'idle';
        chillerStartBlockedReason = `联锁条件未满足，禁止启动主机：${missingConditions.join('；')}`;
      }
    } else {
      chillerActualRunning = false;
      nextPhase = 'idle';
    }
    nextPhaseTimerSec = 0;
  } else {
    // 自动模式启停时序状态机
    const wantRun = controls.plantAutoAction === 'run' && controls.running;

    if (wantRun) {
      switch (prevPhase) {
        case 'idle':
        case 'tripped':
        case 'stopping_valves':
        case 'stopping_pumps':
        case 'stopping_tower':
        case 'stopping_chiller':
          nextPhase = 'starting_valves';
          nextPhaseTimerSec = 0;
          break;
        case 'starting_valves':
          if (chwValve.isOpen && cwValve.isOpen) {
            nextPhase = 'starting_pumps';
            nextPhaseTimerSec = 0;
          }
          break;
        case 'starting_pumps':
          if (chwPump.running && cwPump.running && chwPump.freqHz >= 25 && cwPump.freqHz >= 25) {
            nextPhase = 'verifying_flow';
            nextPhaseTimerSec = 0;
          }
          break;
        case 'verifying_flow':
          if (flowConfirmed) {
            nextPhase = 'starting_tower';
            nextPhaseTimerSec = 0;
          }
          break;
        case 'starting_tower':
          if (coolingTower.running && coolingTower.fanFreqHz >= 15) {
            nextPhase = 'starting_chiller';
            nextPhaseTimerSec = 0;
          }
          break;
        case 'starting_chiller':
          if (nextPhaseTimerSec >= 1.5 || compressorFreqHz >= 25) {
            nextPhase = 'running';
            nextPhaseTimerSec = 0;
          }
          break;
        case 'running':
          break;
      }
      chillerActualRunning =
        (nextPhase === 'starting_chiller' || nextPhase === 'running') &&
        (wasChillerRunning || canStartChiller);
    } else {
      // 自动模式一键停机时序：主机卸载 -> 延时2s停塔 -> 延时2s停泵 -> 关双阀 -> idle
      switch (prevPhase) {
        case 'running':
        case 'starting_chiller':
        case 'tripped':
          nextPhase = 'stopping_chiller';
          nextPhaseTimerSec = 0;
          break;
        case 'starting_tower':
          nextPhase = 'stopping_tower';
          nextPhaseTimerSec = 0;
          break;
        case 'starting_pumps':
        case 'verifying_flow':
          nextPhase = 'stopping_pumps';
          nextPhaseTimerSec = 0;
          break;
        case 'starting_valves':
          nextPhase = 'stopping_valves';
          nextPhaseTimerSec = 0;
          break;
        case 'stopping_chiller':
          if (compressorFreqHz <= 0.1) {
            nextPhase = 'stopping_tower';
            nextPhaseTimerSec = 0;
          }
          break;
        case 'stopping_tower':
          if (nextPhaseTimerSec >= 2.0) {
            nextPhase = 'stopping_pumps';
            nextPhaseTimerSec = 0;
          }
          break;
        case 'stopping_pumps':
          if (nextPhaseTimerSec >= 2.0) {
            nextPhase = 'stopping_valves';
            nextPhaseTimerSec = 0;
          }
          break;
        case 'stopping_valves':
          if (chwValve.isClosed && cwValve.isClosed) {
            nextPhase = 'idle';
            nextPhaseTimerSec = 0;
          }
          break;
        case 'idle':
          nextPhaseTimerSec = 0;
          break;
      }
      chillerActualRunning = false;
    }
  }

  return {
    nextPhase,
    nextPhaseTimerSec,
    nextFlowStableSec,
    tripReason,
    tripMessage,
    chillerActualRunning,
    interlock: {
      chwFlowSwitchClosed,
      cwFlowSwitchClosed,
      flowStableSec: nextFlowStableSec,
      flowConfirmed,
      canStartChiller,
      missingConditions,
      chillerStartBlockedReason,
      tripReason,
      tripMessage,
      isHighPressureAlarm,
    },
  };
}
