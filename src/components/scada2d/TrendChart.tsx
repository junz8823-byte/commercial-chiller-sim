import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import type { HistorySample, SimulationTelemetry } from '../../types/simulation';

export interface TrendChartProps {
  history: HistorySample[];
  telemetry: SimulationTelemetry;
}

type RightPanelMode = 'all' | 'load' | 'pressure';

const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const TABULAR_STYLE: CSSProperties = { fontVariantNumeric: 'tabular-nums' };

const CHART_W = 540;
const CHART_H = 196;
const PAD = { top: 14, right: 44, bottom: 24, left: 44 } as const;
const PLOT_W = CHART_W - PAD.left - PAD.right;
const PLOT_H = CHART_H - PAD.top - PAD.bottom;

function formatNum(val: number, digits = 1): string {
  return Number.isFinite(val) ? val.toFixed(digits) : '--';
}

function buildPolyline(
  samples: HistorySample[],
  accessor: (s: HistorySample) => number,
  minVal: number,
  maxVal: number,
): string {
  const count = samples.length;
  if (count < 2) return '';
  const span = Math.max(0.001, maxVal - minVal);
  return samples
    .map((s, idx) => {
      const x = PAD.left + (idx / (count - 1)) * PLOT_W;
      const raw = accessor(s);
      const clamped = Math.max(minVal, Math.min(maxVal, Number.isFinite(raw) ? raw : minVal));
      const y = PAD.top + (1 - (clamped - minVal) / span) * PLOT_H;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function computeNiceBounds(
  values: number[],
  fallbackMin: number,
  fallbackMax: number,
  minFloor?: number,
): [number, number] {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) return [fallbackMin, fallbackMax];
  let lo = Math.min(...valid);
  let hi = Math.max(...valid);
  if (hi - lo < 0.01) {
    lo -= Math.max(1, Math.abs(lo) * 0.15);
    hi += Math.max(1, Math.abs(hi) * 0.15);
  } else {
    const pad = (hi - lo) * 0.15;
    lo -= pad;
    hi += pad;
  }
  if (minFloor !== undefined) {
    lo = Math.max(minFloor, lo);
  }
  if (hi <= lo) {
    hi = lo + 1;
  }
  return [lo, hi];
}

function renderHorizontalGrid(
  leftMin: number,
  leftMax: number,
  leftDigits: number,
  rightMin?: number,
  rightMax?: number,
  rightDigits = 1,
) {
  const steps = 4;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const ratio = i / steps;
    const y = PAD.top + ratio * PLOT_H;
    const leftVal = leftMax - ratio * (leftMax - leftMin);
    const rightVal =
      rightMin !== undefined && rightMax !== undefined
        ? rightMax - ratio * (rightMax - rightMin)
        : null;
    return (
      <g key={i}>
        <line
          x1={PAD.left}
          y1={y}
          x2={PAD.left + PLOT_W}
          y2={y}
          stroke={i === steps ? '#314052' : '#212C3A'}
          strokeWidth={i === steps ? 1.1 : 0.8}
        />
        <text
          x={PAD.left - 6}
          y={y + 3.5}
          textAnchor="end"
          fill="#8B9BB0"
          fontSize={9.5}
          fontFamily={MONO_FONT}
          style={TABULAR_STYLE}
        >
          {formatNum(leftVal, leftDigits)}
        </text>
        {rightVal !== null && (
          <text
            x={PAD.left + PLOT_W + 6}
            y={y + 3.5}
            textAnchor="start"
            fill="#8B9BB0"
            fontSize={9.5}
            fontFamily={MONO_FONT}
            style={TABULAR_STYLE}
          >
            {formatNum(rightVal, rightDigits)}
          </text>
        )}
      </g>
    );
  });
}

function renderTimeTicks(samples: HistorySample[]) {
  if (samples.length < 2) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const spanSec = Math.max(1, last.timestampSec - first.timestampSec);
  const labels = [
    { x: PAD.left, text: `-${Math.round(spanSec)}s`, anchor: 'start' as const },
    { x: PAD.left + PLOT_W / 2, text: `-${Math.round(spanSec / 2)}s`, anchor: 'middle' as const },
    { x: PAD.left + PLOT_W, text: '当前', anchor: 'end' as const },
  ];
  return (
    <g>
      {[0.25, 0.5, 0.75].map((r) => (
        <line
          key={r}
          x1={PAD.left + r * PLOT_W}
          y1={PAD.top}
          x2={PAD.left + r * PLOT_W}
          y2={PAD.top + PLOT_H}
          stroke="#1D2633"
          strokeWidth={0.8}
        />
      ))}
      {labels.map((item) => (
        <text
          key={item.text}
          x={item.x}
          y={CHART_H - 6}
          textAnchor={item.anchor}
          fill="#8B9BB0"
          fontSize={9.5}
          fontFamily={MONO_FONT}
          style={TABULAR_STYLE}
        >
          {item.text}
        </text>
      ))}
    </g>
  );
}

export function TrendChart({ history, telemetry }: TrendChartProps) {
  const [rightMode, setRightMode] = useState<RightPanelMode>('all');

  const hasEnoughData = history.length >= 2;

  const computed = useMemo(() => {
    if (history.length < 2) {
      return null;
    }

    const [copMin, copMax] = computeNiceBounds(
      history.flatMap((s) => [s.cop, s.plantCop]),
      0,
      8,
      0,
    );
    const [tempMin, tempMax] = computeNiceBounds(
      history.map((s) => s.chwOutTempC),
      4,
      14,
      0,
    );
    const [loadMin, loadMax] = computeNiceBounds(
      history.flatMap((s) => [s.coolingCapacityRt, s.totalPlantPowerKw]),
      0,
      1200,
      0,
    );
    const [pressMin, pressMax] = computeNiceBounds(
      history.flatMap((s) => [s.evapPressureKpa, s.condPressureKpa]),
      200,
      1600,
      0,
    );

    return {
      copBounds: [copMin, copMax] as const,
      tempBounds: [tempMin, tempMax] as const,
      loadBounds: [loadMin, loadMax] as const,
      pressBounds: [pressMin, pressMax] as const,
      copLine: buildPolyline(history, (s) => s.cop, copMin, copMax),
      plantCopLine: buildPolyline(history, (s) => s.plantCop, copMin, copMax),
      chwTempLine: buildPolyline(history, (s) => s.chwOutTempC, tempMin, tempMax),
      rtLine: buildPolyline(history, (s) => s.coolingCapacityRt, loadMin, loadMax),
      powerLine: buildPolyline(history, (s) => s.totalPlantPowerKw, loadMin, loadMax),
      evapPressLine: buildPolyline(history, (s) => s.evapPressureKpa, pressMin, pressMax),
      condPressLine: buildPolyline(history, (s) => s.condPressureKpa, pressMin, pressMax),
    };
  }, [history]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#0F141A] select-none">
      {/* 顶部记录仪摘要条 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#263241] bg-[#161D26] px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#E6EDF3]">
            多通道实时运行趋势记录仪
          </span>
          <span className="h-3.5 w-px bg-[#263241]" />
          <span className="font-mono text-[11px] tabular-nums text-[#8B9BB0]">
            采样点数 {history.length} / 120
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-md border border-[#263241] bg-[#0F141A] p-0.5 text-[11px]">
          {(
            [
              { id: 'all', label: '冷量+压力' },
              { id: 'load', label: '仅冷量/功耗' },
              { id: 'pressure', label: '仅压力' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRightMode(tab.id)}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                rightMode === tab.id
                  ? 'bg-[#1C2530] text-[#38BDF8]'
                  : 'text-[#8B9BB0] hover:text-[#E6EDF3]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 主体：空态或双通道并排趋势图 */}
      {!hasEnoughData || !computed ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-4 text-center">
          <span className="text-sm font-medium text-[#E6EDF3]">
            正在采集实时运行数据
          </span>
          <span className="font-mono text-xs tabular-nums text-[#8B9BB0]">
            当前采样点数 {history.length}，积累 ≥ 2 个点后自动绘制多通道趋势曲线
          </span>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-hidden p-2 lg:grid-cols-2">
          {/* 左图：主机 COP & 综合 Plant COP + 冷冻水出水温度 */}
          <div className="flex min-h-0 flex-col rounded-md border border-[#263241] bg-[#161D26] p-2">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[#E6EDF3]">能效 COP 与冷冻出水温度</span>
              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                <span className="inline-flex items-center gap-1 text-[#E6EDF3]">
                  <span className="inline-block h-0.5 w-3 bg-[#38BDF8]" />
                  主机 {formatNum(telemetry.cop, 2)}
                </span>
                <span className="inline-flex items-center gap-1 text-[#E6EDF3]">
                  <span className="inline-block h-0.5 w-3 bg-[#10B981]" />
                  机房 {formatNum(telemetry.plant.plantCop, 2)}
                </span>
                <span className="inline-flex items-center gap-1 text-[#8B9BB0]">
                  <span className="inline-block h-0.5 w-3 border-t border-dashed border-[#5BA4CF]" />
                  出水 {formatNum(telemetry.chwOutTempC, 1)}°C
                </span>
              </div>
            </div>

            <div className="relative min-h-0 flex-1">
              <svg
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                className="h-full w-full"
                preserveAspectRatio="xMidYMid meet"
              >
                <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} fill="#0F141A" />
                {renderHorizontalGrid(
                  computed.copBounds[0],
                  computed.copBounds[1],
                  1,
                  computed.tempBounds[0],
                  computed.tempBounds[1],
                  1,
                )}
                {renderTimeTicks(history)}

                <text x={PAD.left - 6} y={10} textAnchor="end" fill="#8B9BB0" fontSize={9}>
                  COP
                </text>
                <text x={PAD.left + PLOT_W + 6} y={10} textAnchor="start" fill="#8B9BB0" fontSize={9}>
                  °C
                </text>

                {/* 冷冻出水温度（虚线） */}
                <polyline
                  points={computed.chwTempLine}
                  fill="none"
                  stroke="#5BA4CF"
                  strokeWidth={1.6}
                  strokeDasharray="4 3"
                  strokeLinejoin="round"
                />
                {/* 主机 COP */}
                <polyline
                  points={computed.copLine}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
                {/* 综合 Plant COP */}
                <polyline
                  points={computed.plantCopLine}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>

          {/* 右图：冷量 RT & 总功耗 kW + 蒸发/冷凝压力 kPa */}
          <div className="flex min-h-0 flex-col rounded-md border border-[#263241] bg-[#161D26] p-2">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[#E6EDF3]">
                {rightMode === 'load'
                  ? '实时冷量与机房总功耗'
                  : rightMode === 'pressure'
                    ? '蒸发压力与冷凝压力'
                    : '冷量 / 总功耗与蒸发 / 冷凝压力'}
              </span>
              <div className="flex flex-wrap items-center gap-2.5 font-mono tabular-nums">
                {rightMode !== 'pressure' && (
                  <>
                    <span className="inline-flex items-center gap-1 text-[#E6EDF3]">
                      <span className="inline-block h-0.5 w-3 bg-[#5BA4CF]" />
                      冷量 {formatNum(telemetry.coolingCapacityRt, 0)}RT
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#E6EDF3]">
                      <span className="inline-block h-0.5 w-3 bg-[#D47442]" />
                      总功耗 {formatNum(telemetry.plant.totalPlantPowerKw, 0)}kW
                    </span>
                  </>
                )}
                {rightMode !== 'load' && (
                  <>
                    <span className="inline-flex items-center gap-1 text-[#8B9BB0]">
                      <span className="inline-block h-0.5 w-3 border-t border-dashed border-[#4A9E92]" />
                      蒸压 {formatNum(telemetry.evapPressureKpa, 0)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#8B9BB0]">
                      <span className="inline-block h-0.5 w-3 border-t border-dashed border-[#B8883C]" />
                      冷压 {formatNum(telemetry.condPressureKpa, 0)}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="relative min-h-0 flex-1">
              <svg
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                className="h-full w-full"
                preserveAspectRatio="xMidYMid meet"
              >
                <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} fill="#0F141A" />
                {rightMode === 'pressure'
                  ? renderHorizontalGrid(
                      computed.pressBounds[0],
                      computed.pressBounds[1],
                      0,
                    )
                  : renderHorizontalGrid(
                      computed.loadBounds[0],
                      computed.loadBounds[1],
                      0,
                      rightMode === 'all' ? computed.pressBounds[0] : undefined,
                      rightMode === 'all' ? computed.pressBounds[1] : undefined,
                      0,
                    )}
                {renderTimeTicks(history)}

                <text x={PAD.left - 6} y={10} textAnchor="end" fill="#8B9BB0" fontSize={9}>
                  {rightMode === 'pressure' ? 'kPa' : 'RT/kW'}
                </text>
                {rightMode === 'all' && (
                  <text x={PAD.left + PLOT_W + 6} y={10} textAnchor="start" fill="#8B9BB0" fontSize={9}>
                    kPa
                  </text>
                )}

                {rightMode !== 'pressure' && (
                  <>
                    <polyline
                      points={computed.rtLine}
                      fill="none"
                      stroke="#5BA4CF"
                      strokeWidth={2}
                      strokeLinejoin="round"
                    />
                    <polyline
                      points={computed.powerLine}
                      fill="none"
                      stroke="#D47442"
                      strokeWidth={2}
                      strokeLinejoin="round"
                    />
                  </>
                )}

                {rightMode !== 'load' && (
                  <>
                    <polyline
                      points={computed.evapPressLine}
                      fill="none"
                      stroke="#4A9E92"
                      strokeWidth={1.6}
                      strokeDasharray={rightMode === 'all' ? '4 3' : undefined}
                      strokeLinejoin="round"
                    />
                    <polyline
                      points={computed.condPressLine}
                      fill="none"
                      stroke="#B8883C"
                      strokeWidth={1.6}
                      strokeDasharray={rightMode === 'all' ? '4 3' : undefined}
                      strokeLinejoin="round"
                    />
                  </>
                )}
              </svg>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
