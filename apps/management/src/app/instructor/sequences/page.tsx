"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Clock3, Play, RefreshCw } from "lucide-react";
import { getApiClient, type AssignedBatchSequence } from "@yogaos/api-client";
import { useAuth } from "../../../context/auth-context";
import { StudioLibraryPlayer } from "../../../components/studio-library-player";
import { formatPlayerTime } from "../../../lib/studio-player-state";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function InstructorSequencesPage() {
  const { token, activeTenantId, activeRole, isLoading } = useAuth();
  const [batches, setBatches] = useState<AssignedBatchSequence[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playing, setPlaying] =
    useState<AssignedBatchSequence["sequence"]>(null);

  const load = useCallback(async () => {
    if (activeRole !== "INSTRUCTOR" && activeRole !== "THERAPIST") return;
    if (!token || !activeTenantId) {
      setLoading(false);
      setError("Select a studio to view your assigned sequences.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      setBatches(await client.getMyAssignedSequences());
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Assigned sequences could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, [token, activeTenantId, activeRole]);

  useEffect(() => {
    void load();
  }, [load]);

  if (isLoading)
    return (
      <p className="p-6 text-sm text-stone-500">
        Loading instructor workspace…
      </p>
    );
  if (activeRole !== "INSTRUCTOR" && activeRole !== "THERAPIST") {
    return (
      <p className="p-6 text-sm text-stone-600">
        This view is for assigned teachers.
      </p>
    );
  }

  const readyCount = batches.filter((batch) => batch.sequence).length;
  return (
    <main className="mx-auto max-w-6xl space-y-6 pb-10">
      <header className="overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-800 px-5 py-7 text-white sm:px-8 sm:py-9">
        <Link
          href="/instructor"
          className="text-sm text-emerald-100 hover:underline"
        >
          ← Instructor workspace
        </Link>
        <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-200">
              My teaching flows
            </p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">
              Assigned sequences
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-emerald-50/85">
              Open your batch flow and press Play once. Clips, timers and cues
              follow the saved timeline automatically while you focus on
              students.
            </p>
          </div>
          <span className="w-fit rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold">
            {readyCount} ready · {batches.length} batches
          </span>
        </div>
      </header>

      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">Your batches</h2>
          <p className="text-sm text-stone-500">
            Only batches assigned to your account appear here.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {loading ? (
        <p className="rounded-2xl border bg-white p-8 text-center text-sm text-stone-500">
          Loading assigned batches…
        </p>
      ) : batches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center">
          <h3 className="font-semibold text-stone-900">
            No batches assigned yet
          </h3>
          <p className="mt-2 text-sm text-stone-500">
            Your studio manager can assign you to a batch and publish a sequence
            for it.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {batches.map((batch) => (
            <article
              key={batch.batchId}
              className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"
            >
              <div className="border-b border-stone-100 p-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  {batch.classTypeName} · {batch.branchName}
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <h3 className="text-xl font-bold text-stone-900">
                    {batch.batchName}
                  </h3>
                  {batch.status === "PAUSED" && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                      Paused batch
                    </span>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-stone-600">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays size={14} />
                    {batch.daysOfWeek
                      .map((day) => weekdays[day] ?? day)
                      .join(", ")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock3 size={14} />
                    {batch.startTime}–{batch.endTime}
                  </span>
                </div>
              </div>
              <div className="flex flex-1 flex-col justify-between gap-4 p-5">
                {batch.sequence ? (
                  <>
                    <div>
                      <p className="text-xs font-medium text-stone-500">
                        Published class flow · v{batch.sequence.versionNumber}
                      </p>
                      <p className="mt-1 text-base font-semibold text-stone-900">
                        {batch.sequence.title}
                      </p>
                      <p className="mt-1 text-sm text-stone-500">
                        {formatPlayerTime(
                          batch.sequence.durationSeconds * 1000,
                        )}{" "}
                        · Automatically follows the sequence timeline
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!batch.sequence.timeline?.items?.length}
                      onClick={() => setPlaying(batch.sequence)}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
                    >
                      <Play size={18} fill="currentColor" />
                      Open player
                    </button>
                  </>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                    <p className="font-semibold">Sequence not assigned</p>
                    <p className="mt-1">
                      Ask your studio manager to assign a published sequence to
                      this batch.
                    </p>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {playing && (
        <StudioLibraryPlayer
          key={playing.versionId}
          assigned={playing}
          onClose={() => setPlaying(null)}
        />
      )}
    </main>
  );
}
