import type { Mode, Topic } from '../../shared/contracts/index.js';

type TopicsPanelProps = {
  topics: Topic[];
  selectedTopicId: string | null;
  onSelectTopic: (topicId: string) => void;
  isLoading: boolean;
  errorMessage: string | null;
  requestedMode: Mode;
  actualMode: Mode | null;
  fallbackFrom?: Mode | null;
};

function getModeLabel(mode: Mode | null): string {
  if (!mode) {
    return '加载中';
  }

  return mode === 'live' ? '真实接口' : '真实缓存';
}

export function TopicsPanel({
  topics,
  selectedTopicId,
  onSelectTopic,
  isLoading,
  errorMessage,
  requestedMode,
  actualMode,
  fallbackFrom = null,
}: TopicsPanelProps) {
  return (
    <aside className="panel space-y-4">
      <section className="space-y-3 rounded-3xl border border-sky-300/20 bg-sky-400/10 p-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-sky-100/70">内容可信模式</p>
          <h2 className="text-lg font-semibold">知乎真实内容输入</h2>
        </div>
        <p className="text-sm leading-6 text-[var(--muted-text)]">
          当前面板只接入知乎真实接口与真实缓存；接口异常时会明确提示，不切换到演示数据。
        </p>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border border-sky-300/40 bg-sky-300/15 px-3 py-1 text-sky-50">
            请求：{getModeLabel(requestedMode)}
          </span>
          <span className="rounded-full border border-emerald-300/30 bg-emerald-300/10 px-3 py-1 text-emerald-100">
            实际：{getModeLabel(actualMode)}
          </span>
          {fallbackFrom ? (
            <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-amber-100">
              已由{getModeLabel(fallbackFrom)}切换到真实缓存
            </span>
          ) : null}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">知乎开放内容</h2>
          <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-[var(--muted-text)]">
            {topics.length} 个真实话题
          </span>
        </div>

        {errorMessage ? (
          <div className="rounded-2xl border border-rose-400/20 bg-rose-400/10 p-4 text-sm text-rose-100">
            {errorMessage}
          </div>
        ) : null}

        {isLoading && topics.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-[var(--muted-text)]">
            正在加载知乎话题...
          </div>
        ) : null}

        <div className="space-y-3">
          {topics.map((topic) => {
            const selected = topic.id === selectedTopicId;

            return (
              <button
                type="button"
                key={topic.id}
                className={`w-full cursor-pointer rounded-2xl border p-4 text-left transition ${
                  selected ? 'border-sky-300/50 bg-sky-400/15 shadow-[0_16px_40px_rgba(56,189,248,0.12)]' : 'border-white/10 bg-white/5 hover:bg-white/8'
                }`}
                onClick={() => onSelectTopic(topic.id)}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="font-medium">{topic.title}</h3>
                  <span className="text-xs text-[var(--muted-text)]">#{topic.rank}</span>
                </div>
                {selected ? (
                  <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-sky-300/30 bg-sky-300/10 px-3 py-1 text-xs text-sky-100">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-200" />
                    当前选中
                  </div>
                ) : null}
                <p className="text-sm leading-6 text-[var(--muted-text)]">{topic.summary}</p>
              </button>
            );
          })}
        </div>
      </section>
    </aside>
  );
}
