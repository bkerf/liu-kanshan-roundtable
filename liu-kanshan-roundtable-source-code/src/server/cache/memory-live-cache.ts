import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type LiveCacheNamespace = 'topics' | 'sources' | 'roundtable' | 'generic';

export type LiveCacheRow = {
  key: string;
  namespace: LiveCacheNamespace;
  valueJson: string;
  updatedAt: string;
};

export type LiveCacheListOptions = {
  namespace?: LiveCacheNamespace;
  prefix?: string;
};

export interface LiveCacheAdapter {
  readonly driver: 'file-live-cache';
  get<T>(key: string): Promise<T | null>;
  getRow(key: string): Promise<LiveCacheRow | null>;
  set<T>(key: string, value: T): Promise<void>;
  has(key: string): Promise<boolean>;
  delete(key: string): Promise<boolean>;
  clear(namespace?: LiveCacheNamespace): Promise<number>;
  listKeys(options?: LiveCacheListOptions): Promise<string[]>;
  close(): Promise<void>;
}

function inferNamespace(key: string): LiveCacheNamespace {
  if (key.startsWith('topics:')) {
    return 'topics';
  }

  if (key.startsWith('sources:')) {
    return 'sources';
  }

  if (key.startsWith('roundtable:')) {
    return 'roundtable';
  }

  return 'generic';
}

class MemoryLiveCacheAdapter implements LiveCacheAdapter {
  readonly driver = 'file-live-cache' as const;

  private readonly rows = new Map<string, LiveCacheRow>();
  private readonly filePath: string;
  private loaded = false;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(filePath = resolveCacheFilePath()) {
    this.filePath = filePath;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) {
      return;
    }

    try {
      const content = await readFile(this.filePath, 'utf8');
      const rows = JSON.parse(content) as LiveCacheRow[];
      rows.forEach((row) => {
        if (isLiveCacheRow(row)) {
          this.rows.set(row.key, row);
        }
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        this.loaded = true;
        return;
      }

      throw error;
    }

    this.loaded = true;
  }

  private async flush(): Promise<void> {
    const rows = Array.from(this.rows.values()).sort((left, right) => left.key.localeCompare(right.key));
    const content = `${JSON.stringify(rows, null, 2)}\n`;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, content, 'utf8');
  }

  async get<T>(key: string): Promise<T | null> {
    await this.ensureLoaded();
    const row = this.rows.get(key);
    if (!row) {
      return null;
    }

    return JSON.parse(row.valueJson) as T;
  }

  async getRow(key: string): Promise<LiveCacheRow | null> {
    await this.ensureLoaded();
    return this.rows.get(key) ?? null;
  }

  async set<T>(key: string, value: T): Promise<void> {
    await this.ensureLoaded();
    this.rows.set(key, {
      key,
      namespace: inferNamespace(key),
      valueJson: JSON.stringify(value),
      updatedAt: new Date().toISOString(),
    });
    this.writeQueue = this.writeQueue.then(() => this.flush());
    await this.writeQueue;
  }

  async has(key: string): Promise<boolean> {
    await this.ensureLoaded();
    return this.rows.has(key);
  }

  async delete(key: string): Promise<boolean> {
    await this.ensureLoaded();
    const deleted = this.rows.delete(key);
    if (deleted) {
      this.writeQueue = this.writeQueue.then(() => this.flush());
      await this.writeQueue;
    }

    return deleted;
  }

  async clear(namespace?: LiveCacheNamespace): Promise<number> {
    await this.ensureLoaded();
    if (!namespace) {
      const deletedCount = this.rows.size;
      this.rows.clear();
      this.writeQueue = this.writeQueue.then(() => this.flush());
      await this.writeQueue;
      return deletedCount;
    }

    let deletedCount = 0;
    for (const [key, row] of this.rows.entries()) {
      if (row.namespace !== namespace) {
        continue;
      }

      this.rows.delete(key);
      deletedCount += 1;
    }

    if (deletedCount > 0) {
      this.writeQueue = this.writeQueue.then(() => this.flush());
      await this.writeQueue;
    }

    return deletedCount;
  }

  async listKeys(options: LiveCacheListOptions = {}): Promise<string[]> {
    await this.ensureLoaded();
    const { namespace, prefix } = options;

    return Array.from(this.rows.values())
      .filter((row) => {
        if (namespace && row.namespace !== namespace) {
          return false;
        }

        if (prefix && !row.key.startsWith(prefix)) {
          return false;
        }

        return true;
      })
      .map((row) => row.key)
      .sort();
  }

  async close(): Promise<void> {
    await this.writeQueue;
    this.rows.clear();
  }
}

function resolveCacheFilePath(): string {
  return process.env.LIVE_CACHE_FILE || path.join(tmpdir(), 'liu-kanshan-roundtable', 'live-cache.json');
}

function isLiveCacheRow(value: unknown): value is LiveCacheRow {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const row = value as Partial<LiveCacheRow>;
  return (
    typeof row.key === 'string' &&
    typeof row.valueJson === 'string' &&
    typeof row.updatedAt === 'string' &&
    (row.namespace === 'topics' || row.namespace === 'sources' || row.namespace === 'roundtable' || row.namespace === 'generic')
  );
}

export function createMemoryLiveCacheAdapter(): LiveCacheAdapter {
  return new MemoryLiveCacheAdapter();
}

export const liveCache = createMemoryLiveCacheAdapter();
