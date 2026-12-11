import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTROLS, type SimulationControls, type SimulationTelemetry } from '../../types/simulation';
import {
  R134A_CRITICAL_ENTHALPY_KJ_KG,
  R134A_CRITICAL_PRESSURE_KPA,
  R134A_CRITICAL_TEMP_C,
  getSaturationDomePoints,
  getSaturationEnthalpy,
  getSaturationPressureKpa,
  getSaturationTempC,
} from '../r134a';
import {
  RATED_CAPACITY_KW,
  RATED_CAPACITY_RT,
  createInitialSolverState,
  resetSolverTrip,
  stepSimulation,
} from '../chillerSolver';

function assertTelemetryFinite(t: SimulationTelemetry): void {
  const numericFields: number[] = [
    t.timestampSec,
    t.evapTempC,
    t.evapPressureKpa,
    t.condTempC,
    t.condPressureKpa,
    t.superheatC,
    t.subcoolingC,
    t.chwInTempC,
    t.chwOutTempC,
    t.chwFlowLs,
    t.cwInTempC,
    t.cwOutTempC,
    t.cwFlowLs,
    t.coolingCapacityKw,
    t.coolingCapacityRt,
    t.compressorPowerKw,
    t.condenserHeatKw,
    t.cop,
    t.refrigerantMassFlowKgs,
    t.igvOpeningPct,
    t.compressorFreqHz,
    t.compressorRpm,
    t.eevOpeningPct,
    t.pressureRatio,
    t.isentropicEfficiency,
    t.surgeMarginPct,
  ];
  for (const val of numericFields) {
    expect(Number.isFinite(val)).toBe(true);
  }
  for (const pt of t.points) {
    expect(Number.isFinite(pt.pressureKpa)).toBe(true);
    expect(Number.isFinite(pt.tempC)).toBe(true);
    expect(Number.isFinite(pt.enthalpyKjKg)).toBe(true);
    if (pt.quality !== null) {
      expect(Number.isFinite(pt.quality)).toBe(true);
    }
  }
}

describe('R134a 热力学物性模块 (r134a.ts)', () => {
  it('饱和压力拟合精度在 -15°C ~ 70°C 区间误差小于 1%', () => {
    const nistSamples: Array<{ tempC: number; pressureKpa: number }> = [
      { tempC: -15, pressureKpa: 163.94 },
      { tempC: 0, pressureKpa: 292.8 },
      { tempC: 20, pressureKpa: 571.71 },
      { tempC: 40, pressureKpa: 1016.61 },
      { tempC: 70, pressureKpa: 2116.82 },
    ];

    for (const sample of nistSamples) {
      const calc = getSaturationPressureKpa(sample.tempC);
      const relErr = Math.abs(calc - sample.pressureKpa) / sample.pressureKpa;
      expect(relErr).toBeLessThan(0.01);
    }
  });

  it('饱和温度反解 getSaturationTempC 与 getSaturationPressureKpa 严格互逆', () => {
    for (let tempC = -15; tempC <= 95; tempC += 3.5) {
      const p = getSaturationPressureKpa(tempC);
      const tBack = getSaturationTempC(p);
      expect(Math.abs(tBack - tempC)).toBeLessThan(1e-4);
    }
  });

  it('饱和液/气比焓在 0°C 与 40°C 与 NIST/ASHRAE 基准一致', () => {
    const h0 = getSaturationEnthalpy(0);
    expect(h0.hfKjKg).toBeCloseTo(200.0, 0);
    expect(h0.hgKjKg).toBeCloseTo(398.6, 0);

    const h40 = getSaturationEnthalpy(40);
    expect(Math.abs(h40.hfKjKg - 256.4)).toBeLessThan(1.0);
    expect(Math.abs(h40.hgKjKg - 419.4)).toBeLessThan(1.0);
  });

  it('饱和拱采样点覆盖 -15°C 至临界点并单调收敛', () => {
    const dome = getSaturationDomePoints();
    expect(dome.length).toBeGreaterThan(30);
    expect(dome[0].tempC).toBe(-15);

    const last = dome[dome.length - 1];
    expect(last.tempC).toBeCloseTo(R134A_CRITICAL_TEMP_C, 2);
    expect(last.pressureKpa).toBeCloseTo(R134A_CRITICAL_PRESSURE_KPA, 1);
    expect(last.hfKjKg).toBeCloseTo(R134A_CRITICAL_ENTHALPY_KJ_KG, 1);
    expect(last.hgKjKg).toBeCloseTo(R134A_CRITICAL_ENTHALPY_KJ_KG, 1);

    for (let i = 1; i < dome.length; i += 1) {
      expect(dome[i].tempC).toBeGreaterThan(dome[i - 1].tempC);
      expect(dome[i].pressureKpa).toBeGreaterThan(dome[i - 1].pressureKpa);
      expect(dome[i].hfKjKg).toBeLessThanOrEqual(dome[i].hgKjKg + 1e-6);
    }
  });
});

describe('1000 RT 离心式冷水机组求解器 (chillerSolver.ts)', () => {
  it('标准满负荷工况 (12/7°C & 30/35°C) 满足 COP 范围、冷量、能量守恒与四态点特征', () => {
    const fullLoadControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: true,
      controlMode: 'auto',
      buildingLoadPct: 100,
      chwSetpointC: 7.0,
      cwInletTempC: 30.0,
      simSpeed: 1,
    };

    let state = createInitialSolverState(fullLoadControls);
    for (let i = 0; i < 120; i += 1) {
      state = stepSimulation(state, fullLoadControls, 1.0);
    }

    const t = state.telemetry;
    assertTelemetryFinite(t);

    // 水温与额定冷量收敛
    expect(t.chwOutTempC).toBeCloseTo(7.0, 1);
    expect(t.chwInTempC).toBeCloseTo(12.0, 0);
    expect(t.cwInTempC).toBeCloseTo(30.0, 1);
    expect(t.cwOutTempC).toBeGreaterThan(34.0);
    expect(t.cwOutTempC).toBeLessThan(36.0);
    expect(t.coolingCapacityRt).toBeGreaterThan(RATED_CAPACITY_RT * 0.95);
    expect(t.coolingCapacityRt).toBeLessThan(RATED_CAPACITY_RT * 1.05);
    expect(t.coolingCapacityKw).toBeGreaterThan(RATED_CAPACITY_KW * 0.95);

    // 满负荷标准工况 COP 在 5.2 ~ 6.8 之间
    expect(t.cop).toBeGreaterThanOrEqual(5.2);
    expect(t.cop).toBeLessThanOrEqual(6.8);

    // 能量守恒：condenserHeatKw ≈ coolingCapacityKw + gasWork
    const [p1, p2, p3, p4] = t.points;
    const gasWorkKw = t.refrigerantMassFlowKgs * (p2.enthalpyKjKg - p1.enthalpyKjKg);
    expect(Math.abs(t.condenserHeatKw - (t.coolingCapacityKw + gasWorkKw))).toBeLessThan(1.0);

    // 四态点热力学特征
    expect(p1.phase).toBe('superheated');
    expect(p1.quality).toBeNull();
    expect(p2.phase).toBe('superheated');
    expect(p2.enthalpyKjKg).toBeGreaterThan(p1.enthalpyKjKg);
    expect(p3.phase).toBe('subcooled');
    expect(p3.quality).toBeNull();
    expect(p4.phase).toBe('two-phase');
    expect(p4.enthalpyKjKg).toBeCloseTo(p3.enthalpyKjKg, 6);
    expect(p4.quality).not.toBeNull();
    expect(p4.quality!).toBeGreaterThan(0.05);
    expect(p4.quality!).toBeLessThan(0.5);

    // 正常满负荷无喘振告警
    expect(t.isSurgeWarning).toBe(false);
    expect(t.surgeMarginPct).toBeGreaterThan(15);
  });

  it('自动模式负荷阶跃响应能平稳调节导叶与频率并重新收敛至设定水温', () => {
    const startControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      buildingLoadPct: 85,
      chwSetpointC: 7.0,
      cwInletTempC: 30.0,
    };

    let state = createInitialSolverState(startControls);
    const initialIgv = state.telemetry.igvOpeningPct;
    const initialCapacityRt = state.telemetry.coolingCapacityRt;

    // 负荷阶跃降至 45%
    const lowLoadControls: SimulationControls = {
      ...startControls,
      buildingLoadPct: 45,
    };
    for (let i = 0; i < 150; i += 1) {
      state = stepSimulation(state, lowLoadControls, 1.0);
      assertTelemetryFinite(state.telemetry);
    }

    expect(state.telemetry.chwOutTempC).toBeCloseTo(7.0, 1);
    expect(state.telemetry.igvOpeningPct).toBeLessThan(initialIgv - 10);
    expect(state.telemetry.coolingCapacityRt).toBeLessThan(initialCapacityRt - 250);
    expect(state.telemetry.coolingCapacityRt).toBeGreaterThan(400);
    expect(state.telemetry.coolingCapacityRt).toBeLessThan(500);
  });

  it('手动模式严格跟随 manualIgvPct 与 manualFreqHz', () => {
    const manualControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      controlMode: 'manual',
      manualIgvPct: 62,
      manualFreqHz: 46,
    };

    let state = createInitialSolverState(DEFAULT_CONTROLS);
    for (let i = 0; i < 40; i += 1) {
      state = stepSimulation(state, manualControls, 1.0);
    }

    expect(state.telemetry.igvOpeningPct).toBeCloseTo(62, 1);
    expect(state.telemetry.compressorFreqHz).toBeCloseTo(46, 1);
    expect(state.telemetry.compressorRpm).toBeCloseTo(46 * 60, 0);
  });

  it('高冷却水温 + 低负荷 / 高压缩比低开度时触发喘振告警 (surgeMarginPct < 15%)', () => {
    const surgeControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: true,
      controlMode: 'auto',
      buildingLoadPct: 20,
      chwSetpointC: 6.0,
      cwInletTempC: 35.0,
    };

    let state = createInitialSolverState(surgeControls);
    for (let i = 0; i < 60; i += 1) {
      state = stepSimulation(state, surgeControls, 1.0);
    }

    expect(state.telemetry.surgeMarginPct).toBeLessThan(15);
    expect(state.telemetry.isSurgeWarning).toBe(true);
  });

  it('停机时平滑过渡至转速=0、冷量=0、压差平衡、COP=0 且无 NaN/Infinity', () => {
    let state = createInitialSolverState(DEFAULT_CONTROLS);
    const stopControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: false,
    };

    // 停机后推进 60 秒观察平滑过渡
    for (let i = 0; i < 60; i += 1) {
      state = stepSimulation(state, stopControls, 1.0);
      assertTelemetryFinite(state.telemetry);
    }

    const t = state.telemetry;
    expect(t.compressorFreqHz).toBe(0);
    expect(t.compressorRpm).toBe(0);
    expect(t.coolingCapacityKw).toBe(0);
    expect(t.coolingCapacityRt).toBe(0);
    expect(t.compressorPowerKw).toBe(0);
    expect(t.condenserHeatKw).toBe(0);
    expect(t.cop).toBe(0);
    expect(Math.abs(t.condPressureKpa - t.evapPressureKpa)).toBeLessThan(5.0);
    expect(t.pressureRatio).toBeCloseTo(1.0, 2);
    expect(t.isSurgeWarning).toBe(false);
  });
});

describe('机房闭环外围设备、联锁时序与保护逻辑 (plantModel.ts + chillerSolver.ts)', () => {
  it('手动模式下未开阀/无水流时点启主机被联锁拦截并给出缺失条件', () => {
    const idleControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: false,
      plantAutoAction: 'stop',
      controlMode: 'manual',
      manualChwValveOpen: false,
      manualCwValveOpen: false,
      manualChwPumpRun: false,
      manualCwPumpRun: false,
      manualTowerFanRun: false,
    };

    let state = createInitialSolverState(idleControls);
    expect(state.telemetry.plant.sequencePhase).toBe('idle');

    // 尝试在未开阀、未启泵状态下强行点启主机
    const tryStartControls: SimulationControls = {
      ...idleControls,
      running: true,
    };
    for (let i = 0; i < 5; i += 1) {
      state = stepSimulation(state, tryStartControls, 0.5);
      assertTelemetryFinite(state.telemetry);
    }

    const { plant } = state.telemetry;
    expect(plant.chillerActualRunning).toBe(false);
    expect(plant.interlock.canStartChiller).toBe(false);
    expect(plant.interlock.missingConditions.length).toBeGreaterThanOrEqual(4);
    expect(plant.interlock.chillerStartBlockedReason).not.toBeNull();
    expect(state.telemetry.compressorFreqHz).toBe(0);
  });

  it('运行中人为停泵或关阀立即触发断流保护并跳停主机，复位后可恢复待命', () => {
    const manualRunning: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: true,
      controlMode: 'manual',
      manualChwValveOpen: true,
      manualCwValveOpen: true,
      manualChwPumpRun: true,
      manualChwPumpFreqHz: 48,
      manualCwPumpRun: true,
      manualCwPumpFreqHz: 48,
      manualTowerFanRun: true,
      manualTowerFanFreqHz: 45,
      manualIgvPct: 75,
      manualFreqHz: 50,
    };

    let state = createInitialSolverState(manualRunning);
    expect(state.telemetry.plant.chillerActualRunning).toBe(true);

    // 运行中关闭冷冻水电动阀导致断流
    const closeChwValve: SimulationControls = {
      ...manualRunning,
      manualChwValveOpen: false,
    };
    for (let i = 0; i < 12; i += 1) {
      state = stepSimulation(state, closeChwValve, 0.5);
      assertTelemetryFinite(state.telemetry);
    }

    expect(state.telemetry.plant.chwValve.isClosed).toBe(true);
    expect(state.telemetry.chwFlowLs).toBe(0);
    expect(state.telemetry.plant.interlock.tripReason).toBe('chw_no_flow');
    expect(state.telemetry.plant.sequencePhase).toBe('tripped');
    expect(state.telemetry.plant.chillerActualRunning).toBe(false);

    // 故障复位后恢复待命
    const resetState = resetSolverTrip(state);
    expect(resetState.tripReason).toBe('none');
    expect(resetState.telemetry.plant.sequencePhase).toBe('idle');
  });

  it('室外湿球升高与冷却塔风机停机 (0Hz) 导致冷却水进水温度与冷凝压力真实飙升直至高压跳机', () => {
    const baseControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: true,
      controlMode: 'auto',
      buildingLoadPct: 90,
      outdoorWetBulbC: 24.0,
    };

    const baseState = createInitialSolverState(baseControls);
    const baseCwIn = baseState.telemetry.cwInTempC;
    const baseCondP = baseState.telemetry.condPressureKpa;

    // 1) 室外湿球温度升至 29.5°C，冷却水进水温度与冷凝压力上升
    let warmState = baseState;
    const warmControls: SimulationControls = {
      ...baseControls,
      outdoorWetBulbC: 29.5,
    };
    for (let i = 0; i < 120; i += 1) {
      warmState = stepSimulation(warmState, warmControls, 1.0);
      assertTelemetryFinite(warmState.telemetry);
    }
    expect(warmState.telemetry.cwInTempC).toBeGreaterThan(baseCwIn + 3.0);
    expect(warmState.telemetry.condPressureKpa).toBeGreaterThan(baseCondP + 80);

    // 2) 手动将冷却塔风机停机 (0Hz)，散热能力骤降，最终触发高压保护跳机
    let fanOffState = baseState;
    const fanOffControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: true,
      controlMode: 'manual',
      buildingLoadPct: 90,
      outdoorWetBulbC: 28.0,
      manualChwValveOpen: true,
      manualCwValveOpen: true,
      manualChwPumpRun: true,
      manualChwPumpFreqHz: 50,
      manualCwPumpRun: true,
      manualCwPumpFreqHz: 50,
      manualTowerFanRun: false,
      manualTowerFanFreqHz: 0,
      manualIgvPct: 85,
      manualFreqHz: 55,
    };

    let trippedHighPressure = false;
    for (let i = 0; i < 180; i += 1) {
      fanOffState = stepSimulation(fanOffState, fanOffControls, 1.0);
      assertTelemetryFinite(fanOffState.telemetry);
      if (fanOffState.telemetry.plant.interlock.tripReason === 'high_pressure') {
        trippedHighPressure = true;
        break;
      }
    }

    expect(fanOffState.telemetry.cwInTempC).toBeGreaterThan(baseCwIn + 10.0);
    expect(trippedHighPressure).toBe(true);
    expect(fanOffState.telemetry.plant.chillerActualRunning).toBe(false);
  });

  it('自动模式一键开机从 idle 完整走通 5 步联锁至 running 并计算合理 Plant COP', () => {
    const idleControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: false,
      plantAutoAction: 'stop',
      controlMode: 'auto',
      buildingLoadPct: 85,
      outdoorWetBulbC: 25.5,
    };

    let state = createInitialSolverState(idleControls);
    expect(state.telemetry.plant.sequencePhase).toBe('idle');

    const startControls: SimulationControls = {
      ...idleControls,
      running: true,
      plantAutoAction: 'run',
    };

    const visitedPhases = new Set<string>([state.telemetry.plant.sequencePhase]);
    for (let i = 0; i < 120; i += 1) {
      state = stepSimulation(state, startControls, 0.5);
      assertTelemetryFinite(state.telemetry);
      visitedPhases.add(state.telemetry.plant.sequencePhase);
    }

    // 验证 5 步开机时序全部经过并最终稳定运行
    expect(visitedPhases.has('starting_valves')).toBe(true);
    expect(visitedPhases.has('starting_pumps')).toBe(true);
    expect(visitedPhases.has('verifying_flow')).toBe(true);
    expect(visitedPhases.has('starting_tower')).toBe(true);
    expect(visitedPhases.has('starting_chiller')).toBe(true);
    expect(state.telemetry.plant.sequencePhase).toBe('running');
    expect(state.telemetry.plant.chillerActualRunning).toBe(true);

    // 验证机房总功耗与综合能效 Plant COP 合理
    const { plant } = state.telemetry;
    const expectedTotalPower =
      state.telemetry.compressorPowerKw +
      plant.chwPump.powerKw +
      plant.cwPump.powerKw +
      plant.coolingTower.fanPowerKw;
    expect(plant.totalPlantPowerKw).toBeCloseTo(expectedTotalPower, 3);
    expect(plant.plantCop).toBeGreaterThan(3.5);
    expect(plant.plantCop).toBeLessThan(state.telemetry.cop);
  });
});

describe('故障演练物理注入模型 (FaultMode: surge / condenser_fouling / tower_fan_fault)', () => {
  it("故障模式 'surge' 稳定触发喘振告警 (4%~9%) 并标记 faultComponentId === 'compressor'", () => {
    const baseControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: true,
      controlMode: 'auto',
      buildingLoadPct: 80,
      outdoorWetBulbC: 25.5,
      activeFault: 'none',
    };

    let state = createInitialSolverState(baseControls);
    expect(state.telemetry.isSurgeWarning).toBe(false);
    expect(state.telemetry.plant.faultComponentId).toBeNull();

    const surgeFaultControls: SimulationControls = {
      ...baseControls,
      activeFault: 'surge',
    };
    for (let i = 0; i < 20; i += 1) {
      state = stepSimulation(state, surgeFaultControls, 0.5);
      assertTelemetryFinite(state.telemetry);
    }

    expect(state.telemetry.isSurgeWarning).toBe(true);
    expect(state.telemetry.surgeMarginPct).toBeGreaterThanOrEqual(4.0);
    expect(state.telemetry.surgeMarginPct).toBeLessThanOrEqual(9.0);
    expect(state.telemetry.plant.activeFault).toBe('surge');
    expect(state.telemetry.plant.faultComponentId).toBe('compressor');
    expect(state.telemetry.plant.faultLabel).toBe('故障演练：压缩机喘振告警');
  });

  it("故障模式 'condenser_fouling' 使冷凝压力升至 ~1180-1320 kPa、COP 显著下降且不立即跳机", () => {
    const baseControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: true,
      controlMode: 'auto',
      buildingLoadPct: 80,
      outdoorWetBulbC: 25.5,
      activeFault: 'none',
    };

    const baseState = createInitialSolverState(baseControls);
    const baseCondP = baseState.telemetry.condPressureKpa;
    const baseCop = baseState.telemetry.cop;
    const basePlantCop = baseState.telemetry.plant.plantCop;

    let fouledState = baseState;
    const foulingControls: SimulationControls = {
      ...baseControls,
      activeFault: 'condenser_fouling',
    };
    for (let i = 0; i < 90; i += 1) {
      fouledState = stepSimulation(fouledState, foulingControls, 1.0);
      assertTelemetryFinite(fouledState.telemetry);
    }

    const t = fouledState.telemetry;
    expect(t.plant.activeFault).toBe('condenser_fouling');
    expect(t.plant.faultComponentId).toBe('condenser');
    expect(t.plant.faultLabel).toBe('故障演练：冷凝器传热管结垢');
    expect(t.plant.condenserFoulingFactor).toBeCloseTo(0.65, 2);
    expect(t.plant.chillerActualRunning).toBe(true);
    expect(t.plant.interlock.tripReason).toBe('none');
    expect(t.condPressureKpa).toBeGreaterThan(baseCondP + 200);
    expect(t.condPressureKpa).toBeGreaterThanOrEqual(1160);
    expect(t.condPressureKpa).toBeLessThanOrEqual(1340);
    expect(t.cop).toBeLessThan(baseCop - 0.8);
    expect(t.plant.plantCop).toBeLessThan(basePlantCop - 0.5);
  });

  it("故障模式 'tower_fan_fault' 强制屋顶冷却塔风机 0Hz 停转、水温压升攀升且跳机后仍保持 faultComponentId === 'cooling_tower'", () => {
    const baseControls: SimulationControls = {
      ...DEFAULT_CONTROLS,
      running: true,
      controlMode: 'auto',
      buildingLoadPct: 85,
      outdoorWetBulbC: 26.5,
      activeFault: 'none',
    };

    const baseState = createInitialSolverState(baseControls);
    const baseCwIn = baseState.telemetry.cwInTempC;
    const baseCondP = baseState.telemetry.condPressureKpa;

    let faultState = baseState;
    const fanFaultControls: SimulationControls = {
      ...baseControls,
      activeFault: 'tower_fan_fault',
    };

    // 注入瞬间：风机立即归零停转，主机不瞬间硬拦截，持续升温升压
    faultState = stepSimulation(faultState, fanFaultControls, 1.0);
    expect(faultState.telemetry.plant.coolingTower.fanFreqHz).toBe(0);
    expect(faultState.telemetry.plant.coolingTower.running).toBe(false);
    expect(faultState.telemetry.plant.coolingTower.fanPowerKw).toBe(0);
    expect(faultState.telemetry.plant.chillerActualRunning).toBe(true);
    expect(faultState.telemetry.plant.interlock.missingConditions).toContain(
      '屋顶冷却塔风机故障停转',
    );

    let peakCondP = faultState.telemetry.condPressureKpa;
    let peakCwIn = faultState.telemetry.cwInTempC;
    for (let i = 0; i < 180; i += 1) {
      faultState = stepSimulation(faultState, fanFaultControls, 1.0);
      assertTelemetryFinite(faultState.telemetry);
      peakCondP = Math.max(peakCondP, faultState.telemetry.condPressureKpa);
      peakCwIn = Math.max(peakCwIn, faultState.telemetry.cwInTempC);
      if (faultState.telemetry.plant.interlock.tripReason === 'high_pressure') {
        break;
      }
    }

    expect(peakCwIn).toBeGreaterThan(baseCwIn + 8.0);
    expect(peakCondP).toBeGreaterThan(baseCondP + 300);
    expect(faultState.telemetry.plant.activeFault).toBe('tower_fan_fault');
    expect(faultState.telemetry.plant.faultComponentId).toBe('cooling_tower');
    expect(faultState.telemetry.plant.faultLabel).toBe('故障演练：屋顶冷却塔风机故障');
  });
});
