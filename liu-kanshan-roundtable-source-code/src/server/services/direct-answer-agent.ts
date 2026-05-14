import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';

import {
  RoundtableResultSchema,
  RoundtableRunRequestSchema,
  type ParticipantRole,
  type RoundtableResult,
  type RoundtableMessage,
  type RoundtableRunRequest,
} from '../../shared/contracts/index.js';

const DIRECT_ANSWER_UNAVAILABLE = 'ZHIHU_DIRECT_ANSWER_UNAVAILABLE';
const DEFAULT_DIRECT_ANSWER_BASE_URL = 'https://developer.zhihu.com';
const DEFAULT_DIRECT_ANSWER_PATH = '/v1/chat/completions';
const DEFAULT_DIRECT_ANSWER_MODEL = 'zhida-fast-1p5';
const DEFAULT_EVIDENCE_REF = 'E1';

type DirectAnswerDiagnostic = Record<string, unknown>;
type DirectAnswerLogger = Pick<FastifyBaseLogger, 'info' | 'warn'>;
type DirectAnswerRequestContext = {
  purpose: string;
  prompt: string;
  sourceCards: number;
  maxOutputChars?: number;
  logger?: DirectAnswerLogger;
};

const ChatCompletionResponseSchema = z
  .object({
    choices: z
      .array(
        z.object({
          message: z.object({
            content: z.string().min(1),
          }),
        }),
      )
      .min(1),
  })
  .passthrough();

const TextContentResponseSchema = z
  .object({
    content: z.string().min(1).optional(),
    answer: z.string().min(1).optional(),
    text: z.string().min(1).optional(),
  })
  .passthrough();

const RoundMessagesBundleSchema = z
  .object({
    expert: z.string().min(1),
    skeptic: z.string().min(1),
    observer: z.string().min(1),
  })
  .passthrough();

const NotesDraftBundleSchema = z
  .object({
    notes: z.array(z.string().min(1)).min(3).max(5),
    publishDraft: z.string().min(1),
  })
  .passthrough();

function unavailable(message: string, diagnostic?: DirectAnswerDiagnostic): Error {
  const detail = diagnostic ? ` ${JSON.stringify(diagnostic)}` : '';
  return new Error(`${DIRECT_ANSWER_UNAVAILABLE}: ${message}${detail}`);
}

function getResponseBodyPreview(text: string): string | undefined {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (!compact) {
    return undefined;
  }

  return compact.length <= 300 ? compact : `${compact.slice(0, 300)}...`;
}

function getObjectKeys(value: unknown): string[] {
  return value && typeof value === 'object' ? Object.keys(value) : [];
}

function describePayload(payload: unknown): DirectAnswerDiagnostic {
  if (!payload || typeof payload !== 'object') {
    return {
      payloadType: typeof payload,
    };
  }

  const envelope = payload as {
    choices?: Array<{
      finish_reason?: string;
      message?: {
        content?: string;
        reasoning_content?: string;
      } & Record<string, unknown>;
    }>;
    error?: {
      type?: string;
      code?: string;
      param?: string;
      message?: string;
    };
    model?: string;
  };
  const firstChoice = envelope.choices?.[0];
  const firstMessage = firstChoice?.message;

  return {
    payloadKeys: getObjectKeys(payload),
    payloadModel: envelope.model,
    choicesLength: envelope.choices?.length ?? null,
    finishReason: firstChoice?.finish_reason ?? null,
    messageKeys: getObjectKeys(firstMessage),
    contentChars: typeof firstMessage?.content === 'string' ? firstMessage.content.length : null,
    reasoningChars:
      typeof firstMessage?.reasoning_content === 'string' ? firstMessage.reasoning_content.length : null,
    errorType: envelope.error?.type,
    errorCode: envelope.error?.code,
    errorParam: envelope.error?.param,
    payloadErrorMessage:
      typeof envelope.error?.message === 'string' ? envelope.error.message.slice(0, 120) : undefined,
    errorMessageChars: typeof envelope.error?.message === 'string' ? envelope.error.message.length : null,
  };
}

function describeUnknown(value: unknown): DirectAnswerDiagnostic {
  if (!value || typeof value !== 'object') {
    return {
      valueType: typeof value,
    };
  }

  return {
    valueKeys: getObjectKeys(value),
  };
}

function getDirectAnswerPath(): string {
  const path = process.env.ZHIHU_DIRECT_ANSWER_PATH || DEFAULT_DIRECT_ANSWER_PATH;
  return path.startsWith('/') ? path : `/${path}`;
}

function getDirectAnswerBaseUrl(): string {
  return (process.env.ZHIHU_DIRECT_ANSWER_BASE_URL || DEFAULT_DIRECT_ANSWER_BASE_URL).replace(/\/$/, '');
}

function getDirectAnswerModel(): string {
  return process.env.ZHIHU_DIRECT_ANSWER_MODEL || DEFAULT_DIRECT_ANSWER_MODEL;
}

function getDirectAnswerModels(): string[] {
  const primaryModel = getDirectAnswerModel();
  const fallbackModelConfig = process.env.ZHIHU_DIRECT_ANSWER_FALLBACK_MODELS;
  const fallbackModels =
    fallbackModelConfig === undefined
      ? []
      : fallbackModelConfig
          .split(',')
          .map((model) => model.trim())
          .filter(Boolean);

  return Array.from(new Set([primaryModel, ...fallbackModels]));
}

function getDirectAnswerBearerSecret(): string {
  const appSecret = process.env.ZHIHU_APP_SECRET;
  if (!appSecret) {
    throw unavailable('missing ZHIHU_APP_SECRET.');
  }

  return appSecret;
}

function getDirectAnswerTimeoutMs(): number {
  const value = Number(process.env.ZHIHU_DIRECT_ANSWER_TIMEOUT_MS || 45_000);
  return Number.isFinite(value) && value > 0 ? value : 45_000;
}

function extractTextContent(payload: unknown): string {
  const chatCompletion = ChatCompletionResponseSchema.safeParse(payload);
  if (chatCompletion.success) {
    return chatCompletion.data.choices[0].message.content.trim();
  }

  const textContent = TextContentResponseSchema.safeParse(payload);
  if (textContent.success) {
    const content = textContent.data.content ?? textContent.data.answer ?? textContent.data.text;
    if (content) {
      return content.trim();
    }
  }

  if (payload && typeof payload === 'object' && 'data' in payload) {
    const data = (payload as { data?: unknown }).data;
    if (typeof data === 'string') {
      return data.trim();
    }

    return extractTextContent(data);
  }

  throw unavailable('direct answer response has no text content.', describePayload(payload));
}

function normalizeDirectAnswerText(text: string, limit = 180): string {
  const stripped = text
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) {
    throw unavailable('direct answer returned empty text.');
  }

  return stripped.length <= limit ? stripped : `${stripped.slice(0, limit - 1)}…`;
}

function getEvidenceRef(input: RoundtableRunRequest, index: number): string {
  return input.sourceCards[index]?.evidenceRef ?? input.sourceCards[0]?.evidenceRef ?? DEFAULT_EVIDENCE_REF;
}

function getSourceBrief(input: RoundtableRunRequest, index: number): string {
  const source = input.sourceCards[index] ?? input.sourceCards[0];
  if (!source) {
    throw unavailable('sourceCards is empty.');
  }

  const summary = source.summary.length <= 80 ? source.summary : `${source.summary.slice(0, 79)}…`;
  return `${source.evidenceRef} ${source.title}：${summary} 观点：${source.keyPoint}`;
}

function getTopicBrief(input: RoundtableRunRequest): string {
  const summary = input.topic.summary.length <= 80 ? input.topic.summary : `${input.topic.summary.slice(0, 79)}…`;
  return `话题《${input.topic.title}》：${summary}`;
}

function buildTextPrompt(
  input: RoundtableRunRequest,
  instruction: string,
  sourceIndexes: number[],
): string {
  return [
    instruction,
    '只根据给定资料回答，不要编造。',
    '只输出正文。',
    getTopicBrief(input),
    ...sourceIndexes.map((index) => getSourceBrief(input, index)),
  ].join('\n');
}

function buildRoundMessagesPrompt(
  input: RoundtableRunRequest,
  turn: 1 | 2,
  specs: Array<{ role: ParticipantRole; sourceIndex: number }>,
): string {
  const roleInstructions: Record<ParticipantRole, string> = {
    expert: '专业答主：给出清晰判断和理由',
    skeptic: '现实派质疑者：指出漏洞或需要核实的地方',
    observer: '普通用户观察者：说出用户会如何理解和参与',
  };

  return [
    `为圆桌第${turn}轮生成三条发言，返回 JSON，不要 Markdown。`,
    'JSON 格式：{"expert":"...","skeptic":"...","observer":"..."}',
    '要求：每条 80 字以内，只根据对应资料，不要编造。',
    getTopicBrief(input),
    ...specs.map(
      (spec) => `${spec.role}: ${roleInstructions[spec.role]}。资料：${getSourceBrief(input, spec.sourceIndex)}`,
    ),
  ].join('\n');
}

function buildNotesDraftPrompt(input: RoundtableRunRequest): string {
  return [
    '根据资料生成纪要和发布草稿，返回 JSON，不要 Markdown。',
    'JSON 格式：{"notes":["...","...","..."],"publishDraft":"..."}',
    '要求：notes 3 到 5 条，每条 60 字以内；publishDraft 120 字以内；只根据资料，不要编造。',
    getTopicBrief(input),
    getSourceBrief(input, 0),
    getSourceBrief(input, 1),
    getSourceBrief(input, 2),
  ].join('\n');
}

function assertEvidenceRefs(result: RoundtableResult, input: RoundtableRunRequest): void {
  const allowedRefs = new Set(input.sourceCards.map((card) => card.evidenceRef));
  const usedRefs = [
    ...result.opening.evidenceRefs,
    ...result.rounds.flatMap((round) => round.messages.flatMap((message) => message.evidenceRefs)),
  ];
  const invalidRefs = usedRefs.filter((ref) => !allowedRefs.has(ref));

  if (invalidRefs.length > 0) {
    throw unavailable(`direct answer returned unknown evidence refs: ${Array.from(new Set(invalidRefs)).join(', ')}.`);
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRetryableDirectAnswerError(error: unknown): boolean {
  const message = getErrorMessage(error);
  return (
    message.startsWith(DIRECT_ANSWER_UNAVAILABLE) &&
    !message.includes('missing ZHIHU_APP_SECRET') &&
    (message.includes('request to direct answer endpoint failed') ||
      message.includes('non-JSON response from direct answer endpoint') ||
      message.includes('HTTP failure from direct answer endpoint'))
  );
}

async function requestDirectAnswerTextWithModel(
  context: DirectAnswerRequestContext,
  model: string,
  attempt: number,
  attempts: number,
): Promise<string> {
  const path = getDirectAnswerPath();
  const startedAt = Date.now();
  const baseDiagnostic = {
    model,
    path,
    purpose: context.purpose,
    promptChars: context.prompt.length,
    sourceCards: context.sourceCards,
  };

  let response: Response;
  const bearerSecret = getDirectAnswerBearerSecret();
  try {
    response = await fetch(`${getDirectAnswerBaseUrl()}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerSecret}`,
        'Content-Type': 'application/json',
        'X-Request-Timestamp': Math.floor(Date.now() / 1000).toString(),
      },
      signal: AbortSignal.timeout(getDirectAnswerTimeoutMs()),
      body: JSON.stringify({
        model,
        stream: false,
        messages: [{ role: 'user', content: context.prompt }],
      }),
    });
  } catch (error) {
    throw unavailable('request to direct answer endpoint failed.', {
      ...baseDiagnostic,
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : undefined,
      durationMs: Date.now() - startedAt,
    });
  }

  const text = await response.text();
  const responseDiagnostic = {
    ...baseDiagnostic,
    attempt,
    attempts,
    httpStatus: response.status,
    statusText: response.statusText || null,
    contentType: response.headers.get('content-type'),
    responseChars: text.length,
    responseBodyPreview: getResponseBodyPreview(text),
    durationMs: Date.now() - startedAt,
  };

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw unavailable('non-JSON response from direct answer endpoint.', responseDiagnostic);
  }

  if (!response.ok) {
    throw unavailable('HTTP failure from direct answer endpoint.', {
      ...responseDiagnostic,
      ...describePayload(payload),
    });
  }

  if (payload && typeof payload === 'object') {
    const envelope = payload as { status?: number; code?: number; msg?: string; message?: string; data?: unknown };
    const status = envelope.status ?? envelope.code;
    if (typeof status === 'number' && status !== 0) {
      throw unavailable(envelope.msg || envelope.message || 'direct answer endpoint returned failure status.', {
        ...responseDiagnostic,
        ...describePayload(payload),
      });
    }
  }

  const output = normalizeDirectAnswerText(extractTextContent(payload), context.maxOutputChars);
  context.logger?.info(
    {
      directAnswer: {
        ...responseDiagnostic,
        outputChars: output.length,
      },
    },
    'zhihu direct answer request completed',
  );
  return output;
}

async function requestDirectAnswerText(context: DirectAnswerRequestContext): Promise<string> {
  const models = getDirectAnswerModels();
  let lastError: unknown = null;

  for (const [index, model] of models.entries()) {
    try {
      return await requestDirectAnswerTextWithModel(context, model, index + 1, models.length);
    } catch (error) {
      lastError = error;
      const retryable = isRetryableDirectAnswerError(error);
      context.logger?.warn(
        {
          directAnswer: {
            model,
            path: getDirectAnswerPath(),
            purpose: context.purpose,
            promptChars: context.prompt.length,
            sourceCards: context.sourceCards,
            attempt: index + 1,
            attempts: models.length,
            retryable,
            errorMessage: getErrorMessage(error).slice(0, 600),
          },
        },
        'zhihu direct answer request failed',
      );

      if (!retryable || index === models.length - 1) {
        throw error;
      }
    }
  }

  throw lastError instanceof Error ? lastError : unavailable('direct answer request failed.');
}

function parseDirectAnswerJson<T>(text: string, schema: z.ZodType<T>, purpose: string): T {
  const startIndex = text.indexOf('{');
  const endIndex = text.lastIndexOf('}');
  const jsonText = startIndex >= 0 && endIndex >= startIndex ? text.slice(startIndex, endIndex + 1) : text;

  let payload: unknown;
  try {
    payload = JSON.parse(jsonText);
  } catch (error) {
    throw unavailable('direct answer returned invalid JSON.', {
      purpose,
      responseChars: text.length,
      errorMessage: error instanceof Error ? error.message : undefined,
    });
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw unavailable('direct answer JSON shape is invalid.', {
      purpose,
      ...describeUnknown(payload),
      issueCount: parsed.error.issues.length,
      firstIssue: parsed.error.issues[0]?.message,
    });
  }

  return parsed.data;
}

async function generateOpening(
  input: RoundtableRunRequest,
  logger?: DirectAnswerLogger,
): Promise<{ text: string; evidenceRefs: string[] }> {
  const evidenceRef = getEvidenceRef(input, 0);
  const text = await requestDirectAnswerText({
    purpose: 'opening',
    sourceCards: input.sourceCards.length,
    logger,
    prompt: buildTextPrompt(
      input,
      '写一句开场，60字以内，提出一个值得讨论的问题。',
      [0],
    ),
  });

  return {
    text,
    evidenceRefs: [evidenceRef],
  };
}

async function generateRoundMessages(
  input: RoundtableRunRequest,
  turn: 1 | 2,
  specs: Array<{ role: ParticipantRole; sourceIndex: number }>,
  logger?: DirectAnswerLogger,
): Promise<RoundtableMessage[]> {
  const text = await requestDirectAnswerText({
    purpose: `turn-${turn}`,
    sourceCards: input.sourceCards.length,
    maxOutputChars: 1200,
    logger,
    prompt: buildRoundMessagesPrompt(input, turn, specs),
  });
  const messages = parseDirectAnswerJson(text, RoundMessagesBundleSchema, `turn-${turn}`);
  const stances: Record<ParticipantRole, string> = {
    expert: '证据聚焦',
    skeptic: '边界质疑',
    observer: '用户视角',
  };

  return specs.map((spec) => ({
    role: spec.role,
    stance: stances[spec.role],
    text: normalizeDirectAnswerText(messages[spec.role]),
    evidenceRefs: [getEvidenceRef(input, spec.sourceIndex)],
  }));
}

async function generateNotesAndDraft(
  input: RoundtableRunRequest,
  logger?: DirectAnswerLogger,
): Promise<{ notes: string[]; publishDraft: string }> {
  const text = await requestDirectAnswerText({
    purpose: 'notes-and-draft',
    sourceCards: input.sourceCards.length,
    maxOutputChars: 1600,
    logger,
    prompt: buildNotesDraftPrompt(input),
  });
  const bundle = parseDirectAnswerJson(text, NotesDraftBundleSchema, 'notes-and-draft');

  return {
    notes: bundle.notes.map((note) => normalizeDirectAnswerText(note, 90)),
    publishDraft: normalizeDirectAnswerText(bundle.publishDraft, 160),
  };
}

export async function runDirectAnswerAgent(
  input: RoundtableRunRequest,
  logger?: DirectAnswerLogger,
): Promise<RoundtableResult> {
  const parsedInput = RoundtableRunRequestSchema.parse(input);
  if (parsedInput.sourceCards.length === 0) {
    throw unavailable('sourceCards is empty.');
  }

  const firstRoundSpecs: Array<{ role: ParticipantRole; sourceIndex: number }> = [
    { role: 'expert', sourceIndex: 0 },
    { role: 'skeptic', sourceIndex: 1 },
    { role: 'observer', sourceIndex: 2 },
  ];
  const secondRoundSpecs: Array<{ role: ParticipantRole; sourceIndex: number }> = [
    { role: 'expert', sourceIndex: 3 },
    { role: 'skeptic', sourceIndex: 4 },
    { role: 'observer', sourceIndex: 0 },
  ];

  const opening = await generateOpening(parsedInput, logger);
  const firstRoundMessages = await generateRoundMessages(parsedInput, 1, firstRoundSpecs, logger);
  const secondRoundMessages = await generateRoundMessages(parsedInput, 2, secondRoundSpecs, logger);
  const { notes, publishDraft } = await generateNotesAndDraft(parsedInput, logger);

  const result = RoundtableResultSchema.parse({
    topic: parsedInput.topic,
    sourceCards: parsedInput.sourceCards,
    opening: {
      role: 'liu-kanshan',
      text: opening.text,
      evidenceRefs: opening.evidenceRefs,
    },
    rounds: [
      {
        turn: 1,
        messages: firstRoundMessages,
      },
      {
        turn: 2,
        messages: secondRoundMessages,
      },
    ],
    notes,
    publishDraft,
  });
  assertEvidenceRefs(result, parsedInput);

  return result;
}

export function isDirectAnswerUnavailable(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith(DIRECT_ANSWER_UNAVAILABLE);
}
