import {
  DEFAULT_CONTROLS,
  type CycleStatePoint,
  type PlantTelemetry,
  type SimulationControls,
  type SimulationTelemetry,
  type SolverInternalState,
} from '../types/simulation';
import {
  getIsentropicDischargeEnthalpy,
  getSaturationEnthalpy,
  getSaturationPressureKpa,
  getSubcooledLiquidEnthalpy,
  getSuperheatedVaporEnthalpy,
  getVaporSpecificHeatCp,
} from './r134a';
import {
  CHWP_RATED_FLOW_LS,
  CHWP_RATED_HEAD_M,
  CHWP_RATED_POWER_KW,
  CWP_RATED_FLOW_LS,
  CWP_RATED_HEAD_M,
  CWP_RATED_POWER_KW,
  FLOW_CONFIRM_DURATION_SEC,
  WATER_CP_KJ_KG_K,
  computeAutoPeripheralFreqs,
  evaluateInterlockAndSequence,
  getFaultMeta,
  getSequencePhaseMeta,
  resolvePeripheralCommands,
  stepCoolingTower,
  stepPump,
  stepValve,
} from './plantModel';

/** 1 冷吨 (RT) 对应的制冷功率 (kW) */
export const KW_PER_RT = 3.51685;
/** 机组额定冷量：1000 RT ≈ 3516.85 kW */
export const RATED_CAPACITY_RT = 1000;
export const RATED_CAPACITY_KW = RATED_CAPACITY_RT * KW_PER_RT;

/** 电机 + 变频器 + 机械传动综合效率 */
const MOTOR_VFD_EFFICIENCY = 0.94;
/** 额定吸气饱和压力参考值 (约 5.2°C 对应 352 kPa) */
const REF_SUCTION_PRESSURE_KPA = 352.0;
/** 喘振告警阈值 (%) */
const SURGE_WARNING_THRESHOLD_PCT = 15.0;

/** PID 控制器参数（调节容量需求 u ∈ [0, 1] 使 chwOutTempC 收敛至 chwSetpointC） */
const PID_KP = 0.35;
const PID_KI = 0.025;
const PID_KD = 0.65;
const PID_INTEGRAL_MIN = 0;
const PID_INTEGRAL_MAX = 1.0 / PID_KI;

/** 冷冻水环路等效热容 (kJ/K)，约对应 12s 水循环滞后 */
const CHW_LOOP_THERMAL_CAP_KJ_PER_K = CHWP_RATED_FLOW_LS * WATER_CP_KJ_KG_K * 12.0;

/** 一阶惯性滤波时间常数 (s) */
const TAU_ACTUATOR_SEC = 2.5;
const TAU_MASS_FLOW_SEC = 0.6;
const TAU_WATER_TEMP_SEC = 4.0;
const TAU_REFRIG_TEMP_SEC = 3.5;
const TAU_SHUTDOWN_EQ_SEC = 6.0;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function firstOrderLag(current: number, target: number, dtSec: number, tauSec: number): number {
  if (!Number.isFinite(current)) return target;
  if (tauSec <= 0 || dtSec <= 0) return target;
  const alpha = 1 - Math.exp(-dtSec / tauSec);
  return current + alpha * (target - current);
}

/**
 * 构建制冷循环四个热力学状态点
 */
function buildCyclePoints(
  evapTempC: number,
  evapPressureKpa: number,
  condTempC: number,
  condPressureKpa: number,
  superheatC: number,
  subcoolingC: number,
  isentropicEfficiency: number,
  isRunning: boolean,
): {
  points: [CycleStatePoint, CycleStatePoint, CycleStatePoint, CycleStatePoint];
  h1: number;
  h2: number;
  h3: number;
  h4: number;
} {
  const safeSh = Math.max(0, superheatC);
  const safeSc = Math.max(0, subcoolingC);

  const t1 = evapTempC + safeSh;
  const h1 = getSuperheatedVaporEnthalpy(evapTempC, safeSh);

  const { hfKjKg: hfEvap, hgKjKg: hgEvap } = getSaturationEnthalpy(evapTempC);
  const { hgKjKg: hgCond } = getSaturationEnthalpy(condTempC);

  let h2: number;
  let t2: number;
  if (isRunning && condPressureKpa > evapPressureKpa + 1.0) {
    const h2s = getIsentropicDischargeEnthalpy(evapTempC, safeSh, condTempC);
    const eta = clamp(isentropicEfficiency, 0.45, 0.92);
    h2 = h1 + (h2s - h1) / eta;
    const cpCond = getVaporSpecificHeatCp(condTempC);
    t2 = condTempC + Math.max(0, h2 - hgCond) / cpCond;
  } else {
    h2 = h1;
    t2 = t1;
  }

  const t3 = condTempC - safeSc;
  const h3 = getSubcooledLiquidEnthalpy(condTempC, safeSc);

  // 等焓节流过程：h4 = h3
  const h4 = h3;
  const latentEvap = Math.max(1.0, hgEvap - hfEvap);
  const quality4 = clamp((h4 - hfEvap) / latentEvap, 0, 1);

  const p1: CycleStatePoint = {
    id: 1,
    label: '1 压缩机吸气',
    pressureKpa: evapPressureKpa,
    tempC: t1,
    enthalpyKjKg: h1,
    quality: null,
    phase: safeSh > 0.05 ? 'superheated' : 'vapor',
  };

  const p2: CycleStatePoint = {
    id: 2,
    label: '2 压缩机排气',
    pressureKpa: condPressureKpa,
    tempC: t2,
    enthalpyKjKg: h2,
    quality: null,
    phase: t2 > condTempC + 0.05 ? 'superheated' : 'vapor',
  };

  const p3: CycleStatePoint = {
    id: 3,
    label: '3 冷凝器出口',
    pressureKpa: condPressureKpa,
    tempC: t3,
    enthalpyKjKg: h3,
    quality: null,
    phase: safeSc > 0.05 ? 'subcooled' : 'liquid',
  };

  const p4: CycleStatePoint = {
    id: 4,
    label: '4 节流阀出口',
    pressureKpa: evapPressureKpa,
    tempC: evapTempC,
    enthalpyKjKg: h4,
    quality: quality4,
    phase: quality4 <= 0.001 ? 'liquid' : quality4 >= 0.999 ? 'vapor' : 'two-phase',
  };

  return {
    points: [p1, p2, p3, p4],
    h1,
    h2,
    h3,
    h4,
  };
}

/**
 * 单次子步长积分（保证小步长数值稳定性）
 */
function stepSubInterval(
  prev: SolverInternalState,
  controls: SimulationControls,
  dt: number,
): SolverInternalState {
  const tPrev = prev.telemetry;
  const pPrev = tPrev.plant;
  const buildingLoadPct = clamp(controls.buildingLoadPct, 20, 110);
  const chwSetpointC = clamp(controls.chwSetpointC, 5, 12);
  const outdoorWetBulbC = clamp(controls.outdoorWetBulbC, 15, 30);
  const manualIgvPct = clamp(controls.manualIgvPct, 15, 100);
  const manualFreqHz = clamp(controls.manualFreqHz, 30, 60);
  const activeFault = controls.activeFault ?? 'none';
  const faultMeta = getFaultMeta(activeFault);

  const timestampSec = tPrev.timestampSec + dt;

  // ===================== 1. 外围设备指令与物理响应 =====================
  const cmds = resolvePeripheralCommands(controls, prev.sequencePhase);
  const chwValve = stepValve(pPrev.chwValve, cmds.chwValveOpen, dt);
  const cwValve = stepValve(pPrev.cwValve, cmds.cwValveOpen, dt);

  const chwPump = stepPump(
    pPrev.chwPump,
    cmds.chwPumpRun,
    cmds.chwPumpFreqHz,
    chwValve,
    CHWP_RATED_FLOW_LS,
    CHWP_RATED_HEAD_M,
    CHWP_RATED_POWER_KW,
    dt,
  );
  const cwPump = stepPump(
    pPrev.cwPump,
    cmds.cwPumpRun,
    cmds.cwPumpFreqHz,
    cwValve,
    CWP_RATED_FLOW_LS,
    CWP_RATED_HEAD_M,
    CWP_RATED_POWER_KW,
    dt,
  );

  const { coolingTower: coolingTowerStep, nextCwInTempC: cwInTempC } = stepCoolingTower(
    pPrev.coolingTower,
    cmds.towerFanRun,
    cmds.towerFanFreqHz,
    outdoorWetBulbC,
    tPrev.cwInTempC,
    tPrev.cwOutTempC,
    cwPump.flowLs,
    tPrev.condenserHeatKw,
    controls.cwInletTempC,
    dt,
    activeFault === 'tower_fan_fault',
  );

  // ===================== 2. 机房联锁、时序与保护跳机评估 =====================
  const seqEval = evaluateInterlockAndSequence({
    controls,
    prevPhase: prev.sequencePhase,
    prevPhaseTimerSec: prev.phaseTimerSec,
    prevFlowStableSec: prev.flowStableSec,
    prevTripReason: prev.tripReason,
    prevTripMessage: prev.tripMessage,
    wasChillerRunning: pPrev.chillerActualRunning,
    compressorFreqHz: tPrev.compressorFreqHz,
    condPressureKpa: tPrev.condPressureKpa,
    chwValve,
    cwValve,
    chwPump,
    cwPump,
    coolingTower: coolingTowerStep,
    dtSec: dt,
  });

  const chillerRunning = seqEval.chillerActualRunning;
  const phaseMeta = getSequencePhaseMeta(seqEval.nextPhase);

  const chwFlowLs = chwPump.flowLs;
  const cwFlowLs = cwPump.flowLs;

  // ===================== 3A. 主机停机 / 待机 / 跳机卸载过渡 =====================
  if (!chillerRunning) {
    const eqTempC = clamp(0.5 * (tPrev.chwInTempC + cwInTempC), 12, 32);

    let compressorFreqHz = firstOrderLag(tPrev.compressorFreqHz, 0, dt, TAU_ACTUATOR_SEC);
    let igvOpeningPct = firstOrderLag(tPrev.igvOpeningPct, 0, dt, TAU_ACTUATOR_SEC);
    let eevOpeningPct = firstOrderLag(tPrev.eevOpeningPct, 0, dt, TAU_ACTUATOR_SEC);
    let refrigerantMassFlowKgs = firstOrderLag(
      tPrev.refrigerantMassFlowKgs,
      0,
      dt,
      TAU_ACTUATOR_SEC,
    );

    if (compressorFreqHz < 0.05) compressorFreqHz = 0;
    if (igvOpeningPct < 0.05) igvOpeningPct = 0;
    if (eevOpeningPct < 0.05) eevOpeningPct = 0;
    if (refrigerantMassFlowKgs < 0.005) refrigerantMassFlowKgs = 0;

    const compressorRpm = compressorFreqHz * 60;
    const evapTempC = firstOrderLag(tPrev.evapTempC, eqTempC, dt, TAU_SHUTDOWN_EQ_SEC);
    const condTempC = firstOrderLag(tPrev.condTempC, eqTempC, dt, TAU_SHUTDOWN_EQ_SEC);
    const evapPressureKpa = getSaturationPressureKpa(evapTempC);
    const condPressureKpa = getSaturationPressureKpa(condTempC);
    const pressureRatio =
      evapPressureKpa > 1 ? Math.max(1.0, condPressureKpa / evapPressureKpa) : 1.0;

    let superheatC = firstOrderLag(tPrev.superheatC, 0, dt, TAU_REFRIG_TEMP_SEC);
    let subcoolingC = firstOrderLag(tPrev.subcoolingC, 0, dt, TAU_REFRIG_TEMP_SEC);
    if (superheatC < 0.01) superheatC = 0;
    if (subcoolingC < 0.01) subcoolingC = 0;

    const chwInTempC = firstOrderLag(tPrev.chwInTempC, 14.0, dt, TAU_SHUTDOWN_EQ_SEC);
    const chwOutTempC = firstOrderLag(tPrev.chwOutTempC, chwInTempC, dt, TAU_SHUTDOWN_EQ_SEC);
    const cwOutTempC = firstOrderLag(tPrev.cwOutTempC, cwInTempC, dt, TAU_SHUTDOWN_EQ_SEC);

    const { points } = buildCyclePoints(
      evapTempC,
      evapPressureKpa,
      condTempC,
      condPressureKpa,
      superheatC,
      subcoolingC,
      0,
      false,
    );

    const pidIntegral = firstOrderLag(prev.pidIntegral, 0, dt, TAU_ACTUATOR_SEC);
    const totalPlantPowerKw = chwPump.powerKw + cwPump.powerKw + coolingTowerStep.fanPowerKw;

    const plant: PlantTelemetry = {
      sequencePhase: seqEval.nextPhase,
      sequenceLabel: phaseMeta.label,
      sequenceStepIndex: phaseMeta.stepIndex,
      sequenceStepTotal: phaseMeta.stepTotal,
      outdoorWetBulbC,
      chwValve,
      cwValve,
      chwPump,
      cwPump,
      coolingTower: {
        ...coolingTowerStep,
        rangeC: Math.max(0, cwOutTempC - cwInTempC),
      },
      interlock: seqEval.interlock,
      totalPlantPowerKw,
      plantCop: 0,
      chillerActualRunning: false,
      activeFault: faultMeta.activeFault,
      faultLabel: faultMeta.faultLabel,
      faultComponentId: faultMeta.faultComponentId,
      condenserFoulingFactor: faultMeta.condenserFoulingFactor,
    };

    return {
      telemetry: {
        timestampSec,
        evapTempC,
        evapPressureKpa,
        condTempC,
        condPressureKpa,
        superheatC,
        subcoolingC,
        chwInTempC,
        chwOutTempC,
        chwFlowLs,
        cwInTempC,
        cwOutTempC,
        cwFlowLs,
        coolingCapacityKw: 0,
        coolingCapacityRt: 0,
        compressorPowerKw: 0,
        condenserHeatKw: 0,
        cop: 0,
        refrigerantMassFlowKgs,
        igvOpeningPct,
        compressorFreqHz,
        compressorRpm,
        eevOpeningPct,
        pressureRatio,
        isentropicEfficiency: 0,
        surgeMarginPct: 100,
        isSurgeWarning: false,
        points,
        plant,
      },
      pidIntegral,
      lastError: 0,
      sequencePhase: seqEval.nextPhase,
      phaseTimerSec: seqEval.nextPhaseTimerSec,
      flowStableSec: seqEval.nextFlowStableSec,
      tripReason: seqEval.tripReason,
      tripMessage: seqEval.tripMessage,
    };
  }

  // ===================== 3B. 主机运行模式：PID / 手动控制 =====================
  const error = tPrev.chwOutTempC - chwSetpointC;
  let pidIntegral = prev.pidIntegral;
  let targetIgvPct: number;
  let targetFreqHz: number;

  if (controls.controlMode === 'auto') {
    const derivative = dt > 0 ? clamp((error - prev.lastError) / dt, -5, 5) : 0;
    const candidateIntegral = clamp(
      prev.pidIntegral + error * dt,
      PID_INTEGRAL_MIN,
      PID_INTEGRAL_MAX,
    );
    const rawDemand = PID_KP * error + PID_KI * candidateIntegral + PID_KD * derivative;
    const demand = clamp(rawDemand, 0, 1);

    // 条件积分抗饱和
    if (
      (rawDemand >= 0 && rawDemand <= 1) ||
      (rawDemand > 1 && error < 0) ||
      (rawDemand < 0 && error > 0)
    ) {
      pidIntegral = candidateIntegral;
    }

    // 变频离心机扬程-流量协同调节：依据实时冷却水进水温度调整最低安全频率
    const headFactor = clamp((cwInTempC - 16) / (35 - 16), 0, 1);
    targetIgvPct = clamp(15 + demand * 85, 15, 100);
    targetFreqHz = clamp(30 + (0.35 * headFactor + 0.65 * demand) * 30, 30, 60);
  } else {
    targetIgvPct = manualIgvPct;
    targetFreqHz = manualFreqHz;
    const manualDemand = clamp((manualIgvPct - 15) / 85, 0, 1);
    pidIntegral = firstOrderLag(prev.pidIntegral, manualDemand / PID_KI, dt, TAU_ACTUATOR_SEC);
  }

  const igvOpeningPct = firstOrderLag(tPrev.igvOpeningPct, targetIgvPct, dt, TAU_ACTUATOR_SEC);
  const compressorFreqHz = firstOrderLag(
    tPrev.compressorFreqHz,
    targetFreqHz,
    dt,
    TAU_ACTUATOR_SEC,
  );
  const compressorRpm = compressorFreqHz * 60;

  // 当前压比（基于上一步饱和压力）
  const prevEvapP = Math.max(100, tPrev.evapPressureKpa);
  const prevCondP = Math.max(prevEvapP + 10, tPrev.condPressureKpa);
  const prevPressureRatio = prevCondP / prevEvapP;

  // ===================== 离心压缩机流量与效率模型 =====================
  const igvFrac = clamp(igvOpeningPct / 100, 0, 1);
  const igvFlowFactor = 0.08 + 0.92 * Math.pow(igvFrac, 1.05);
  const speedFlowFactor = Math.pow(Math.max(0, compressorFreqHz) / 55.0, 1.15);
  const headFlowFactor = clamp(1.18 - 0.07 * prevPressureRatio, 0.55, 1.15);
  const suctionDensityFactor = Math.pow(prevEvapP / REF_SUCTION_PRESSURE_KPA, 0.65);

  const targetMassFlowKgs =
    compressorFreqHz > 5
      ? 22.6 * igvFlowFactor * speedFlowFactor * headFlowFactor * suctionDensityFactor
      : 0;
  const refrigerantMassFlowKgs = firstOrderLag(
    tPrev.refrigerantMassFlowKgs,
    targetMassFlowKgs,
    dt,
    TAU_MASS_FLOW_SEC,
  );

  const surgeEfficiencyPenalty = activeFault === 'surge' ? 0.04 : 0;
  const isentropicEfficiency = clamp(
    0.85 -
      0.14 * Math.pow(1 - igvFrac, 2) -
      0.035 * Math.pow(prevPressureRatio - 2.6, 2) -
      surgeEfficiencyPenalty,
    0.56,
    0.86,
  );

  // ===================== 制冷循环热力学状态计算 =====================
  const loadRatioEst = clamp(tPrev.coolingCapacityKw / RATED_CAPACITY_KW, 0, 1.2);
  const targetSuperheatC = 2.2 + 0.8 * loadRatioEst;
  const targetSubcoolingC = 2.4 + 1.0 * loadRatioEst;
  const superheatC = firstOrderLag(tPrev.superheatC, targetSuperheatC, dt, TAU_REFRIG_TEMP_SEC);
  const subcoolingC = firstOrderLag(tPrev.subcoolingC, targetSubcoolingC, dt, TAU_REFRIG_TEMP_SEC);

  const evapPressureKpaPrev = getSaturationPressureKpa(tPrev.evapTempC);
  const condPressureKpaPrev = getSaturationPressureKpa(tPrev.condTempC);

  const cyclePreview = buildCyclePoints(
    tPrev.evapTempC,
    evapPressureKpaPrev,
    tPrev.condTempC,
    condPressureKpaPrev,
    superheatC,
    subcoolingC,
    isentropicEfficiency,
    true,
  );

  const specificCoolingKjKg = Math.max(0, cyclePreview.h1 - cyclePreview.h4);
  const coolingCapacityKwEst = refrigerantMassFlowKgs * specificCoolingKjKg;
  const condenserHeatKwEst =
    refrigerantMassFlowKgs * Math.max(0, cyclePreview.h2 - cyclePreview.h3);

  // ===================== 水侧热平衡与一阶惯性更新 =====================
  const buildingLoadKw = RATED_CAPACITY_KW * (buildingLoadPct / 100);
  const dChwOut = ((buildingLoadKw - coolingCapacityKwEst) / CHW_LOOP_THERMAL_CAP_KJ_PER_K) * dt;
  const chwOutTempC = clamp(tPrev.chwOutTempC + dChwOut, 2.0, 26.0);

  const safeChwFlow = Math.max(20, chwFlowLs);
  const targetChwInTempC = chwOutTempC + buildingLoadKw / (safeChwFlow * WATER_CP_KJ_KG_K);
  const chwInTempC = firstOrderLag(tPrev.chwInTempC, targetChwInTempC, dt, TAU_WATER_TEMP_SEC);

  const safeCwFlow = Math.max(20, cwFlowLs);
  const targetCwOutTempC = cwInTempC + condenserHeatKwEst / (safeCwFlow * WATER_CP_KJ_KG_K);
  const cwOutTempC = firstOrderLag(tPrev.cwOutTempC, targetCwOutTempC, dt, TAU_WATER_TEMP_SEC);

  // 满液式蒸发器与壳管式冷凝器传热端差（100% 负荷时约 1.8 K；结垢故障时附加显著污垢端差）
  const evapApproachC = 0.8 + 1.0 * clamp(coolingCapacityKwEst / RATED_CAPACITY_KW, 0, 1.2);
  const foulingExtraApproachC = faultMeta.condenserFoulingFactor * 18.5;
  const condApproachC =
    0.8 + 1.0 * clamp(condenserHeatKwEst / 4100, 0, 1.2) + foulingExtraApproachC;

  const targetEvapTempC = clamp(chwOutTempC - evapApproachC, -5.0, 22.0);
  const targetCondTempC = clamp(cwOutTempC + condApproachC, targetEvapTempC + 4.0, 68.0);

  const evapTempC = firstOrderLag(tPrev.evapTempC, targetEvapTempC, dt, TAU_REFRIG_TEMP_SEC);
  const condTempC = firstOrderLag(tPrev.condTempC, targetCondTempC, dt, TAU_REFRIG_TEMP_SEC);

  const evapPressureKpa = getSaturationPressureKpa(evapTempC);
  const condPressureKpa = getSaturationPressureKpa(condTempC);
  const pressureRatio = Math.max(1.0, condPressureKpa / Math.max(50, evapPressureKpa));

  const { points, h1, h2, h3, h4 } = buildCyclePoints(
    evapTempC,
    evapPressureKpa,
    condTempC,
    condPressureKpa,
    superheatC,
    subcoolingC,
    isentropicEfficiency,
    true,
  );

  const coolingCapacityKw = refrigerantMassFlowKgs * Math.max(0, h1 - h4);
  const coolingCapacityRt = coolingCapacityKw / KW_PER_RT;
  const gasWorkKw = refrigerantMassFlowKgs * Math.max(0, h2 - h1);
  // 严格能量守恒：h4 === h3 => condenserHeatKw === coolingCapacityKw + gasWorkKw
  const condenserHeatKw = refrigerantMassFlowKgs * Math.max(0, h2 - h3);
  const compressorPowerKw = gasWorkKw > 0 ? gasWorkKw / MOTOR_VFD_EFFICIENCY : 0;
  const cop = compressorPowerKw > 0.5 ? coolingCapacityKw / compressorPowerKw : 0;

  // 整机房总功耗与综合能效 Plant COP
  const totalPlantPowerKw =
    compressorPowerKw + chwPump.powerKw + cwPump.powerKw + coolingTowerStep.fanPowerKw;
  const plantCop = totalPlantPowerKw > 0.1 ? coolingCapacityKw / totalPlantPowerKw : 0;

  // 电子膨胀阀 (EEV) 开度模型
  const deltaP = Math.max(50, condPressureKpa - evapPressureKpa);
  const targetEevPct = clamp(
    (refrigerantMassFlowKgs / 22.6) * Math.sqrt(580 / deltaP) * 78.0,
    5,
    100,
  );
  const eevOpeningPct = firstOrderLag(tPrev.eevOpeningPct, targetEevPct, dt, TAU_ACTUATOR_SEC);

  // ===================== 离心压缩机喘振裕度模型 =====================
  const baseSurgeLimitRatio =
    1.0 +
    3.6 * Math.pow(clamp(compressorFreqHz / 60, 0.2, 1.1), 1.6) * (0.58 + 0.42 * igvFrac);
  const baseDenom = Math.max(0.1, baseSurgeLimitRatio - 1.0);
  const physicalSurgeMarginPct = clamp(
    ((baseSurgeLimitRatio - pressureRatio) / baseDenom) * 100,
    0,
    100,
  );
  // 喘振故障演练：压比裕度恶化并稳定落入 4%~9% 危险喘振区间，持续触发喘振告警
  const surgeFaultMarginPct = clamp(6.5 + 1.6 * Math.sin(timestampSec * 3.2), 4.0, 9.0);
  const surgeMarginPct =
    activeFault === 'surge'
      ? Math.min(physicalSurgeMarginPct, surgeFaultMarginPct)
      : physicalSurgeMarginPct;
  const isSurgeWarning = surgeMarginPct < SURGE_WARNING_THRESHOLD_PCT;

  const plant: PlantTelemetry = {
    sequencePhase: seqEval.nextPhase,
    sequenceLabel: phaseMeta.label,
    sequenceStepIndex: phaseMeta.stepIndex,
    sequenceStepTotal: phaseMeta.stepTotal,
    outdoorWetBulbC,
    chwValve,
    cwValve,
    chwPump,
    cwPump,
    coolingTower: {
      ...coolingTowerStep,
      rangeC: Math.max(0, cwOutTempC - cwInTempC),
    },
    interlock: seqEval.interlock,
    totalPlantPowerKw,
    plantCop,
    chillerActualRunning: true,
    activeFault: faultMeta.activeFault,
    faultLabel: faultMeta.faultLabel,
    faultComponentId: faultMeta.faultComponentId,
    condenserFoulingFactor: faultMeta.condenserFoulingFactor,
  };

  const telemetry: SimulationTelemetry = {
    timestampSec,
    evapTempC,
    evapPressureKpa,
    condTempC,
    condPressureKpa,
    superheatC,
    subcoolingC,
    chwInTempC,
    chwOutTempC,
    chwFlowLs,
    cwInTempC,
    cwOutTempC,
    cwFlowLs,
    coolingCapacityKw,
    coolingCapacityRt,
    compressorPowerKw,
    condenserHeatKw,
    cop,
    refrigerantMassFlowKgs,
    igvOpeningPct,
    compressorFreqHz,
    compressorRpm,
    eevOpeningPct,
    pressureRatio,
    isentropicEfficiency,
    surgeMarginPct,
    isSurgeWarning,
    points,
    plant,
  };

  return {
    telemetry,
    pidIntegral,
    lastError: error,
    sequencePhase: seqEval.nextPhase,
    phaseTimerSec: seqEval.nextPhaseTimerSec,
    flowStableSec: seqEval.nextFlowStableSec,
    tripReason: seqEval.tripReason,
    tripMessage: seqEval.tripMessage,
  };
}

/**
 * 复位机房保护跳机锁定状态（供 HMI 故障复位按钮或一键开机前调用）
 */
export function resetSolverTrip(state: SolverInternalState): SolverInternalState {
  const nextPhase = state.sequencePhase === 'tripped' ? 'idle' : state.sequencePhase;
  const meta = getSequencePhaseMeta(nextPhase);
  return {
    ...state,
    sequencePhase: nextPhase,
    phaseTimerSec: 0,
    tripReason: 'none',
    tripMessage: null,
    telemetry: {
      ...state.telemetry,
      plant: {
        ...state.telemetry.plant,
        sequencePhase: nextPhase,
        sequenceLabel: meta.label,
        sequenceStepIndex: meta.stepIndex,
        sequenceStepTotal: meta.stepTotal,
        interlock: {
          ...state.telemetry.plant.interlock,
          tripReason: 'none',
          tripMessage: null,
          chillerStartBlockedReason: null,
          isHighPressureAlarm: false,
        },
      },
    },
  };
}

/**
 * 创建求解器初始内部状态
 * - 默认 running=true 且 plantAutoAction='run' 时初始化为满闭环稳态（首帧即展示真实机房运行数据）；
 * - 传入 running=false 或 plantAutoAction='stop' 时初始化为 idle 待机停机态。
 */
export function createInitialSolverState(
  controls: SimulationControls = DEFAULT_CONTROLS,
): SolverInternalState {
  const startRunning = controls.running && controls.plantAutoAction !== 'stop';
  const chwSetpointC = clamp(controls.chwSetpointC, 5, 12);
  const outdoorWetBulbC = clamp(controls.outdoorWetBulbC, 15, 30);
  const cwInInitC =
    controls.cwInletTempC !== undefined && Number.isFinite(controls.cwInletTempC)
      ? clamp(controls.cwInletTempC, 15, 45)
      : outdoorWetBulbC + 4.5;
  const buildingLoadPct = clamp(controls.buildingLoadPct, 20, 110);

  const autoFreqs = computeAutoPeripheralFreqs(buildingLoadPct, outdoorWetBulbC);
  const initChwpFreq = startRunning
    ? controls.controlMode === 'manual'
      ? controls.manualChwPumpRun
        ? clamp(controls.manualChwPumpFreqHz, 30, 50)
        : 0
      : autoFreqs.chwPumpFreqHz
    : 0;
  const initCwpFreq = startRunning
    ? controls.controlMode === 'manual'
      ? controls.manualCwPumpRun
        ? clamp(controls.manualCwPumpFreqHz, 30, 50)
        : 0
      : autoFreqs.cwPumpFreqHz
    : 0;
  const initTowerFreq = startRunning
    ? controls.controlMode === 'manual'
      ? controls.manualTowerFanRun
        ? clamp(controls.manualTowerFanFreqHz, 0, 50)
        : 0
      : autoFreqs.towerFanFreqHz
    : 0;

  const chwValveOpen = startRunning
    ? controls.controlMode === 'manual'
      ? controls.manualChwValveOpen
      : true
    : false;
  const cwValveOpen = startRunning
    ? controls.controlMode === 'manual'
      ? controls.manualCwValveOpen
      : true
    : false;

  const chwFlowInit = startRunning && chwValveOpen ? CHWP_RATED_FLOW_LS * (initChwpFreq / 50) : 0;
  const cwFlowInit = startRunning && cwValveOpen ? CWP_RATED_FLOW_LS * (initCwpFreq / 50) : 0;
  const chwpPowerInit = startRunning
    ? CHWP_RATED_POWER_KW * Math.pow(initChwpFreq / 50, 3)
    : 0;
  const cwpPowerInit = startRunning
    ? CWP_RATED_POWER_KW * Math.pow(initCwpFreq / 50, 3)
    : 0;
  const towerPowerInit = startRunning ? 30.0 * Math.pow(initTowerFreq / 50, 3) : 0;

  const initialDemand = clamp(buildingLoadPct / 105, 0.1, 0.95);
  const evapTempC = startRunning ? chwSetpointC - 1.6 : 18.0;
  const condTempC = startRunning ? cwInInitC + 5.5 : 18.0;
  const evapPressureKpa = getSaturationPressureKpa(evapTempC);
  const condPressureKpa = getSaturationPressureKpa(condTempC);
  const superheatC = startRunning ? 2.8 : 0;
  const subcoolingC = startRunning ? 3.2 : 0;

  const { points } = buildCyclePoints(
    evapTempC,
    evapPressureKpa,
    condTempC,
    condPressureKpa,
    superheatC,
    subcoolingC,
    startRunning ? 0.84 : 0,
    startRunning,
  );

  const initPhase = startRunning ? 'running' : 'idle';
  const initMeta = getSequencePhaseMeta(initPhase);
  const initFaultMeta = getFaultMeta(controls.activeFault ?? 'none');

  const compPowerInit = startRunning ? (RATED_CAPACITY_KW * (buildingLoadPct / 100)) / 5.9 : 0;
  const capKwInit = startRunning ? RATED_CAPACITY_KW * (buildingLoadPct / 100) : 0;
  const totalPowerInit = compPowerInit + chwpPowerInit + cwpPowerInit + towerPowerInit;

  let state: SolverInternalState = {
    telemetry: {
      timestampSec: 0,
      evapTempC,
      evapPressureKpa,
      condTempC,
      condPressureKpa,
      superheatC,
      subcoolingC,
      chwInTempC: startRunning ? chwSetpointC + 5.0 * (buildingLoadPct / 100) : 14.0,
      chwOutTempC: startRunning ? chwSetpointC : 14.0,
      chwFlowLs: chwFlowInit,
      cwInTempC: cwInInitC,
      cwOutTempC: startRunning ? cwInInitC + 4.5 * (buildingLoadPct / 100) : cwInInitC,
      cwFlowLs: cwFlowInit,
      coolingCapacityKw: capKwInit,
      coolingCapacityRt: startRunning ? RATED_CAPACITY_RT * (buildingLoadPct / 100) : 0,
      compressorPowerKw: compPowerInit,
      condenserHeatKw: startRunning ? capKwInit * 1.16 : 0,
      cop: startRunning ? 5.9 : 0,
      refrigerantMassFlowKgs: startRunning ? 22.4 * (buildingLoadPct / 100) : 0,
      igvOpeningPct: startRunning
        ? controls.controlMode === 'manual'
          ? clamp(controls.manualIgvPct, 15, 100)
          : clamp(15 + initialDemand * 85, 15, 100)
        : 0,
      compressorFreqHz: startRunning
        ? controls.controlMode === 'manual'
          ? clamp(controls.manualFreqHz, 30, 60)
          : clamp(
              30 + (0.35 * clamp((cwInInitC - 16) / 19, 0, 1) + 0.65 * initialDemand) * 30,
              30,
              60,
            )
        : 0,
      compressorRpm: startRunning ? 3000 : 0,
      eevOpeningPct: startRunning ? 70 : 0,
      pressureRatio: startRunning ? condPressureKpa / evapPressureKpa : 1.0,
      isentropicEfficiency: startRunning ? 0.84 : 0,
      surgeMarginPct: startRunning ? 35 : 100,
      isSurgeWarning: false,
      points,
      plant: {
        sequencePhase: initPhase,
        sequenceLabel: initMeta.label,
        sequenceStepIndex: initMeta.stepIndex,
        sequenceStepTotal: initMeta.stepTotal,
        outdoorWetBulbC,
        chwValve: {
          commandOpen: chwValveOpen,
          positionPct: chwValveOpen ? 100 : 0,
          isOpen: chwValveOpen,
          isClosed: !chwValveOpen,
        },
        cwValve: {
          commandOpen: cwValveOpen,
          positionPct: cwValveOpen ? 100 : 0,
          isOpen: cwValveOpen,
          isClosed: !cwValveOpen,
        },
        chwPump: {
          commandRun: startRunning && initChwpFreq > 0,
          running: startRunning && initChwpFreq > 0,
          freqHz: initChwpFreq,
          flowLs: chwFlowInit,
          headM: startRunning ? CHWP_RATED_HEAD_M * Math.pow(initChwpFreq / 50, 2) : 0,
          powerKw: chwpPowerInit,
        },
        cwPump: {
          commandRun: startRunning && initCwpFreq > 0,
          running: startRunning && initCwpFreq > 0,
          freqHz: initCwpFreq,
          flowLs: cwFlowInit,
          headM: startRunning ? CWP_RATED_HEAD_M * Math.pow(initCwpFreq / 50, 2) : 0,
          powerKw: cwpPowerInit,
        },
        coolingTower: {
          commandRun: startRunning && initTowerFreq > 0,
          running: startRunning && initTowerFreq > 0,
          fanFreqHz: initTowerFreq,
          fanPowerKw: towerPowerInit,
          approachC: Math.max(0, cwInInitC - outdoorWetBulbC),
          rangeC: startRunning ? 4.5 * (buildingLoadPct / 100) : 0,
          heatRejectionKw: startRunning ? capKwInit * 1.16 : 0,
        },
        interlock: {
          chwFlowSwitchClosed: chwFlowInit >= 35,
          cwFlowSwitchClosed: cwFlowInit >= 45,
          flowStableSec: startRunning ? FLOW_CONFIRM_DURATION_SEC : 0,
          flowConfirmed: startRunning,
          canStartChiller: startRunning,
          missingConditions: [],
          chillerStartBlockedReason: null,
          tripReason: 'none',
          tripMessage: null,
          isHighPressureAlarm: false,
        },
        totalPlantPowerKw: totalPowerInit,
        plantCop: totalPowerInit > 0.1 ? capKwInit / totalPowerInit : 0,
        chillerActualRunning: startRunning,
        activeFault: initFaultMeta.activeFault,
        faultLabel: initFaultMeta.faultLabel,
        faultComponentId: initFaultMeta.faultComponentId,
        condenserFoulingFactor: initFaultMeta.condenserFoulingFactor,
      },
    },
    pidIntegral: startRunning ? initialDemand / PID_KI : 0,
    lastError: 0,
    sequencePhase: initPhase,
    phaseTimerSec: 0,
    flowStableSec: startRunning ? FLOW_CONFIRM_DURATION_SEC : 0,
    tripReason: 'none',
    tripMessage: null,
  };

  // 运行初始状态进行 90s 内部预热，确保初始时刻即达到热力学与冷却塔闭环稳态
  if (startRunning) {
    const warmupControls: SimulationControls = { ...controls, simSpeed: 1 };
    for (let i = 0; i < 180; i += 1) {
      state = stepSubInterval(state, warmupControls, 0.5);
    }
    state = {
      ...state,
      telemetry: {
        ...state.telemetry,
        timestampSec: 0,
      },
    };
  }

  return state;
}

/**
 * 推进冷水机组及机房外围设备仿真状态一步（支持 simSpeed 加速倍率及内部子步长稳定积分）
 */
export function stepSimulation(
  prev: SolverInternalState,
  controls: SimulationControls,
  dtSec: number,
): SolverInternalState {
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return prev;
  }

  const speedMultiplier =
    controls.simSpeed === 2 || controls.simSpeed === 5 ? controls.simSpeed : 1;
  const totalDt = clamp(dtSec, 0.001, 5.0) * speedMultiplier;
  const maxSubStep = 0.25;
  const steps = Math.max(1, Math.ceil(totalDt / maxSubStep));
  const subDt = totalDt / steps;

  let current = prev;
  for (let i = 0; i < steps; i += 1) {
    current = stepSubInterval(current, controls, subDt);
  }
  return current;
}
