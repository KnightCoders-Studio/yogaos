"use client";
// GET /assistant/status, shared by the chat (is Leo set up?) and the voice button (which engine?).
// A tiny cached hook instead of react-query (the management app does not use it).
import { useCallback, useEffect, useState } from "react";
import type { LeoStatus } from "@yogaos/contracts";
import { leoJson } from "./client";

const TTL_MS = 60_000;
let cache: { at: number; data: LeoStatus } | null = null;
let inflight: Promise<LeoStatus> | null = null;

export function fetchLeoStatus(force = false): Promise<LeoStatus> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return Promise.resolve(cache.data);
  if (!force && inflight) return inflight;
  inflight = leoJson<LeoStatus>("/assistant/status")
    .then((data) => {
      cache = { at: Date.now(), data };
      return data;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useLeoStatus() {
  const [state, setState] = useState<{ data?: LeoStatus; error?: Error; isLoading: boolean }>(() =>
    cache ? { data: cache.data, isLoading: false } : { isLoading: true },
  );
  const load = useCallback((force: boolean) => {
    setState((s) => ({ ...s, isLoading: !s.data }));
    fetchLeoStatus(force).then(
      (data) => setState({ data, isLoading: false }),
      (error: unknown) => setState({ error: error instanceof Error ? error : new Error("Could not reach Leo"), isLoading: false }),
    );
  }, []);
  useEffect(() => load(false), [load]);
  return { data: state.data, error: state.error, isLoading: state.isLoading, isError: !!state.error && !state.data, refetch: () => load(true) };
}
