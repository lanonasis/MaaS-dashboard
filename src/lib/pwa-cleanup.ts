/**
 * Service-worker rollback and cache cleanup.
 *
 * Deliberately split from `src/lib/pwa.ts` so the logout/rollback path does not
 * depend on `virtual:pwa-register` — a build-time virtual module that only
 * resolves under the VitePWA plugin. Keeping this module free of that import
 * means it can be called from logout (and covered by tests) without pulling a
 * virtual-module import into a non-VitePWA build context.
 *
 * Phase F acceptance: logout/session-expiry must clean up query storage,
 * service-worker caches, and installation state.
 */

export async function unregisterServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) {
    return;
  }

  // getRegistration() resolves immediately (to undefined if unregistered).
  // navigator.serviceWorker.ready never resolves unless a worker actually
  // becomes active, which would hang this cleanup path indefinitely in any
  // state where no SW is controlling the page (failed registration, already
  // unregistered, etc.) -- and this runs on the rollback and logout/session-
  // expiry cleanup paths, where that hang would silently skip cache deletion.
  const registration = await navigator.serviceWorker.getRegistration().catch(
    () => null,
  );
  if (registration) {
    await registration.unregister();
  }

  const cacheNames = await caches.keys();
  await Promise.all(cacheNames.map((name) => caches.delete(name)));
}