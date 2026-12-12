import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  LineChart,
  Network,
} from 'lucide-react';
import { TopKpiBar } from './components/hmi/TopKpiBar';
import { ControlPanel } from './components/hmi/ControlPanel';
import { ComponentInspector } from './components/hmi/ComponentInspector';
import { ChillerScene3D } from './components/scene3d/ChillerScene3D';
import { PidDiagram } from './components/scada2d/PidDiagram';
import { PhDiagram } from './components/scada2d/PhDiagram';
import { TrendChart } from './components/scada2d/TrendChart';
import { useSimulationStore } from './store/useSimulationStore';
import type { ComponentId } from './types/simulation';

const MAX_FRAME_DT_SEC = 0.08;
const LEFT_DRAWER_WIDTH = 280;
const RIGHT_DRAWER_WIDTH = 292;
const BOTTOM_COLLAPSED_HEIGHT = 36;
const BOTTOM_EXPANDED_HEIGHT = 256;

type BottomTabId = 'pid' | 'ph' | 'trend';
type Right2dTabId = 'ph' | 'trend';

const BOTTOM_TABS: { id: BottomTabId; label: string; icon: typeof Network }[] = [
  { id: 'pid', label: 'P&ID 工艺图', icon: Network },
  { id: 'ph', label: 'R134a 压焓图', icon: Activity },
  { id: 'trend', label: '运行趋势曲线', icon: LineChart },
];

export default function App() {
  const telemetry = useSimulationStore((s) => s.telemetry);
  const history = useSimulationStore((s) => s.history);
  const viewMode = useSimulationStore((s) => s.viewMode);
  const xrayMode = useSimulationStore((s) => s.xrayMode);
  const showCallouts = useSimulationStore((s) => s.showCallouts);
  const selectedComponent = useSimulationStore((s) => s.selectedComponent);
  const selectComponent = useSimulationStore((s) => s.selectComponent);

  // 纯 UI 布局状态
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<BottomTabId>('pid');
  const [bottomCollapsed, setBottomCollapsed] = useState(true);
  const [immersive, setImmersive] = useState(false);
  const [right2dTab, setRight2dTab] = useState<Right2dTabId>('ph');

  const chillerActualRunning = telemetry.plant.chillerActualRunning;

  useEffect(() => {
    let rafId = 0;
    let lastTimeMs = performance.now();

    const frame = (nowMs: number) => {
      const rawDtSec = (nowMs - lastTimeMs) / 1000;
      lastTimeMs = nowMs;
      const clampedDtSec = Math.min(MAX_FRAME_DT_SEC, Math.max(0.001, rawDtSec));
      useSimulationStore.getState().tick(clampedDtSec);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // 按 Esc 键快速退出沉浸演示模式
  useEffect(() => {
    if (!immersive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setImmersive(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [immersive]);

  const handleSelectComponent = useCallback(
    (id: ComponentId | null) => {
      selectComponent(id);
      if (id !== null && !immersive && !rightOpen) {
        setRightOpen(true);
      }
    },
    [immersive, rightOpen, selectComponent]
  );

  const handleWebGLFallback = useCallback(() => {
    useSimulationStore.getState().setViewMode('2d');
  }, []);

  const handleSelectBottomTab = (tabId: BottomTabId) => {
    setBottomTab(tabId);
    if (bottomCollapsed) {
      setBottomCollapsed(false);
    }
  };

  const show3dCanvas = viewMode === 'split' || viewMode === '3d';
  const showLeftDrawer = !immersive;
  const showRightDrawer = !immersive;
  const showBottomDock = viewMode === 'split' && !immersive;

  const hudInsets = {
    left: showLeftDrawer && leftOpen ? LEFT_DRAWER_WIDTH : 12,
    right: showRightDrawer && rightOpen ? RIGHT_DRAWER_WIDTH : 12,
    bottom: showBottomDock
      ? bottomCollapsed
        ? BOTTOM_COLLAPSED_HEIGHT + 8
        : BOTTOM_EXPANDED_HEIGHT + 12
      : 12,
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0C131C] text-[#E6EDF3]">
      {/* 顶部单行工业 KPI、沉浸切换与流式告警条 */}
      <TopKpiBar
        immersive={immersive}
        onToggleImmersive={() => setImmersive((v) => !v)}
      />

      {/* 主工作区 */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {show3dCanvas ? (
          <>
            {/* 全屏无框底层 3D 机房实景 */}
            <div className="absolute inset-0">
              <ChillerScene3D
                telemetry={telemetry}
                running={chillerActualRunning}
                xrayMode={xrayMode}
                showCallouts={showCallouts}
                selectedComponent={selectedComponent}
                onSelectComponent={handleSelectComponent}
                hudInsets={hudInsets}
                onWebGLFallback={handleWebGLFallback}
              />
            </div>

            {/* 左侧微透磨砂可折叠操控台抽屉 */}
            {showLeftDrawer && (
              <div className="absolute top-0 bottom-0 left-0 z-20 flex pointer-events-none">
                {leftOpen && (
                  <div className="pointer-events-auto h-full w-[280px] border-r border-[#273647]/90 bg-[#111822]/88 backdrop-blur-md flex flex-col overflow-hidden">
                    <ControlPanel />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setLeftOpen((v) => !v)}
                  title={leftOpen ? '收起机房操控台' : '展开机房操控台'}
                  aria-label={leftOpen ? '收起机房操控台' : '展开机房操控台'}
                  className="pointer-events-auto self-center flex h-14 w-5 items-center justify-center rounded-r-md border border-l-0 border-[#273647] bg-[#111822]/90 backdrop-blur-md text-[#8B9BB0] hover:border-[#38BDF8]/60 hover:text-[#E6EDF3] transition-colors cursor-pointer"
                >
                  {leftOpen ? (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}

            {/* 右侧微透磨砂可折叠检视器抽屉 */}
            {showRightDrawer && (
              <div className="absolute top-0 bottom-0 right-0 z-20 flex pointer-events-none">
                <button
                  type="button"
                  onClick={() => setRightOpen((v) => !v)}
                  title={rightOpen ? '收起设备检视器' : '展开设备检视器'}
                  aria-label={rightOpen ? '收起设备检视器' : '展开设备检视器'}
                  className="pointer-events-auto self-center flex h-14 w-5 items-center justify-center rounded-l-md border border-r-0 border-[#273647] bg-[#111822]/90 backdrop-blur-md text-[#8B9BB0] hover:border-[#38BDF8]/60 hover:text-[#E6EDF3] transition-colors cursor-pointer"
                >
                  {rightOpen ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  )}
                </button>
                {rightOpen && (
                  <div className="pointer-events-auto h-full w-[292px] border-l border-[#273647]/90 bg-[#111822]/88 backdrop-blur-md flex flex-col overflow-hidden">
                    <ComponentInspector />
                  </div>
                )}
              </div>
            )}

            {/* 底部单面板微透 Tab 坞（精准夹在左右抽屉之间，支持平滑高度过渡） */}
            {showBottomDock && (
              <section
                style={{
                  left: leftOpen ? LEFT_DRAWER_WIDTH : 0,
                  right: rightOpen ? RIGHT_DRAWER_WIDTH : 0,
                  height: bottomCollapsed
                    ? BOTTOM_COLLAPSED_HEIGHT
                    : BOTTOM_EXPANDED_HEIGHT,
                }}
                className="absolute bottom-0 z-20 px-2 flex flex-col pointer-events-none transition-[height] duration-200 ease-out"
              >
                <div className="pointer-events-auto h-full rounded-t-md border border-b-0 border-[#273647]/90 bg-[#111822]/90 backdrop-blur-md overflow-hidden flex flex-col">
                  <div className="h-9 shrink-0 px-2 border-b border-[#253445] flex items-center justify-between gap-2 select-none">
                    <div className="flex items-center gap-1">
                      {BOTTOM_TABS.map(({ id, label, icon: Icon }) => {
                        const active = bottomTab === id && !bottomCollapsed;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => handleSelectBottomTab(id)}
                            className={`flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              active
                                ? 'border-[#38BDF8]/60 bg-[#182230] text-[#E6EDF3]'
                                : 'border-transparent text-[#8B9BB0] hover:bg-[#182230]/60 hover:text-[#E6EDF3]'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setBottomCollapsed((prev) => !prev)}
                      className="flex h-7 items-center gap-1 rounded-md border border-[#253445] bg-[#182230] px-2.5 text-xs font-medium text-[#8B9BB0] hover:border-[#364A61] hover:text-[#E6EDF3] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {bottomCollapsed ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" />
                          <span>展开面板</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" />
                          <span>收起</span>
                        </>
                      )}
                    </button>
                  </div>

                  {!bottomCollapsed && (
                    <div className="flex-1 min-h-0 overflow-hidden bg-[#0F141A]/95">
                      {bottomTab === 'pid' && (
                        <PidDiagram
                          telemetry={telemetry}
                          running={chillerActualRunning}
                          selectedComponent={selectedComponent}
                          onSelectComponent={handleSelectComponent}
                        />
                      )}
                      {bottomTab === 'ph' && (
                        <PhDiagram
                          telemetry={telemetry}
                          running={chillerActualRunning}
                        />
                      )}
                      {bottomTab === 'trend' && (
                        <TrendChart history={history} telemetry={telemetry} />
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        ) : (
          /* 2D 组态专用视图（两侧保留贴边收起/展开手柄，彻底消除收起后无法展开死角） */
          <div className="h-full w-full flex overflow-hidden bg-[#0C131C]">
            {showLeftDrawer && (
              <div className="flex h-full shrink-0">
                {leftOpen && (
                  <div className="h-full w-[280px] border-r border-[#253445] bg-[#111822]">
                    <ControlPanel />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setLeftOpen((v) => !v)}
                  title={leftOpen ? '收起机房操控台' : '展开机房操控台'}
                  aria-label={leftOpen ? '收起机房操控台' : '展开机房操控台'}
                  className="self-center flex h-14 w-5 items-center justify-center rounded-r-md border border-l-0 border-[#273647] bg-[#111822] text-[#8B9BB0] hover:border-[#38BDF8]/60 hover:text-[#E6EDF3] transition-colors cursor-pointer"
                >
                  {leftOpen ? (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}

            <main className="flex-1 min-w-0 min-h-0 p-2 grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2 overflow-hidden">
              <section className="min-h-0 rounded-md border border-[#253445] bg-[#161D26] overflow-hidden flex flex-col">
                <div className="h-9 shrink-0 px-3 border-b border-[#253445] flex items-center justify-between text-xs select-none">
                  <span className="font-semibold text-[#E6EDF3]">
                    P&amp;ID 机房闭环工艺图
                  </span>
                  <span className="text-[11px] text-[#8B9BB0]">
                    点击设备联动右侧检视器
                  </span>
                </div>
                <div className="flex-1 min-h-0 bg-[#0F141A]">
                  <PidDiagram
                    telemetry={telemetry}
                    running={chillerActualRunning}
                    selectedComponent={selectedComponent}
                    onSelectComponent={handleSelectComponent}
                  />
                </div>
              </section>

              <section className="min-h-0 rounded-md border border-[#253445] bg-[#161D26] overflow-hidden flex flex-col">
                <div className="h-9 shrink-0 px-2 border-b border-[#253445] flex items-center justify-between gap-2 select-none">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setRight2dTab('ph')}
                      className={`flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                        right2dTab === 'ph'
                          ? 'border-[#38BDF8]/60 bg-[#182230] text-[#E6EDF3]'
                          : 'border-transparent text-[#8B9BB0] hover:text-[#E6EDF3]'
                      }`}
                    >
                      <Activity className="h-3.5 w-3.5" />
                      <span>R134a 压焓图</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRight2dTab('trend')}
                      className={`flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                        right2dTab === 'trend'
                          ? 'border-[#38BDF8]/60 bg-[#182230] text-[#E6EDF3]'
                          : 'border-transparent text-[#8B9BB0] hover:text-[#E6EDF3]'
                      }`}
                    >
                      <LineChart className="h-3.5 w-3.5" />
                      <span>运行趋势曲线</span>
                    </button>
                  </div>
                </div>
                <div className="flex-1 min-h-0 bg-[#0F141A]">
                  {right2dTab === 'ph' ? (
                    <PhDiagram
                      telemetry={telemetry}
                      running={chillerActualRunning}
                    />
                  ) : (
                    <TrendChart history={history} telemetry={telemetry} />
                  )}
                </div>
              </section>
            </main>

            {showRightDrawer && (
              <div className="flex h-full shrink-0">
                <button
                  type="button"
                  onClick={() => setRightOpen((v) => !v)}
                  title={rightOpen ? '收起设备检视器' : '展开设备检视器'}
                  aria-label={rightOpen ? '收起设备检视器' : '展开设备检视器'}
                  className="self-center flex h-14 w-5 items-center justify-center rounded-l-md border border-r-0 border-[#273647] bg-[#111822] text-[#8B9BB0] hover:border-[#38BDF8]/60 hover:text-[#E6EDF3] transition-colors cursor-pointer"
                >
                  {rightOpen ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  )}
                </button>
                {rightOpen && (
                  <div className="h-full w-[292px] border-l border-[#253445] bg-[#111822]">
                    <ComponentInspector />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
