import type { Mode, SourceCard, SourcesResponse, Topic } from '../../shared/contracts/index.js';
import { createApiMeta, SourcesResponseSchema } from '../../shared/contracts/index.js';
import { liveCache } from '../cache/memory-live-cache.js';
import { resolveServicePayload } from './service-mode-resolver.js';
import { fetchHackathonStoryDetail, fetchRingDetail } from './zhihu-openapi.js';

function getSourcesCacheKey(topicId: string): string {
  return `sources:${topicId}`;
}

const DEFAULT_RING_ID = '2029619126742656657';
const DEFAULT_OPENAPI_BASE_URL = 'https://openapi.zhihu.com';
const RING_SOURCE_CARD_COUNT = 3;

type ZhihuRingContent = Awaited<ReturnType<typeof fetchRingDetail>>['contents'][number];
type ZhihuRingContentWithText = ZhihuRingContent & { content: string };

function truncateText(text: string, limit: number): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (compact.length <= limit) {
    return compact;
  }

  return `${compact.slice(0, limit - 1)}…`;
}

function formatDate(value: number): string {
  const timestamp = value < 1_000_000_000_000 ? value * 1000 : value;
  return new Date(timestamp).toISOString().slice(0, 10);
}

function splitSegments(text: string): string[] {
  return text
    .split(/(?:\r?\n)+|[。！？!?；;]+/)
    .map((segment) => segment.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function stripHtml(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function hasRingContent(content: ZhihuRingContent): content is ZhihuRingContentWithText {
  return typeof content.content === 'string' && stripHtml(content.content).length > 0;
}

function getOpenApiBaseUrl(): string {
  return (process.env.ZHIHU_OPENAPI_BASE_URL || DEFAULT_OPENAPI_BASE_URL).replace(/\/$/, '');
}

function buildRingKeyPoint(
  content: ZhihuRingContent,
  ringName: string,
): string {
  const metrics = [
    typeof content.upvote_num === 'number' ? `${content.upvote_num} 个赞` : null,
    typeof content.comment_num === 'number' ? `${content.comment_num} 条评论` : null,
    typeof content.share_num === 'number' ? `${content.share_num} 次分享` : null,
    typeof content.fav_num === 'number' ? `${content.fav_num} 次收藏` : null,
  ].filter(Boolean);

  if (metrics.length > 0) {
    return `${ringName}真实想法互动：${metrics.join('，')}。`;
  }

  return `来自${ringName}的真实圈子想法。`;
}

function buildLiveSourceCards(
  topic: Topic,
  story: Awaited<ReturnType<typeof fetchHackathonStoryDetail>>,
  ring: Awaited<ReturnType<typeof fetchRingDetail>>,
): SourceCard[] {
  const openApiBaseUrl = getOpenApiBaseUrl();
  const storyUrl = `${openApiBaseUrl}/openapi/hackathon_story/detail?work_id=${encodeURIComponent(story.work_id)}`;
  const ringUrl = `${openApiBaseUrl}/openapi/ring/detail?ring_id=${encodeURIComponent(ring.ring_info.ring_id)}`;
  const storySegments = splitSegments(`${story.introduction}\n${story.content}`);
  const latestPins = ring.contents.filter(hasRingContent).slice(0, RING_SOURCE_CARD_COUNT);
  const cards: SourceCard[] = [
    {
      id: `${story.work_id}-intro`,
      title: `${story.chapter_name}：故事简介`,
      sourceType: 'zhihu-story',
      author: story.author_name,
      sourceLabel: '知乎故事开放内容库',
      summary: truncateText(story.introduction, 120),
      keyPoint: story.labels[0] ?? topic.summary ?? '故事简介可作为讨论背景。',
      evidenceRef: 'E1',
      url: storyUrl,
    },
    {
      id: `${story.work_id}-content`,
      title: `${story.chapter_name}：章节内容`,
      sourceType: 'zhihu-story',
      author: story.author_name,
      sourceLabel: '知乎故事开放内容库',
      summary: truncateText(storySegments[0] ?? story.content, 120),
      keyPoint: story.labels[1] ?? '章节正文提供更具体的争议语境。',
      evidenceRef: 'E2',
      url: storyUrl,
    },
  ];

  latestPins.forEach((pin, index) => {
    cards.push({
      id: `${ring.ring_info.ring_id}-pin-${pin.pin_id}`,
      title: `${ring.ring_info.ring_name}：最新讨论 ${index + 1}`,
      sourceType: 'zhihu-ring',
      author: pin.author_name,
      sourceLabel: formatDate(pin.publish_time),
      summary: truncateText(stripHtml(pin.content), 120),
      keyPoint: buildRingKeyPoint(pin, ring.ring_info.ring_name),
      evidenceRef: `E${cards.length + 1}`,
      url: ringUrl,
    });
  });

  return cards.slice(0, 5);
}

export async function getSources(topicId: string, mode: Mode, topic: Topic): Promise<SourcesResponse> {
  const cacheKey = getSourcesCacheKey(topicId);
  const { sourceMode, fallbackFrom, payload: sourceCards } = await resolveServicePayload({
    requestedMode: mode,
    cacheKey,
    cache: liveCache,
    loadLive: async () => {
      const [story, ring] = await Promise.all([
        fetchHackathonStoryDetail(topicId),
        fetchRingDetail(DEFAULT_RING_ID, 10),
      ]);

      return buildLiveSourceCards(topic, story, ring);
    },
    isLiveFallbackError: (error) => error instanceof Error && error.message.startsWith('ZHIHU_OPENAPI_UNAVAILABLE'),
  });

  return SourcesResponseSchema.parse({
    ...createApiMeta(sourceMode, fallbackFrom),
    topicId,
    sourceCards,
  });
}
