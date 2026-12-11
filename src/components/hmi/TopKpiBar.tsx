import {
  AlertTriangle,
  Box,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Network,
  RotateCcw,
  ShieldAlert,
  Snowflake,
  Tag,
} from 'lucide-react';
import { useSimulationStore } from '../../store/useSimulationStore';
import type { PlantSequencePhase, ViewMode } from '../../types/simulation';

const VIEW_MODES: { id: ViewMode; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'split', label: '综合视图', icon: LayoutGrid },
  { id: '3d', label: '3D 机房', icon: Box },
  { id: '2d', label: '2D 组态', icon: Network },
];

interface TopKpiBarProps {
  immersive?: boolean;
  onToggleImmersive?: () => void;
}

function isStartingPhase(phase: PlantSequencePhase): boolean {
  return (
    phase === 'starting_valves' ||
    phase === 'starting_pumps' ||
    phase === 'verifying_flow' ||
    phase === 'starting_tower' ||
    phase === 'starting_chiller'
  );
}

function isStoppingPhase(phase: PlantSequencePhase): boolean {
  return (
    phase === 'stopping_chiller' ||
    phase === 'stopping_tower' ||
    phase === 'stopping_pumps' ||
    phase === 'stopping_valves'
  );
}

export function TopKpiBar({
  immersive = false,
  onToggleImmersive,
}: TopKpiBarProps) {
  const telemetry = useSimulationStore((s) => s.telemetry);
  const controls = useSimulationStore((s) => s.controls);
  const viewMode = useSimulationStore((s) => s.viewMode);
  const xrayMode = useSimulationStore((s) => s.xrayMode);
  const showCallouts = useSimulationStore((s) => s.showCallouts);
  const setViewMode = useSimulationStore((s) => s.setViewMode);
  const toggleXray = useSimulationStore((s) => s.toggleXray);
  const toggleCallouts = useSimulationStore((s) => s.toggleCallouts);
  const resetTrip = useSimulationStore((s) => s.resetTrip);
  const setFaultMode = useSimulationStore((s) => s.setFaultMode);

  const plant = telemetry.plant;
  const interlock = plant.interlock;
  const isChillerRunning = plant.chillerActualRunning;
  const isTripped =
    interlock.tripReason !== 'none' || plant.sequencePhase === 'tripped';
  const isHighPressure = interlock.isHighPressureAlarm;
  const isSurge = isChillerRunning && telemetry.isSurgeWarning;
  const hasFault = plant.activeFault !== 'none';
  const isStarting = isStartingPhase(plant.sequencePhase);
  const isStopping = isStoppingPhase(plant.sequencePhase);

  const copColor = !isChillerRunning
    ? 'text-[#8B9BB0]'
    : telemetry.cop >= 5.5
      ? 'text-[#10B981]'
      : telemetry.cop >= 4.2
        ? 'text-[#F59E0B]'
        : 'text-[#EF4444]';

  const plantCopColor = !isChillerRunning
    ? 'text-[#8B9BB0]'
    : plant.plantCop >= 4.4
      ? 'text-[#38BDF8]'
      : plant.plantCop >= 3.4
        ? 'text-[#F59E0B]'
        : 'text-[#EF4444]';

  const hasBannerAlarm = isTripped || isHighPressure || isSurge || hasFault;

  const bannerMessage = (() => {
    if (isTripped && plant.faultLabel) {
      return `${plant.faultLabel} · 已触发保护跳机：${interlock.tripMessage ?? interlock.tripReason}`;
    }
    if (isTripped) {
      return `保护跳机：${interlock.tripMessage ?? interlock.tripReason}`;
    }
    if (plant.faultLabel) {
      if (plant.activeFault === 'condenser_fouling') {
        return `${plant.faultLabel} · 结垢因子 ${plant.condenserFoulingFactor.toFixed(2)}，冷凝压力 ${telemetry.condPressureKpa.toFixed(0)} kPa`;
      }
      if (plant.activeFault === 'tower_fan_fault') {
        return `${plant.faultLabel} · 屋顶风机停转 0 Hz，冷却进水 ${telemetry.cwInTempC.toFixed(1)}°C / 冷凝压力 ${telemetry.condPressureKpa.toFixed(0)} kPa`;
      }
      return `${plant.faultLabel} · 当前喘振裕度 ${telemetry.surgeMarginPct.toFixed(1)}%（阈值 < 15%）`;
    }
    if (isHighPressure) {
      return `冷凝压力高压告警：当前 ${telemetry.condPressureKpa.toFixed(0)} kPa，请检查屋顶冷却塔风机与冷却水循环`;
    }
    return `离心压缩机喘振告警：当前喘振裕度 ${telemetry.surgeMarginPct.toFixed(1)}%（阈值 < 15%），建议开大导叶或降低压比`;
  })();

  const isCriticalBanner =
    isTripped ||
    isHighPressure ||
    plant.activeFault === 'tower_fan_fault' ||
    plant.activeFault === 'condenser_fouling' ||
    plant.activeFault === 'surge';

  return (
    <div className="shrink-0 select-none z-30">
      <header className="h-12 border-b border-[#253445] bg-[#111822]/95 px-3 flex items-center justify-between gap-2">
        {/* 左侧：系统标识与运行状态徽章 */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md border border-[#253445] bg-[#182230] text-[#38BDF8]">
              <Snowflake className="h-4 w-4" />
            </div>
            <span className="text-[13px] font-semibold tracking-tight text-[#E6EDF3] whitespace-nowrap">
              商业制冷机房 SCADA
            </span>
          </div>

          <span className="h-4 w-px bg-[#253445]" />

          {isTripped ? (
            <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[#EF4444] bg-[#EF4444]/15 px-2 text-xs font-medium text-[#FCA5A5] whitespace-nowrap">
              <ShieldAlert className="h-3.5 w-3.5 text-[#EF4444]" />
              保护跳机
            </span>
          ) : isHighPressure ? (
            <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[#EF4444] bg-[#EF4444]/15 px-2 text-xs font-medium text-[#FCA5A5] whitespace-nowrap">
              <AlertTriangle className="h-3.5 w-3.5 text-[#EF4444]" />
              高压告警
            </span>
          ) : hasFault ? (
            <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[#EF4444] bg-[#EF4444]/15 px-2 text-xs font-medium text-[#FCA5A5] whitespace-nowrap">
              <AlertTriangle className="h-3.5 w-3.5 text-[#EF4444]" />
              {plant.activeFault === 'condenser_fouling'
                ? '结垢告警'
                : plant.activeFault === 'tower_fan_fault'
                  ? '风机故障'
                  : '喘振告警'}
            </span>
          ) : isSurge ? (
            <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[#F59E0B] bg-[#F59E0B]/15 px-2 text-xs font-medium text-[#FCD34D] whitespace-nowrap">
              <AlertTriangle className="h-3.5 w-3.5 text-[#F59E0B]" />
              喘振告警
            </span>
          ) : isStarting ? (
            <span
              title={plant.sequenceLabel}
              className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[#38BDF8]/50 bg-[#38BDF8]/10 px-2 text-xs font-medium text-[#7DD3FC] whitespace-nowrap font-mono tabular-nums"
            >
              <Loader2 className="h-3.5 w-3.5 text-[#38BDF8] animate-spin" />
              开机 {plant.sequenceStepIndex}/{plant.sequenceStepTotal}
            </span>
          ) : isStopping ? (
            <span
              title={plant.sequenceLabel}
              className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[#F59E0B]/50 bg-[#F59E0B]/10 px-2 text-xs font-medium text-[#FCD34D] whitespace-nowrap font-mono tabular-nums"
            >
              <Loader2 className="h-3.5 w-3.5 text-[#F59E0B] animate-spin" />
              停机 {plant.sequenceStepIndex}/{plant.sequenceStepTotal}
            </span>
          ) : isChillerRunning ? (
            <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[#10B981]/45 bg-[#10B981]/10 px-2 text-xs font-medium text-[#34D399] whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
              运行中
            </span>
          ) : (
            <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[#253445] bg-[#182230] px-2 text-xs font-medium text-[#8B9BB0] whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-[#6B7C93]" />
              已停机
            </span>
          )}
        </div>

        {/* 中间：单行紧凑 KPI 读数条（全量 tabular-nums 防抖） */}
        <div className="flex items-center gap-2.5 overflow-x-auto scada-scroll min-w-0 px-1">
          <div className="flex items-baseline gap-1 whitespace-nowrap shrink-0">
            <span className="text-[11px] text-[#8B9BB0]">冷量</span>
            <span className="text-xs font-semibold font-mono tabular-nums text-[#E6EDF3]">
              {telemetry.coolingCapacityRt.toFixed(0)} RT
            </span>
            <span className="hidden 2xl:inline text-[11px] font-mono tabular-nums text-[#8B9BB0]">
              ({telemetry.coolingCapacityKw.toFixed(0)} kW)
            </span>
          </div>

          <span className="h-4 w-px bg-[#253445] shrink-0" />

          <div className="flex items-baseline gap-1 whitespace-nowrap shrink-0">
            <span className="text-[11px] text-[#8B9BB0]">主机 COP</span>
            <span className={`text-xs font-semibold font-mono tabular-nums ${copColor}`}>
              {isChillerRunning ? telemetry.cop.toFixed(2) : '--'}
            </span>
          </div>

          <span className="h-4 w-px bg-[#253445] shrink-0" />

          <div className="flex items-baseline gap-1 whitespace-nowrap shrink-0">
            <span className="text-[11px] text-[#8B9BB0]">综合 COP</span>
            <span className={`text-xs font-semibold font-mono tabular-nums ${plantCopColor}`}>
              {isChillerRunning ? plant.plantCop.toFixed(2) : '--'}
            </span>
          </div>

          <span className="h-4 w-px bg-[#253445] shrink-0" />

          <div className="flex items-baseline gap-1 whitespace-nowrap shrink-0">
            <span className="text-[11px] text-[#8B9BB0]">主机/总功</span>
            <span className="text-xs font-semibold font-mono tabular-nums text-[#E6EDF3]">
              {telemetry.compressorPowerKw.toFixed(0)}/{plant.totalPlantPowerKw.toFixed(0)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#8B9BB0]">kW</span>
          </div>

          <span className="h-4 w-px bg-[#253445] shrink-0" />

          <div className="flex items-baseline gap-1 whitespace-nowrap shrink-0">
            <span className="text-[11px] text-[#8B9BB0]">冷冻出水</span>
            <span className="text-xs font-semibold font-mono tabular-nums text-[#38BDF8]">
              {telemetry.chwOutTempC.toFixed(1)}°C
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#8B9BB0]">
              /{controls.chwSetpointC.toFixed(1)}°C
            </span>
          </div>

          <span className="hidden xl:block h-4 w-px bg-[#253445] shrink-0" />

          <div className="hidden xl:flex items-baseline gap-1 whitespace-nowrap shrink-0">
            <span className="text-[11px] text-[#8B9BB0]">蒸发/冷凝</span>
            <span className="text-xs font-semibold font-mono tabular-nums text-[#E6EDF3]">
              {telemetry.evapPressureKpa.toFixed(0)}/{telemetry.condPressureKpa.toFixed(0)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#8B9BB0]">kPa</span>
          </div>
        </div>

        {/* 右侧：视图切换、3D 辅助开关与一键沉浸演示 */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center h-8 rounded-md border border-[#253445] bg-[#0C131C] p-0.5">
            {VIEW_MODES.map(({ id, label, icon: Icon }) => {
              const active = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={label}
                  onClick={() => setViewMode(id)}
                  className={`flex h-full items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#182230] text-[#E6EDF3] border border-[#38BDF8]/60'
                      : 'text-[#8B9BB0] hover:text-[#E6EDF3] border border-transparent'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden 2xl:inline">{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={toggleXray}
            title="切换 3D 透视剖面 (X-Ray)"
            className={`flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              xrayMode
                ? 'border-[#38BDF8] bg-[#38BDF8]/12 text-[#7DD3FC]'
                : 'border-[#253445] bg-[#182230] text-[#8B9BB0] hover:border-[#364A61] hover:text-[#E6EDF3]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">透视</span>
          </button>

          <button
            type="button"
            onClick={toggleCallouts}
            title="显示/隐藏 3D 空间测点标签"
            className={`flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              showCallouts
                ? 'border-[#38BDF8] bg-[#38BDF8]/12 text-[#7DD3FC]'
                : 'border-[#253445] bg-[#182230] text-[#8B9BB0] hover:border-[#364A61] hover:text-[#E6EDF3]'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">标签</span>
          </button>

          {onToggleImmersive && (
            <button
              type="button"
              onClick={onToggleImmersive}
              title={immersive ? '退出沉浸演示 (Esc)' : '一键沉浸演示（隐藏左右及底部抽屉）'}
              className={`flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                immersive
                  ? 'border-[#38BDF8] bg-[#38BDF8]/15 text-[#7DD3FC]'
                  : 'border-[#253445] bg-[#182230] text-[#8B9BB0] hover:border-[#364A61] hover:text-[#E6EDF3]'
              }`}
            >
              {immersive ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
              <span className="hidden lg:inline">
                {immersive ? '退出沉浸' : '沉浸演示'}
              </span>
            </button>
          )}
        </div>
      </header>

      {/* 流式窄告警条：支持故障演练、高压、喘振与保护跳机，绝不浮层遮挡 3D 视口 */}
      {hasBannerAlarm && (
        <div
          className={`h-8 px-3 border-b flex items-center justify-between gap-3 text-xs ${
            isCriticalBanner
              ? 'border-[#EF4444]/50 bg-[#EF4444]/12 text-[#FCA5A5]'
              : 'border-[#F59E0B]/50 bg-[#F59E0B]/12 text-[#FCD34D]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 truncate tabular-nums">
            {isTripped ? (
              <ShieldAlert className="h-3.5 w-3.5 text-[#EF4444] shrink-0" />
            ) : (
              <AlertTriangle
                className={`h-3.5 w-3.5 shrink-0 ${
                  isCriticalBanner ? 'text-[#EF4444]' : 'text-[#F59E0B]'
                }`}
              />
            )}
            <span className="font-medium truncate">{bannerMessage}</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hasFault && (
              <button
                type="button"
                onClick={() => setFaultMode('none')}
                className="flex h-6 items-center gap-1 rounded-md border border-[#EF4444] bg-[#EF4444]/20 px-2.5 text-[11px] font-medium text-[#FEE2E2] hover:bg-[#EF4444]/30 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" />
                <span>恢复正常</span>
              </button>
            )}
            {isTripped && !hasFault && (
              <button
                type="button"
                onClick={resetTrip}
                className="h-6 rounded-md border border-[#EF4444] bg-[#EF4444]/20 px-2.5 text-[11px] font-medium text-[#FEE2E2] hover:bg-[#EF4444]/30 transition-colors cursor-pointer whitespace-nowrap"
              >
                复位跳机
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
