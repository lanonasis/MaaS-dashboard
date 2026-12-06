/**
 * Tests for the service-worker rollback / logout cache cleanup path.
 *
 * The Phase E acceptance criterion requires "a tested rollback that
 * unregisters the worker and clears its named caches", and Phase F requires
 * logout to clean up service-worker caches. These tests prove the cleanup
 * actually happens, including the degenerate states the implementation was
 * written to survive (no ServiceWorker support, registration already gone,
 * and a getRegistration() rejection).
 *
 * This module is deliberately importable without the VitePWA plugin: the
 * implementation lives in `pwa-cleanup` precisely so it does not depend on
 * `virtual:pwa-register`.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { unregisterServiceWorker } from '@/lib/pwa-cleanup';

type CacheStorageLike = {
  keys: () => Promise<string[]>;
  delete: (name: string) => Promise<boolean>;
};

const originalCaches = (globalThis as { caches?: CacheStorageLike }).caches;
const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis.navigator,
  'serviceWorker',
);

/** Install a fake `caches` and a fake `navigator.serviceWorker`. */
function installBrowserStubs(opts: {
  caches?: string[];
  registration?: { unregister: () => Promise<boolean> } | null;
  getRegistration?: () => Promise<unknown>;
}) {
  const deleted: string[] = [];

  (globalThis as { caches?: CacheStorageLike }).caches = {
    keys: vi.fn().mockResolvedValue(opts.caches ?? []),
    delete: vi.fn(async (name: string) => {
      deleted.push(name);
      return true;
    }),
  };

  const getRegistration =
    opts.getRegistration ??
    vi.fn().mockResolvedValue(opts.registration ?? null);

  const unregister = opts.registration?.unregister ?? vi.fn();

  Object.defineProperty(globalThis.navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration },
  });

  return { deleted, getRegistration, unregister };
}

function removeServiceWorkerSupport() {
  // `'serviceWorker' in navigator` must be false for the early-return path.
  Object.defineProperty(globalThis.navigator, 'serviceWorker', {
    configurable: true,
    value: undefined,
  });
  // Deleting is what makes the `in` check false.
  delete (globalThis.navigator as { serviceWorker?: unknown }).serviceWorker;
}

describe('unregisterServiceWorker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    (globalThis as { caches?: CacheStorageLike }).caches = originalCaches;
    if (originalNavigatorDescriptor) {
      Object.defineProperty(
        globalThis.navigator,
        'serviceWorker',
        originalNavigatorDescriptor,
      );
    }
  });

  it('unregisters the worker and deletes every named cache', async () => {
    const unregister = vi.fn().mockResolvedValue(true);
    const { deleted } = installBrowserStubs({
      caches: ['workbox-precache-v2', 'static-media'],
      registration: { unregister },
    });

    await unregisterServiceWorker();

    expect(unregister).toHaveBeenCalledTimes(1);
    expect(deleted).toEqual(['workbox-precache-v2', 'static-media']);
  });

  it('still deletes caches when there is no active registration', async () => {
    // A rollback must clear caches even if the SW already unregistered itself,
    // otherwise the precache survives the rollback.
    const { deleted, unregister } = installBrowserStubs({
      caches: ['workbox-precache-v2'],
      registration: null,
    });

    await unregisterServiceWorker();

    expect(unregister).not.toHaveBeenCalled();
    expect(deleted).toEqual(['workbox-precache-v2']);
  });

  it('does not hang when getRegistration rejects', async () => {
    // navigator.serviceWorker.ready would never resolve in this state, which
    // is why getRegistration() is used. Assert we still delete caches.
    const { deleted } = installBrowserStubs({
      caches: ['static-media'],
      getRegistration: vi.fn().mockRejectedValue(new Error('no registration')),
    });

    await unregisterServiceWorker();

    expect(deleted).toEqual(['static-media']);
  });

  it('is a no-op when the browser has no ServiceWorker support', async () => {
    removeServiceWorkerSupport();

    await expect(unregisterServiceWorker()).resolves.toBeUndefined();
  });
});