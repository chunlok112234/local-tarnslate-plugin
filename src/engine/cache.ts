export interface CacheEntry {
  key: string;
  text: string;
  source: string;
  target: string;
  model: string;
  createdAt: number;
  lastUsed: number;
}

export interface CacheStats {
  count: number;
  chars: number;
}

const DB_NAME = 'hy-translate-cache';
const STORE = 'translations';
const DB_VERSION = 1;
const MAX_ENTRIES = 5000;

/**
 * Small persistent cache. Lives in the offscreen page's extension origin, so
 * translated paragraphs survive tab reloads and browser restarts.
 */
export class TranslationCache {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private memory = new Map<string, CacheEntry>();
  private memoryOnly = false;
  private writes = 0;

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'key' });
          store.createIndex('lastUsed', 'lastUsed');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    });
    return this.dbPromise;
  }

  async get(key: string): Promise<string | null> {
    if (this.memoryOnly) {
      const entry = this.memory.get(key);
      if (!entry) return null;
      entry.lastUsed = Date.now();
      return entry.text;
    }
    try {
      const db = await this.open();
      const entry = await this.request<CacheEntry | undefined>(db, 'readonly', (store) =>
        store.get(key),
      );
      if (!entry) return null;
      entry.lastUsed = Date.now();
      this.put(entry).catch(() => undefined);
      return entry.text;
    } catch {
      this.memoryOnly = true;
      return this.memory.get(key)?.text ?? null;
    }
  }

  async set(entry: Omit<CacheEntry, 'createdAt' | 'lastUsed'>): Promise<void> {
    const full: CacheEntry = { ...entry, createdAt: Date.now(), lastUsed: Date.now() };
    if (this.memoryOnly) {
      this.memory.set(full.key, full);
      return;
    }
    try {
      await this.put(full);
      this.writes += 1;
      if (this.writes % 50 === 0) {
        await this.prune();
      }
    } catch {
      this.memoryOnly = true;
      this.memory.set(full.key, full);
    }
  }

  private async put(entry: CacheEntry): Promise<void> {
    const db = await this.open();
    await this.request(db, 'readwrite', (store) => store.put(entry));
  }

  async clear(): Promise<void> {
    this.memory.clear();
    if (this.memoryOnly) return;
    try {
      const db = await this.open();
      await this.request(db, 'readwrite', (store) => store.clear());
    } catch {
      this.memoryOnly = true;
    }
  }

  async stats(): Promise<CacheStats> {
    if (this.memoryOnly) {
      let chars = 0;
      for (const entry of this.memory.values()) chars += entry.text.length;
      return { count: this.memory.size, chars };
    }
    try {
      const db = await this.open();
      const entries = await this.request<CacheEntry[]>(db, 'readonly', (store) =>
        store.getAll(),
      );
      return {
        count: entries.length,
        chars: entries.reduce((sum, entry) => sum + entry.text.length, 0),
      };
    } catch {
      this.memoryOnly = true;
      return { count: this.memory.size, chars: 0 };
    }
  }

  private async prune(): Promise<void> {
    try {
      const db = await this.open();
      const count = await this.request<number>(db, 'readonly', (store) => store.count());
      if (count <= MAX_ENTRIES) return;
      const toDelete = count - Math.floor(MAX_ENTRIES * 0.9);
      const db2 = await this.open();
      await new Promise<void>((resolve, reject) => {
        const tx = db2.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        const index = store.index('lastUsed');
        let deleted = 0;
        const cursor = index.openCursor();
        cursor.onsuccess = () => {
          const current = cursor.result;
          if (!current || deleted >= toDelete) return;
          current.delete();
          deleted += 1;
          current.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('prune failed'));
      });
    } catch {
      // A full cache is not a reason to break translation.
    }
  }

  private request<T>(
    db: IDBDatabase,
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    });
  }
}
