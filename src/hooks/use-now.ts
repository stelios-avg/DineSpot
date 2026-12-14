"use client";

import { useEffect, useState } from "react";

/** Current time, re-rendered on an interval so "arriving in 20 min" style UI stays honest. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
