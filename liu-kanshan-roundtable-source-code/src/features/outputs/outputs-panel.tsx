import { useEffect, useMemo, useRef, useState } from 'react';

import type { RoundtableResult } from '../../shared/contracts/index.js';

type OutputsPanelProps = {
  result: RoundtableResult | null;
};

type AngleMode = 'original' | 'question' | 'cocreate';

const angleOptions: Array<{ key: AngleMode; label: string }> = [
  { key: 'original', label: '原稿' },
  { key: 'question', label: '提问型' },
  { key: 'cocreate', label: '共创型' },
];

function rewriteAsQuestion(draft: string, notes: string[]): string {
  const question = notes[0] ? `「${notes[0]}」这件事，你怎么看？` : '这件事，你怎么看？';
  return `${question}\n\n${draft}`;
}

function rewriteAsCocreate(draft: string, notes: string[]): string {
  const points = notes.slice(0, 3).map((note, index) => `${index + 1}. ${note}`).join('\n');
  const focus = points ? `这场圆桌留下了几个争议焦点：\n${points}\n\n` : '';
  return `${focus}我先把观察放在这里，欢迎补充不同视角。\n\n${draft}`;
}

export function OutputsPanel({ result }: OutputsPanelProps) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [angle, setAngle] = useState<AngleMode>('original');
  const copyResetTimerRef = useRef<number | null>(null);

  const publishDraft = result?.publishDraft ?? '';
  const notes = result?.notes ?? [];

  const canCopy = useMemo(() => publishDraft.trim().length > 0, [publishDraft]);

  const displayDraft = useMemo(() => {
    if (!publishDraft) {
      return '';
    }

    if (angle === 'question') {
      return rewriteAsQuestion(publishDraft, notes);
    }

    if (angle === 'cocreate') {
      return rewriteAsCocreate(publishDraft, notes);
    }

    return publishDraft;
  }, [publishDraft, notes, angle]);

  useEffect(() => {
    setCopyStatus('idle');
  }, [displayDraft]);

  useEffect(() => () => {
    if (copyResetTimerRef.current) {
      window.clearTimeout(copyResetTimerRef.current);
    }
  }, []);

  async function handleCopy(): Promise<void> {
    if (!canCopy) {
      return;
    }

    try {
      await navigator.clipboard.writeText(displayDraft);
      setCopyStatus('success');
    } catch {
      setCopyStatus('error');
    }

    if (copyResetTimerRef.current) {
      window.clearTimeout(copyResetTimerRef.current);
    }
    copyResetTimerRef.current = window.setTimeout(() => setCopyStatus('idle'), 1500);
  }

  return (
    <aside className="panel space-y-4">
      <section>
        <h2 className="text-lg font-semibold">争议焦点</h2>
        <div className="mt-3 space-y-3">
          {notes.length === 0 ? (
            <article className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-6 text-[var(--muted-text)]">
              选择一个话题开启圆桌后，这里会提炼讨论里最值得继续追问的分歧点。
            </article>
          ) : null}

          {notes.map((note, index) => (
            <article key={note} className="flex gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-6 text-slate-100">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-400/15 text-xs font-semibold text-sky-100">
                {index + 1}
              </span>
              <p>{note}</p>
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">想法预览</h2>
          <button
            type="button"
            disabled={!canCopy}
            onClick={() => {
              void handleCopy();
            }}
            className="rounded-full border border-white/10 px-3 py-1 text-xs text-[var(--muted-text)] transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {copyStatus === 'success' ? '已复制' : copyStatus === 'error' ? '复制失败' : '复制想法草稿'}
          </button>
        </div>

        {result ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[var(--muted-text)]">基于当前草稿排版</span>
            {angleOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setAngle(option.key)}
                className={`rounded-full border px-3 py-1 transition ${
                  angle === option.key
                    ? 'border-sky-300/50 bg-sky-400/15 text-sky-50'
                    : 'border-white/10 text-[var(--muted-text)] hover:bg-white/5'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}

        <article className="mt-3 rounded-3xl border border-white/10 bg-white/[0.07] p-4 shadow-[0_18px_45px_rgba(15,23,42,0.2)]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-sky-300 to-blue-500 text-sm font-semibold text-white">
              圆
            </div>
            <div>
              <p className="text-sm font-medium text-slate-100">圆桌观察员</p>
              <p className="text-xs text-[var(--muted-text)]">刚刚参与圆桌讨论</p>
            </div>
          </div>
          {result ? (
            <span className="mt-4 inline-flex rounded-full bg-sky-400/10 px-3 py-1 text-xs text-sky-100">#{result.topic.title}</span>
          ) : null}
          <p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-slate-100">
            {displayDraft || '圆桌结束后，将在这里生成一条可直接发布的知乎想法预览。'}
          </p>
          <div className="mt-4 flex gap-5 border-t border-white/10 pt-3 text-xs text-[var(--muted-text)]">
            <span>赞同</span>
            <span>评论</span>
            <span>分享</span>
            {displayDraft ? <span className="ml-auto">{displayDraft.length} 字</span> : null}
          </div>
        </article>
      </section>
    </aside>
  );
}
