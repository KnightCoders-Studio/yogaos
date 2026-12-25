"use client";
import { Loader } from '@yogaos/ui';

import { useEffect, useState } from "react";
import Link from "next/link";
import { Play } from "lucide-react";
import { getApiClient, type AssignedBatchSequence } from "@yogaos/api-client";
import { formatPlayerTime } from "../lib/studio-player-state";
import { StudioLibraryPlayer } from "./studio-library-player";

export function AssignedLiveFlowControls({
  sessionId,
  token,
  tenantId,
  roomConnected,
}: {
  sessionId: string;
  token: string;
  tenantId: string;
  roomConnected: boolean;
}) {
  const [assignment, setAssignment] = useState<AssignedBatchSequence | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const client = getApiClient();
    client.setAuthToken(token);
    client.setTenantId(tenantId);
    setLoading(true);
    setError('');
    setAssignment(null);
    Promise.all([client.getSession(sessionId), client.getMyAssignedSequences()])
      .then(([session, batches]) => {
        if (!cancelled)
          setAssignment(
            batches.find((batch) => batch.batchId === session.batchId) ?? null,
          );
      })
      .catch((cause) => {
        if (!cancelled)
          setError(
            cause instanceof Error
              ? cause.message
              : "Assigned flow could not be loaded.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, token, tenantId]);

  return (
    <section
      aria-label="Assigned live class flow"
      className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-stone-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-white"
    >
      <p className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
        Automatic class flow
      </p>
      {loading ? (
        <Loader label="Loading your assigned sequence…" />
      ) : error ? (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      ) : assignment?.sequence ? (
        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold">{assignment.sequence.title}</h2>
            <p className="text-sm text-stone-600 dark:text-emerald-100">
              {assignment.batchName} · Version{" "}
              {assignment.sequence.versionNumber} ·{" "}
              {formatPlayerTime(assignment.sequence.durationSeconds * 1000)}
            </p>
            <p className="mt-1 text-xs text-stone-600 dark:text-emerald-100">
              Press Play once; the saved clips and cues advance automatically.{" "}
              {roomConnected
                ? "Share this tab to show the flow to students."
                : "Enter the classroom before sharing with students."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800"
          >
            <Play size={17} fill="currentColor" />
            Open player
          </button>
        </div>
      ) : (
        <div className="mt-2 text-sm">
          <p>No published sequence is assigned to this class batch.</p>
          <Link
            href="/instructor/sequences"
            className="mt-2 inline-block font-semibold text-emerald-700 underline dark:text-emerald-300"
          >
            View assigned batches
          </Link>
        </div>
      )}
      {playing && assignment?.sequence && (
        <StudioLibraryPlayer
          key={assignment.sequence.versionId}
          assigned={assignment.sequence}
          onClose={() => setPlaying(false)}
        />
      )}
    </section>
  );
}
