"use client";

import { useEffect, useRef } from "react";

/** Reveal a newly mounted review or a changed prompt, without moving focus when a save finishes. */
export function usePracticeHeading(prompt?: string | null) {
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(prompt);
  useEffect(() => {
    const changed = previous.current !== prompt;
    previous.current = prompt;
    if (prompt === null || (prompt !== undefined && !changed)) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: "start" });
  }, [prompt]);
  return heading;
}
