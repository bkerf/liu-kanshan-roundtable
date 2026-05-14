import { useEffect, useMemo, useRef, useState } from 'react';
import type { Mode, RoundtableResult } from '../../shared/contracts/index.js';

type RoleConfig = {
  label: string;
  avatar: string;
  colorClass: string;
  desc: string;
};

const ROLES: Record<string, RoleConfig> = {
  'liu-kanshan': { label: '刘看山', avatar: '山', colorClass: 'border-amber-400/30 bg-amber-400/10 text-amber-100', desc: '知乎吉祥物·圆桌主持人' },
  expert: { label: '专业答主', avatar: '答', colorClass: 'border-sky-400/30 bg-sky-400/10 text-sky-100', desc: '领域深度解析' },
  skeptic: { label: '现实派质疑者', avatar: '疑', colorClass: 'border-rose-400/30 bg-rose-400/10 text-rose-100', desc: '挑战主流观点' },
  observer: { label: '普通用户观察者', avatar: '看', colorClass: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-100', desc: '大众视角反馈' },
};

type DisplayItem =
  | { type: 'opening'; role: string; text: string }
  | { type: 'round-start'; turn: number }
  | { type: 'message'; turn: number; role: string; stance: string; text: string; evidenceRefs: string[] }
  | { type: 'collision'; turn: number }
  | { type: 'round-transition'; turn: number }
  | { type: 'complete' };

function buildDisplayQueue(result: RoundtableResult): DisplayItem[] {
  const queue: DisplayItem[] = [];
  queue.push({ type: 'opening', role: result.opening.role, text: result.opening.text });
  result.rounds.forEach((round, idx) => {
    if (idx > 0) queue.push({ type: 'round-transition', turn: round.turn });
    queue.push({ type: 'round-start', turn: round.turn });
    round.messages.forEach((msg) => {
      if (msg.role === 'skeptic') queue.push({ type: 'collision', turn: round.turn });
      queue.push({ type: 'message', turn: round.turn, role: msg.role, stance: msg.stance, text: msg.text, evidenceRefs: msg.evidenceRefs });
    });
  });
  queue.push({ type: 'complete' });
  return queue;
}

type RoundtablePanelProps = {
  result: RoundtableResult | null;
  isLoading: boolean;
  errorMessage: string | null;
  topicTitle: string | null;
  canRun: boolean;
  requestedMode: Mode;
  actualMode: Mode | null;
  fallbackFrom: Mode | null;
  generatedAt: string | null;
  onRun: () => void;
};

function TypingIndicator() {
  return (
    <span className="inline-flex items-center gap-1 text-sm text-white/50">
      <span>正在组织观点</span>
      <span className="roundtable-typing-dot inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-white/40" />
      <span className="roundtable-typing-dot inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-white/40 [animation-delay:0.2s]" />
      <span className="roundtable-typing-dot inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-white/40 [animation-delay:0.4s]" />
    </span>
  );
}

function RevealText({ text, active }: { text: string; active: boolean }) {
  const [displayed, setDisplayed] = useState('');
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!active) {
      setDisplayed(text);
      return;
    }

    if (text.length === 0) {
      setDisplayed('');
      return;
    }

    setDisplayed('');
    let idx = 0;
    const chunkSize = Math.max(2, Math.ceil(text.length / 40));
    intervalRef.current = setInterval(() => {
      idx += chunkSize;
      if (idx >= text.length) {
        setDisplayed(text);
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
      } else {
        setDisplayed(text.slice(0, idx));
      }
    }, 50);
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [text, active]);

  return <span>{displayed}</span>;
}

function RoleBadge({ role }: { role: string }) {
  const cfg = ROLES[role] || ROLES['observer'];
  return (
    <div className="flex items-center gap-2">
      <span className={`flex h-9 w-9 items-center justify-center rounded-full text-lg ${cfg.colorClass}`}>{cfg.avatar}</span>
      <div>
        <span className={`text-sm font-medium ${cfg.colorClass.split(' ').pop()}`}>{cfg.label}</span>
        <span className="ml-2 text-xs text-white/40">{cfg.desc}</span>
      </div>
    </div>
  );
}

function MessageBubble({ role, stance, text, evidenceRefs, isActive }: { role: string; stance: string; text: string; evidenceRefs: string[]; isActive: boolean }) {
  const cfg = ROLES[role] || ROLES['observer'];
  return (
    <article className={`roundtable-message-in rounded-2xl border p-4 ${cfg.colorClass} transition-all duration-500`}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className={`flex h-8 w-8 items-center justify-center rounded-full text-base ${cfg.colorClass}`}>{cfg.avatar}</span>
        <span className="text-sm font-medium">{cfg.label}</span>
        {stance && <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{stance}</span>}
        {evidenceRefs.length > 0 && <span className="text-xs text-white/30">{evidenceRefs.join(' · ')}</span>}
      </div>
      <p className="leading-7 text-slate-50">
        {isActive ? <RevealText text={text} active /> : text}
      </p>
      {isActive && <TypingIndicator />}
    </article>
  );
}

function modeLabel(mode: Mode | null) {
  if (!mode) return '准备中';
  return mode === 'cache' ? '缓存数据模式' : '实时数据模式';
}

function itemKey(item: DisplayItem, index: number) {
  if (item.type === 'message') return `${item.turn}-${item.role}-${index}`;
  if ('turn' in item) return `${item.type}-${item.turn}-${index}`;
  return `${item.type}-${index}`;
}

function getRevealDuration(item: DisplayItem): number {
  const text =
    item.type === 'opening' || item.type === 'message'
      ? item.text
      : '';
  if (!text) {
    return 850;
  }

  const chunkSize = Math.max(2, Math.ceil(text.length / 40));
  const typingMs = Math.ceil(text.length / chunkSize) * 50;
  return Math.max(1100, Math.min(2600, typingMs + 500));
}

export function RoundtablePanel({
  result,
  isLoading,
  errorMessage,
  topicTitle,
  canRun,
  requestedMode,
  actualMode,
  fallbackFrom,
  generatedAt,
  onRun,
}: RoundtablePanelProps) {
  const [visibleCount, setVisibleCount] = useState(0);
  const queue = useMemo(() => result ? buildDisplayQueue(result) : [], [result]);

  useEffect(() => {
    if (!result) { setVisibleCount(0); return; }
    setVisibleCount(0);
    const timers: ReturnType<typeof setTimeout>[] = [];
    let delayMs = 0;
    queue.forEach((_, index) => {
      timers.push(setTimeout(() => setVisibleCount(index + 1), delayMs));
      delayMs += getRevealDuration(queue[index]);
    });
    return () => timers.forEach(clearTimeout);
  }, [result, queue]);

  const visibleItems = queue.slice(0, visibleCount);
  const activeIndex = Math.max(0, visibleCount - 1);

  return (
    <section className="panel space-y-5 overflow-hidden">
      <div className="roundtable-stage-grid relative rounded-3xl border border-amber-300/20 bg-gradient-to-br from-slate-950 via-sky-950/50 to-amber-950/30 p-5 shadow-2xl">
        <div className="relative z-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <div className="roundtable-pulse-glow flex h-20 w-20 items-center justify-center rounded-3xl border border-amber-300/30 bg-amber-300/15 text-4xl shadow-lg shadow-amber-500/10">
              {ROLES['liu-kanshan'].avatar}
            </div>
            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-amber-300/20 px-3 py-1 text-xs font-medium text-amber-100">主持人</span>
                <span className="text-xs text-white/45">刘看山主持席</span>
              </div>
              <h2 className="text-xl font-semibold text-white">圆桌直播流</h2>
              <p className="mt-1 max-w-xl text-sm leading-6 text-white/60">
                {result?.topic.title || topicTitle || '等待选择话题后开启圆桌'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
            <span className="rounded-full border border-amber-200/20 bg-amber-200/10 px-3 py-1 text-xs text-amber-100">
              {modeLabel(actualMode)}
            </span>
            <button
              type="button"
              onClick={onRun}
              className="whitespace-nowrap rounded-full bg-sky-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isLoading || !canRun}
            >
              {isLoading ? '圆桌生成中...' : canRun ? (result ? '重新运行圆桌' : '开始圆桌') : '等待资料卡'}
            </button>
            <span className="text-xs text-white/45">
              请求模式：{modeLabel(requestedMode)} · 当前模式：{modeLabel(actualMode)}
            </span>
          </div>
        </div>
      </div>

      {fallbackFrom ? (
        <p className="rounded-2xl border border-amber-300/20 bg-amber-300/10 px-4 py-3 text-xs text-amber-100">
          已从{modeLabel(fallbackFrom)}切换到{modeLabel(actualMode)}，圆桌内容继续生成。
        </p>
      ) : null}

      {generatedAt ? (
        <p className="text-xs text-[var(--muted-text)]">最近生成时间：{generatedAt}</p>
      ) : null}

      {errorMessage ? (
        <div className="rounded-2xl border border-rose-400/20 bg-rose-400/10 p-4 text-sm text-rose-100">
          {errorMessage}
        </div>
      ) : null}

      {!result && isLoading ? (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-[var(--muted-text)]">
          正在搭建刘看山圆桌直播间...
        </div>
      ) : null}

      {result ? (
        <div className="space-y-4">
          <div className="grid gap-2 md:grid-cols-4">
            {Object.entries(ROLES).map(([role]) => <RoleBadge key={role} role={role} />)}
          </div>

          <div className="space-y-4">
            {visibleItems.map((item, index) => {
              const isActive = index === activeIndex;
              if (item.type === 'opening') {
                const cfg = ROLES[item.role] || ROLES['liu-kanshan'];
                return (
                  <article key={itemKey(item, index)} className="roundtable-message-in rounded-3xl border border-amber-300/25 bg-amber-300/10 p-5 shadow-lg shadow-amber-500/5">
                    <div className="mb-3 flex items-center gap-3">
                      <span className={`flex h-12 w-12 items-center justify-center rounded-2xl text-2xl ${cfg.colorClass}`}>{cfg.avatar}</span>
                      <div>
                        <div className="text-sm font-semibold text-amber-100">{cfg.label}开场</div>
                        <div className="text-xs text-amber-100/55">把话题摆上桌面</div>
                      </div>
                    </div>
                    <p className="leading-7 text-slate-50">{isActive ? <RevealText text={item.text} active /> : item.text}</p>
                    {isActive && <TypingIndicator />}
                  </article>
                );
              }
              if (item.type === 'round-start') {
                return (
                  <div key={itemKey(item, index)} className="roundtable-message-in flex items-center gap-3 text-xs text-white/45">
                    <span className="h-px flex-1 bg-white/10" />
                    <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">第 {item.turn} 轮发言开始</span>
                    <span className="h-px flex-1 bg-white/10" />
                  </div>
                );
              }
              if (item.type === 'collision') {
                return (
                  <div key={itemKey(item, index)} className="roundtable-message-in rounded-2xl border border-rose-300/25 bg-rose-400/10 px-4 py-3 text-center text-sm font-medium text-rose-100">
                    观点碰撞：现实派质疑者接入圆桌
                  </div>
                );
              }
              if (item.type === 'round-transition') {
                return (
                  <div key={itemKey(item, index)} className="roundtable-message-in rounded-2xl border border-amber-300/25 bg-amber-300/10 px-4 py-3 text-sm text-amber-100">
                    进入第二轮：围绕第一轮分歧继续追问。
                  </div>
                );
              }
              if (item.type === 'message') {
                return (
                  <MessageBubble
                    key={itemKey(item, index)}
                    role={item.role}
                    stance={item.stance}
                    text={item.text}
                    evidenceRefs={item.evidenceRefs}
                    isActive={isActive}
                  />
                );
              }
              return (
                <div key={itemKey(item, index)} className="roundtable-message-in rounded-2xl border border-emerald-300/20 bg-emerald-300/10 px-4 py-3 text-sm text-emerald-100">
                  圆桌已收束，可查看右侧想法草稿
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
