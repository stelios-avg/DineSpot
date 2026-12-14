"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

type Options = {
  /** Only react to these broadcast events. Defaults to all events on the topic. */
  events?: string[];
  /** Safety net in case a broadcast is missed (sleeping tablet, flaky Wi-Fi). */
  pollMs?: number;
  /**
   * Also refresh once on mount and whenever this key changes (event name "init"), for
   * screens whose first data load happens in the browser.
   */
  initKey?: string;
};

/**
 * Calls `refresh` whenever the database broadcasts a change on `topic`, when the tab becomes
 * visible again, and on a slow poll. Broadcasts carry no data worth trusting: the callback
 * refetches through the API so RLS decides what the user sees.
 */
export function useLiveRefresh(
  topic: string | null,
  refresh: (event: string, payload: Record<string, unknown>) => void,
  { events, pollMs = 60_000, initKey }: Options = {},
) {
  const refreshRef = useRef(refresh);
  const eventsKey = events?.join(",") ?? "";

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (initKey === undefined) return;
    const timer = setTimeout(() => refreshRef.current("init", {}), 0);
    return () => clearTimeout(timer);
  }, [initKey]);

  useEffect(() => {
    if (!topic) return;
    const supabase = createClient();
    const wanted = eventsKey ? new Set(eventsKey.split(",")) : null;
    let channel: RealtimeChannel | null = null;
    let cancelled = false;
    let debounce: ReturnType<typeof setTimeout> | null = null;

    const trigger = (event: string, payload: Record<string, unknown> = {}) => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => refreshRef.current(event, payload), 120);
    };

    void (async () => {
      // Private channels authorise against the current session (or the anon key when signed out).
      await supabase.realtime.setAuth();
      if (cancelled) return;
      channel = supabase
        .channel(topic, { config: { private: true } })
        .on("broadcast", { event: "*" }, (message) => {
          if (!wanted || wanted.has(message.event)) {
            trigger(message.event, (message.payload ?? {}) as Record<string, unknown>);
          }
        })
        .subscribe();
    })();

    const onVisible = () => {
      if (document.visibilityState === "visible") trigger("visibility");
    };
    document.addEventListener("visibilitychange", onVisible);
    const poll = pollMs > 0 ? setInterval(() => trigger("poll"), pollMs) : null;

    return () => {
      cancelled = true;
      if (debounce) clearTimeout(debounce);
      if (poll) clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [topic, eventsKey, pollMs]);
}
