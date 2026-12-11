import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Droplets,
  Fan,
  Flame,
  Gauge,
  ShieldCheck,
  Snowflake,
  XCircle,
} from 'lucide-react';
import { useSimulationStore } from '../../store/useSimulationStore';
import type {
  ComponentId,
  CycleStatePoint,
  HistorySample,
  RefrigerantPhase,
  SimulationTelemetry,
} from '../../types/simulation';

const COMPONENT_TABS: { id: ComponentId; shortName: string }[] = [
  { id: 'compressor', shortName: '压缩机' },
  { id: 'condenser', shortName: '冷凝器' },
  { id: 'eev', shortName: '膨胀阀' },
  { id: 'evaporator', shortName: '蒸发器' },
  { id: 'cooling_tower', shortName: '冷却塔' },
  { id: 'chw_pump', shortName: '冷冻泵' },
  { id: 'cw_pump', shortName: '冷却泵' },
  { id: 'valves', shortName: '阀与联锁' },
];

const PHASE_LABEL_MAP: Record<RefrigerantPhase, string> = {
  vapor: '饱和蒸汽',
  superheated: '过热蒸汽',
  liquid: '饱和液态',
  subcooled: '过冷液态',
  'two-phase': '气液两相',
};

interface ComponentMeta {
  name: string;
  tag: string;
  description: string;
  icon: typeof Cpu;
  categoryBadge: string;
}

const COMPONENT_META: Record<ComponentId, ComponentMeta> = {
  compressor: {
    name: '离心式压缩机',
    tag: 'COMP-01',
    description:
      '变频高速叶轮与进口导叶 (IGV) 协同调节，将低温低压过热冷媒蒸汽压缩为高温高压过热气体。',
    icon: Cpu,
    categoryBadge: '冷媒压缩',
  },
  condenser: {
    name: '壳管式冷凝器',
    tag: 'COND-01',
    description:
      '高压过热蒸汽在壳侧冷却放热，经冷凝相变及过冷后变为高压过冷液，热量由冷却水送至屋顶冷却塔。',
    icon: Flame,
    categoryBadge: '冷凝放热',
  },
  eev: {
    name: '电子膨胀阀 (EEV)',
    tag: 'EEV-01',
    description:
      '步进电机精确调节节流开度，实现近似等焓降压膨胀，将高压过冷液节流为低温低压气液两相流。',
    icon: Gauge,
    categoryBadge: '等焓节流',
  },
  evaporator: {
    name: '满液式蒸发器',
    tag: 'EVAP-01',
    description:
      '低压两相冷媒在铜管外沸腾汽化吸收冷冻水热量，完成制冷循环并维持稳定吸气过热度。',
    icon: Snowflake,
    categoryBadge: '沸腾吸热',
  },
  cooling_tower: {
    name: '屋顶冷却塔平台 · CT-01',
    tag: 'ROOF CT-01',
    description:
      '位于建筑屋顶平台，经垂直冷却立管与首层机房连通，利用蒸发冷却与室外湿球热平衡向大气排热。',
    icon: Fan,
    categoryBadge: '屋顶散热',
  },
  chw_pump: {
    name: '冷冻水变频泵',
    tag: 'CHWP-01',
    description:
      '驱动冷冻水在蒸发器与建筑末端间循环，遵循水泵相似律（流量∝f，扬程∝f²，功率∝f³）。',
    icon: Droplets,
    categoryBadge: '冷冻水动力',
  },
  cw_pump: {
    name: '冷却水变频泵',
    tag: 'CWP-01',
    description:
      '驱动冷却水在首层冷凝器与屋顶冷却塔间循环，保障排热流量并维持冷凝侧水流开关稳定闭合。',
    icon: Droplets,
    categoryBadge: '冷却水动力',
  },
  valves: {
    name: '电动阀与安全联锁',
    tag: 'INTERLOCK',
    description:
      '监控冷冻/冷却电动隔离蝶阀开度、双水流开关 3.0s 稳流确认及高压/断流保护联锁逻辑。',
    icon: ShieldCheck,
    categoryBadge: '联锁保护',
  },
  chw_loop: {
    name: '冷冻水循环回路',
    tag: 'CHW-LOOP',
    description:
      '密闭式低温载冷剂水路，将建筑末端冷负荷输送至蒸发器换热，稳定输出设定供水温度。',
    icon: Droplets,
    categoryBadge: '单相水路',
  },
  cw_loop: {
    name: '冷却水循环回路',
    tag: 'CW-LOOP',
    description:
      '开式冷却塔垂直立管循环水路，将冷凝器释放的制冷量与压缩机轴功总热量排向屋顶大气环境。',
    icon: Droplets,
    categoryBadge: '单相水路',
  },
};

interface MetricTile {
  label: string;
  value: string;
  tone?: string;
}

function formatPowerShare(partKw: number, totalKw: number): string {
  if (totalKw <= 0.1 || partKw <= 0) return '0.0%';
  return `${Math.min(100, (partKw / totalKw) * 100).toFixed(1)}%`;
}

function getComponentMetrics(
  id: ComponentId,
  t: SimulationTelemetry
): MetricTile[] {
  const plant = t.plant;
  const totalKw = plant.totalPlantPowerKw;

  switch (id) {
    case 'compressor':
      return [
        { label: '叶轮转速', value: `${t.compressorRpm.toFixed(0)} RPM` },
        { label: '压比 (Pc/Pe)', value: t.pressureRatio.toFixed(2) },
        { label: '等熵效率', value: `${(t.isentropicEfficiency * 100).toFixed(1)} %` },
        {
          label: '喘振裕度',
          value: `${t.surgeMarginPct.toFixed(1)} %`,
          tone: t.isSurgeWarning ? 'text-[#EF4444]' : 'text-[#10B981]',
        },
        {
          label: '主机功耗 / 占比',
          value: `${t.compressorPowerKw.toFixed(0)}kW (${formatPowerShare(t.compressorPowerKw, totalKw)})`,
        },
        { label: '冷媒质量流量', value: `${t.refrigerantMassFlowKgs.toFixed(2)} kg/s` },
      ];
    case 'condenser': {
      const isFouled = plant.condenserFoulingFactor > 0.05;
      return [
        { label: '冷凝排热量', value: `${t.condenserHeatKw.toFixed(0)} kW` },
        {
          label: '传热管结垢因子',
          value: isFouled
            ? `${plant.condenserFoulingFactor.toFixed(2)} (恶化)`
            : '0.00 (清洁)',
          tone: isFouled ? 'text-[#EF4444]' : 'text-[#10B981]',
        },
        {
          label: '冷凝饱和温度',
          value: `${t.condTempC.toFixed(1)} °C`,
          tone: isFouled ? 'text-[#F59E0B]' : undefined,
        },
        {
          label: '冷凝压力',
          value: `${t.condPressureKpa.toFixed(0)} kPa`,
          tone:
            plant.interlock.isHighPressureAlarm || isFouled
              ? 'text-[#EF4444]'
              : undefined,
        },
        { label: '冷凝过冷度', value: `${t.subcoolingC.toFixed(1)} K` },
        { label: '冷却水温差 / 流量', value: `${(t.cwOutTempC - t.cwInTempC).toFixed(1)}K · ${t.cwFlowLs.toFixed(0)}L/s` },
      ];
    }
    case 'eev': {
      const p4 = t.points[3];
      return [
        { label: '阀门开度', value: `${t.eevOpeningPct.toFixed(1)} %` },
        {
          label: '节流压差',
          value: `${Math.max(0, t.condPressureKpa - t.evapPressureKpa).toFixed(0)} kPa`,
        },
        {
          label: '出口干度',
          value: p4.quality !== null ? `${(p4.quality * 100).toFixed(1)} %` : '--',
        },
        { label: '质量流量', value: `${t.refrigerantMassFlowKgs.toFixed(2)} kg/s` },
      ];
    }
    case 'evaporator':
      return [
        { label: '实时冷量 (RT)', value: `${t.coolingCapacityRt.toFixed(0)} RT`, tone: 'text-[#38BDF8]' },
        { label: '实时冷量 (kW)', value: `${t.coolingCapacityKw.toFixed(0)} kW` },
        { label: '蒸发饱和温度', value: `${t.evapTempC.toFixed(1)} °C` },
        { label: '吸气过热度', value: `${t.superheatC.toFixed(1)} K` },
        { label: '冷冻水温差', value: `${(t.chwInTempC - t.chwOutTempC).toFixed(1)} °C` },
        { label: '冷冻水流量', value: `${t.chwFlowLs.toFixed(1)} L/s` },
      ];
    case 'cooling_tower': {
      const isFanFault = plant.activeFault === 'tower_fan_fault';
      return [
        {
          label: '屋顶风机状态',
          value: isFanFault
            ? '故障停转 (0Hz)'
            : plant.coolingTower.running
              ? `运行 ${plant.coolingTower.fanFreqHz.toFixed(1)} Hz`
              : '已停机',
          tone: isFanFault
            ? 'text-[#EF4444]'
            : plant.coolingTower.running
              ? 'text-[#10B981]'
              : 'text-[#8B9BB0]',
        },
        {
          label: '风机功耗 / 占比',
          value: `${plant.coolingTower.fanPowerKw.toFixed(1)}kW (${formatPowerShare(plant.coolingTower.fanPowerKw, totalKw)})`,
        },
        { label: '室外湿球温度', value: `${plant.outdoorWetBulbC.toFixed(1)} °C` },
        {
          label: '冷幅 Approach',
          value: `${plant.coolingTower.approachC.toFixed(1)} K`,
          tone: isFanFault ? 'text-[#EF4444]' : 'text-[#38BDF8]',
        },
        { label: '进塔 / 出塔水温', value: `${t.cwOutTempC.toFixed(1)} / ${t.cwInTempC.toFixed(1)} °C` },
        { label: '实时散热量', value: `${plant.coolingTower.heatRejectionKw.toFixed(0)} kW` },
      ];
    }
    case 'chw_pump':
      return [
        {
          label: '运行状态',
          value: plant.chwPump.running ? '运行中' : '已停机',
          tone: plant.chwPump.running ? 'text-[#10B981]' : 'text-[#8B9BB0]',
        },
        { label: '变频频率', value: `${plant.chwPump.freqHz.toFixed(1)} Hz` },
        { label: '实时流量', value: `${plant.chwPump.flowLs.toFixed(1)} L/s` },
        { label: '泵扬程', value: `${plant.chwPump.headM.toFixed(1)} m` },
        {
          label: '功耗 / 占比',
          value: `${plant.chwPump.powerKw.toFixed(1)}kW (${formatPowerShare(plant.chwPump.powerKw, totalKw)})`,
        },
        {
          label: '水流开关 CHW-FS',
          value: plant.interlock.chwFlowSwitchClosed ? '闭合' : '断开',
          tone: plant.interlock.chwFlowSwitchClosed ? 'text-[#10B981]' : 'text-[#EF4444]',
        },
      ];
    case 'cw_pump':
      return [
        {
          label: '运行状态',
          value: plant.cwPump.running ? '运行中' : '已停机',
          tone: plant.cwPump.running ? 'text-[#10B981]' : 'text-[#8B9BB0]',
        },
        { label: '变频频率', value: `${plant.cwPump.freqHz.toFixed(1)} Hz` },
        { label: '实时流量', value: `${plant.cwPump.flowLs.toFixed(1)} L/s` },
        { label: '泵扬程', value: `${plant.cwPump.headM.toFixed(1)} m` },
        {
          label: '功耗 / 占比',
          value: `${plant.cwPump.powerKw.toFixed(1)}kW (${formatPowerShare(plant.cwPump.powerKw, totalKw)})`,
        },
        {
          label: '水流开关 CW-FS',
          value: plant.interlock.cwFlowSwitchClosed ? '闭合' : '断开',
          tone: plant.interlock.cwFlowSwitchClosed ? 'text-[#10B981]' : 'text-[#EF4444]',
        },
      ];
    case 'valves':
      return [
        {
          label: '冷冻阀 CHW-V1',
          value: `${plant.chwValve.positionPct.toFixed(0)}% (${plant.chwValve.isOpen ? '开' : plant.chwValve.isClosed ? '关' : '动'})`,
          tone: plant.chwValve.isOpen ? 'text-[#10B981]' : 'text-[#F59E0B]',
        },
        {
          label: '冷却阀 CW-V1',
          value: `${plant.cwValve.positionPct.toFixed(0)}% (${plant.cwValve.isOpen ? '开' : plant.cwValve.isClosed ? '关' : '动'})`,
          tone: plant.cwValve.isOpen ? 'text-[#10B981]' : 'text-[#F59E0B]',
        },
        {
          label: '稳流确认计时',
          value: `${Math.min(3, plant.interlock.flowStableSec).toFixed(1)} / 3.0 s`,
          tone: plant.interlock.flowConfirmed ? 'text-[#10B981]' : 'text-[#F59E0B]',
        },
        {
          label: '主机允启',
          value: plant.interlock.canStartChiller ? '允许' : '禁止',
          tone: plant.interlock.canStartChiller ? 'text-[#10B981]' : 'text-[#EF4444]',
        },
        { label: '当前时序', value: plant.sequenceLabel },
        {
          label: '保护跳机',
          value: plant.interlock.tripReason === 'none' ? '正常' : plant.interlock.tripReason,
          tone: plant.interlock.tripReason === 'none' ? 'text-[#10B981]' : 'text-[#EF4444]',
        },
      ];
    case 'chw_loop':
      return [
        { label: '冷冻回水', value: `${t.chwInTempC.toFixed(1)} °C` },
        { label: '冷冻供水', value: `${t.chwOutTempC.toFixed(1)} °C`, tone: 'text-[#38BDF8]' },
        { label: '供回温差', value: `${(t.chwInTempC - t.chwOutTempC).toFixed(1)} K` },
        { label: '循环流量', value: `${t.chwFlowLs.toFixed(1)} L/s` },
        { label: '换热量', value: `${t.coolingCapacityKw.toFixed(0)} kW` },
        { label: '综合 COP', value: plant.plantCop.toFixed(2) },
      ];
    case 'cw_loop':
      return [
        { label: '冷却进机', value: `${t.cwInTempC.toFixed(1)} °C` },
        { label: '冷却出机', value: `${t.cwOutTempC.toFixed(1)} °C` },
        { label: '进出温升', value: `${(t.cwOutTempC - t.cwInTempC).toFixed(1)} K` },
        { label: '冷却流量', value: `${t.cwFlowLs.toFixed(1)} L/s` },
        { label: '总排热量', value: `${t.condenserHeatKw.toFixed(0)} kW` },
        { label: '冷幅 Approach', value: `${plant.coolingTower.approachC.toFixed(1)} K` },
      ];
  }
}

function getInletOutletPoints(
  id: ComponentId,
  t: SimulationTelemetry
): { inlet: CycleStatePoint; outlet: CycleStatePoint } | null {
  switch (id) {
    case 'compressor':
      return { inlet: t.points[0], outlet: t.points[1] };
    case 'condenser':
      return { inlet: t.points[1], outlet: t.points[2] };
    case 'eev':
      return { inlet: t.points[2], outlet: t.points[3] };
    case 'evaporator':
      return { inlet: t.points[3], outlet: t.points[0] };
    default:
      return null;
  }
}

function StatePointCard({
  role,
  point,
}: {
  role: '进口' | '出口';
  point: CycleStatePoint;
}) {
  return (
    <div className="rounded-md border border-[#263241] bg-[#1C2530] p-2 space-y-1.5">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] font-medium text-[#E6EDF3]">
          {role} · 点 {point.id}
        </span>
        <span className="rounded border border-[#263241] bg-[#161D26] px-1.5 py-0.5 text-[10px] text-[#8B9BB0]">
          {PHASE_LABEL_MAP[point.phase]}
        </span>
      </div>
      <div className="space-y-0.5 font-mono text-[11px] tabular-nums">
        <div className="flex justify-between">
          <span className="font-sans text-[#8B9BB0]">压力</span>
          <span className="text-[#E6EDF3]">{point.pressureKpa.toFixed(0)} kPa</span>
        </div>
        <div className="flex justify-between">
          <span className="font-sans text-[#8B9BB0]">温度</span>
          <span className="text-[#E6EDF3]">{point.tempC.toFixed(1)} °C</span>
        </div>
        <div className="flex justify-between">
          <span className="font-sans text-[#8B9BB0]">比焓</span>
          <span className="text-[#E6EDF3]">{point.enthalpyKjKg.toFixed(1)} kJ/kg</span>
        </div>
        {point.quality !== null && (
          <div className="flex justify-between">
            <span className="font-sans text-[#8B9BB0]">干度</span>
            <span className="text-[#38BDF8]">{(point.quality * 100).toFixed(1)} %</span>
          </div>
        )}
      </div>
    </div>
  );
}

function InterlockChecklist({ telemetry }: { telemetry: SimulationTelemetry }) {
  const { chwValve, cwValve, chwPump, cwPump, coolingTower, interlock } =
    telemetry.plant;

  const items = [
    { label: 'CHW-V1 冷冻蝶阀开到位', ok: chwValve.isOpen },
    { label: 'CW-V1 冷却蝶阀开到位', ok: cwValve.isOpen },
    { label: 'CHWP 冷冻水泵运行', ok: chwPump.running },
    { label: 'CWP 冷却水泵运行', ok: cwPump.running },
    {
      label: `双水流稳流 ≥ 3.0s (${Math.min(3, interlock.flowStableSec).toFixed(1)}s)`,
      ok: interlock.flowConfirmed,
    },
    {
      label: '屋顶 CT 冷却塔风机运行 (≥10Hz)',
      ok: coolingTower.running && coolingTower.fanFreqHz >= 10,
    },
  ];

  return (
    <section className="rounded-md border border-[#263241] bg-[#0F141A]/60 p-2.5 space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[#E6EDF3]">开机联锁条件清单</span>
        <span
          className={`text-[11px] font-mono ${
            interlock.canStartChiller ? 'text-[#10B981]' : 'text-[#F59E0B]'
          }`}
        >
          {interlock.canStartChiller ? '就绪' : '闭锁'}
        </span>
      </div>
      <div className="space-y-1">
        {items.map((item) => (
          <div key={item.label} className="flex items-center gap-1.5 text-[11px] tabular-nums">
            {item.ok ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981] shrink-0" />
            ) : (
              <XCircle className="h-3.5 w-3.5 text-[#EF4444]/85 shrink-0" />
            )}
            <span className={item.ok ? 'text-[#E6EDF3]' : 'text-[#8B9BB0]'}>
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function MiniCopSparkline({ history }: { history: HistorySample[] }) {
  const width = 256;
  const height = 74;
  const padX = 6;
  const padY = 8;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const latest = history[history.length - 1];
  const count = history.length;

  const buildPath = (
    getter: (s: HistorySample) => number,
    minVal: number,
    maxVal: number
  ) => {
    if (count === 0) return '';
    if (count === 1) {
      const v = getter(history[0]);
      const norm = Math.min(1, Math.max(0, (v - minVal) / (maxVal - minVal)));
      const y = padY + innerH * (1 - norm);
      return `M ${padX} ${y.toFixed(1)} L ${(padX + innerW).toFixed(1)} ${y.toFixed(1)}`;
    }
    return history
      .map((sample, idx) => {
        const x = padX + (idx / (count - 1)) * innerW;
        const v = getter(sample);
        const norm = Math.min(1, Math.max(0, (v - minVal) / (maxVal - minVal)));
        const y = padY + innerH * (1 - norm);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const chillerCopPath = buildPath((s) => s.cop, 0, 8);
  const plantCopPath = buildPath((s) => s.plantCop, 0, 8);

  return (
    <div className="rounded-md border border-[#263241] bg-[#0F141A]/60 p-2.5 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[#E6EDF3]">能效趋势概览</span>
        <span className="text-[11px] font-mono tabular-nums text-[#8B9BB0]">
          {count} 点
        </span>
      </div>

      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#10B981]" />
          <span className="font-sans text-[#8B9BB0]">主机</span>
          <span className="text-[#E6EDF3]">{latest ? latest.cop.toFixed(2) : '--'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
          <span className="font-sans text-[#8B9BB0]">综合</span>
          <span className="text-[#E6EDF3]">
            {latest ? latest.plantCop.toFixed(2) : '--'}
          </span>
        </div>
        <span className="text-[#8B9BB0]">
          {latest ? `${latest.coolingCapacityRt.toFixed(0)} RT` : '--'}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[74px] rounded border border-[#263241] bg-[#0F141A]"
      >
        {[0.25, 0.5, 0.75].map((ratio) => {
          const y = padY + innerH * ratio;
          return (
            <line
              key={ratio}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="#1E2835"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          );
        })}

        {chillerCopPath && (
          <path
            d={chillerCopPath}
            fill="none"
            stroke="#10B981"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {plantCopPath && (
          <path
            d={plantCopPath}
            fill="none"
            stroke="#38BDF8"
            strokeWidth="1.5"
            strokeDasharray="4 2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </div>
  );
}

export function ComponentInspector() {
  const telemetry = useSimulationStore((s) => s.telemetry);
  const history = useSimulationStore((s) => s.history);
  const selectedComponent = useSimulationStore((s) => s.selectedComponent);
  const selectComponent = useSimulationStore((s) => s.selectComponent);

  const activeId: ComponentId = selectedComponent ?? 'compressor';
  const meta = COMPONENT_META[activeId];
  const Icon = meta.icon;
  const ioPoints = getInletOutletPoints(activeId, telemetry);
  const metrics = getComponentMetrics(activeId, telemetry);
  const plant = telemetry.plant;
  const isCurrentFaulting =
    plant.faultComponentId === activeId ||
    (activeId === 'compressor' && telemetry.isSurgeWarning);

  return (
    <aside className="h-full w-full flex flex-col min-h-0 select-none">
      {/* 标题栏 */}
      <div className="h-9 shrink-0 px-3 border-b border-[#253445] flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E6EDF3]">
          <Activity className="h-3.5 w-3.5 text-[#8B9BB0]" />
          <span>设备检视器</span>
        </div>
        <span className="rounded border border-[#263241] bg-[#1C2530] px-1.5 py-0.5 text-[10px] font-mono text-[#8B9BB0]">
          {meta.tag}
        </span>
      </div>

      {/* 8 设备切换条 (4x2，故障设备显示红色指示点) */}
      <div className="px-3 py-2 border-b border-[#253445] grid grid-cols-4 gap-1">
        {COMPONENT_TABS.map((tab) => {
          const isSelected = activeId === tab.id;
          const tabFaulting =
            plant.faultComponentId === tab.id ||
            (tab.id === 'compressor' && telemetry.isSurgeWarning);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectComponent(tab.id)}
              className={`relative flex h-7 items-center justify-center gap-1 rounded-md px-1 text-[11px] font-medium transition-colors cursor-pointer truncate border ${
                isSelected
                  ? tabFaulting
                    ? 'border-[#EF4444] bg-[#EF4444]/15 text-[#FCA5A5]'
                    : 'border-[#38BDF8] bg-[#38BDF8]/12 text-[#E6EDF3]'
                  : tabFaulting
                    ? 'border-[#EF4444]/70 bg-[#EF4444]/10 text-[#FCA5A5]'
                    : 'border-[#263241] bg-[#1C2530] text-[#8B9BB0] hover:border-[#364659] hover:text-[#E6EDF3]'
              }`}
            >
              {tabFaulting && (
                <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444] shrink-0" />
              )}
              <span className="truncate">{tab.shortName}</span>
            </button>
          );
        })}
      </div>

      {/* 内容滚动区 */}
      <div className="flex-1 overflow-y-auto scada-scroll p-3 space-y-3">
        {/* 部件简介 */}
        <section
          className={`rounded-md border p-2.5 space-y-1.5 ${
            isCurrentFaulting
              ? 'border-[#EF4444] bg-[#EF4444]/10'
              : 'border-[#263241] bg-[#0F141A]/60'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isCurrentFaulting ? 'text-[#EF4444]' : 'text-[#38BDF8]'
                }`}
              />
              <h3 className="text-xs font-semibold text-[#E6EDF3] truncate">
                {meta.name}
              </h3>
            </div>
            {ioPoints ? (
              <span className="text-[11px] font-mono tabular-nums text-[#8B9BB0] shrink-0">
                点 {ioPoints.inlet.id}→{ioPoints.outlet.id}
              </span>
            ) : (
              <span className="rounded border border-[#263241] bg-[#1C2530] px-1.5 py-0.5 text-[10px] text-[#8B9BB0] shrink-0">
                {meta.categoryBadge}
              </span>
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-[#8B9BB0]">
            {meta.description}
          </p>
          {isCurrentFaulting && plant.faultLabel && (
            <div className="flex items-center gap-1.5 pt-1 text-[11px] font-medium text-[#FCA5A5]">
              <AlertTriangle className="h-3.5 w-3.5 text-[#EF4444] shrink-0" />
              <span className="truncate">{plant.faultLabel}</span>
            </div>
          )}
        </section>

        {/* 进出口热力态点对比 */}
        {ioPoints && (
          <section className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#E6EDF3]">进出口热力态点</span>
              <span className="flex items-center gap-1 text-[10px] font-mono text-[#8B9BB0]">
                IN <ArrowRight className="h-2.5 w-2.5" /> OUT
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <StatePointCard role="进口" point={ioPoints.inlet} />
              <StatePointCard role="出口" point={ioPoints.outlet} />
            </div>
          </section>
        )}

        {/* 阀门与联锁清单 */}
        {activeId === 'valves' && <InterlockChecklist telemetry={telemetry} />}

        {/* 关键运行指标网格 */}
        <section className="space-y-1.5">
          <div className="text-xs font-medium text-[#E6EDF3]">关键运行指标</div>
          <div className="grid grid-cols-2 gap-1.5">
            {metrics.map((m) => (
              <div
                key={m.label}
                className="rounded-md border border-[#263241] bg-[#1C2530] px-2 py-1.5 min-w-0"
              >
                <div className="text-[10px] text-[#8B9BB0] truncate">
                  {m.label}
                </div>
                <div
                  className={`mt-0.5 text-[11px] font-semibold font-mono tabular-nums truncate ${m.tone ?? 'text-[#E6EDF3]'}`}
                  title={m.value}
                >
                  {m.value}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 能效趋势迷你图 */}
        <MiniCopSparkline history={history} />
      </div>
    </aside>
  );
}
