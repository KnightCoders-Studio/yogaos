import { beforeEach, describe, expect, it, vi } from "vitest";

const { batchFindFirst, sessionFindFirst } = vi.hoisted(() => ({
  batchFindFirst: vi.fn(),
  sessionFindFirst: vi.fn(),
}));
vi.mock("@yogaos/database", () => ({
  prisma: {
    classBatch: { findFirst: batchFindFirst },
    conductorV2Session: { findFirst: sessionFindFirst },
  },
}));

import { ConductorV2Service } from "./conductor-v2.service.js";

describe("teacher conductor access", () => {
  const service = new ConductorV2Service({ log: vi.fn() } as any);
  beforeEach(() => vi.clearAllMocks());

  it("does not start a version outside the teacher’s assigned batches", async () => {
    batchFindFirst.mockResolvedValue(null);
    await expect(
      service.create("studio-1", "teacher-1", "version-2", true),
    ).rejects.toThrow("not assigned");
    expect(batchFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "studio-1",
          instructorId: "teacher-1",
          defaultSequenceVersionId: "version-2",
        }),
      }),
    );
  });

  it("rejects access to sessions owned by another teacher", async () => {
    sessionFindFirst.mockResolvedValue({
      id: "session-1",
      tenantId: "studio-1",
      instructorId: "teacher-2",
      classSession: null,
      timelineSnapshot: null,
    });
    await expect(
      service.get("studio-1", "session-1", { userId: "teacher-1", role: "INSTRUCTOR" }),
    ).rejects.toThrow("own Conductor V2 sessions");
    expect(sessionFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "session-1",
          tenantId: "studio-1",
        },
      }),
    );
  });
});
