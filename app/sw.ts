/// <reference lib="webworker" />
import { openFromNotification } from "../lib/utils/notification-click";

declare const self: ServiceWorkerGlobalScope;

// Only here for notifications. It answers no request and keeps no copy of a
// page: they hold health notes and phone numbers, and signing out wouldn't
// clear a copy kept on the phone.
self.addEventListener("install", () => void self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // What an earlier version may have kept.
      for (const name of await caches.keys()) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

// A booking from the website: the server sends { title, body, url, tag }.
self.addEventListener("push", (event) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { body: event.data?.text() };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "New booking", {
      body: data.body,
      tag: data.tag,
      icon: "/logo.png",
      badge: "/logo.png",
      data: { url: data.url || "/bookings" },
    }),
  );
});

// Tapping it opens that booking, in the dashboard window she already has when there is one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data as { url?: string } | null)?.url || "/bookings", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      await openFromNotification(windows, url, self.location.origin, (target) => self.clients.openWindow(target));
    })(),
  );
});
