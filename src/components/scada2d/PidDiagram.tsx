import React from 'react';
import type {
  ComponentId,
  CycleStatePoint,
  SimulationTelemetry,
  ValveState,
} from '../../types/simulation';

export interface PidDiagramProps {
  telemetry: SimulationTelemetry;
  running: boolean;
  selectedComponent: ComponentId | null;
  onSelectComponent: (id: ComponentId | null) => void;
}

/** 哑光深炭灰工业控制配色（西门子/施耐德 SCADA 规范） */
const COLORS = {
  bg: '#0F141A',
  surface: '#161D26',
  surfaceAlt: '#1C2530',
  border: '#263241',
  borderHover: '#364659',
  grid: '#18212C',
  textPrimary: '#E6EDF3',
  textSecondary: '#8B9BB0',
  textMuted: '#6B7B8F',
  selected: '#38BDF8',
  // 低饱和工业标准介质色
  chwIn: '#5BA4CF', // 冷冻水回水（冰蓝）
  chwOut: '#468BB5', // 冷冻水供水（深冰蓝）
  cwIn: '#4A9E92', // 冷却水进水（青绿）
  cwOut: '#C47F52', // 冷却水出水（暖灰橙）
  discharge: '#D47442', // 高压过热排气（暖橙）
  liquid: '#B8883C', // 高压过冷液（琥珀）
  twoPhase: '#5A93A8', // 低压两相湿蒸汽（蓝青）
  suction: '#5A93A8', // 低压吸气（蓝青）
  noFlow: '#3E4C5C', // 断流灰化
  // 语义告警与运行态
  ok: '#10B981',
  amber: '#F59E0B',
  alarm: '#EF4444',
} as const;

const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const TABULAR_STYLE: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };

function calcFlowDurationSec(flowValue: number, referenceFlow: number, active: boolean): number {
  if (!active || flowValue <= 0.5) {
    return 0;
  }
  const ratio = Math.max(0.25, Math.min(2.4, flowValue / Math.max(0.01, referenceFlow)));
  return Number((1.4 / ratio).toFixed(2));
}

function calcImpellerDurationSec(rpm: number, active: boolean): number {
  if (!active || rpm <= 10) {
    return 0;
  }
  const normalized = Math.max(0.3, Math.min(2.2, rpm / 3000));
  return Number((0.95 / normalized).toFixed(2));
}

function calcFreqSpinDurationSec(freqHz: number, active: boolean): number {
  if (!active || freqHz < 1) {
    return 0;
  }
  const normalized = Math.max(0.25, Math.min(1.8, freqHz / 50));
  return Number((1.15 / normalized).toFixed(2));
}

function formatNum(val: number, digits = 1): string {
  return Number.isFinite(val) ? val.toFixed(digits) : '--';
}

function getValveColor(valve: ValveState): string {
  if (valve.isOpen) return COLORS.ok;
  if (valve.isClosed) return COLORS.textMuted;
  return COLORS.amber;
}

interface StateCardProps {
  x: number;
  y: number;
  point: CycleStatePoint;
  title: string;
  accentColor: string;
  extraLabel: string;
  extraValue: string;
}

function StatePointCard({
  x,
  y,
  point,
  title,
  accentColor,
  extraLabel,
  extraValue,
}: StateCardProps) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect
        width={206}
        height={92}
        rx={6}
        fill={COLORS.surface}
        stroke={COLORS.border}
        strokeWidth={1.2}
      />
      <circle
        cx={18}
        cy={17}
        r={8.5}
        fill={COLORS.surfaceAlt}
        stroke={accentColor}
        strokeWidth={1.5}
      />
      <text
        x={18}
        y={21}
        textAnchor="middle"
        fill={accentColor}
        fontSize={10.5}
        fontWeight={700}
        fontFamily={MONO_FONT}
        style={TABULAR_STYLE}
      >
        {point.id}
      </text>
      <text x={33} y={21} fill={COLORS.textPrimary} fontSize={12} fontWeight={600}>
        {title}
      </text>
      <line x1={10} y1={31} x2={196} y2={31} stroke={COLORS.border} strokeWidth={1} />

      <text x={12} y={48} fill={COLORS.textSecondary} fontSize={11}>
        温度
      </text>
      <text
        x={96}
        y={48}
        textAnchor="end"
        fill={COLORS.textPrimary}
        fontSize={11.5}
        fontWeight={600}
        fontFamily={MONO_FONT}
        style={TABULAR_STYLE}
      >
        {formatNum(point.tempC, 1)} °C
      </text>

      <text x={108} y={48} fill={COLORS.textSecondary} fontSize={11}>
        压力
      </text>
      <text
        x={194}
        y={48}
        textAnchor="end"
        fill={COLORS.textPrimary}
        fontSize={11.5}
        fontWeight={600}
        fontFamily={MONO_FONT}
        style={TABULAR_STYLE}
      >
        {formatNum(point.pressureKpa, 0)} kPa
      </text>

      <text x={12} y={66} fill={COLORS.textSecondary} fontSize={11}>
        比焓
      </text>
      <text
        x={194}
        y={66}
        textAnchor="end"
        fill={COLORS.textPrimary}
        fontSize={11.5}
        fontWeight={600}
        fontFamily={MONO_FONT}
        style={TABULAR_STYLE}
      >
        {formatNum(point.enthalpyKjKg, 1)} kJ/kg
      </text>

      <text x={12} y={83} fill={COLORS.textSecondary} fontSize={11}>
        {extraLabel}
      </text>
      <text
        x={194}
        y={83}
        textAnchor="end"
        fill={accentColor}
        fontSize={11.5}
        fontWeight={700}
        fontFamily={MONO_FONT}
        style={TABULAR_STYLE}
      >
        {extraValue}
      </text>
    </g>
  );
}

interface FlowPipeProps {
  d: string;
  color: string;
  durationSec: number;
  strokeWidth?: number;
  reverse?: boolean;
  dimmed?: boolean;
  dashedBase?: boolean;
}

function FlowPipe({
  d,
  color,
  durationSec,
  strokeWidth = 7,
  reverse = false,
  dimmed = false,
  dashedBase = false,
}: FlowPipeProps) {
  const isFlowing = durationSec > 0 && !dimmed;
  const activeColor = dimmed ? COLORS.noFlow : color;
  return (
    <g>
      {/* 管壁底衬 */}
      <path
        d={d}
        fill="none"
        stroke="#0B0F14"
        strokeWidth={strokeWidth + 3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 管路主体色 */}
      <path
        d={d}
        fill="none"
        stroke={activeColor}
        strokeOpacity={dimmed ? 0.5 : 0.36}
        strokeWidth={strokeWidth}
        strokeDasharray={dashedBase ? '6 4' : undefined}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 动态流向指示 */}
      <path
        d={d}
        fill="none"
        stroke={activeColor}
        strokeOpacity={dimmed ? 0.4 : 0.95}
        strokeWidth={Math.max(2.5, strokeWidth - 3.2)}
        strokeDasharray="10 14"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={isFlowing ? (reverse ? 'pid-flow-rev' : 'pid-flow-fwd') : undefined}
        style={isFlowing ? { animationDuration: `${durationSec}s` } : undefined}
      />
    </g>
  );
}

function ButterflyValveSymbol({
  cx,
  cy,
  tag,
  valve,
  selected,
  onClick,
}: {
  cx: number;
  cy: number;
  tag: string;
  valve: ValveState;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  const color = getValveColor(valve);
  return (
    <g className="pid-interactive" onClick={onClick}>
      <rect
        x={cx - 34}
        y={cy - 48}
        width={68}
        height={66}
        rx={5}
        fill={selected ? 'rgba(56,189,248,0.1)' : 'transparent'}
        stroke={selected ? COLORS.selected : 'transparent'}
        strokeWidth={selected ? 1.5 : 0}
      />
      <rect
        x={cx - 14}
        y={cy - 29}
        width={28}
        height={14}
        rx={3}
        fill={COLORS.surface}
        stroke={color}
        strokeWidth={1.4}
      />
      <text
        x={cx}
        y={cy - 19}
        textAnchor="middle"
        fill={color}
        fontSize={9}
        fontWeight={700}
        fontFamily={MONO_FONT}
      >
        M
      </text>
      <line x1={cx} y1={cy - 15} x2={cx} y2={cy} stroke={color} strokeWidth={1.6} />
      <polygon
        points={`${cx - 13},${cy - 8} ${cx},${cy} ${cx - 13},${cy + 8}`}
        fill={color}
        fillOpacity={0.3}
        stroke={color}
        strokeWidth={1.5}
      />
      <polygon
        points={`${cx + 13},${cy - 8} ${cx},${cy} ${cx + 13},${cy + 8}`}
        fill={color}
        fillOpacity={0.3}
        stroke={color}
        strokeWidth={1.5}
      />
      <circle cx={cx} cy={cy} r={3} fill={COLORS.surface} stroke={color} strokeWidth={1.4} />
      <text
        x={cx}
        y={cy - 35}
        textAnchor="middle"
        fill={color}
        fontSize={10}
        fontWeight={700}
        fontFamily={MONO_FONT}
        style={TABULAR_STYLE}
      >
        {tag} {formatNum(valve.positionPct, 0)}%
      </text>
    </g>
  );
}

function FlowSwitchSymbol({
  cx,
  cy,
  tag,
  closed,
  placeAbove,
  selected,
  onClick,
}: {
  cx: number;
  cy: number;
  tag: string;
  closed: boolean;
  placeAbove: boolean;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  const boxY = placeAbove ? cy - 40 : cy + 14;
  const stemY1 = placeAbove ? cy - 16 : cy + 5;
  const stemY2 = placeAbove ? cy - 5 : cy + 14;
  const color = closed ? COLORS.ok : COLORS.alarm;

  return (
    <g className="pid-interactive" onClick={onClick}>
      <line x1={cx} y1={stemY1} x2={cx} y2={stemY2} stroke={color} strokeWidth={1.6} />
      <circle cx={cx} cy={cy} r={3.5} fill={color} />
      <rect
        x={cx - 46}
        y={boxY}
        width={92}
        height={24}
        rx={4}
        fill={COLORS.surface}
        stroke={selected ? COLORS.selected : COLORS.border}
        strokeWidth={selected ? 1.8 : 1.2}
      />
      <circle
        cx={cx - 34}
        cy={boxY + 12}
        r={3.8}
        fill={color}
        className={closed ? undefined : 'pid-blink'}
      />
      <text
        x={cx - 24}
        y={boxY + 15.5}
        fill={closed ? COLORS.textPrimary : '#FCA5A5'}
        fontSize={10}
        fontWeight={600}
        fontFamily={MONO_FONT}
      >
        {tag} {closed ? '闭合' : '断开'}
      </text>
    </g>
  );
}

function PumpUnit({
  cx,
  cy,
  tag,
  color,
  running,
  freqHz,
  flowLs,
  powerKw,
  selected,
  onClick,
}: {
  cx: number;
  cy: number;
  tag: string;
  color: string;
  running: boolean;
  freqHz: number;
  flowLs: number;
  powerKw: number;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  const spinDur = calcFreqSpinDurationSec(freqHz, running);
  const strokeColor = running ? color : COLORS.textMuted;

  return (
    <g className="pid-interactive" onClick={onClick}>
      <circle
        cx={cx}
        cy={cy}
        r={17}
        fill={COLORS.surface}
        stroke={selected ? COLORS.selected : strokeColor}
        strokeWidth={selected ? 2.2 : 1.8}
      />
      <g transform={`translate(${cx}, ${cy})`}>
        <g
          className={spinDur > 0 ? 'pid-spin' : undefined}
          style={spinDur > 0 ? { animationDuration: `${spinDur}s` } : undefined}
        >
          <path
            d="M 0 -11 L 3 -3 L 11 0 L 3 3 L 0 11 L -3 3 L -11 0 L -3 -3 Z"
            fill={strokeColor}
            fillOpacity={running ? 0.88 : 0.4}
          />
        </g>
      </g>
      <circle cx={cx} cy={cy} r={3.2} fill={COLORS.surface} stroke={strokeColor} strokeWidth={1.2} />

      <rect
        x={cx - 50}
        y={cy + 21}
        width={100}
        height={38}
        rx={4}
        fill={COLORS.surface}
        stroke={selected ? COLORS.selected : COLORS.border}
        strokeWidth={selected ? 1.6 : 1.1}
      />
      <text
        x={cx}
        y={cy + 34}
        textAnchor="middle"
        fill={running ? COLORS.textPrimary : COLORS.textSecondary}
        fontSize={10.5}
        fontWeight={700}
        fontFamily={MONO_FONT}
        style={TABULAR_STYLE}
      >
        {tag} · {formatNum(freqHz, 1)}Hz
      </text>
      <text
        x={cx}
        y={cy + 51}
        textAnchor="middle"
        fill={COLORS.textSecondary}
        fontSize={10}
        fontFamily={MONO_FONT}
        style={TABULAR_STYLE}
      >
        {formatNum(flowLs, 0)}L/s · {formatNum(powerKw, 1)}kW
      </text>
    </g>
  );
}

export function PidDiagram({
  telemetry,
  running,
  selectedComponent,
  onSelectComponent,
}: PidDiagramProps) {
  const [p1, p2, p3, p4] = telemetry.points;
  const { plant } = telemetry;
  const { interlock, coolingTower, chwValve, cwValve, chwPump, cwPump } = plant;

  const chillerActive = running && plant.chillerActualRunning;
  const chwHasFlow = telemetry.chwFlowLs >= 1;
  const cwHasFlow = telemetry.cwFlowLs >= 1;

  const isCompressorFault =
    plant.faultComponentId === 'compressor' ||
    plant.activeFault === 'surge' ||
    telemetry.isSurgeWarning;
  const isCondenserFault =
    plant.faultComponentId === 'condenser' || plant.activeFault === 'condenser_fouling';
  const isTowerFault =
    plant.faultComponentId === 'cooling_tower' || plant.activeFault === 'tower_fan_fault';

  const refDur = calcFlowDurationSec(telemetry.refrigerantMassFlowKgs, 16, chillerActive);
  const chwDur = calcFlowDurationSec(telemetry.chwFlowLs, 150, chwHasFlow);
  const cwDur = calcFlowDurationSec(telemetry.cwFlowLs, 185, cwHasFlow);
  const impellerDur = calcImpellerDurationSec(telemetry.compressorRpm, chillerActive);
  const towerFanDur = isTowerFault
    ? 0
    : calcFreqSpinDurationSec(coolingTower.fanFreqHz, coolingTower.running);

  const chwDeltaT = telemetry.chwInTempC - telemetry.chwOutTempC;
  const cwDeltaT = telemetry.cwOutTempC - telemetry.cwInTempC;

  const hasTrip = interlock.tripReason !== 'none';
  const hasHighPressure = interlock.isHighPressureAlarm;
  const hasBlocked = Boolean(interlock.chillerStartBlockedReason) && !chillerActive;

  const toggleSelect = (id: ComponentId) => (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectComponent(selectedComponent === id ? null : id);
  };

  const isSelected = (id: ComponentId) => selectedComponent === id;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#0F141A] select-none">
      {/* 紧凑单行 SCADA 工艺状态栏 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#263241] bg-[#161D26] px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#E6EDF3]">
            P&amp;ID 闭环工艺流程图
          </span>
          <span className="h-3.5 w-px bg-[#263241]" />
          <span
            className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium ${
              hasTrip || hasHighPressure
                ? 'bg-[#EF4444]/15 text-[#FCA5A5] ring-1 ring-[#EF4444]/40'
                : plant.sequencePhase === 'running'
                  ? 'bg-[#10B981]/15 text-[#6EE7B7] ring-1 ring-[#10B981]/35'
                  : plant.sequencePhase === 'idle'
                    ? 'bg-[#1C2530] text-[#8B9BB0] ring-1 ring-[#263241]'
                    : 'bg-[#38BDF8]/15 text-[#7DD3FC] ring-1 ring-[#38BDF8]/35'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hasTrip || hasHighPressure
                  ? 'bg-[#EF4444]'
                  : plant.sequencePhase === 'running'
                    ? 'bg-[#10B981]'
                    : plant.sequencePhase === 'idle'
                      ? 'bg-[#6B7B8F]'
                      : 'bg-[#38BDF8]'
              }`}
            />
            {plant.sequenceLabel}
          </span>

          {plant.faultLabel && (
            <span className="rounded bg-[#EF4444]/20 px-2 py-0.5 text-[11px] font-semibold text-[#FCA5A5] ring-1 ring-[#EF4444]/55">
              {plant.faultLabel}
            </span>
          )}
          {hasTrip && (
            <span className="rounded bg-[#EF4444]/20 px-2 py-0.5 text-[11px] font-semibold text-[#FCA5A5] ring-1 ring-[#EF4444]/50">
              保护跳机: {interlock.tripMessage ?? interlock.tripReason}
            </span>
          )}
          {hasHighPressure && (
            <span className="rounded bg-[#EF4444]/15 px-2 py-0.5 text-[11px] font-semibold text-[#FCA5A5] ring-1 ring-[#EF4444]/40">
              冷凝高压告警
            </span>
          )}
          {telemetry.isSurgeWarning && (
            <span className="rounded bg-[#F59E0B]/15 px-2 py-0.5 text-[11px] font-semibold text-[#FCD34D] ring-1 ring-[#F59E0B]/40">
              压缩机喘振预警
            </span>
          )}
          {hasBlocked && !hasTrip && (
            <span className="rounded bg-[#F59E0B]/15 px-2 py-0.5 text-[11px] font-medium text-[#FCD34D] ring-1 ring-[#F59E0B]/40">
              联锁拦截: {interlock.chillerStartBlockedReason}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums text-[#8B9BB0]">
          <span>湿球 {formatNum(plant.outdoorWetBulbC, 1)} °C</span>
          <span className="text-[#10B981]">Plant COP {formatNum(plant.plantCop, 2)}</span>
          <span className="hidden lg:inline text-[#6B7B8F]">点击设备或管路切换右侧检视</span>
        </div>
      </div>

      {/* 主宽幅 SVG 画布 */}
      <div className="relative min-h-0 w-full flex-1">
        <svg
          viewBox="0 0 1360 580"
          className="h-full w-full"
          preserveAspectRatio="xMidYMid meet"
          onClick={() => onSelectComponent(null)}
        >
          <defs>
            <style>{`
              @keyframes pidFlowFwd {
                from { stroke-dashoffset: 48; }
                to { stroke-dashoffset: 0; }
              }
              @keyframes pidFlowRev {
                from { stroke-dashoffset: 0; }
                to { stroke-dashoffset: 48; }
              }
              @keyframes pidSpin {
                from { transform: rotate(0deg); }
                to { transform: rotate(360deg); }
              }
              @keyframes pidBlink {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.25; }
              }
              @keyframes pidFaultPulse {
                0%, 100% { stroke-opacity: 1; fill-opacity: 0.16; }
                50% { stroke-opacity: 0.35; fill-opacity: 0.04; }
              }
              .pid-flow-fwd { animation: pidFlowFwd linear infinite; }
              .pid-flow-rev { animation: pidFlowRev linear infinite; }
              .pid-spin { animation: pidSpin linear infinite; transform-origin: 0px 0px; }
              .pid-blink { animation: pidBlink 0.9s ease-in-out infinite; }
              .pid-fault-pulse { animation: pidFaultPulse 1.1s ease-in-out infinite; }
              .pid-interactive { cursor: pointer; }
              .pid-interactive:hover { opacity: 0.94; }
            `}</style>

            <pattern id="pid-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke={COLORS.grid} strokeWidth="0.8" />
            </pattern>
          </defs>

          {/* 哑光炭灰底图与细网格 */}
          <rect width="1360" height="580" fill={COLORS.bg} />
          <rect width="1360" height="580" fill="url(#pid-grid)" />

          {/* ================= 1. 冷媒主闭环管路 ================= */}
          {/* (1) 吸气管路：蒸发器顶(426,188) -> 压缩机吸气(534,88) */}
          <FlowPipe
            d="M 426 188 L 426 88 L 534 88"
            color={COLORS.suction}
            durationSec={refDur}
            strokeWidth={7.5}
          />
          <polygon points="484,82 496,88 484,94" fill={COLORS.suction} />

          {/* (2) 高压过热排气：压缩机排气(626,44) -> 冷凝器顶(934,188) */}
          <FlowPipe
            d="M 626 44 L 626 22 L 934 22 L 934 188"
            color={COLORS.discharge}
            durationSec={refDur}
            strokeWidth={7.5}
          />
          <polygon points="840,16 852,22 840,28" fill={COLORS.discharge} />
          <polygon points="928,136 934,148 940,136" fill={COLORS.discharge} />

          {/* (3) 高压过冷液：冷凝器底(934,376) -> EEV(722,464) */}
          <FlowPipe
            d="M 934 376 L 934 464 L 722 464"
            color={COLORS.liquid}
            durationSec={refDur}
            strokeWidth={7}
          />
          <polygon points="830,458 818,464 830,470" fill={COLORS.liquid} />

          {/* (4) 低压两相节流后：EEV(638,464) -> 蒸发器底(426,376) */}
          <FlowPipe
            d="M 638 464 L 426 464 L 426 376"
            color={COLORS.twoPhase}
            durationSec={refDur}
            strokeWidth={7}
            dashedBase={true}
          />
          <polygon points="532,458 520,464 532,470" fill={COLORS.twoPhase} />
          <polygon points="420,426 426,414 432,426" fill={COLORS.twoPhase} />

          {/* ================= 2. 左侧冷冻水闭环 ================= */}
          <g>
            <rect
              x={16}
              y={166}
              width={326}
              height={232}
              rx={8}
              fill={isSelected('chw_loop') ? 'rgba(56,189,248,0.06)' : 'rgba(22,29,38,0.45)'}
              stroke={
                !chwHasFlow
                  ? COLORS.alarm
                  : isSelected('chw_loop')
                    ? COLORS.selected
                    : COLORS.border
              }
              strokeWidth={isSelected('chw_loop') ? 2 : 1.1}
              strokeDasharray={isSelected('chw_loop') ? undefined : '4 4'}
              className="pid-interactive"
              onClick={toggleSelect('chw_loop')}
            />
            <text
              x={28}
              y={186}
              fill={chwHasFlow ? COLORS.chwIn : COLORS.textMuted}
              fontSize={12}
              fontWeight={700}
            >
              冷冻水循环 (CHW)
            </text>
            {!chwHasFlow && (
              <g transform="translate(158, 173)">
                <rect width={54} height={17} rx={3} fill="rgba(239,68,68,0.18)" stroke={COLORS.alarm} strokeWidth={1} />
                <text x={27} y={12} textAnchor="middle" fill="#FCA5A5" fontSize={10} fontWeight={700}>
                  断流
                </text>
              </g>
            )}

            {/* 回水管：AHU -> CHWP -> CHW-V1 -> 蒸发器 */}
            <FlowPipe
              d="M 88 238 L 354 238"
              color={COLORS.chwIn}
              durationSec={chwDur}
              strokeWidth={6}
              dimmed={!chwHasFlow}
            />
            <polygon points="318,233 328,238 318,243" fill={chwHasFlow ? COLORS.chwIn : COLORS.noFlow} />

            {/* 供水管：蒸发器 -> CHW-FS -> AHU */}
            <FlowPipe
              d="M 354 330 L 88 330"
              color={COLORS.chwOut}
              durationSec={chwDur}
              strokeWidth={6}
              dimmed={!chwHasFlow}
            />
            <polygon points="150,325 140,330 150,335" fill={chwHasFlow ? COLORS.chwOut : COLORS.noFlow} />

            {/* 建筑末端 AHU */}
            <rect
              x={24}
              y={222}
              width={64}
              height={124}
              rx={5}
              fill={COLORS.surface}
              stroke={chwHasFlow ? COLORS.borderHover : COLORS.noFlow}
              strokeWidth={1.3}
            />
            <path
              d="M 37 254 L 75 270 L 37 286 L 75 302 L 37 318"
              fill="none"
              stroke={chwHasFlow ? COLORS.chwIn : COLORS.noFlow}
              strokeWidth={1.5}
              strokeOpacity={0.7}
            />
            <text x={56} y={242} textAnchor="middle" fill={COLORS.textPrimary} fontSize={10.5} fontWeight={600}>
              建筑末端
            </text>
            <text x={56} y={336} textAnchor="middle" fill={COLORS.textSecondary} fontSize={9.5}>
              AHU 负荷
            </text>

            {/* 温度与流量读数 */}
            <text
              x={156}
              y={210}
              textAnchor="middle"
              fill={chwHasFlow ? COLORS.chwIn : COLORS.textMuted}
              fontSize={11}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              回水 {formatNum(telemetry.chwInTempC, 1)} °C
            </text>
            <text
              x={156}
              y={318}
              textAnchor="middle"
              fill={chwHasFlow ? COLORS.chwOut : COLORS.textMuted}
              fontSize={11}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              供水 {formatNum(telemetry.chwOutTempC, 1)} °C
            </text>
            <text
              x={132}
              y={388}
              textAnchor="middle"
              fill={COLORS.textSecondary}
              fontSize={10.5}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              {formatNum(telemetry.chwFlowLs, 1)} L/s · ΔT {formatNum(chwDeltaT, 1)} K
            </text>

            <PumpUnit
              cx={156}
              cy={238}
              tag="CHWP"
              color={COLORS.chwIn}
              running={chwPump.running}
              freqHz={chwPump.freqHz}
              flowLs={chwPump.flowLs}
              powerKw={chwPump.powerKw}
              selected={isSelected('chw_pump')}
              onClick={toggleSelect('chw_pump')}
            />
            <ButterflyValveSymbol
              cx={264}
              cy={238}
              tag="CHW-V1"
              valve={chwValve}
              selected={isSelected('valves')}
              onClick={toggleSelect('valves')}
            />
            <FlowSwitchSymbol
              cx={266}
              cy={330}
              tag="CHW-FS"
              closed={interlock.chwFlowSwitchClosed}
              placeAbove={false}
              selected={isSelected('valves')}
              onClick={toggleSelect('valves')}
            />
          </g>

          {/* ================= 3. 右侧冷却水闭环与逆流冷却塔 ================= */}
          <g>
            <rect
              x={1018}
              y={166}
              width={326}
              height={232}
              rx={8}
              fill={isSelected('cw_loop') ? 'rgba(56,189,248,0.06)' : 'rgba(22,29,38,0.45)'}
              stroke={
                !cwHasFlow
                  ? COLORS.alarm
                  : isSelected('cw_loop')
                    ? COLORS.selected
                    : COLORS.border
              }
              strokeWidth={isSelected('cw_loop') ? 2 : 1.1}
              strokeDasharray={isSelected('cw_loop') ? undefined : '4 4'}
              className="pid-interactive"
              onClick={toggleSelect('cw_loop')}
            />
            <text
              x={1030}
              y={186}
              fill={cwHasFlow ? COLORS.cwIn : COLORS.textMuted}
              fontSize={12}
              fontWeight={700}
            >
              冷却水循环 (CW)
            </text>
            {!cwHasFlow && (
              <g transform="translate(1148, 173)">
                <rect width={54} height={17} rx={3} fill="rgba(239,68,68,0.18)" stroke={COLORS.alarm} strokeWidth={1} />
                <text x={27} y={12} textAnchor="middle" fill="#FCA5A5" fontSize={10} fontWeight={700}>
                  断流
                </text>
              </g>
            )}

            {/* 冷却水出水：冷凝器 -> CW-FS -> 冷却塔 */}
            <FlowPipe
              d="M 1006 238 L 1208 238"
              color={COLORS.cwOut}
              durationSec={cwDur}
              strokeWidth={6}
              dimmed={!cwHasFlow}
            />
            <polygon points="1178,233 1188,238 1178,243" fill={cwHasFlow ? COLORS.cwOut : COLORS.noFlow} />

            {/* 冷却水进水：冷却塔 -> CWP -> CW-V1 -> 冷凝器 */}
            <FlowPipe
              d="M 1208 330 L 1006 330"
              color={COLORS.cwIn}
              durationSec={cwDur}
              strokeWidth={6}
              dimmed={!cwHasFlow}
            />
            <polygon points="1030,325 1020,330 1030,335" fill={cwHasFlow ? COLORS.cwIn : COLORS.noFlow} />

            <text
              x={1104}
              y={258}
              textAnchor="middle"
              fill={cwHasFlow ? COLORS.cwOut : COLORS.textMuted}
              fontSize={10.5}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              ↑ 供水立管 {formatNum(telemetry.cwOutTempC, 1)} °C
            </text>
            <text
              x={1146}
              y={308}
              textAnchor="middle"
              fill={cwHasFlow ? COLORS.cwIn : COLORS.textMuted}
              fontSize={10.5}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              ↓ 回水立管 {formatNum(telemetry.cwInTempC, 1)} °C
            </text>
            <text
              x={1064}
              y={388}
              textAnchor="middle"
              fill={COLORS.textSecondary}
              fontSize={10.5}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              ΔT {formatNum(cwDeltaT, 1)} K
            </text>

            <FlowSwitchSymbol
              cx={1104}
              cy={238}
              tag="CW-FS"
              closed={interlock.cwFlowSwitchClosed}
              placeAbove={true}
              selected={isSelected('valves')}
              onClick={toggleSelect('valves')}
            />
            <ButterflyValveSymbol
              cx={1062}
              cy={330}
              tag="CW-V1"
              valve={cwValve}
              selected={isSelected('valves')}
              onClick={toggleSelect('valves')}
            />
            <PumpUnit
              cx={1148}
              cy={330}
              tag="CWP"
              color={COLORS.cwIn}
              running={cwPump.running}
              freqHz={cwPump.freqHz}
              flowLs={cwPump.flowLs}
              powerKw={cwPump.powerKw}
              selected={isSelected('cw_pump')}
              onClick={toggleSelect('cw_pump')}
            />

            {/* 屋顶逆流式冷却塔平台 CT-01 */}
            <g className="pid-interactive" onClick={toggleSelect('cooling_tower')}>
              <text
                x={1274}
                y={162}
                textAnchor="middle"
                fill={isTowerFault ? '#FCA5A5' : COLORS.textSecondary}
                fontSize={10.5}
                fontWeight={700}
              >
                屋顶冷却塔平台 · CT-01
              </text>
              <path
                d="M 1244 176 L 1304 176 L 1312 204 L 1332 204 L 1338 390 L 1210 390 L 1216 204 L 1236 204 Z"
                fill={COLORS.surface}
                stroke={
                  isTowerFault
                    ? COLORS.alarm
                    : isSelected('cooling_tower')
                      ? COLORS.selected
                      : COLORS.borderHover
                }
                strokeWidth={isTowerFault || isSelected('cooling_tower') ? 2.4 : 1.5}
              />
              {isTowerFault && (
                <path
                  d="M 1244 176 L 1304 176 L 1312 204 L 1332 204 L 1338 390 L 1210 390 L 1216 204 L 1236 204 Z"
                  fill={COLORS.alarm}
                  stroke={COLORS.alarm}
                  strokeWidth={2.2}
                  className="pid-fault-pulse"
                />
              )}
              {/* 顶部旋转风机 */}
              <circle
                cx={1274}
                cy={194}
                r={14}
                fill={COLORS.bg}
                stroke={
                  isTowerFault
                    ? COLORS.alarm
                    : coolingTower.running
                      ? COLORS.cwIn
                      : COLORS.textMuted
                }
                strokeWidth={1.4}
              />
              <g transform="translate(1274, 194)">
                <g
                  className={towerFanDur > 0 ? 'pid-spin' : undefined}
                  style={towerFanDur > 0 ? { animationDuration: `${towerFanDur}s` } : undefined}
                >
                  {[0, 90, 180, 270].map((deg) => (
                    <ellipse
                      key={deg}
                      cx={0}
                      cy={-7}
                      rx={2.5}
                      ry={5.8}
                      fill={
                        isTowerFault
                          ? COLORS.alarm
                          : coolingTower.running
                            ? COLORS.cwIn
                            : COLORS.textMuted
                      }
                      transform={`rotate(${deg})`}
                    />
                  ))}
                  <circle r={2.8} fill={COLORS.surface} stroke={COLORS.textSecondary} strokeWidth={1} />
                </g>
              </g>

              {/* 布水管与填料区 */}
              <line x1={1224} y1={232} x2={1324} y2={232} stroke={cwHasFlow ? COLORS.cwOut : COLORS.noFlow} strokeWidth={2} />
              {[1236, 1255, 1274, 1293, 1312].map((dx) => (
                <line
                  key={dx}
                  x1={dx}
                  y1={236}
                  x2={dx}
                  y2={255}
                  stroke={cwHasFlow ? COLORS.cwOut : COLORS.noFlow}
                  strokeOpacity={cwHasFlow ? 0.65 : 0.3}
                  strokeWidth={1.2}
                  strokeDasharray="3 3"
                />
              ))}
              <rect x={1222} y={258} width={104} height={26} rx={2} fill={COLORS.surfaceAlt} stroke={COLORS.border} />
              <path
                d="M 1226 263 L 1322 279 M 1226 279 L 1322 263 M 1256 259 L 1256 283 M 1292 259 L 1292 283"
                stroke={COLORS.borderHover}
                strokeWidth={1}
              />

              {/* 集水池 */}
              <rect x={1213} y={362} width={122} height={26} fill={COLORS.cwIn} fillOpacity={0.2} />
              <line x1={1213} y1={362} x2={1335} y2={362} stroke={COLORS.cwIn} strokeOpacity={0.6} />

              {/* 冷却塔参数面板 */}
              <rect
                x={1217}
                y={290}
                width={114}
                height={68}
                rx={4}
                fill={COLORS.bg}
                stroke={isTowerFault ? COLORS.alarm : COLORS.border}
              />
              <text x={1274} y={304} textAnchor="middle" fill={COLORS.textPrimary} fontSize={10.5} fontWeight={700}>
                逆流冷却塔 CT-01
              </text>
              <text
                x={1274}
                y={319}
                textAnchor="middle"
                fill={isTowerFault ? '#FCA5A5' : coolingTower.running ? COLORS.cwIn : COLORS.textSecondary}
                fontSize={10}
                fontWeight={600}
                fontFamily={MONO_FONT}
                style={TABULAR_STYLE}
              >
                {formatNum(coolingTower.fanFreqHz, 1)}Hz · {formatNum(coolingTower.fanPowerKw, 1)}kW
              </text>
              <text
                x={1274}
                y={334}
                textAnchor="middle"
                fill={COLORS.textSecondary}
                fontSize={9.5}
                fontFamily={MONO_FONT}
                style={TABULAR_STYLE}
              >
                湿球 {formatNum(plant.outdoorWetBulbC, 1)}°C · 幅 {formatNum(coolingTower.approachC, 1)}K
              </text>
              <text
                x={1274}
                y={349}
                textAnchor="middle"
                fill={COLORS.cwOut}
                fontSize={9.5}
                fontFamily={MONO_FONT}
                style={TABULAR_STYLE}
              >
                {formatNum(telemetry.cwOutTempC, 1)} → {formatNum(telemetry.cwInTempC, 1)} °C
              </text>

              {/* 风机故障红色异常徽章 */}
              {isTowerFault && (
                <g transform="translate(1236, 206)">
                  <rect width={76} height={19} rx={3} fill={COLORS.alarm} />
                  <text x={38} y={13} textAnchor="middle" fill="#FFFFFF" fontSize={10} fontWeight={700}>
                    风机故障
                  </text>
                </g>
              )}
            </g>
          </g>

          {/* ================= 4. 满液式蒸发器 (evaporator) ================= */}
          <g className="pid-interactive" onClick={toggleSelect('evaporator')}>
            <rect
              x={354}
              y={188}
              width={144}
              height={188}
              rx={18}
              fill={COLORS.surface}
              stroke={isSelected('evaporator') ? COLORS.selected : COLORS.chwIn}
              strokeOpacity={isSelected('evaporator') ? 1 : 0.65}
              strokeWidth={isSelected('evaporator') ? 2.4 : 1.6}
            />
            <clipPath id="pid-evap-clip">
              <rect x={356} y={190} width={140} height={184} rx={16} />
            </clipPath>
            <g clipPath="url(#pid-evap-clip)">
              <rect x={356} y={292} width={140} height={82} fill={COLORS.chwIn} fillOpacity={0.14} />
              <line x1={356} y1={292} x2={496} y2={292} stroke={COLORS.chwIn} strokeOpacity={0.5} strokeWidth={1.2} />
              {[244, 262, 280, 298, 316, 334].map((ty) => (
                <line key={ty} x1={366} y1={ty} x2={486} y2={ty} stroke={COLORS.chwIn} strokeOpacity={0.28} strokeWidth={2} />
              ))}
            </g>

            <text x={426} y={214} textAnchor="middle" fill={COLORS.textPrimary} fontSize={13} fontWeight={700}>
              满液式蒸发器
            </text>
            <rect x={368} y={224} width={116} height={58} rx={5} fill={COLORS.bg} stroke={COLORS.border} />
            <text
              x={426}
              y={243}
              textAnchor="middle"
              fill={COLORS.chwIn}
              fontSize={11.5}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              T_evap {formatNum(telemetry.evapTempC, 1)} °C
            </text>
            <text
              x={426}
              y={260}
              textAnchor="middle"
              fill={COLORS.textPrimary}
              fontSize={11}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              P {formatNum(telemetry.evapPressureKpa, 0)} kPa
            </text>
            <text
              x={426}
              y={275}
              textAnchor="middle"
              fill={COLORS.textSecondary}
              fontSize={10.5}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              冷量 {formatNum(telemetry.coolingCapacityRt, 0)} RT
            </text>
          </g>

          {/* ================= 5. 壳管式冷凝器 (condenser) ================= */}
          <g className="pid-interactive" onClick={toggleSelect('condenser')}>
            <rect
              x={862}
              y={188}
              width={144}
              height={188}
              rx={18}
              fill={COLORS.surface}
              stroke={
                hasHighPressure || isCondenserFault
                  ? COLORS.alarm
                  : isSelected('condenser')
                    ? COLORS.selected
                    : COLORS.liquid
              }
              strokeOpacity={isSelected('condenser') || hasHighPressure || isCondenserFault ? 1 : 0.7}
              strokeWidth={isSelected('condenser') || hasHighPressure || isCondenserFault ? 2.4 : 1.6}
            />
            {isCondenserFault && (
              <rect
                x={862}
                y={188}
                width={144}
                height={188}
                rx={18}
                fill={COLORS.alarm}
                stroke={COLORS.alarm}
                strokeWidth={2.4}
                className="pid-fault-pulse"
              />
            )}
            <clipPath id="pid-cond-clip">
              <rect x={864} y={190} width={140} height={184} rx={16} />
            </clipPath>
            <g clipPath="url(#pid-cond-clip)">
              <rect x={864} y={322} width={140} height={52} fill={COLORS.liquid} fillOpacity={0.16} />
              <line x1={864} y1={322} x2={1004} y2={322} stroke={COLORS.liquid} strokeOpacity={0.55} strokeWidth={1.2} />
              {[244, 262, 280, 298, 316, 334].map((ty) => (
                <line
                  key={ty}
                  x1={874}
                  y1={ty}
                  x2={994}
                  y2={ty}
                  stroke={isCondenserFault ? COLORS.alarm : COLORS.cwOut}
                  strokeOpacity={isCondenserFault ? 0.72 : 0.28}
                  strokeWidth={isCondenserFault ? 2.8 : 2}
                />
              ))}
            </g>

            <text x={934} y={214} textAnchor="middle" fill={COLORS.textPrimary} fontSize={13} fontWeight={700}>
              壳管式冷凝器
            </text>
            <rect
              x={876}
              y={224}
              width={116}
              height={58}
              rx={5}
              fill={COLORS.bg}
              stroke={isCondenserFault ? COLORS.alarm : COLORS.border}
            />
            <text
              x={934}
              y={243}
              textAnchor="middle"
              fill={hasHighPressure || isCondenserFault ? '#FCA5A5' : COLORS.liquid}
              fontSize={11.5}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              T_cond {formatNum(telemetry.condTempC, 1)} °C
            </text>
            <text
              x={934}
              y={260}
              textAnchor="middle"
              fill={hasHighPressure || isCondenserFault ? '#FCA5A5' : COLORS.textPrimary}
              fontSize={11}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              P {formatNum(telemetry.condPressureKpa, 0)} kPa
            </text>
            <text
              x={934}
              y={275}
              textAnchor="middle"
              fill={COLORS.textSecondary}
              fontSize={10.5}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              排热 {formatNum(telemetry.condenserHeatKw, 0)} kW
            </text>

            {/* 结垢恶化红色异常徽章 */}
            {isCondenserFault && (
              <g transform="translate(894, 344)">
                <rect width={80} height={20} rx={3} fill={COLORS.alarm} />
                <text x={40} y={13.5} textAnchor="middle" fill="#FFFFFF" fontSize={10.5} fontWeight={700}>
                  结垢恶化
                </text>
              </g>
            )}
          </g>

          {/* ================= 6. 顶部离心压缩机 (compressor) ================= */}
          <g className="pid-interactive" onClick={toggleSelect('compressor')}>
            <rect
              x={534}
              y={38}
              width={292}
              height={112}
              rx={8}
              fill={COLORS.surface}
              stroke={
                isCompressorFault || hasTrip
                  ? COLORS.alarm
                  : isSelected('compressor')
                    ? COLORS.selected
                    : COLORS.borderHover
              }
              strokeWidth={isSelected('compressor') || isCompressorFault || hasTrip ? 2.4 : 1.5}
            />
            {isCompressorFault && (
              <rect
                x={534}
                y={38}
                width={292}
                height={112}
                rx={8}
                fill={COLORS.alarm}
                stroke={COLORS.alarm}
                strokeWidth={2.4}
                className="pid-fault-pulse"
              />
            )}

            {/* IGV 入口导叶 */}
            <rect x={544} y={74} width={28} height={28} rx={4} fill={COLORS.surfaceAlt} stroke={COLORS.suction} strokeWidth={1.3} />
            <line
              x1={558}
              y1={78}
              x2={558}
              y2={98}
              stroke={COLORS.suction}
              strokeWidth={2}
              transform={`rotate(${(100 - telemetry.igvOpeningPct) * 0.75}, 558, 88)`}
            />
            <text x={558} y={115} textAnchor="middle" fill={COLORS.textSecondary} fontSize={9.5}>
              IGV
            </text>

            {/* 离心叶轮蜗壳 */}
            <circle
              cx={626}
              cy={88}
              r={32}
              fill={COLORS.surfaceAlt}
              stroke={isCompressorFault || hasTrip ? COLORS.alarm : COLORS.borderHover}
              strokeWidth={2}
            />
            <circle cx={626} cy={88} r={24} fill={COLORS.bg} stroke={COLORS.border} strokeWidth={1} />
            <g transform="translate(626, 88)">
              <g
                className={impellerDur > 0 ? 'pid-spin' : undefined}
                style={impellerDur > 0 ? { animationDuration: `${impellerDur}s` } : undefined}
              >
                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                  <path
                    key={deg}
                    d="M 0 -5 Q 8 -9 17 -16"
                    fill="none"
                    stroke={isCompressorFault ? COLORS.alarm : COLORS.selected}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    transform={`rotate(${deg})`}
                  />
                ))}
                <circle r={5.5} fill={COLORS.surface} stroke={COLORS.textSecondary} strokeWidth={1.4} />
              </g>
            </g>

            {/* 驱动电机 */}
            <rect x={668} y={64} width={144} height={48} rx={5} fill={COLORS.surfaceAlt} stroke={COLORS.borderHover} strokeWidth={1.3} />
            {[680, 692, 704, 716].map((fx) => (
              <line key={fx} x1={fx} y1={66} x2={fx} y2={110} stroke={COLORS.border} strokeWidth={1.5} />
            ))}
            <text x={766} y={84} textAnchor="middle" fill={COLORS.textPrimary} fontSize={12} fontWeight={700}>
              离心压缩机
            </text>
            <text
              x={766}
              y={101}
              textAnchor="middle"
              fill={chillerActive ? COLORS.selected : COLORS.textSecondary}
              fontSize={10.5}
              fontWeight={600}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              {formatNum(telemetry.compressorFreqHz, 1)}Hz · {formatNum(telemetry.compressorRpm, 0)}RPM
            </text>

            {/* 导叶与喘振裕度 */}
            <text
              x={626}
              y={139}
              textAnchor="middle"
              fill={COLORS.textSecondary}
              fontSize={10.5}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              导叶 {formatNum(telemetry.igvOpeningPct, 0)}%
            </text>
            <text
              x={746}
              y={139}
              textAnchor="middle"
              fill={isCompressorFault ? '#FCA5A5' : COLORS.ok}
              fontSize={10.5}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              {isCompressorFault
                ? `喘振告警 (${formatNum(telemetry.surgeMarginPct, 1)}%)`
                : `喘振裕度 ${formatNum(telemetry.surgeMarginPct, 1)}%`}
            </text>

            {/* 压缩机喘振告警红色异常徽章 */}
            {isCompressorFault && (
              <g transform="translate(744, 44)">
                <rect width={74} height={18} rx={3} fill={COLORS.alarm} />
                <text x={37} y={12.5} textAnchor="middle" fill="#FFFFFF" fontSize={10} fontWeight={700}>
                  喘振告警
                </text>
              </g>
            )}
          </g>

          {/* ================= 7. 底部电子膨胀阀 (eev) ================= */}
          <g className="pid-interactive" onClick={toggleSelect('eev')}>
            <rect
              x={610}
              y={408}
              width={140}
              height={110}
              rx={8}
              fill={COLORS.surface}
              stroke={isSelected('eev') ? COLORS.selected : COLORS.borderHover}
              strokeWidth={isSelected('eev') ? 2.2 : 1.4}
            />
            <rect x={662} y={420} width={36} height={17} rx={3} fill={COLORS.surfaceAlt} stroke={COLORS.textSecondary} strokeWidth={1.2} />
            <line x1={680} y1={437} x2={680} y2={460} stroke={COLORS.textSecondary} strokeWidth={1.8} />
            <polygon
              points="646,450 680,464 646,478"
              fill={COLORS.twoPhase}
              fillOpacity={0.3}
              stroke={COLORS.twoPhase}
              strokeWidth={1.6}
            />
            <polygon
              points="714,450 680,464 714,478"
              fill={COLORS.liquid}
              fillOpacity={0.3}
              stroke={COLORS.liquid}
              strokeWidth={1.6}
            />
            <circle cx={680} cy={464} r={3.8} fill={COLORS.textPrimary} />

            <text
              x={680}
              y={497}
              textAnchor="middle"
              fill={COLORS.textPrimary}
              fontSize={11}
              fontWeight={700}
              style={TABULAR_STYLE}
            >
              电子膨胀阀 EEV · {formatNum(telemetry.eevOpeningPct, 1)}%
            </text>
            <rect x={626} y={505} width={108} height={5} rx={2.5} fill={COLORS.surfaceAlt} />
            <rect
              x={626}
              y={505}
              width={Math.max(0, Math.min(108, (telemetry.eevOpeningPct / 100) * 108))}
              height={5}
              rx={2.5}
              fill={COLORS.selected}
            />
          </g>

          {/* ================= 8. 中央机房与主机能效总览卡片 ================= */}
          <g transform="translate(540, 196)">
            <rect
              width={280}
              height={172}
              rx={8}
              fill={COLORS.surface}
              stroke={COLORS.border}
              strokeWidth={1.2}
            />
            <text x={140} y={23} textAnchor="middle" fill={COLORS.textSecondary} fontSize={11.5} fontWeight={600}>
              整机房实时运行与能效总览
            </text>
            <line x1={14} y1={33} x2={266} y2={33} stroke={COLORS.border} />

            <text x={18} y={53} fill={COLORS.textSecondary} fontSize={10.5}>
              瞬时制冷量
            </text>
            <text
              x={18}
              y={74}
              fill={COLORS.textPrimary}
              fontSize={16}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              {formatNum(telemetry.coolingCapacityRt, 0)} RT
            </text>
            <text x={18} y={89} fill={COLORS.textSecondary} fontSize={10.5} fontFamily={MONO_FONT} style={TABULAR_STYLE}>
              {formatNum(telemetry.coolingCapacityKw, 0)} kW
            </text>

            <text x={148} y={53} fill={COLORS.textSecondary} fontSize={10.5}>
              主机 / 机房 COP
            </text>
            <text
              x={148}
              y={74}
              fill={COLORS.ok}
              fontSize={16}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              {formatNum(telemetry.cop, 2)} / {formatNum(plant.plantCop, 2)}
            </text>
            <text x={148} y={89} fill={COLORS.textSecondary} fontSize={10.5} fontFamily={MONO_FONT} style={TABULAR_STYLE}>
              总功耗 {formatNum(plant.totalPlantPowerKw, 1)} kW
            </text>

            <line x1={14} y1={102} x2={266} y2={102} stroke={COLORS.border} />

            <text x={18} y={122} fill={COLORS.textSecondary} fontSize={10.5}>
              压缩比 / 效率
            </text>
            <text
              x={18}
              y={140}
              fill={COLORS.textPrimary}
              fontSize={12}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              {formatNum(telemetry.pressureRatio, 2)} · {formatNum(telemetry.isentropicEfficiency * 100, 1)}%
            </text>

            <text x={148} y={122} fill={COLORS.textSecondary} fontSize={10.5}>
              联锁稳流状态
            </text>
            <text
              x={148}
              y={140}
              fill={interlock.flowConfirmed ? COLORS.ok : COLORS.amber}
              fontSize={11.5}
              fontWeight={700}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              {interlock.flowConfirmed
                ? '双水流已确认'
                : `稳流 ${formatNum(interlock.flowStableSec, 1)}/3.0s`}
            </text>

            <text
              x={140}
              y={160}
              textAnchor="middle"
              fill={COLORS.textSecondary}
              fontSize={10}
              fontFamily={MONO_FONT}
              style={TABULAR_STYLE}
            >
              冷媒 {formatNum(telemetry.refrigerantMassFlowKgs, 2)} kg/s · 主机功耗 {formatNum(telemetry.compressorPowerKw, 1)} kW
            </text>
          </g>

          {/* ================= 9. 四态点管路圆标与引线卡片 ================= */}
          {/* 态点 1：吸气 */}
          <line x1={222} y1={88} x2={426} y2={88} stroke={COLORS.suction} strokeDasharray="3 3" strokeOpacity={0.6} />
          <circle cx={426} cy={88} r={11} fill={COLORS.bg} stroke={COLORS.suction} strokeWidth={1.8} />
          <text x={426} y={92} textAnchor="middle" fill={COLORS.suction} fontSize={11} fontWeight={700} fontFamily={MONO_FONT}>
            1
          </text>
          <StatePointCard
            x={16}
            y={38}
            point={p1}
            title="压缩机吸气"
            accentColor={COLORS.suction}
            extraLabel="吸气过热度"
            extraValue={`${formatNum(telemetry.superheatC, 1)} K`}
          />

          {/* 态点 2：排气 */}
          <line x1={934} y1={88} x2={1138} y2={88} stroke={COLORS.discharge} strokeDasharray="3 3" strokeOpacity={0.6} />
          <circle cx={934} cy={88} r={11} fill={COLORS.bg} stroke={COLORS.discharge} strokeWidth={1.8} />
          <text x={934} y={92} textAnchor="middle" fill={COLORS.discharge} fontSize={11} fontWeight={700} fontFamily={MONO_FONT}>
            2
          </text>
          <StatePointCard
            x={1138}
            y={38}
            point={p2}
            title="压缩机排气"
            accentColor={COLORS.discharge}
            extraLabel="排气过热度"
            extraValue={`${formatNum(Math.max(0, p2.tempC - telemetry.condTempC), 1)} K`}
          />

          {/* 态点 3：冷凝过冷液 */}
          <line x1={934} y1={464} x2={1138} y2={464} stroke={COLORS.liquid} strokeDasharray="3 3" strokeOpacity={0.6} />
          <circle cx={934} cy={464} r={11} fill={COLORS.bg} stroke={COLORS.liquid} strokeWidth={1.8} />
          <text x={934} y={468} textAnchor="middle" fill={COLORS.liquid} fontSize={11} fontWeight={700} fontFamily={MONO_FONT}>
            3
          </text>
          <StatePointCard
            x={1138}
            y={418}
            point={p3}
            title="冷凝过冷液"
            accentColor={COLORS.liquid}
            extraLabel="液体过冷度"
            extraValue={`${formatNum(telemetry.subcoolingC, 1)} K`}
          />

          {/* 态点 4：节流后两相 */}
          <line x1={222} y1={464} x2={426} y2={464} stroke={COLORS.twoPhase} strokeDasharray="3 3" strokeOpacity={0.6} />
          <circle cx={426} cy={464} r={11} fill={COLORS.bg} stroke={COLORS.twoPhase} strokeWidth={1.8} />
          <text x={426} y={468} textAnchor="middle" fill={COLORS.twoPhase} fontSize={11} fontWeight={700} fontFamily={MONO_FONT}>
            4
          </text>
          <StatePointCard
            x={16}
            y={418}
            point={p4}
            title="节流后两相"
            accentColor={COLORS.twoPhase}
            extraLabel="湿蒸汽干度"
            extraValue={p4.quality !== null ? `x = ${formatNum(p4.quality, 2)}` : '--'}
          />

          {/* ================= 10. 底部管路介质与阀门状态图例 ================= */}
          <g transform="translate(16, 536)">
            <rect width={1328} height={30} rx={5} fill={COLORS.surface} stroke={COLORS.border} />
            {[
              { label: '冷冻水', color: COLORS.chwIn, x: 22 },
              { label: '冷却水进', color: COLORS.cwIn, x: 148 },
              { label: '冷却水出', color: COLORS.cwOut, x: 286 },
              { label: '高压排气', color: COLORS.discharge, x: 426 },
              { label: '高压过冷液', color: COLORS.liquid, x: 566 },
              { label: '吸气/两相', color: COLORS.suction, x: 720 },
              { label: '断流静止', color: COLORS.noFlow, x: 866 },
              { label: '阀开/水流闭合', color: COLORS.ok, x: 1004 },
              { label: '阀动作中', color: COLORS.amber, x: 1170 },
            ].map((item) => (
              <g key={item.label} transform={`translate(${item.x}, 15)`}>
                <line x1={0} y1={0} x2={16} y2={0} stroke={item.color} strokeWidth={4} strokeLinecap="round" />
                <text x={22} y={4} fill={COLORS.textSecondary} fontSize={11}>
                  {item.label}
                </text>
              </g>
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
}
