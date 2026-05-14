import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ZodType } from 'zod';

import type {
  AuthStatusResponse,
  Mode,
  RoundtableResponse,
  RoundtableResult,
  SourceCard,
  SourcesResponse,
  Topic,
  TopicsResponse,
} from '../../shared/contracts/index.js';
import {
  AuthStatusResponseSchema,
  ErrorResponseSchema,
  RoundtableResponseSchema,
  SourcesResponseSchema,
  TopicsResponseSchema,
} from '../../shared/contracts/index.js';
import { OutputsPanel } from '../outputs/outputs-panel.js';
import { SourcesPanel } from '../sources/sources-panel.js';
import { TopicsPanel } from '../topics/topics-panel.js';
import { RoundtablePanel } from './roundtable-panel.js';

type ResponseSchema<T> = ZodType<T>;
type AuthUiState = 'checking' | 'authorized' | 'anonymous' | 'error';
type AuthNotice = {
  type: 'success' | 'error';
  message: string;
};

const apiBasePath = import.meta.env.BASE_URL.replace(/\/$/, '');

function createApiUrl(path: string): string {
  return `${apiBasePath}${path}`;
}

async function requestJson<T>(input: RequestInfo, schema: ResponseSchema<T>, init?: RequestInit): Promise<T> {
  const requestLabel = typeof input === 'string' ? input : input.url;
  let response: Response;

  try {
    response = await fetch(input, init);
  } catch (error) {
    throw new Error(
      `请求 ${requestLabel} 失败，请确认 Fastify 已启动且 Vite proxy 正在转发到 3000。`,
    );
  }

  const bodyText = await response.text();

  let payload: unknown = null;
  if (bodyText.trim().length > 0) {
    try {
      payload = JSON.parse(bodyText);
    } catch {
      payload = bodyText;
    }
  }

  if (!response.ok) {
    const parsedError = ErrorResponseSchema.safeParse(payload);
    if (parsedError.success) {
      throw new Error(parsedError.data.message);
    }

    if (response.status === 404) {
      if (bodyText.includes('<!DOCTYPE') || bodyText.includes('This page could not be found')) {
        throw new Error(`接口 ${requestLabel} 没有命中后端路由，请确认 Fastify 已启动且 Vite proxy 指向 3000。`);
      }

      throw new Error(`接口 ${requestLabel} 返回 404，请检查后端路由是否已注册。`);
    }

    throw new Error(`接口 ${requestLabel} 返回 HTTP ${response.status}: ${response.statusText || 'Request failed.'}`);
  }

  const parsedResponse = schema.safeParse(payload);
  if (!parsedResponse.success) {
    throw new Error(`接口 ${requestLabel} 返回了非 JSON 数据或字段结构不完整。`);
  }

  return parsedResponse.data;
}

function AuthGate({
  authStatus,
  authNotice,
}: {
  authStatus: AuthUiState;
  authNotice: AuthNotice | null;
}) {
  const isChecking = authStatus === 'checking';
  const title = authStatus === 'error' ? '授权状态暂时不可用' : '请先完成知乎授权';
  const description =
    authStatus === 'error'
      ? '当前无法确认知乎授权状态，请稍后重试。'
      : '授权后再进入刘看山圆桌实验室，查看话题、资料卡和圆桌结果。';

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--app-text)]">
      <main className="mx-auto flex min-h-screen max-w-[720px] flex-col justify-center px-6 py-10">
        <div className="panel">
          <p className="text-sm text-[var(--muted-text)]">知乎真实内容圆桌引擎</p>
          <h1 className="mt-2 text-3xl font-semibold">刘看山圆桌实验室</h1>
          <div className="mt-8 border-t border-white/10 pt-6">
            <p className="text-lg font-medium">{isChecking ? '正在检查知乎授权状态' : title}</p>
            <p className="mt-2 text-sm leading-6 text-[var(--muted-text)]">
              {isChecking ? '请稍候，页面会在确认授权后自动进入圆桌。' : description}
            </p>
          </div>
          {authNotice ? (
            <div
              className={`mt-5 rounded-lg border px-4 py-3 text-sm ${
                authNotice.type === 'success'
                  ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-100'
                  : 'border-rose-400/20 bg-rose-400/10 text-rose-100'
              }`}
            >
              {authNotice.message}
            </div>
          ) : null}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {isChecking ? (
              <span className="rounded-full border border-white/10 px-4 py-2 text-sm text-[var(--muted-text)]">
                授权状态检查中
              </span>
            ) : (
              <a
                className="rounded-full border border-sky-300/30 bg-sky-300/15 px-5 py-2 text-sm font-medium text-sky-50 transition hover:border-sky-100 hover:bg-sky-200/20"
                href={createApiUrl('/api/auth/zhihu/start')}
              >
                知乎授权登录
              </a>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export function RoundtableDemoPage() {
  const [authStatus, setAuthStatus] = useState<AuthUiState>('checking');
  const [authNotice, setAuthNotice] = useState<AuthNotice | null>(null);
  const [topicsResponse, setTopicsResponse] = useState<TopicsResponse | null>(null);
  const [sourcesResponse, setSourcesResponse] = useState<SourcesResponse | null>(null);
  const [roundtableResponse, setRoundtableResponse] = useState<RoundtableResponse | null>(null);
  const [selectedTopicId, setSelectedTopicId] = useState<string>('');
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [roundtableLoading, setRoundtableLoading] = useState(false);
  const [topicsError, setTopicsError] = useState<string | null>(null);
  const [sourcesError, setSourcesError] = useState<string | null>(null);
  const [roundtableError, setRoundtableError] = useState<string | null>(null);

  const requestedMode: Mode = 'cache';
  const topics = topicsResponse?.topics ?? [];
  const sourcesTopicId = sourcesResponse?.topicId ?? null;
  const selectedTopic = useMemo(
    () => topics.find((topic) => topic.id === selectedTopicId) ?? topics[0] ?? null,
    [selectedTopicId, topics],
  );
  const sourceCards = useMemo(() => sourcesResponse?.sourceCards ?? [], [sourcesResponse]);
  const roundtableResult: RoundtableResult | null = roundtableResponse?.result ?? null;
  const authStatusText = useMemo(() => {
    if (authStatus === 'checking') {
      return '授权状态检查中';
    }

    if (authStatus === 'authorized') {
      return '知乎已授权';
    }

    if (authStatus === 'error') {
      return '授权状态不可用';
    }

    return '未授权知乎账号';
  }, [authStatus]);
  const canRunRoundtable =
    Boolean(selectedTopic) &&
    sourceCards.length > 0 &&
    sourcesTopicId === selectedTopic?.id &&
    !topicsLoading &&
    !sourcesLoading;
  const handleSelectTopic = useCallback((topicId: string) => {
    setSelectedTopicId(topicId);
    setSourcesResponse(null);
    setSourcesError(null);
    setRoundtableResponse(null);
    setRoundtableError(null);
  }, []);

  useEffect(() => {
    const currentUrl = new URL(window.location.href);
    const authResult = currentUrl.searchParams.get('zhihu_auth');
    const authMessage = currentUrl.searchParams.get('message');

    if (authResult === 'success') {
      setAuthNotice({
        type: 'success',
        message: '知乎授权已完成。',
      });
    } else if (authResult === 'error') {
      setAuthNotice({
        type: 'error',
        message: authMessage ? `知乎授权失败：${authMessage}` : '知乎授权失败。',
      });
    }

    if (authResult) {
      currentUrl.searchParams.delete('zhihu_auth');
      currentUrl.searchParams.delete('message');
      window.history.replaceState(
        null,
        '',
        `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`,
      );
    }

    let cancelled = false;

    async function loadAuthStatus(): Promise<void> {
      try {
        const response: AuthStatusResponse = await requestJson(
          createApiUrl('/api/auth/zhihu/status'),
          AuthStatusResponseSchema,
        );
        if (!cancelled) {
          setAuthStatus(response.authenticated ? 'authorized' : 'anonymous');
        }
      } catch {
        if (!cancelled) {
          setAuthStatus('error');
        }
      }
    }

    void loadAuthStatus();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (authStatus !== 'authorized') {
      setTopicsLoading(false);
      setTopicsError(null);
      setTopicsResponse(null);
      setSourcesLoading(false);
      setSourcesError(null);
      setSourcesResponse(null);
      setRoundtableLoading(false);
      setRoundtableError(null);
      setRoundtableResponse(null);
      setSelectedTopicId('');
      return;
    }

    let cancelled = false;

    async function loadTopics(): Promise<void> {
      setTopicsLoading(true);
      setTopicsError(null);
      setSourcesLoading(false);
      setSourcesError(null);
      setSourcesResponse(null);
      setRoundtableLoading(false);
      setRoundtableError(null);
      setRoundtableResponse(null);

      try {
        const response = await requestJson(
          createApiUrl(`/api/topics?mode=${encodeURIComponent(requestedMode)}`),
          TopicsResponseSchema,
        );
        if (cancelled) {
          return;
        }

        setTopicsResponse(response);
        setSelectedTopicId((currentTopicId) => {
          if (currentTopicId && response.topics.some((topic) => topic.id === currentTopicId)) {
            return currentTopicId;
          }

          return response.topics[0]?.id ?? '';
        });
      } catch (error) {
        if (!cancelled) {
          setTopicsError(error instanceof Error ? error.message : '加载话题失败。');
          setTopicsResponse(null);
        }
      } finally {
        if (!cancelled) {
          setTopicsLoading(false);
        }
      }
    }

    void loadTopics();

    return () => {
      cancelled = true;
    };
  }, [authStatus, requestedMode]);

  useEffect(() => {
    if (authStatus !== 'authorized') {
      setSourcesResponse(null);
      setRoundtableResponse(null);
      return;
    }

    if (!selectedTopic) {
      setSourcesResponse(null);
      setRoundtableResponse(null);
      return;
    }

    let cancelled = false;

    async function loadSources(): Promise<void> {
      setSourcesLoading(true);
      setSourcesError(null);
      setSourcesResponse(null);
      setRoundtableLoading(false);
      setRoundtableError(null);
      setRoundtableResponse(null);

      try {
        const response = await requestJson(
          createApiUrl(`/api/sources?topicId=${encodeURIComponent(selectedTopic.id)}&mode=${encodeURIComponent(requestedMode)}`),
          SourcesResponseSchema,
        );
        if (cancelled) {
          return;
        }

        setSourcesResponse(response);
      } catch (error) {
        if (!cancelled) {
          setSourcesError(error instanceof Error ? error.message : '加载资料卡失败。');
          setSourcesResponse(null);
        }
      } finally {
        if (!cancelled) {
          setSourcesLoading(false);
        }
      }
    }

    void loadSources();

    return () => {
      cancelled = true;
    };
  }, [authStatus, requestedMode, selectedTopic?.id]);

  const runRoundtable = useCallback(async () => {
    if (!selectedTopic) {
      setRoundtableResponse(null);
      return;
    }

    if (sourceCards.length === 0 || sourcesTopicId !== selectedTopic.id) {
      setRoundtableResponse(null);
      setRoundtableError('资料卡还未加载完成，暂时不能运行圆桌。');
      return;
    }

    setRoundtableResponse(null);
    setRoundtableLoading(true);
    setRoundtableError(null);

    try {
      const response = await requestJson(
        createApiUrl('/api/roundtable/run'),
        RoundtableResponseSchema,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            mode: requestedMode,
            topic: selectedTopic,
            sourceCards,
          }),
        },
      );

      setRoundtableResponse(response);
    } catch (error) {
      setRoundtableError(error instanceof Error ? error.message : '运行圆桌失败。');
      setRoundtableResponse(null);
    } finally {
      setRoundtableLoading(false);
    }
  }, [requestedMode, selectedTopic, sourceCards, sourcesTopicId]);

  if (authStatus !== 'authorized') {
    return <AuthGate authStatus={authStatus} authNotice={authNotice} />;
  }

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--app-text)]">
      <header className="border-b border-white/10 bg-[var(--panel-bg)]/80 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div>
            <p className="text-sm text-[var(--muted-text)]">知乎真实内容圆桌引擎</p>
            <h1 className="text-2xl font-semibold">刘看山圆桌实验室</h1>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
            <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-emerald-200">
              数据：知乎真实缓存优先
            </span>
            <span className="rounded-full border border-white/10 px-3 py-1 text-[var(--muted-text)]">
              话题 / 资料 / 直答 / 输出
            </span>
            <div className="flex items-center gap-2 rounded-full border border-sky-300/20 bg-sky-300/10 px-3 py-1 text-sky-100">
              <span>{authStatusText}</span>
              <a
                className="rounded-full border border-sky-200/30 px-2 py-0.5 text-sky-50 transition hover:border-sky-100 hover:bg-sky-200/10"
                href={createApiUrl('/api/auth/zhihu/start')}
              >
                {authStatus === 'authorized' ? '重新授权' : '知乎授权登录'}
              </a>
            </div>
          </div>
        </div>
        {authNotice ? (
          <div
            className={`border-t px-6 py-2 text-sm ${
              authNotice.type === 'success'
                ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-100'
                : 'border-rose-400/20 bg-rose-400/10 text-rose-100'
            }`}
          >
            <div className="mx-auto max-w-[1600px]">{authNotice.message}</div>
          </div>
        ) : null}
      </header>

      <main className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 px-4 py-4 lg:grid-cols-[320px_minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <TopicsPanel
            topics={topics}
            selectedTopicId={selectedTopic?.id ?? null}
            onSelectTopic={handleSelectTopic}
            isLoading={topicsLoading}
            errorMessage={topicsError}
            requestedMode={requestedMode}
            actualMode={topicsResponse?.mode ?? null}
            fallbackFrom={topicsResponse?.fallbackFrom ?? null}
          />
          <div className="panel">
            <SourcesPanel
              sourceCards={sourceCards}
              isLoading={sourcesLoading}
              errorMessage={sourcesError}
              requestedMode={requestedMode}
              actualMode={sourcesResponse?.mode ?? null}
              fallbackFrom={sourcesResponse?.fallbackFrom ?? null}
            />
          </div>
        </div>

        <RoundtablePanel
          result={roundtableResult}
          isLoading={roundtableLoading}
          errorMessage={roundtableError}
          topicTitle={selectedTopic?.title ?? null}
          canRun={canRunRoundtable}
          requestedMode={requestedMode}
          actualMode={roundtableResponse?.mode ?? null}
          fallbackFrom={roundtableResponse?.fallbackFrom ?? null}
          generatedAt={roundtableResponse?.generatedAt ?? null}
          onRun={() => {
            void runRoundtable();
          }}
        />

        <OutputsPanel result={roundtableResult} />
      </main>
    </div>
  );
}
