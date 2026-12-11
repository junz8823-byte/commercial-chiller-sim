import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { getSaturationDomePoints } from '../../engine/r134a';
import type { CycleStatePoint, SaturationDomePoint, SimulationTelemetry } from '../../types/simulation';

export interface PhDiagramProps {
  telemetry: SimulationTelemetry;
  running: boolean;
}

const H_MIN = 150;
const H_MAX = 500;
const P_MIN = 100;
const P_MAX = 5000;

const SVG_W = 820;
const SVG_H = 380;
const PAD = { top: 22, right: 24, bottom: 44, left: 64 } as const;
const PLOT_W = SVG_W - PAD.left - PAD.right;
const PLOT_H = SVG_H - PAD.top - PAD.bottom;

const LOG_P_MIN = Math.log10(P_MIN);
const LOG_P_MAX = Math.log10(P_MAX);

const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const TABULAR_STYLE: CSSProperties = { fontVariantNumeric: 'tabular-nums' };

function mapH(hKjKg: number): number {
  const clamped = Math.max(H_MIN, Math.min(H_MAX, Number.isFinite(hKjKg) ? hKjKg : H_MIN));
  return PAD.left + ((clamped - H_MIN) / (H_MAX - H_MIN)) * PLOT_W;
}

function mapP(pKpa: number): number {
  const safeP = Number.isFinite(pKpa) ? Math.max(P_MIN, Math.min(P_MAX, pKpa)) : P_MIN;
  const ratio = (Math.log10(safeP) - LOG_P_MIN) / (LOG_P_MAX - LOG_P_MIN);
  return PAD.top + (1 - ratio) * PLOT_H;
}

function formatNum(val: number, digits = 1): string {
  return Number.isFinite(val) ? val.toFixed(digits) : '--';
}

const PHASE_LABEL: Record<CycleStatePoint['phase'], string> = {
  vapor: '饱和蒸汽',
  superheated: '过热蒸汽',
  liquid: '饱和液体',
  subcooled: '过冷液体',
  'two-phase': '两相湿蒸汽',
};

const POINT_COLORS: Record<1 | 2 | 3 | 4, string> = {
  1: '#5A93A8',
  2: '#D47442',
  3: '#B8883C',
  4: '#5BA4CF',
};

const POINT_NAMES: Record<1 | 2 | 3 | 4, string> = {
  1: '吸气点',
  2: '排气点',
  3: '冷凝出口',
  4: '节流出口',
};

const MAJOR_H_TICKS = [150, 200, 250, 300, 350, 400, 450, 500];
const MAJOR_P_TICKS = [100, 200, 500, 1000, 2000, 5000];
const MINOR_P_TICKS = [150, 300, 400, 600, 700, 800, 900, 1500, 3000, 4000];

export function PhDiagram({ telemetry, running }: PhDiagramProps) {
  const [hoveredId, setHoveredId] = useState<1 | 2 | 3 | 4 | null>(null);

  const domeData = useMemo(() => {
    const raw: SaturationDomePoint[] = getSaturationDomePoints();
    const sorted = [...raw].sort((a, b) => a.pressureKpa - b.pressureKpa);
    const crit = sorted[sorted.length - 1] ?? {
      tempC: 101.06,
      pressureKpa: 4059,
      hfKjKg: 389,
      hgKjKg: 389,
    };

    const liquidPath = sorted
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapH(pt.hfKjKg).toFixed(1)} ${mapP(pt.pressureKpa).toFixed(1)}`)
      .join(' ');

    const vaporPoints = [...sorted].reverse();
    const vaporPath = vaporPoints
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapH(pt.hgKjKg).toFixed(1)} ${mapP(pt.pressureKpa).toFixed(1)}`)
      .join(' ');

    const domeFillPath = `${liquidPath} ${vaporPoints
      .map((pt) => `L ${mapH(pt.hgKjKg).toFixed(1)} ${mapP(pt.pressureKpa).toFixed(1)}`)
      .join(' ')} Z`;

    const isoQualityLines = [0.2, 0.4, 0.6, 0.8].map((q) => ({
      q,
      d: sorted
        .map((pt, i) => {
          const h = pt.hfKjKg + q * (pt.hgKjKg - pt.hfKjKg);
          return `${i === 0 ? 'M' : 'L'} ${mapH(h).toFixed(1)} ${mapP(pt.pressureKpa).toFixed(1)}`;
        })
        .join(' '),
    }));

    return {
      crit,
      critX: mapH((crit.hfKjKg + crit.hgKjKg) / 2),
      critY: mapP(crit.pressureKpa),
      liquidPath,
      vaporPath,
      domeFillPath,
      isoQualityLines,
    };
  }, []);

  const [p1, p2, p3, p4] = telemetry.points;
  const isCycleActive = running && telemetry.plant.chillerActualRunning;

  const coords = {
    1: { x: mapH(p1.enthalpyKjKg), y: mapP(p1.pressureKpa) },
    2: { x: mapH(p2.enthalpyKjKg), y: mapP(p2.pressureKpa) },
    3: { x: mapH(p3.enthalpyKjKg), y: mapP(p3.pressureKpa) },
    4: { x: mapH(p4.enthalpyKjKg), y: mapP(p4.pressureKpa) },
  };

  const deltaHEvap = Math.max(0, p1.enthalpyKjKg - p4.enthalpyKjKg);
  const deltaHComp = Math.max(0, p2.enthalpyKjKg - p1.enthalpyKjKg);

  const cyclePoly = `${coords[1].x.toFixed(1)},${coords[1].y.toFixed(1)} ${coords[2].x.toFixed(1)},${coords[2].y.toFixed(1)} ${coords[3].x.toFixed(1)},${coords[3].y.toFixed(1)} ${coords[4].x.toFixed(1)},${coords[4].y.toFixed(1)}`;

  const hoveredPoint = hoveredId ? telemetry.points[hoveredId - 1] : null;
  const hoveredCoord = hoveredId ? coords[hoveredId] : null;

  const labelOffsets: Record<1 | 2 | 3 | 4, { dx: number; dy: number }> = {
    1: { dx: 14, dy: 14 },
    2: { dx: 14, dy: -10 },
    3: { dx: -16, dy: -10 },
    4: { dx: -16, dy: 14 },
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#0F141A] select-none">
      {/* 紧凑单行顶栏 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#263241] bg-[#161D26] px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#E6EDF3]">
            R134a 实时压焓图 (lg P - h)
          </span>
          <span className="h-3.5 w-px bg-[#263241]" />
          <span className="font-mono text-[11px] text-[#8B9BB0]">
            1→2 压缩 · 2→3 冷凝 · 3→4 节流 · 4→1 蒸发
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
          <span className="text-[#8B9BB0]">
            Δh_evap <strong className="text-[#E6EDF3]">{formatNum(deltaHEvap, 1)}</strong> kJ/kg
          </span>
          <span className="text-[#8B9BB0]">
            Δh_comp <strong className="text-[#E6EDF3]">{formatNum(deltaHComp, 1)}</strong> kJ/kg
          </span>
          <span className="rounded bg-[#1C2530] px-2 py-0.5 text-[#10B981] ring-1 ring-[#263241]">
            瞬时 COP <strong>{formatNum(telemetry.cop, 2)}</strong>
          </span>
        </div>
      </div>

      {/* 主体：左压焓图 + 右侧紧凑态点数值表（宽幅单面板无溢出） */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* 左侧压焓图 SVG */}
        <div className="relative min-h-[180px] min-w-0 flex-1 p-1.5">
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            className="h-full w-full"
            preserveAspectRatio="xMidYMid meet"
          >
            <defs>
              <style>{`
                @keyframes phFlow {
                  from { stroke-dashoffset: 32; }
                  to { stroke-dashoffset: 0; }
                }
                .ph-flow { animation: phFlow 1.5s linear infinite; }
              `}</style>
              <clipPath id="ph-plot-clip">
                <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} />
              </clipPath>
            </defs>

            {/* 背景与绘图区 */}
            <rect width={SVG_W} height={SVG_H} fill="#0F141A" />
            <rect
              x={PAD.left}
              y={PAD.top}
              width={PLOT_W}
              height={PLOT_H}
              fill="#161D26"
              stroke="#263241"
              strokeWidth={1.2}
            />

            {/* 对数压力次网格线 */}
            {MINOR_P_TICKS.map((p) => {
              const y = mapP(p);
              return (
                <line
                  key={`minor-p-${p}`}
                  x1={PAD.left}
                  y1={y}
                  x2={PAD.left + PLOT_W}
                  y2={y}
                  stroke="#1D2633"
                  strokeWidth={0.7}
                />
              );
            })}

            {/* 主网格线：压力 Y 轴 */}
            {MAJOR_P_TICKS.map((p) => {
              const y = mapP(p);
              return (
                <g key={`major-p-${p}`}>
                  <line
                    x1={PAD.left}
                    y1={y}
                    x2={PAD.left + PLOT_W}
                    y2={y}
                    stroke="#263241"
                    strokeWidth={1}
                  />
                  <text
                    x={PAD.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#8B9BB0"
                    fontSize={10.5}
                    fontFamily={MONO_FONT}
                    style={TABULAR_STYLE}
                  >
                    {p}
                  </text>
                </g>
              );
            })}

            {/* 主网格线：比焓 X 轴 */}
            {MAJOR_H_TICKS.map((h) => {
              const x = mapH(h);
              return (
                <g key={`major-h-${h}`}>
                  <line
                    x1={x}
                    y1={PAD.top}
                    x2={x}
                    y2={PAD.top + PLOT_H}
                    stroke="#263241"
                    strokeWidth={1}
                  />
                  <text
                    x={x}
                    y={PAD.top + PLOT_H + 16}
                    textAnchor="middle"
                    fill="#8B9BB0"
                    fontSize={10.5}
                    fontFamily={MONO_FONT}
                    style={TABULAR_STYLE}
                  >
                    {h}
                  </text>
                </g>
              );
            })}

            {/* 坐标轴标题 */}
            <text
              x={PAD.left + PLOT_W / 2}
              y={SVG_H - 9}
              textAnchor="middle"
              fill="#8B9BB0"
              fontSize={11}
              fontWeight={600}
            >
              比焓 h (kJ/kg)
            </text>
            <text
              x={16}
              y={PAD.top + PLOT_H / 2}
              textAnchor="middle"
              fill="#8B9BB0"
              fontSize={11}
              fontWeight={600}
              transform={`rotate(-90, 16, ${PAD.top + PLOT_H / 2})`}
            >
              绝对压力 P (kPa, 对数坐标)
            </text>

            {/* 饱和拱与制冷循环 */}
            <g clipPath="url(#ph-plot-clip)">
              <path d={domeData.domeFillPath} fill="#1C2530" fillOpacity={0.55} />

              {/* 等干度辅助虚线 */}
              {domeData.isoQualityLines.map((line) => (
                <path
                  key={line.q}
                  d={line.d}
                  fill="none"
                  stroke="#314052"
                  strokeOpacity={0.6}
                  strokeWidth={0.9}
                  strokeDasharray="3 4"
                />
              ))}

              {/* 三大相区水印文字 */}
              <text
                x={mapH(188)}
                y={mapP(1250)}
                textAnchor="middle"
                fill="#5BA4CF"
                fillOpacity={0.28}
                fontSize={14}
                fontWeight={700}
                letterSpacing={2}
              >
                过冷液区
              </text>
              <text
                x={mapH(318)}
                y={mapP(220)}
                textAnchor="middle"
                fill="#8B9BB0"
                fillOpacity={0.26}
                fontSize={15}
                fontWeight={700}
                letterSpacing={3}
              >
                两相湿蒸汽区
              </text>
              <text
                x={mapH(462)}
                y={mapP(1250)}
                textAnchor="middle"
                fill="#D47442"
                fillOpacity={0.28}
                fontSize={14}
                fontWeight={700}
                letterSpacing={2}
              >
                过热蒸汽区
              </text>

              {/* 饱和液线 / 饱和气线 */}
              <path d={domeData.liquidPath} fill="none" stroke="#5BA4CF" strokeWidth={1.9} />
              <path d={domeData.vaporPath} fill="none" stroke="#C47F52" strokeWidth={1.9} />

              {/* 临界点 */}
              <circle
                cx={domeData.critX}
                cy={domeData.critY}
                r={4}
                fill="#F59E0B"
                stroke="#0F141A"
                strokeWidth={1.4}
              />
              <text
                x={domeData.critX}
                y={domeData.critY - 8}
                textAnchor="middle"
                fill="#E6EDF3"
                fontSize={10}
                fontWeight={600}
                fontFamily={MONO_FONT}
                style={TABULAR_STYLE}
              >
                临界点 ({formatNum(domeData.crit.tempC, 1)}°C / {formatNum(domeData.crit.pressureKpa, 0)} kPa)
              </text>

              {/* 蒸发/冷凝压力参考线 */}
              <line
                x1={PAD.left}
                y1={coords[1].y}
                x2={coords[1].x}
                y2={coords[1].y}
                stroke="#5A93A8"
                strokeOpacity={0.4}
                strokeDasharray="4 4"
              />
              <line
                x1={PAD.left}
                y1={coords[3].y}
                x2={coords[2].x}
                y2={coords[2].y}
                stroke="#B8883C"
                strokeOpacity={0.4}
                strokeDasharray="4 4"
              />

              {/* 制冷循环闭环 1→2→3→4→1 */}
              <polygon points={cyclePoly} fill="#38BDF8" fillOpacity={0.08} />

              {/* 1→2 压缩 */}
              <line
                x1={coords[1].x}
                y1={coords[1].y}
                x2={coords[2].x}
                y2={coords[2].y}
                stroke="#D47442"
                strokeWidth={2.6}
                strokeLinecap="round"
              />
              {isCycleActive && (
                <line
                  x1={coords[1].x}
                  y1={coords[1].y}
                  x2={coords[2].x}
                  y2={coords[2].y}
                  stroke="#F5B895"
                  strokeWidth={1.4}
                  strokeDasharray="6 10"
                  className="ph-flow"
                />
              )}

              {/* 2→3 冷凝 */}
              <line
                x1={coords[2].x}
                y1={coords[2].y}
                x2={coords[3].x}
                y2={coords[3].y}
                stroke="#B8883C"
                strokeWidth={2.6}
                strokeLinecap="round"
              />
              {isCycleActive && (
                <line
                  x1={coords[2].x}
                  y1={coords[2].y}
                  x2={coords[3].x}
                  y2={coords[3].y}
                  stroke="#E8CA94"
                  strokeWidth={1.4}
                  strokeDasharray="6 10"
                  className="ph-flow"
                />
              )}

              {/* 3→4 等焓节流 */}
              <line
                x1={coords[3].x}
                y1={coords[3].y}
                x2={coords[4].x}
                y2={coords[4].y}
                stroke="#8B9BB0"
                strokeWidth={2.4}
                strokeDasharray="6 4"
                strokeLinecap="round"
              />

              {/* 4→1 蒸发 */}
              <line
                x1={coords[4].x}
                y1={coords[4].y}
                x2={coords[1].x}
                y2={coords[1].y}
                stroke="#5BA4CF"
                strokeWidth={2.6}
                strokeLinecap="round"
              />
              {isCycleActive && (
                <line
                  x1={coords[4].x}
                  y1={coords[4].y}
                  x2={coords[1].x}
                  y2={coords[1].y}
                  stroke="#BAE6FD"
                  strokeWidth={1.4}
                  strokeDasharray="6 10"
                  className="ph-flow"
                />
              )}

              {/* Δh_evap 区间标注 */}
              {deltaHEvap > 5 && (
                <g>
                  <line
                    x1={coords[4].x}
                    y1={Math.min(PAD.top + PLOT_H - 12, coords[4].y + 20)}
                    x2={coords[1].x}
                    y2={Math.min(PAD.top + PLOT_H - 12, coords[1].y + 20)}
                    stroke="#5BA4CF"
                    strokeOpacity={0.75}
                    strokeWidth={1.1}
                  />
                  <text
                    x={(coords[4].x + coords[1].x) / 2}
                    y={Math.min(PAD.top + PLOT_H - 16, coords[4].y + 16)}
                    textAnchor="middle"
                    fill="#E6EDF3"
                    fontSize={10}
                    fontWeight={600}
                    fontFamily={MONO_FONT}
                    style={TABULAR_STYLE}
                  >
                    Δh_evap = {formatNum(deltaHEvap, 1)} kJ/kg
                  </text>
                </g>
              )}

              {/* 1/2/3/4 态点圆标 */}
              {telemetry.points.map((pt) => {
                const pos = coords[pt.id];
                const color = POINT_COLORS[pt.id];
                const isHovered = hoveredId === pt.id;
                const offset = labelOffsets[pt.id];
                return (
                  <g
                    key={pt.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredId(pt.id)}
                    onMouseLeave={() => setHoveredId(null)}
                  >
                    <circle cx={pos.x} cy={pos.y} r={14} fill="transparent" />
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={isHovered ? 6 : 4.6}
                      fill={color}
                      stroke="#0F141A"
                      strokeWidth={1.6}
                    />
                    <text
                      x={pos.x + offset.dx}
                      y={pos.y + offset.dy}
                      textAnchor="middle"
                      fill="#E6EDF3"
                      fontSize={11.5}
                      fontWeight={700}
                      fontFamily={MONO_FONT}
                    >
                      ({pt.id})
                    </text>
                  </g>
                );
              })}

              {/* 悬停数据浮层 */}
              {hoveredPoint && hoveredCoord && (
                <g
                  transform={`translate(${
                    hoveredCoord.x > PAD.left + PLOT_W * 0.62
                      ? hoveredCoord.x - 178
                      : hoveredCoord.x + 14
                  }, ${Math.max(PAD.top + 8, Math.min(PAD.top + PLOT_H - 86, hoveredCoord.y - 40))})`}
                  pointerEvents="none"
                >
                  <rect
                    width={166}
                    height={80}
                    rx={5}
                    fill="#0F141A"
                    stroke={POINT_COLORS[hoveredPoint.id]}
                    strokeWidth={1.2}
                  />
                  <text
                    x={10}
                    y={18}
                    fill={POINT_COLORS[hoveredPoint.id]}
                    fontSize={11}
                    fontWeight={700}
                  >
                    ({hoveredPoint.id}) {POINT_NAMES[hoveredPoint.id]}
                  </text>
                  <text x={10} y={35} fill="#E6EDF3" fontSize={10.5} fontFamily={MONO_FONT} style={TABULAR_STYLE}>
                    T: {formatNum(hoveredPoint.tempC, 1)} °C · P: {formatNum(hoveredPoint.pressureKpa, 0)} kPa
                  </text>
                  <text x={10} y={51} fill="#E6EDF3" fontSize={10.5} fontFamily={MONO_FONT} style={TABULAR_STYLE}>
                    h: {formatNum(hoveredPoint.enthalpyKjKg, 1)} kJ/kg
                  </text>
                  <text x={10} y={68} fill="#8B9BB0" fontSize={10} style={TABULAR_STYLE}>
                    {PHASE_LABEL[hoveredPoint.phase]}
                    {hoveredPoint.quality !== null ? ` · x=${formatNum(hoveredPoint.quality, 2)}` : ''}
                  </text>
                </g>
              )}
            </g>
          </svg>
        </div>

        {/* 右侧紧凑四态点工业数值表 */}
        <div className="flex shrink-0 flex-col justify-between border-t border-[#263241] bg-[#161D26] p-2.5 lg:w-[296px] lg:border-t-0 lg:border-l">
          <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
            {telemetry.points.map((pt) => {
              const color = POINT_COLORS[pt.id];
              const isHovered = hoveredId === pt.id;
              return (
                <div
                  key={pt.id}
                  onMouseEnter={() => setHoveredId(pt.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className={`flex min-w-0 flex-col rounded-md border px-2.5 py-1.5 transition-colors ${
                    isHovered
                      ? 'border-[#38BDF8] bg-[#1C2530]'
                      : 'border-[#263241] bg-[#0F141A]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-[#E6EDF3] whitespace-nowrap">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      ({pt.id}) {POINT_NAMES[pt.id]}
                    </span>
                    <span className="truncate text-[10px] text-[#8B9BB0]">
                      {PHASE_LABEL[pt.phase]}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-[#E6EDF3]">
                    <span className="whitespace-nowrap">{formatNum(pt.tempC, 1)} °C</span>
                    <span className="whitespace-nowrap text-[#8B9BB0]">{formatNum(pt.pressureKpa, 0)} kPa</span>
                    <span className="whitespace-nowrap">{formatNum(pt.enthalpyKjKg, 1)} kJ/kg</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 底部过热/过冷与热力摘要 */}
          <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-[#263241] pt-2 font-mono text-[11px] tabular-nums">
            <div className="flex items-center justify-between rounded bg-[#0F141A] px-2 py-1 border border-[#263241]">
              <span className="text-[#8B9BB0]">过热度</span>
              <span className="font-semibold text-[#E6EDF3]">{formatNum(telemetry.superheatC, 1)} K</span>
            </div>
            <div className="flex items-center justify-between rounded bg-[#0F141A] px-2 py-1 border border-[#263241]">
              <span className="text-[#8B9BB0]">过冷度</span>
              <span className="font-semibold text-[#E6EDF3]">{formatNum(telemetry.subcoolingC, 1)} K</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
