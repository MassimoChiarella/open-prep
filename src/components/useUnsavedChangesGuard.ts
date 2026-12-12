"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

const activeGuards = new Map<symbol, { message: string; interceptLinks: boolean }>();
let guardedHistoryEntry: { href: string; state: unknown } | undefined;
let skipBeforeUnload = false;
let skipBeforeUnloadReset: number | undefined;

/** Install once before the router can unmount a dirty view during a history traversal. */
export function useHistoryNavigationGuard() {
  useLayoutEffect(() => {
    window.addEventListener("popstate", confirmHistoryNavigation, true);
    return () => window.removeEventListener("popstate", confirmHistoryNavigation, true);
  }, []);
}

export function useUnsavedChangesGuard(message: string) {
  const [isDirty, setIsDirty] = useState(false);
  useUnsavedNavigationGuard({ message, isDirty });

  return {
    clearDirty: useCallback(() => setIsDirty(false), []),
    isDirty,
    markDirty: useCallback(() => setIsDirty(true), [])
  };
}

export function useUnsavedNavigationGuard({ message, isDirty, interceptLinks = true }: {
  message: string;
  isDirty: boolean;
  interceptLinks?: boolean;
}) {
  const guardId = useRef(Symbol("unsaved-work"));
  // An invalidated view must unregister before the shell starts its hard redirect.
  useLayoutEffect(() => {
    if (!isDirty) return;
    const id = guardId.current;
    if (activeGuards.size === 0) {
      guardedHistoryEntry = { href: window.location.href, state: window.history.state };
      window.addEventListener("beforeunload", preventUnload);
      document.addEventListener("click", confirmSameOriginNavigation, true);
    }
    activeGuards.set(id, { message, interceptLinks });

    return () => {
      activeGuards.delete(id);
      if (activeGuards.size === 0) {
        guardedHistoryEntry = undefined;
        window.removeEventListener("beforeunload", preventUnload);
        document.removeEventListener("click", confirmSameOriginNavigation, true);
      }
    };
  }, [isDirty, message, interceptLinks]);
}

function preventUnload(event: BeforeUnloadEvent): void {
  if (activeGuards.size === 0 || skipBeforeUnload) return;
  event.preventDefault();
  event.returnValue = "";
}

function allowConfirmedNavigation(): void {
  skipBeforeUnload = true;
  if (skipBeforeUnloadReset !== undefined) window.clearTimeout(skipBeforeUnloadReset);
  skipBeforeUnloadReset = window.setTimeout(() => {
    skipBeforeUnload = false;
    skipBeforeUnloadReset = undefined;
  }, 0);
}

function confirmSameOriginNavigation(event: MouseEvent): void {
  if (
    activeGuards.size === 0 ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }

  const target = event.target;
  const link = target instanceof Element ? target.closest("a[href]") : null;
  if (
    !(link instanceof HTMLAnchorElement) ||
    link.hasAttribute("download") ||
    (link.target !== "" && link.target !== "_self")
  ) {
    return;
  }

  const destination = new URL(link.href, window.location.href);
  if (
    destination.origin !== window.location.origin ||
    (destination.pathname === window.location.pathname && destination.search === window.location.search)
  ) {
    return;
  }

  const message = Array.from(activeGuards.values()).find((guard) => guard.interceptLinks)?.message;
  if (message === undefined) return;
  if (window.confirm(message)) {
    allowConfirmedNavigation();
    return;
  }

  event.preventDefault();
  event.stopImmediatePropagation();
}

function confirmHistoryNavigation(event: PopStateEvent): void {
  const message = activeGuards.values().next().value?.message;
  if (message === undefined) return;
  if (window.confirm(message)) {
    allowConfirmedNavigation();
    return;
  }

  event.stopImmediatePropagation();
  if (guardedHistoryEntry !== undefined) {
    window.history.pushState(guardedHistoryEntry.state, "", guardedHistoryEntry.href);
  }
}
