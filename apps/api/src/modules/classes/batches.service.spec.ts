import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, findUnique } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
}));
vi.mock("@yogaos/database", () => ({
  prisma: { classBatch: { findMany, findUnique } },
}));

import { BatchesService } from "./batches.service.js";

describe("assigned teacher sequences", () => {
  const service = new BatchesService({} as never, {} as never);
  beforeEach(() => vi.clearAllMocks());

  it("loads only the current teacher’s active or paused batches within branch scope", async () => {
    findMany.mockResolvedValue([]);
    await service.getMyAssignedSequences("studio-1", "teacher-1", {
      allBranches: false,
      allowedBranchIds: ["branch-1"],
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "studio-1",
          instructorId: "teacher-1",
          deletedAt: null,
          status: { in: ["ACTIVE", "PAUSED"] },
          branchId: { in: ["branch-1"] },
        },
      }),
    );
  });

  it("uses the published version snapshot and leaves unassigned batches without a player", async () => {
    const base = {
      id: "batch-1",
      name: "Morning",
      status: "ACTIVE",
      daysOfWeek: [1, 3],
      startTime: "07:00",
      endTime: "08:00",
      deliveryMode: "OFFLINE",
      classType: { name: "Hatha" },
      branch: { name: "Main" },
    };
    const timeline = {
      schemaVersion: 2,
      groups: [],
      items: [],
      totalDurationMs: 30000,
    };
    findMany.mockResolvedValue([
      {
        ...base,
        defaultSequenceVersion: {
          id: "version-1",
          status: "PUBLISHED",
          versionNumber: 2,
          totalEstimatedDurationSecs: 30,
          timelineSnapshot: timeline,
          sequence: { title: "Morning Flow", deletedAt: null },
        },
      },
      { ...base, id: "batch-2", defaultSequenceVersion: null },
    ]);
    const result = await service.getMyAssignedSequences(
      "studio-1",
      "teacher-1",
    );
    expect(result[0].sequence).toEqual({
      versionId: "version-1",
      versionNumber: 2,
      title: "Morning Flow",
      durationSeconds: 30,
      timeline,
    });
    expect(result[1].sequence).toBeNull();
  });

  it("does not expose another instructor’s batch details", async () => {
    findUnique.mockResolvedValue({
      tenantId: "studio-1",
      instructorId: "teacher-2",
      deletedAt: null,
    });
    await expect(
      service.getBatch("studio-1", "batch-2", undefined, "teacher-1"),
    ).rejects.toThrow("Batch not found");
  });
});
