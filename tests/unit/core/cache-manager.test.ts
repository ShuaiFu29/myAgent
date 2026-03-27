import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CacheManager } from '../../../src/core/cache-manager';

describe('CacheManager', () => {
  let cache: CacheManager;

  beforeEach(() => {
    cache = new CacheManager(10);
  });

  describe('set and get', () => {
    it('should set and get a value', () => {
      cache.set('test', 'value', undefined, 'key1');
      const result = cache.get('test', 'key1');
      expect(result).toBe('value');
    });

    it('should return null for non-existent key', () => {
      const result = cache.get('test', 'nonexistent');
      expect(result).toBeNull();
    });

    it('should handle multiple arguments in key generation', () => {
      cache.set('test', 'value1', undefined, 'arg1', 'arg2', 'arg3');
      const result = cache.get('test', 'arg1', 'arg2', 'arg3');
      expect(result).toBe('value1');
    });

    it('should handle object arguments', () => {
      const obj = { a: 1, b: 2 };
      cache.set('test', 'value', undefined, obj);
      const result = cache.get('test', obj);
      expect(result).toBe('value');
    });
  });

  describe('TTL (Time To Live)', () => {
    it('should expire cache after TTL', async () => {
      cache.set('test', 'value', 100, 'key1');
      expect(cache.get('test', 'key1')).toBe('value');
      
      await new Promise(resolve => setTimeout(resolve, 150));
      expect(cache.get('test', 'key1')).toBeNull();
    });

    it('should not expire cache without TTL', async () => {
      cache.set('test', 'value', undefined, 'key1');
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(cache.get('test', 'key1')).toBe('value');
    });
  });

  describe('delete', () => {
    it('should delete a cache entry', () => {
      cache.set('test', 'value', undefined, 'key1');
      expect(cache.delete('test', 'key1')).toBe(true);
      expect(cache.get('test', 'key1')).toBeNull();
    });

    it('should return false when deleting non-existent key', () => {
      expect(cache.delete('test', 'nonexistent')).toBe(false);
    });
  });

  describe('clearNamespace', () => {
    it('should clear all entries in a namespace', () => {
      cache.set('test', 'value1', undefined, 'key1');
      cache.set('test', 'value2', undefined, 'key2');
      cache.set('other', 'value3', undefined, 'key1');

      const cleared = cache.clearNamespace('test');
      expect(cleared).toBe(2);
      expect(cache.get('test', 'key1')).toBeNull();
      expect(cache.get('test', 'key2')).toBeNull();
      expect(cache.get('other', 'key1')).toBe('value3');
    });
  });

  describe('clear', () => {
    it('should clear all cache entries', () => {
      cache.set('test', 'value1', undefined, 'key1');
      cache.set('test', 'value2', undefined, 'key2');
      cache.clear();
      
      expect(cache.getSize()).toBe(0);
      expect(cache.get('test', 'key1')).toBeNull();
    });

    it('should reset statistics', () => {
      cache.set('test', 'value', undefined, 'key1');
      cache.get('test', 'key1');
      cache.get('test', 'nonexistent');
      
      cache.clear();
      const stats = cache.getStats();
      expect(stats.hits).toBe(0);
      expect(stats.misses).toBe(0);
    });
  });

  describe('has', () => {
    it('should return true for existing key', () => {
      cache.set('test', 'value', undefined, 'key1');
      expect(cache.has('test', 'key1')).toBe(true);
    });

    it('should return false for non-existent key', () => {
      expect(cache.has('test', 'nonexistent')).toBe(false);
    });

    it('should return false for expired key', async () => {
      cache.set('test', 'value', 100, 'key1');
      expect(cache.has('test', 'key1')).toBe(true);
      
      await new Promise(resolve => setTimeout(resolve, 150));
      expect(cache.has('test', 'key1')).toBe(false);
    });
  });

  describe('getStats', () => {
    it('should track cache hits and misses', () => {
      cache.set('test', 'value', undefined, 'key1');
      
      cache.get('test', 'key1'); // hit
      cache.get('test', 'key1'); // hit
      cache.get('test', 'nonexistent'); // miss
      
      const stats = cache.getStats();
      expect(stats.hits).toBe(2);
      expect(stats.misses).toBe(1);
      expect(stats.hitRate).toBeCloseTo(2/3, 2);
    });

    it('should calculate hit rate correctly', () => {
      cache.set('test', 'value', undefined, 'key1');
      
      for (let i = 0; i < 10; i++) {
        cache.get('test', 'key1');
      }
      for (let i = 0; i < 5; i++) {
        cache.get('test', 'nonexistent');
      }
      
      const stats = cache.getStats();
      expect(stats.hitRate).toBeCloseTo(10/15, 2);
    });

    it('should return 0 hit rate when no accesses', () => {
      const stats = cache.getStats();
      expect(stats.hitRate).toBe(0);
    });
  });

  describe('getSize', () => {
    it('should return correct cache size', () => {
      expect(cache.getSize()).toBe(0);
      
      cache.set('test', 'value1', undefined, 'key1');
      expect(cache.getSize()).toBe(1);
      
      cache.set('test', 'value2', undefined, 'key2');
      expect(cache.getSize()).toBe(2);
    });
  });

  describe('max size limit', () => {
    it('should evict oldest entry when max size is reached', () => {
      const smallCache = new CacheManager(3);
      
      smallCache.set('test', 'value1', undefined, 'key1');
      smallCache.set('test', 'value2', undefined, 'key2');
      smallCache.set('test', 'value3', undefined, 'key3');
      
      expect(smallCache.getSize()).toBe(3);
      
      // Add a new entry, should evict the oldest
      smallCache.set('test', 'value4', undefined, 'key4');
      expect(smallCache.getSize()).toBe(3);
      expect(smallCache.get('test', 'key1')).toBeNull();
      expect(smallCache.get('test', 'key4')).toBe('value4');
    });
  });

  describe('different data types', () => {
    it('should cache objects', () => {
      const obj = { a: 1, b: { c: 2 } };
      cache.set('test', obj, undefined, 'key1');
      const result = cache.get('test', 'key1');
      expect(result).toEqual(obj);
    });

    it('should cache arrays', () => {
      const arr = [1, 2, 3, 4, 5];
      cache.set('test', arr, undefined, 'key1');
      const result = cache.get('test', 'key1');
      expect(result).toEqual(arr);
    });

    it('should cache null and undefined', () => {
      cache.set('test', null, undefined, 'key1');
      cache.set('test', undefined, undefined, 'key2');
      
      expect(cache.get('test', 'key1')).toBeNull();
      expect(cache.get('test', 'key2')).toBeUndefined();
    });
  });
});
