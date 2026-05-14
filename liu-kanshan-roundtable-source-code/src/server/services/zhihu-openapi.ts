import crypto from 'node:crypto';

import { z } from 'zod';

const OpenApiEnvelopeSchema = z.object({
  status: z.number().int(),
  msg: z.string(),
  data: z.unknown().nullable(),
});

const StoryListItemSchema = z.object({
  work_id: z.string().min(1),
  title: z.string().min(1),
  artwork: z.string().url().optional(),
  tab_artwork: z.string().url().optional(),
  description: z.string().min(1),
  labels: z.array(z.string()),
});

const StoryListResponseSchema = OpenApiEnvelopeSchema.extend({
  data: z.array(StoryListItemSchema),
});

const StoryDetailResponseSchema = OpenApiEnvelopeSchema.extend({
  data: z.object({
    work_id: z.string().min(1),
    chapter_name: z.string().min(1),
    author_avatar: z.string().url().optional(),
    author_name: z.string().min(1),
    labels: z.array(z.string()),
    introduction: z.string().min(1),
    content: z.string().min(1),
  }),
});

const RingContentSchema = z.object({
  pin_id: z.union([z.string(), z.number()]),
  content: z.string().min(1).optional(),
  author_name: z.string().min(1),
  images: z.array(z.string().url()).optional(),
  publish_time: z.number().int(),
  upvote_num: z.number().int().optional(),
  comment_num: z.number().int().optional(),
  share_num: z.number().int().optional(),
  fav_num: z.number().int().optional(),
});

const RingDetailResponseSchema = OpenApiEnvelopeSchema.extend({
  data: z.object({
    ring_info: z.object({
      ring_id: z.string().min(1),
      ring_name: z.string().min(1),
      ring_desc: z.string().min(1),
      ring_avatar: z.string().url().optional(),
      membership_num: z.number().int().optional(),
      discussion_num: z.number().int().optional(),
    }),
    contents: z.array(RingContentSchema),
  }),
});

type ZhihuStoryListItem = z.infer<typeof StoryListItemSchema>;
type ZhihuStoryDetail = z.infer<typeof StoryDetailResponseSchema>['data'];
type ZhihuRingDetail = z.infer<typeof RingDetailResponseSchema>['data'];

const DEFAULT_BASE_URL = 'https://openapi.zhihu.com';
const DEFAULT_RING_ID = '2029619126742656657';

export function getOpenApiBaseUrl(): string {
  return (process.env.ZHIHU_OPENAPI_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '');
}

function getAppCredentials(): { appKey: string; appSecret: string } {
  const appKey = process.env.ZHIHU_APP_KEY;
  const appSecret = process.env.ZHIHU_APP_SECRET;

  if (!appKey || !appSecret) {
    throw new Error('ZHIHU_OPENAPI_UNAVAILABLE: missing ZHIHU_APP_KEY or ZHIHU_APP_SECRET.');
  }

  return { appKey, appSecret };
}

export function createOpenApiAuthHeaders(): Record<string, string> {
  const { appKey, appSecret } = getAppCredentials();
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const logId = `hackathon-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const extraInfo = '';
  const signStr = `app_key:${appKey}|ts:${timestamp}|logid:${logId}|extra_info:${extraInfo}`;
  const sign = crypto.createHmac('sha256', appSecret).update(signStr).digest('base64');
  const token = process.env.ZHIHU_TOKEN;

  const headers: Record<string, string> = {
    'X-App-Key': appKey,
    'X-Timestamp': timestamp,
    'X-Log-Id': logId,
    'X-Sign': sign,
    'X-Extra-Info': extraInfo,
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['X-Token'] = token;
    headers.token = token;
  }

  return headers;
}

async function requestOpenApi<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch(`${getOpenApiBaseUrl()}${path}`, {
    headers: createOpenApiAuthHeaders(),
  });

  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`ZHIHU_OPENAPI_UNAVAILABLE: non-JSON response for ${path}.`);
  }

  if (!response.ok) {
    throw new Error(`ZHIHU_OPENAPI_UNAVAILABLE: HTTP ${response.status} from ${path}.`);
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(`ZHIHU_OPENAPI_UNAVAILABLE: invalid payload for ${path}.`);
  }

  const envelope = parsed.data as { status?: number; code?: number; msg?: string; data?: unknown };
  const ok = envelope.status === 0 || envelope.code === 0;
  if (!ok) {
    const message = envelope.msg || 'OpenAPI request failed.';
    throw new Error(`ZHIHU_OPENAPI_UNAVAILABLE: ${message}`);
  }

  return parsed.data;
}

export async function fetchHackathonStoryList(): Promise<ZhihuStoryListItem[]> {
  const response = await requestOpenApi('/openapi/hackathon_story/list', StoryListResponseSchema);
  return response.data;
}

export async function fetchHackathonStoryDetail(workId: string): Promise<ZhihuStoryDetail> {
  const response = await requestOpenApi(
    `/openapi/hackathon_story/detail?work_id=${encodeURIComponent(workId)}`,
    StoryDetailResponseSchema,
  );
  return response.data;
}

export async function fetchRingDetail(ringId: string = DEFAULT_RING_ID, pageSize = 5): Promise<ZhihuRingDetail> {
  const response = await requestOpenApi(
    `/openapi/ring/detail?ring_id=${encodeURIComponent(ringId)}&page_num=1&page_size=${pageSize}`,
    RingDetailResponseSchema,
  );
  return response.data;
}
