import type { Mode, SourceCard } from '../../shared/contracts/index.js';

type SourcesPanelProps = {
  sourceCards: SourceCard[];
  isLoading: boolean;
  errorMessage: string | null;
  requestedMode: Mode;
  actualMode: Mode | null;
  fallbackFrom: Mode | null;
};

function getModeLabel(mode: Mode | null): string {
  if (!mode) {
    return '加载中';
  }

  return mode === 'live' ? '真实接口' : '真实缓存';
}

export function SourcesPanel({
  sourceCards,
  isLoading,
  errorMessage,
  requestedMode,
  actualMode,
  fallbackFrom,
}: SourcesPanelProps) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">知乎资料卡</h2>
        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-[var(--muted-text)]">
          请求：{getModeLabel(requestedMode)} / 实际：{getModeLabel(actualMode)}
        </span>
      </div>

      {fallbackFrom ? (
        <p className="mb-3 rounded-full border border-amber-300/20 bg-amber-300/10 px-3 py-1 text-xs text-amber-100">
          已由{getModeLabel(fallbackFrom)}切换到真实缓存
        </p>
      ) : null}

      {errorMessage ? (
        <div className="rounded-2xl border border-rose-400/20 bg-rose-400/10 p-4 text-sm text-rose-100">
          {errorMessage}
        </div>
      ) : null}

      {isLoading && sourceCards.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-[var(--muted-text)]">
          正在加载知乎资料卡...
        </div>
      ) : null}

      <div className="space-y-3">
        {sourceCards.map((card) => (
          <article key={card.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <span className="mb-2 inline-flex rounded-full border border-sky-300/30 bg-sky-300/10 px-3 py-1 text-xs font-medium text-sky-100">
                  证据 {card.evidenceRef}
                </span>
                <h3 className="font-medium text-slate-100">{card.title}</h3>
              </div>
              <a
                href={card.url}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 rounded-full border border-white/10 px-3 py-1 text-xs text-[var(--muted-text)] transition hover:bg-white/5 hover:text-slate-100"
              >
                查看来源
              </a>
            </div>
            <p className="text-xs text-[var(--muted-text)]">
              {card.author} · {card.sourceLabel}
            </p>
            <p className="mt-3 text-sm leading-6 text-[var(--muted-text)]">{card.summary}</p>
            <blockquote className="mt-3 rounded-2xl border-l-4 border-sky-300/60 bg-sky-400/10 px-4 py-3 text-sm leading-6 text-slate-100">
              <span className="mb-1 block text-xs text-sky-100/80">关键观点</span>
              {card.keyPoint}
            </blockquote>
          </article>
        ))}
      </div>
    </section>
  );
}
