import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Cpu,
  Fan,
  Play,
  Power,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Square,
  Wrench,
} from 'lucide-react';
import {
  PRESET_DEFINITIONS,
  useSimulationStore,
} from '../../store/useSimulationStore';
import type { FaultMode } from '../../types/simulation';

const SIM_SPEEDS: (1 | 2 | 5)[] = [1, 2, 5];

const FAULT_OPTIONS: { id: FaultMode; label: string; hint: string }[] = [
  { id: 'none', label: '正常', hint: '' },
  {
    id: 'surge',
    label: '喘振告警',
    hint: '压缩机压比逼近喘振线，裕度跌破 15%',
  },
  {
    id: 'condenser_fouling',
    label: '冷凝器结垢',
    hint: '传热管污垢热阻增大，冷凝压升、COP 下降',
  },
  {
    id: 'tower_fan_fault',
    label: '冷却塔风机故障',
    hint: '屋顶风机失电停转 0Hz，冷却水温持续攀升',
  },
];

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  decimals?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

function SliderControl({
  label,
  value,
  min,
  max,
  step,
  unit,
  decimals = 0,
  disabled = false,
  onChange,
}: SliderControlProps) {
  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between text-[11px] leading-tight">
        <span className="text-[#8B9BB0]">{label}</span>
        <span className="font-mono font-medium tabular-nums text-[#E6EDF3]">
          {value.toFixed(decimals)} {unit}
        </span>
      </div>
      <input
        type="range"
        className="scada-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
}

interface ProgressBarReadoutProps {
  label: string;
  value: number;
  min?: number;
  max: number;
  unit: string;
  decimals?: number;
  barClass?: string;
  valueClass?: string;
}

function ProgressBarReadout({
  label,
  value,
  min = 0,
  max,
  unit,
  decimals = 1,
  barClass = 'bg-[#38BDF8]',
  valueClass = 'text-[#E6EDF3]',
}: ProgressBarReadoutProps) {
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between text-[11px] leading-tight">
        <span className="text-[#8B9BB0]">{label}</span>
        <span className={`font-mono font-medium tabular-nums ${valueClass}`}>
          {value.toFixed(decimals)} {unit}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[#263241]">
        <div
          className={`h-full transition-all duration-150 ${barClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function ControlPanel() {
  const controls = useSimulationStore((s) => s.controls);
  const telemetry = useSimulationStore((s) => s.telemetry);
  const activePreset = useSimulationStore((s) => s.activePreset);
  const setControl = useSimulationStore((s) => s.setControl);
  const setFaultMode = useSimulationStore((s) => s.setFaultMode);
  const startPlantAuto = useSimulationStore((s) => s.startPlantAuto);
  const stopPlantAuto = useSimulationStore((s) => s.stopPlantAuto);
  const resetTrip = useSimulationStore((s) => s.resetTrip);
  const applyPreset = useSimulationStore((s) => s.applyPreset);
  const resetSimulation = useSimulationStore((s) => s.resetSimulation);

  // 可折叠抽屉：默认收起以保证 1366×768 视口下全部核心控件与底部 IGV/频率零裁切
  const [speedDrawerOpen, setSpeedDrawerOpen] = useState(false);
  const [presetDrawerOpen, setPresetDrawerOpen] = useState(false);

  const plant = telemetry.plant;
  const interlock = plant.interlock;
  const isManual = controls.controlMode === 'manual';
  const isTripped =
    interlock.tripReason !== 'none' || plant.sequencePhase === 'tripped';
  const activeFault: FaultMode = controls.activeFault ?? 'none';
  const activeFaultMeta = FAULT_OPTIONS.find((f) => f.id === activeFault);

  const activePresetLabel =
    PRESET_DEFINITIONS.find((p) => p.id === activePreset)?.name ?? '自定义工况';

  const surgeBarClass =
    telemetry.surgeMarginPct < 15
      ? 'bg-[#EF4444]'
      : telemetry.surgeMarginPct < 25
        ? 'bg-[#F59E0B]'
        : 'bg-[#10B981]';
  const surgeValueClass =
    telemetry.surgeMarginPct < 15
      ? 'text-[#EF4444]'
      : telemetry.surgeMarginPct < 25
        ? 'text-[#F59E0B]'
        : 'text-[#10B981]';

  const stepProgressPct =
    plant.sequenceStepTotal > 0
      ? Math.min(
          100,
          Math.max(0, (plant.sequenceStepIndex / plant.sequenceStepTotal) * 100)
        )
      : plant.sequencePhase === 'running'
        ? 100
        : 0;

  return (
    <aside className="h-full w-full flex flex-col min-h-0 select-none">
      {/* 面板顶栏 */}
      <div className="h-9 shrink-0 px-2.5 border-b border-[#253445] flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E6EDF3]">
          <Sliders className="h-3.5 w-3.5 text-[#8B9BB0]" />
          <span>机房操控台</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-mono tabular-nums text-[#8B9BB0]">
            T+{telemetry.timestampSec.toFixed(0)}s
          </span>
          <button
            type="button"
            onClick={resetSimulation}
            title="重置仿真参数与历史曲线"
            className="flex h-6 items-center gap-1 rounded-md border border-[#263241] bg-[#1C2530] px-2 text-[11px] text-[#8B9BB0] hover:border-[#364659] hover:text-[#E6EDF3] transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>重置</span>
          </button>
        </div>
      </div>

      {/* 主控制内容区：1366×768 紧凑排版，自动模式收起抽屉时零裁切 */}
      <div className="flex-1 overflow-y-auto scada-scroll p-2 space-y-1.5">
        {/* 1. 模式切换 + 自动启停与联锁时序 */}
        <section className="rounded-md border border-[#263241] bg-[#0F141A]/60 p-2 space-y-1.5">
          <div className="grid grid-cols-2 gap-1 rounded-md border border-[#263241] bg-[#0F141A] p-0.5">
            <button
              type="button"
              onClick={() => setControl('controlMode', 'auto')}
              className={`flex h-7 items-center justify-center gap-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                !isManual
                  ? 'bg-[#1C2530] text-[#E6EDF3] border border-[#38BDF8]/60'
                  : 'text-[#8B9BB0] hover:text-[#E6EDF3] border border-transparent'
              }`}
            >
              <Cpu className="h-3 w-3" />
              <span>自动联锁</span>
            </button>
            <button
              type="button"
              onClick={() => setControl('controlMode', 'manual')}
              className={`flex h-7 items-center justify-center gap-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                isManual
                  ? 'bg-[#1C2530] text-[#FCD34D] border border-[#F59E0B]/60'
                  : 'text-[#8B9BB0] hover:text-[#E6EDF3] border border-transparent'
              }`}
            >
              <Wrench className="h-3 w-3" />
              <span>手动超驰</span>
            </button>
          </div>

          {!isManual && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={startPlantAuto}
                  className={`flex h-7 items-center justify-center gap-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                    controls.plantAutoAction === 'run' && !isTripped
                      ? 'border-[#10B981] bg-[#10B981]/15 text-[#34D399]'
                      : 'border-[#263241] bg-[#1C2530] text-[#E6EDF3] hover:border-[#10B981]/60'
                  }`}
                >
                  <Play className="h-3 w-3" />
                  <span>一键开机</span>
                </button>
                <button
                  type="button"
                  onClick={stopPlantAuto}
                  className={`flex h-7 items-center justify-center gap-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                    controls.plantAutoAction === 'stop'
                      ? 'border-[#EF4444] bg-[#EF4444]/15 text-[#FCA5A5]'
                      : 'border-[#263241] bg-[#1C2530] text-[#E6EDF3] hover:border-[#EF4444]/60'
                  }`}
                >
                  <Square className="h-2.5 w-2.5" />
                  <span>一键停机</span>
                </button>
              </div>

              <div className="space-y-1 rounded border border-[#263241] bg-[#161D26] px-2 py-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#E6EDF3] truncate">
                    {plant.sequenceLabel}
                  </span>
                  {plant.sequenceStepTotal > 0 && (
                    <span className="font-mono text-[10px] tabular-nums text-[#8B9BB0] shrink-0 ml-1">
                      {plant.sequenceStepIndex}/{plant.sequenceStepTotal}
                    </span>
                  )}
                </div>
                <div className="h-1 w-full overflow-hidden rounded-sm bg-[#263241]">
                  <div
                    className={`h-full transition-all duration-200 ${
                      isTripped
                        ? 'bg-[#EF4444]'
                        : plant.sequencePhase.startsWith('stopping')
                          ? 'bg-[#F59E0B]'
                          : 'bg-[#10B981]'
                    }`}
                    style={{ width: `${stepProgressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        interlock.chwFlowSwitchClosed
                          ? 'text-[#10B981]'
                          : 'text-[#8B9BB0]'
                      }
                    >
                      CHW-FS:{interlock.chwFlowSwitchClosed ? '通' : '断'}
                    </span>
                    <span
                      className={
                        interlock.cwFlowSwitchClosed
                          ? 'text-[#10B981]'
                          : 'text-[#8B9BB0]'
                      }
                    >
                      CW-FS:{interlock.cwFlowSwitchClosed ? '通' : '断'}
                    </span>
                  </div>
                  <span
                    className={
                      interlock.flowConfirmed ? 'text-[#10B981]' : 'text-[#F59E0B]'
                    }
                  >
                    稳流 {Math.min(3, interlock.flowStableSec).toFixed(1)}/3.0s
                  </span>
                </div>
              </div>
            </>
          )}
        </section>

        {/* 保护跳机卡片 */}
        {isTripped && (
          <section className="rounded-md border border-[#EF4444] bg-[#EF4444]/10 p-2 space-y-1.5">
            <div className="flex items-start gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-[#EF4444] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[#FCA5A5]">
                  保护跳机 ({interlock.tripReason})
                </div>
                <div className="text-[10px] leading-snug text-[#E6EDF3]/90">
                  {interlock.tripMessage ?? '检测到异常保护条件，主机已联锁停机。'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={resetTrip}
              className="h-7 w-full rounded-md border border-[#EF4444] bg-[#EF4444]/20 text-[11px] font-medium text-[#FEE2E2] hover:bg-[#EF4444]/30 transition-colors cursor-pointer"
            >
              复位跳机故障
            </button>
          </section>
        )}

        {/* 2. 故障模拟演练区 (2x2 分段按钮组) */}
        <section className="rounded-md border border-[#263241] bg-[#0F141A]/60 p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[#E6EDF3]">故障模拟</span>
            <span
              className={`font-mono text-[10px] ${
                activeFault === 'none' ? 'text-[#10B981]' : 'text-[#EF4444]'
              }`}
            >
              {activeFault === 'none' ? '正常态' : '演练激活'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {FAULT_OPTIONS.map((opt) => {
              const selected = activeFault === opt.id;
              const isFaultBtn = opt.id !== 'none';
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFaultMode(opt.id)}
                  className={`flex h-7 items-center justify-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors cursor-pointer truncate ${
                    selected
                      ? isFaultBtn
                        ? 'border-[#EF4444] bg-[#EF4444]/20 text-[#FCA5A5]'
                        : 'border-[#10B981]/70 bg-[#10B981]/12 text-[#34D399]'
                      : 'border-[#263241] bg-[#1C2530] text-[#8B9BB0] hover:border-[#364659] hover:text-[#E6EDF3]'
                  }`}
                >
                  {isFaultBtn && selected && (
                    <AlertTriangle className="h-3 w-3 text-[#EF4444] shrink-0" />
                  )}
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
          {activeFault !== 'none' && activeFaultMeta?.hint && (
            <div className="text-[10px] leading-tight text-[#FCA5A5] truncate" title={activeFaultMeta.hint}>
              {activeFaultMeta.hint}
            </div>
          )}
        </section>

        {/* 3. 可折叠抽屉组：仿真倍速 + 快捷工况预设（默认收起） */}
        <section className="space-y-1.5">
          {/* 抽屉 A：仿真倍速 */}
          <div className="rounded-md border border-[#263241] bg-[#0F141A]/60 overflow-hidden">
            <button
              type="button"
              onClick={() => setSpeedDrawerOpen((v) => !v)}
              className="flex h-7 w-full items-center justify-between px-2 text-[11px] hover:bg-[#1C2530]/60 transition-colors cursor-pointer"
            >
              <span className="font-medium text-[#E6EDF3]">仿真倍速</span>
              <span className="flex items-center gap-1 font-mono tabular-nums text-[#38BDF8]">
                <span>{controls.simSpeed}x</span>
                {speedDrawerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#8B9BB0]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#8B9BB0]" />
                )}
              </span>
            </button>
            {speedDrawerOpen && (
              <div className="grid grid-cols-3 gap-1 border-t border-[#263241] p-1.5 bg-[#161D26]">
                {SIM_SPEEDS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setControl('simSpeed', spd)}
                    className={`h-7 rounded border text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                      controls.simSpeed === spd
                        ? 'border-[#38BDF8]/60 bg-[#1C2530] text-[#38BDF8]'
                        : 'border-[#263241] bg-[#0F141A] text-[#8B9BB0] hover:text-[#E6EDF3]'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 抽屉 B：快捷工况预设 */}
          <div className="rounded-md border border-[#263241] bg-[#0F141A]/60 overflow-hidden">
            <button
              type="button"
              onClick={() => setPresetDrawerOpen((v) => !v)}
              className="flex h-7 w-full items-center justify-between px-2 text-[11px] hover:bg-[#1C2530]/60 transition-colors cursor-pointer"
            >
              <span className="font-medium text-[#E6EDF3]">快捷工况预设</span>
              <span className="flex items-center gap-1 text-[10px] text-[#8B9BB0]">
                <span className="max-w-[110px] truncate">{activePresetLabel}</span>
                {presetDrawerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#8B9BB0]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#8B9BB0]" />
                )}
              </span>
            </button>
            {presetDrawerOpen && (
              <div className="grid grid-cols-2 gap-1.5 border-t border-[#263241] p-2 bg-[#161D26]">
                {PRESET_DEFINITIONS.map((preset) => {
                  const isActive = activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.id)}
                      className={`rounded-md border px-2 py-1.5 text-left transition-colors cursor-pointer ${
                        isActive
                          ? preset.danger
                            ? 'border-[#EF4444] bg-[#EF4444]/12 text-[#FCA5A5]'
                            : 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#E6EDF3]'
                          : 'border-[#263241] bg-[#1C2530] text-[#E6EDF3] hover:border-[#364659]'
                      }`}
                    >
                      <div className="flex items-center gap-1 text-[11px] font-medium leading-tight">
                        {preset.danger && (
                          <AlertTriangle className="h-3 w-3 text-[#F59E0B] shrink-0" />
                        )}
                        <span className="truncate">{preset.name}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#8B9BB0] leading-tight">
                        {preset.subtitle}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 4. 负荷与室外湿球边界 */}
        <section className="space-y-1.5 rounded-md border border-[#263241] bg-[#0F141A]/60 p-2">
          <div className="text-[11px] font-medium text-[#E6EDF3]">
            负荷与室外湿球边界
          </div>

          <SliderControl
            label="建筑冷负荷"
            value={controls.buildingLoadPct}
            min={20}
            max={110}
            step={1}
            unit="%"
            onChange={(v) => setControl('buildingLoadPct', v)}
          />

          <SliderControl
            label="冷冻水出水设定"
            value={controls.chwSetpointC}
            min={5}
            max={12}
            step={0.5}
            unit="°C"
            decimals={1}
            onChange={(v) => setControl('chwSetpointC', v)}
          />

          <SliderControl
            label="室外湿球温度"
            value={controls.outdoorWetBulbC}
            min={15}
            max={30}
            step={0.5}
            unit="°C"
            decimals={1}
            onChange={(v) => setControl('outdoorWetBulbC', v)}
          />

          {/* 屋顶冷却塔闭环热平衡只读输出 */}
          <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-[#263241] font-mono tabular-nums">
            <div className="flex items-center justify-between rounded border border-[#263241] bg-[#161D26] px-2 py-1">
              <span className="font-sans text-[10px] text-[#8B9BB0]">冷却出水</span>
              <span className="text-[11px] font-semibold text-[#E6EDF3]">
                {telemetry.cwInTempC.toFixed(1)}°C
              </span>
            </div>
            <div className="flex items-center justify-between rounded border border-[#263241] bg-[#161D26] px-2 py-1">
              <span className="font-sans text-[10px] text-[#8B9BB0]">冷幅</span>
              <span className="text-[11px] font-semibold text-[#38BDF8]">
                {plant.coolingTower.approachC.toFixed(1)}K
              </span>
            </div>
          </div>
        </section>

        {/* 5. 手动模式：外围设备独立手操区 */}
        {isManual && (
          <section className="space-y-2 rounded-md border border-[#263241] bg-[#0F141A]/60 p-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-[#E6EDF3]">外围设备手操</span>
              <span className="text-[10px] text-[#F59E0B]">联锁生效</span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setControl('manualChwValveOpen', !controls.manualChwValveOpen)
                }
                className={`flex h-8 items-center justify-between rounded-md border px-2 text-[11px] transition-colors cursor-pointer ${
                  controls.manualChwValveOpen
                    ? 'border-[#10B981]/60 bg-[#10B981]/10 text-[#E6EDF3]'
                    : 'border-[#263241] bg-[#1C2530] text-[#8B9BB0] hover:border-[#364659]'
                }`}
              >
                <span className="font-mono font-medium">CHW-V1</span>
                <span className="font-mono text-[10px] tabular-nums">
                  {plant.chwValve.positionPct.toFixed(0)}%
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setControl('manualCwValveOpen', !controls.manualCwValveOpen)
                }
                className={`flex h-8 items-center justify-between rounded-md border px-2 text-[11px] transition-colors cursor-pointer ${
                  controls.manualCwValveOpen
                    ? 'border-[#10B981]/60 bg-[#10B981]/10 text-[#E6EDF3]'
                    : 'border-[#263241] bg-[#1C2530] text-[#8B9BB0] hover:border-[#364659]'
                }`}
              >
                <span className="font-mono font-medium">CW-V1</span>
                <span className="font-mono text-[10px] tabular-nums">
                  {plant.cwValve.positionPct.toFixed(0)}%
                </span>
              </button>
            </div>

            <div className="space-y-1.5 rounded border border-[#263241] bg-[#161D26] p-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setControl('manualChwPumpRun', !controls.manualChwPumpRun)
                  }
                  className={`flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                    controls.manualChwPumpRun
                      ? 'border-[#10B981]/60 bg-[#10B981]/12 text-[#34D399]'
                      : 'border-[#263241] bg-[#1C2530] text-[#8B9BB0]'
                  }`}
                >
                  <Power className="h-3 w-3" />
                  <span>CHWP</span>
                </button>
                <span className="text-[10px] font-mono tabular-nums text-[#8B9BB0]">
                  {plant.chwPump.flowLs.toFixed(0)}L/s · {plant.chwPump.powerKw.toFixed(0)}kW
                </span>
              </div>
              <SliderControl
                label="冷冻泵频率"
                value={controls.manualChwPumpFreqHz}
                min={30}
                max={50}
                step={1}
                unit="Hz"
                disabled={!controls.manualChwPumpRun}
                onChange={(v) => setControl('manualChwPumpFreqHz', v)}
              />
            </div>

            <div className="space-y-1.5 rounded border border-[#263241] bg-[#161D26] p-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setControl('manualCwPumpRun', !controls.manualCwPumpRun)
                  }
                  className={`flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                    controls.manualCwPumpRun
                      ? 'border-[#10B981]/60 bg-[#10B981]/12 text-[#34D399]'
                      : 'border-[#263241] bg-[#1C2530] text-[#8B9BB0]'
                  }`}
                >
                  <Power className="h-3 w-3" />
                  <span>CWP</span>
                </button>
                <span className="text-[10px] font-mono tabular-nums text-[#8B9BB0]">
                  {plant.cwPump.flowLs.toFixed(0)}L/s · {plant.cwPump.powerKw.toFixed(0)}kW
                </span>
              </div>
              <SliderControl
                label="冷却泵频率"
                value={controls.manualCwPumpFreqHz}
                min={30}
                max={50}
                step={1}
                unit="Hz"
                disabled={!controls.manualCwPumpRun}
                onChange={(v) => setControl('manualCwPumpFreqHz', v)}
              />
            </div>

            <div className="space-y-1.5 rounded border border-[#263241] bg-[#161D26] p-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setControl('manualTowerFanRun', !controls.manualTowerFanRun)
                  }
                  className={`flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                    controls.manualTowerFanRun
                      ? 'border-[#10B981]/60 bg-[#10B981]/12 text-[#34D399]'
                      : 'border-[#263241] bg-[#1C2530] text-[#8B9BB0]'
                  }`}
                >
                  <Fan className="h-3 w-3" />
                  <span>CT 屋顶风机</span>
                </button>
                <span className="text-[10px] font-mono tabular-nums text-[#8B9BB0]">
                  {plant.coolingTower.fanPowerKw.toFixed(1)} kW
                </span>
              </div>
              <SliderControl
                label="风机频率"
                value={controls.manualTowerFanFreqHz}
                min={0}
                max={50}
                step={1}
                unit="Hz"
                disabled={!controls.manualTowerFanRun}
                onChange={(v) => setControl('manualTowerFanFreqHz', v)}
              />
            </div>
          </section>
        )}

        {/* 6. 执行机构 / IGV 导叶开度与压缩机频率（1366×768 完整可见） */}
        <section className="space-y-1.5 rounded-md border border-[#263241] bg-[#0F141A]/60 p-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[#E6EDF3]">执行机构 / IGV 与频率</span>
            <span className="text-[10px] text-[#8B9BB0]">
              {isManual ? '手动' : 'PID 自动'}
            </span>
          </div>

          {isManual && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setControl('running', !controls.running)}
                className={`flex h-8 w-full items-center justify-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                  controls.running
                    ? 'border-[#EF4444]/60 bg-[#EF4444]/12 text-[#FCA5A5] hover:bg-[#EF4444]/20'
                    : 'border-[#10B981]/60 bg-[#10B981]/12 text-[#34D399] hover:bg-[#10B981]/20'
                }`}
              >
                <Power className="h-3.5 w-3.5" />
                <span>
                  {controls.running
                    ? plant.chillerActualRunning
                      ? '停止离心主机'
                      : '取消主机启动指令'
                    : '启动离心主机'}
                </span>
              </button>

              {interlock.chillerStartBlockedReason && (
                <div className="rounded-md border border-[#F59E0B] bg-[#F59E0B]/10 p-2 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#FCD34D]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                    <span>联锁禁止启动主机</span>
                  </div>
                  <div className="text-[10px] leading-snug text-[#E6EDF3]/90">
                    {interlock.chillerStartBlockedReason}
                  </div>
                  {interlock.missingConditions.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[10px] text-[#FCD34D]/90">
                      {interlock.missingConditions.map((cond) => (
                        <li key={cond}>{cond}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {isManual ? (
            <div className="space-y-1.5">
              <SliderControl
                label="进口导叶 IGV 开度"
                value={controls.manualIgvPct}
                min={15}
                max={100}
                step={1}
                unit="%"
                onChange={(v) => setControl('manualIgvPct', v)}
              />
              <SliderControl
                label="压缩机变频频率"
                value={controls.manualFreqHz}
                min={30}
                max={60}
                step={1}
                unit="Hz"
                onChange={(v) => setControl('manualFreqHz', v)}
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <ProgressBarReadout
                label="IGV 开度"
                value={telemetry.igvOpeningPct}
                min={0}
                max={100}
                unit="%"
                barClass="bg-[#38BDF8]"
              />
              <ProgressBarReadout
                label="压缩机频率"
                value={telemetry.compressorFreqHz}
                min={0}
                max={60}
                unit="Hz"
                barClass="bg-[#38BDF8]"
              />
            </div>
          )}

          <div className="pt-1.5 border-t border-[#263241] grid grid-cols-2 gap-2">
            <ProgressBarReadout
              label="EEV 开度"
              value={telemetry.eevOpeningPct}
              min={0}
              max={100}
              unit="%"
              barClass="bg-[#8B9BB0]"
            />
            <ProgressBarReadout
              label="防喘振裕度"
              value={telemetry.surgeMarginPct}
              min={0}
              max={60}
              unit="%"
              barClass={surgeBarClass}
              valueClass={surgeValueClass}
            />
          </div>
        </section>
      </div>
    </aside>
  );
}
