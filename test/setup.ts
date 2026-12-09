import '@testing-library/jest-dom';
import { vi } from 'vitest';
import { createHash } from 'node:crypto';

// Polyfill structuredClone if needed
if (typeof structuredClone === 'undefined') {
  global.structuredClone = (val: unknown) => JSON.parse(JSON.stringify(val));
}

// Polyfill localStorage/sessionStorage for Node 25/26+ where globalThis.localStorage is undefined without --localstorage-file
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

if (typeof globalThis.localStorage === 'undefined' || typeof globalThis.localStorage?.clear !== 'function') {
  const memStorage = (typeof window !== 'undefined' && typeof window.localStorage?.clear === 'function')
    ? window.localStorage
    : createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: memStorage,
    configurable: true,
    writable: true,
  });
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'localStorage', {
      value: memStorage,
      configurable: true,
      writable: true,
    });
  }
}

// Polyfill/wrap crypto.subtle.digest for cross-realm compatibility in jsdom tests
if (typeof crypto !== 'undefined' && crypto.subtle) {
  const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
  crypto.subtle.digest = async function (algorithm: any, data: any) {
    try {
      return await originalDigest(algorithm, data);
    } catch {
      const algo = typeof algorithm === 'string' ? algorithm : algorithm?.name;
      if (algo?.toUpperCase() === 'SHA-256') {
        let buf: Buffer;
        if (data instanceof ArrayBuffer) {
          buf = Buffer.from(data);
        } else if (ArrayBuffer.isView(data) || (data && 'buffer' in data)) {
          buf = Buffer.from(data.buffer, data.byteOffset || 0, data.byteLength || data.buffer.byteLength);
        } else {
          buf = Buffer.from(data);
        }
        const hash = createHash('sha256').update(buf).digest();
        return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
      }
      throw new Error(`Unsupported algorithm: ${algo}`);
    }
  };
}

// Polyfill Blob.prototype.arrayBuffer if needed in jsdom
if (typeof Blob !== 'undefined' && !Blob.prototype.arrayBuffer) {
  Blob.prototype.arrayBuffer = async function () {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = reject;
      reader.readAsArrayBuffer(this);
    });
  };
}

if (typeof File !== 'undefined' && !File.prototype.arrayBuffer) {
  File.prototype.arrayBuffer = Blob.prototype.arrayBuffer;
}

// Polyfill window.matchMedia for jsdom tests (using plain functions so vi.restoreAllMocks cannot clear it)
if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

// Global in-memory mock for idb-keyval across all test suites
const idbMemoryStore = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => idbMemoryStore.get(key)),
  set: vi.fn(async (key: string, val: unknown) => {
    idbMemoryStore.set(key, val);
  }),
  del: vi.fn(async (key: string) => {
    idbMemoryStore.delete(key);
  }),
  keys: vi.fn(async () => Array.from(idbMemoryStore.keys())),
}));
