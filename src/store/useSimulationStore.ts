import { create } from 'zustand';
import {
  DEFAULT_CONTROLS,
  type ComponentId,
  type FaultMode,
  type HistorySample,
  type SimulationControls,
  type SimulationTelemetry,
  type SolverInternalState,
  type ViewMode,
} from '../types/simulation';
import {
  createInitialSolverState,
  resetSolverTrip,
  stepSimulation,
} from '../engine/chillerSolver';

export type PresetId =
  | 'standard'
  | 'summer_heavy'
  | 'shoulder_low'
  | 'surge_test';

export interface PresetDefinition {
  id: PresetId;
  name: string;
  subtitle: string;
  danger?: boolean;
  controls: Partial<SimulationControls>;
}

export const PRESET_DEFINITIONS: PresetDefinition[] = [
  {
    id: 'standard',
    name: '标准满负荷',
    subtitle: '100% · 湿球 25.5°C',
    controls: {
      running: true,
      controlMode: 'auto',
      plantAutoAction: 'run',
      buildingLoadPct: 100,
      chwSetpointC: 7.0,
      outdoorWetBulbC: 25.5,
      activeFault: 'none',
    },
  },
  {
    id: 'summer_heavy',
    name: '夏季高湿重载',
    subtitle: '105% · 湿球 29.5°C',
    controls: {
      running: true,
      controlMode: 'auto',
      plantAutoAction: 'run',
      buildingLoadPct: 105,
      chwSetpointC: 6.5,
      outdoorWetBulbC: 29.5,
      activeFault: 'none',
    },
  },
  {
    id: 'shoulder_low',
    name: '过渡季低负荷',
    subtitle: '35% · 湿球 18.0°C',
    controls: {
      running: true,
      controlMode: 'auto',
      plantAutoAction: 'run',
      buildingLoadPct: 35,
      chwSetpointC: 8.0,
      outdoorWetBulbC: 18.0,
      activeFault: 'none',
    },
  },
  {
    id: 'surge_test',
    name: '临界喘振测试',
    subtitle: '导叶 16% · 湿球 29.5°C',
    danger: true,
    controls: {
      running: true,
      controlMode: 'manual',
      buildingLoadPct: 22,
      chwSetpointC: 5.5,
      outdoorWetBulbC: 29.5,
      manualIgvPct: 16,
      manualFreqHz: 38,
      manualChwValveOpen: true,
      manualCwValveOpen: true,
      manualChwPumpRun: true,
      manualChwPumpFreqHz: 45,
      manualCwPumpRun: true,
      manualCwPumpFreqHz: 45,
      manualTowerFanRun: true,
      manualTowerFanFreqHz: 25,
      activeFault: 'surge',
    },
  },
];

const MAX_HISTORY_SAMPLES = 120;
const SAMPLE_INTERVAL_SEC = 0.5;
const UI_SYNC_INTERVAL_SEC = 0.1;

const FAULT_TARGET_COMPONENT: Record<FaultMode, ComponentId | null> = {
  none: null,
  surge: 'compressor',
  condenser_fouling: 'condenser',
  tower_fan_fault: 'cooling_tower',
};

function toHistorySample(t: SimulationTelemetry): HistorySample {
  return {
    timestampSec: t.timestampSec,
    cop: t.cop,
    plantCop: t.plant.plantCop,
    coolingCapacityRt: t.coolingCapacityRt,
    compressorPowerKw: t.compressorPowerKw,
    totalPlantPowerKw: t.plant.totalPlantPowerKw,
    chwOutTempC: t.chwOutTempC,
    evapPressureKpa: t.evapPressureKpa,
    condPressureKpa: t.condPressureKpa,
  };
}

// 模块级 60fps 实时求解状态与 10Hz React UI 同步累加器
let liveSolverState: SolverInternalState = createInitialSolverState(DEFAULT_CONTROLS);
let uiSyncAccumSec = 0;

/**
 * 供 Three.js useFrame 60fps 零开销直读最新物理遥测（绕过 React 重渲染）
 */
export function getLiveTelemetry(): SimulationTelemetry {
  return liveSolverState.telemetry;
}

function hasDiscreteStateJump(
  prev: SimulationTelemetry,
  next: SimulationTelemetry
): boolean {
  return (
    prev.plant.interlock.tripReason !== next.plant.interlock.tripReason ||
    prev.plant.sequencePhase !== next.plant.sequencePhase ||
    prev.plant.chillerActualRunning !== next.plant.chillerActualRunning ||
    prev.isSurgeWarning !== next.isSurgeWarning ||
    prev.plant.interlock.isHighPressureAlarm !==
      next.plant.interlock.isHighPressureAlarm ||
    prev.plant.activeFault !== next.plant.activeFault
  );
}

interface SimulationStore {
  controls: SimulationControls;
  solverState: SolverInternalState;
  telemetry: SimulationTelemetry;
  history: HistorySample[];
  selectedComponent: ComponentId | null;
  viewMode: ViewMode;
  xrayMode: boolean;
  showCallouts: boolean;
  activePreset: PresetId | null;

  setControl: <K extends keyof SimulationControls>(
    key: K,
    value: SimulationControls[K]
  ) => void;
  setFaultMode: (fault: FaultMode) => void;
  startPlantAuto: () => void;
  stopPlantAuto: () => void;
  resetTrip: () => void;
  applyPreset: (presetId: PresetId) => void;
  setViewMode: (mode: ViewMode) => void;
  toggleXray: () => void;
  toggleCallouts: () => void;
  selectComponent: (id: ComponentId | null) => void;
  tick: (dtSec: number) => void;
  resetSimulation: () => void;
}

export const useSimulationStore = create<SimulationStore>((set, get) => ({
  controls: { ...DEFAULT_CONTROLS },
  solverState: liveSolverState,
  telemetry: liveSolverState.telemetry,
  history: [toHistorySample(liveSolverState.telemetry)],
  selectedComponent: 'compressor',
  viewMode: 'split',
  xrayMode: false,
  showCallouts: true,
  activePreset: null,

  setControl: (key, value) =>
    set((state) => {
      const currentTelemetry = liveSolverState.telemetry;
      const nextControls: SimulationControls = {
        ...state.controls,
        [key]: value,
      };
      // 切换到手动模式时，同步当前机房外围设备实际运行状态与主机参数，避免切换瞬间误停设备导致跳机
      if (key === 'controlMode' && value === 'manual') {
        const plant = currentTelemetry.plant;
        nextControls.running = plant.chillerActualRunning;
        nextControls.manualIgvPct = Math.round(
          Math.min(100, Math.max(15, currentTelemetry.igvOpeningPct || 50))
        );
        nextControls.manualFreqHz = Math.round(
          Math.min(60, Math.max(30, currentTelemetry.compressorFreqHz || 45))
        );
        nextControls.manualChwValveOpen =
          plant.chwValve.commandOpen || plant.chwValve.isOpen;
        nextControls.manualCwValveOpen =
          plant.cwValve.commandOpen || plant.cwValve.isOpen;
        nextControls.manualChwPumpRun = plant.chwPump.running;
        nextControls.manualChwPumpFreqHz = Math.round(
          Math.min(50, Math.max(30, plant.chwPump.freqHz || 45))
        );
        nextControls.manualCwPumpRun = plant.cwPump.running;
        nextControls.manualCwPumpFreqHz = Math.round(
          Math.min(50, Math.max(30, plant.cwPump.freqHz || 45))
        );
        nextControls.manualTowerFanRun = plant.coolingTower.running;
        nextControls.manualTowerFanFreqHz = Math.round(
          Math.min(50, Math.max(0, plant.coolingTower.fanFreqHz))
        );
      }
      uiSyncAccumSec = 0;
      return {
        controls: nextControls,
        solverState: liveSolverState,
        telemetry: currentTelemetry,
        activePreset: key === 'simSpeed' ? state.activePreset : null,
      };
    }),

  setFaultMode: (fault) =>
    set((state) => {
      uiSyncAccumSec = 0;
      if (fault === 'none') {
        const wasTripped =
          liveSolverState.tripReason !== 'none' ||
          liveSolverState.sequencePhase === 'tripped';
        if (wasTripped) {
          liveSolverState = resetSolverTrip(liveSolverState);
        }
        const nextControls: SimulationControls = {
          ...state.controls,
          activeFault: 'none',
          ...(wasTripped
            ? {
                controlMode: 'auto',
                plantAutoAction: 'run',
                running: true,
              }
            : state.controls.controlMode === 'manual' &&
                state.controls.activeFault === 'surge'
              ? {
                  controlMode: 'auto',
                  plantAutoAction: 'run',
                  running: true,
                }
              : {}),
        };
        return {
          controls: nextControls,
          solverState: liveSolverState,
          telemetry: liveSolverState.telemetry,
          activePreset:
            state.activePreset === 'surge_test' ? null : state.activePreset,
        };
      }

      const targetComponent = FAULT_TARGET_COMPONENT[fault];
      return {
        controls: {
          ...state.controls,
          activeFault: fault,
        },
        solverState: liveSolverState,
        telemetry: liveSolverState.telemetry,
        selectedComponent: targetComponent ?? state.selectedComponent,
        activePreset: null,
      };
    }),

  startPlantAuto: () =>
    set((state) => {
      uiSyncAccumSec = 0;
      const wasTripped =
        liveSolverState.tripReason !== 'none' ||
        liveSolverState.sequencePhase === 'tripped';
      if (wasTripped) {
        liveSolverState = resetSolverTrip(liveSolverState);
      }
      return {
        controls: {
          ...state.controls,
          controlMode: 'auto',
          plantAutoAction: 'run',
          running: true,
        },
        solverState: liveSolverState,
        telemetry: liveSolverState.telemetry,
      };
    }),

  stopPlantAuto: () =>
    set((state) => {
      uiSyncAccumSec = 0;
      return {
        controls: {
          ...state.controls,
          controlMode: 'auto',
          plantAutoAction: 'stop',
          running: false,
        },
        solverState: liveSolverState,
        telemetry: liveSolverState.telemetry,
        activePreset: null,
      };
    }),

  resetTrip: () =>
    set((state) => {
      uiSyncAccumSec = 0;
      liveSolverState = resetSolverTrip(liveSolverState);
      return {
        controls: {
          ...state.controls,
          running: false,
          plantAutoAction:
            state.controls.controlMode === 'auto'
              ? 'stop'
              : state.controls.plantAutoAction,
        },
        solverState: liveSolverState,
        telemetry: liveSolverState.telemetry,
      };
    }),

  applyPreset: (presetId) =>
    set((state) => {
      const preset = PRESET_DEFINITIONS.find((p) => p.id === presetId);
      if (!preset) return state;
      uiSyncAccumSec = 0;
      const wasTripped =
        liveSolverState.tripReason !== 'none' ||
        liveSolverState.sequencePhase === 'tripped';
      if (wasTripped) {
        liveSolverState = resetSolverTrip(liveSolverState);
      }
      return {
        controls: {
          ...state.controls,
          activeFault: 'none',
          ...preset.controls,
        },
        solverState: liveSolverState,
        telemetry: liveSolverState.telemetry,
        activePreset: presetId,
      };
    }),

  setViewMode: (mode) => set({ viewMode: mode }),

  toggleXray: () => set((state) => ({ xrayMode: !state.xrayMode })),

  toggleCallouts: () => set((state) => ({ showCallouts: !state.showCallouts })),

  selectComponent: (id) => set({ selectedComponent: id }),

  tick: (dtSec) => {
    const clampedDt = Math.min(0.1, Math.max(0.001, dtSec));
    const state = get();
    liveSolverState = stepSimulation(liveSolverState, state.controls, clampedDt);
    uiSyncAccumSec += clampedDt;

    const nextTelemetry = liveSolverState.telemetry;
    const needsSync =
      uiSyncAccumSec >= UI_SYNC_INTERVAL_SEC ||
      hasDiscreteStateJump(state.telemetry, nextTelemetry);

    if (!needsSync) {
      return;
    }

    uiSyncAccumSec = 0;

    const lastSample = state.history[state.history.length - 1];
    let nextHistory = state.history;
    if (
      !lastSample ||
      nextTelemetry.timestampSec - lastSample.timestampSec >= SAMPLE_INTERVAL_SEC
    ) {
      const sample = toHistorySample(nextTelemetry);
      nextHistory =
        state.history.length >= MAX_HISTORY_SAMPLES
          ? [
              ...state.history.slice(state.history.length - MAX_HISTORY_SAMPLES + 1),
              sample,
            ]
          : [...state.history, sample];
    }

    set({
      solverState: liveSolverState,
      telemetry: nextTelemetry,
      history: nextHistory,
    });
  },

  resetSimulation: () =>
    set(() => {
      const freshControls = { ...DEFAULT_CONTROLS };
      liveSolverState = createInitialSolverState(freshControls);
      uiSyncAccumSec = 0;
      return {
        controls: freshControls,
        solverState: liveSolverState,
        telemetry: liveSolverState.telemetry,
        history: [toHistorySample(liveSolverState.telemetry)],
        activePreset: null,
      };
    }),
}));
