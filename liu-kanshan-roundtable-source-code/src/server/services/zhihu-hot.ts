import type { Mode, Topic, TopicsResponse } from '../../shared/contracts/index.js';
import { createApiMeta, TopicsResponseSchema } from '../../shared/contracts/index.js';
import { liveCache } from '../cache/memory-live-cache.js';
import { resolveServicePayload } from './service-mode-resolver.js';
import { fetchHackathonStoryList } from './zhihu-openapi.js';

const TOPICS_CACHE_KEY = 'topics:list';

export async function getTopics(mode: Mode): Promise<TopicsResponse> {
  const { sourceMode, fallbackFrom, payload: topics } = await resolveServicePayload({
    requestedMode: mode,
    cacheKey: TOPICS_CACHE_KEY,
    cache: liveCache,
    loadLive: async () => {
      const stories = await fetchHackathonStoryList();
      return stories.map((story, index): Topic => ({
        id: story.work_id,
        title: story.title,
        rank: index + 1,
        summary: story.description || story.labels.join(' · '),
      }));
    },
    isLiveFallbackError: (error) => error instanceof Error && error.message.startsWith('ZHIHU_OPENAPI_UNAVAILABLE'),
  });

  return TopicsResponseSchema.parse({
    ...createApiMeta(sourceMode, fallbackFrom),
    topics,
  });
}

export async function getTopicById(topicId: string, mode: Mode = 'live'): Promise<Topic | null> {
  const topics = (await getTopics(mode)).topics;
  return topics.find((topic) => topic.id === topicId) ?? null;
}
