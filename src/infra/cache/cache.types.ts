export interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface GetOrSetOptions<T> {
  key: string;
  ttlMs: number;
  loader: () => Promise<T>;
}
