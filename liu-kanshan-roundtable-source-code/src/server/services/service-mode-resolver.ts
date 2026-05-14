import type { Mode } from '../../shared/contracts/index.js';
import type { LiveCacheAdapter } from '../cache/memory-live-cache.js';

export type CachedServicePayload<T> = {
  sourceMode: Mode;
  payload: T;
};

export type ResolvedServicePayload<T> = {
  sourceMode: Mode;
  fallbackFrom: Mode | null;
  payload: T;
};

type ResolveServicePayloadOptions<T> = {
  requestedMode: Mode;
  cacheKey: string;
  cache: LiveCacheAdapter;
  loadLive?: () => Promise<T>;
  isLiveFallbackError?: (error: unknown) => boolean;
  preferCache?: boolean;
};

export async function resolveServicePayload<T>({
  requestedMode,
  cacheKey,
  cache,
  loadLive,
  isLiveFallbackError,
  preferCache = false,
}: ResolveServicePayloadOptions<T>): Promise<ResolvedServicePayload<T>> {
  let liveFallbackMessage = '';

  if (requestedMode === 'live') {
    if (preferCache) {
      const cached = await cache.get<CachedServicePayload<T>>(cacheKey);
      if (cached) {
        return {
          sourceMode: 'cache',
          fallbackFrom: 'live',
          payload: cached.payload,
        };
      }
    }

    if (loadLive) {
      try {
        const payload = await loadLive();
        await cache.set<CachedServicePayload<T>>(cacheKey, {
          sourceMode: 'live',
          payload,
        });
        return {
          sourceMode: 'live',
          fallbackFrom: null,
          payload,
        };
      } catch (error) {
        if (!isLiveFallbackError?.(error)) {
          throw error;
        }
        liveFallbackMessage = error instanceof Error ? error.message : 'Unknown live data error.';
      }
    }

    const cached = await cache.get<CachedServicePayload<T>>(cacheKey);
    if (cached) {
      return {
        sourceMode: 'cache',
        fallbackFrom: 'live',
        payload: cached.payload,
      };
    }

    throw new Error(`LIVE_DATA_UNAVAILABLE: ${liveFallbackMessage || `No live payload or cache available for ${cacheKey}.`}`);
  }

  const cached = await cache.get<CachedServicePayload<T>>(cacheKey);
  if (cached) {
    return {
      sourceMode: 'cache',
      fallbackFrom: null,
      payload: cached.payload,
    };
  }

  if (loadLive) {
    try {
      const payload = await loadLive();
      await cache.set<CachedServicePayload<T>>(cacheKey, {
        sourceMode: 'live',
        payload,
      });
      return {
        sourceMode: 'live',
        fallbackFrom: 'cache',
        payload,
      };
    } catch (error) {
      if (!isLiveFallbackError?.(error)) {
        throw error;
      }
      liveFallbackMessage = error instanceof Error ? error.message : 'Unknown live data error.';
    }
  }

  throw new Error(`LIVE_DATA_UNAVAILABLE: ${liveFallbackMessage || `No cache payload or live fallback available for ${cacheKey}.`}`);
}
