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

const initialSolverState = createInitialSolverState(DEFAULT_CONTROLS);

export const useSimulationStore = create<SimulationStore>((set) => ({
  controls: { ...DEFAULT_CONTROLS },
  solverState: initialSolverState,
  telemetry: initialSolverState.telemetry,
  history: [toHistorySample(initialSolverState.telemetry)],
  selectedComponent: 'compressor',
  viewMode: 'split',
  xrayMode: false,
  showCallouts: true,
  activePreset: null,

  setControl: (key, value) =>
    set((state) => {
      const nextControls: SimulationControls = {
        ...state.controls,
        [key]: value,
      };
      // 切换到手动模式时，同步当前机房外围设备实际运行状态与主机参数，避免切换瞬间误停设备导致跳机
      if (key === 'controlMode' && value === 'manual') {
        const plant = state.telemetry.plant;
        nextControls.running = plant.chillerActualRunning;
        nextControls.manualIgvPct = Math.round(
          Math.min(100, Math.max(15, state.telemetry.igvOpeningPct || 50))
        );
        nextControls.manualFreqHz = Math.round(
          Math.min(60, Math.max(30, state.telemetry.compressorFreqHz || 45))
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
      return {
        controls: nextControls,
        activePreset: key === 'simSpeed' ? state.activePreset : null,
      };
    }),

  setFaultMode: (fault) =>
    set((state) => {
      if (fault === 'none') {
        const wasTripped =
          state.solverState.tripReason !== 'none' ||
          state.solverState.sequencePhase === 'tripped';
        const nextSolver = wasTripped
          ? resetSolverTrip(state.solverState)
          : state.solverState;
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
          solverState: nextSolver,
          telemetry: nextSolver.telemetry,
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
        selectedComponent: targetComponent ?? state.selectedComponent,
        activePreset: null,
      };
    }),

  startPlantAuto: () =>
    set((state) => {
      const wasTripped =
        state.solverState.tripReason !== 'none' ||
        state.solverState.sequencePhase === 'tripped';
      const clearedSolver = wasTripped
        ? resetSolverTrip(state.solverState)
        : state.solverState;
      return {
        controls: {
          ...state.controls,
          controlMode: 'auto',
          plantAutoAction: 'run',
          running: true,
        },
        solverState: clearedSolver,
        telemetry: clearedSolver.telemetry,
      };
    }),

  stopPlantAuto: () =>
    set((state) => ({
      controls: {
        ...state.controls,
        controlMode: 'auto',
        plantAutoAction: 'stop',
        running: false,
      },
      activePreset: null,
    })),

  resetTrip: () =>
    set((state) => {
      const clearedSolver = resetSolverTrip(state.solverState);
      return {
        controls: {
          ...state.controls,
          running: false,
          plantAutoAction:
            state.controls.controlMode === 'auto'
              ? 'stop'
              : state.controls.plantAutoAction,
        },
        solverState: clearedSolver,
        telemetry: clearedSolver.telemetry,
      };
    }),

  applyPreset: (presetId) =>
    set((state) => {
      const preset = PRESET_DEFINITIONS.find((p) => p.id === presetId);
      if (!preset) return state;
      const wasTripped =
        state.solverState.tripReason !== 'none' ||
        state.solverState.sequencePhase === 'tripped';
      const clearedSolver = wasTripped
        ? resetSolverTrip(state.solverState)
        : state.solverState;
      return {
        controls: {
          ...state.controls,
          activeFault: 'none',
          ...preset.controls,
        },
        solverState: clearedSolver,
        telemetry: clearedSolver.telemetry,
        activePreset: presetId,
      };
    }),

  setViewMode: (mode) => set({ viewMode: mode }),

  toggleXray: () => set((state) => ({ xrayMode: !state.xrayMode })),

  toggleCallouts: () => set((state) => ({ showCallouts: !state.showCallouts })),

  selectComponent: (id) => set({ selectedComponent: id }),

  tick: (dtSec) =>
    set((state) => {
      const clampedDt = Math.min(0.1, Math.max(0.001, dtSec));
      const nextSolverState = stepSimulation(
        state.solverState,
        state.controls,
        clampedDt
      );
      const nextTelemetry = nextSolverState.telemetry;

      const lastSample = state.history[state.history.length - 1];
      let nextHistory = state.history;
      if (
        !lastSample ||
        nextTelemetry.timestampSec - lastSample.timestampSec >= SAMPLE_INTERVAL_SEC
      ) {
        const sample = toHistorySample(nextTelemetry);
        nextHistory =
          state.history.length >= MAX_HISTORY_SAMPLES
            ? [...state.history.slice(state.history.length - MAX_HISTORY_SAMPLES + 1), sample]
            : [...state.history, sample];
      }

      return {
        solverState: nextSolverState,
        telemetry: nextTelemetry,
        history: nextHistory,
      };
    }),

  resetSimulation: () =>
    set(() => {
      const freshControls = { ...DEFAULT_CONTROLS };
      const freshSolver = createInitialSolverState(freshControls);
      return {
        controls: freshControls,
        solverState: freshSolver,
        telemetry: freshSolver.telemetry,
        history: [toHistorySample(freshSolver.telemetry)],
        activePreset: null,
      };
    }),
}));
