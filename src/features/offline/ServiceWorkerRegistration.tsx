"use client";

import { useEffect } from "react";

import {
  serviceWorkerRetryEventName,
  serviceWorkerStatusEventName,
  type ServiceWorkerUpdateState
} from "@/features/offline/OfflineStatusIndicator";

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    let current = true;
    let registration: ServiceWorkerRegistration | undefined;
    let installing: ServiceWorker | undefined;
    let retryTimer: number | undefined;
    let retriedFirstInstall = false;
    let request = 0;

    const notify = (state: ServiceWorkerUpdateState) => {
      if (current) window.dispatchEvent(new CustomEvent(serviceWorkerStatusEventName, { detail: state }));
    };
    function failed() {
      if (!current || retryTimer !== undefined) return;
      // A first install can fail before there is a usable cache. Give a transient
      // failure one retry, leaving controlled updates and manual retry unchanged.
      if (!retriedFirstInstall && !navigator.serviceWorker.controller && navigator.onLine && !registration?.active) {
        retriedFirstInstall = true;
        retryTimer = window.setTimeout(() => {
          retryTimer = undefined;
          if (!current || navigator.serviceWorker.controller) return;
          if (navigator.onLine) register();
          else notify("update-failed");
        }, 1_000);
      } else {
        notify("update-failed");
      }
    }
    const handleWorkerStateChange = () => {
      if (installing?.state === "installed" && navigator.serviceWorker.controller !== null) {
        notify("update-ready");
      } else if (installing?.state === "redundant") {
        failed();
      }
    };
    const handleUpdateFound = () => {
      installing?.removeEventListener("statechange", handleWorkerStateChange);
      installing = registration?.installing ?? undefined;
      installing?.addEventListener("statechange", handleWorkerStateChange);
    };

    function register() {
      const id = ++request;
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
      installing?.removeEventListener("statechange", handleWorkerStateChange);
      registration?.removeEventListener("updatefound", handleUpdateFound);
      installing = undefined;
      void navigator.serviceWorker.register("/sw.js", { scope: "/" }).then((registered) => {
        if (!current || request !== id) return;
        registration = registered;
        if (registered.waiting !== null) notify("update-ready");
        registered.addEventListener("updatefound", handleUpdateFound);
        if (registered.installing !== null) handleUpdateFound();
      }).catch(() => { if (request === id) failed(); });
    }

    register();
    window.addEventListener(serviceWorkerRetryEventName, register);

    return () => {
      current = false;
      window.clearTimeout(retryTimer);
      installing?.removeEventListener("statechange", handleWorkerStateChange);
      registration?.removeEventListener("updatefound", handleUpdateFound);
      window.removeEventListener(serviceWorkerRetryEventName, register);
    };
  }, []);

  return null;
}
