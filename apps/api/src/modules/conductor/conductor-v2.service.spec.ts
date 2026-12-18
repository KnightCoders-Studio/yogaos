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
  const service = new ConductorV2Service();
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

  it("looks up only sessions owned by the teacher", async () => {
    sessionFindFirst.mockResolvedValue(null);
    await expect(
      service.get("studio-1", "session-1", "teacher-1"),
    ).rejects.toThrow("not found");
    expect(sessionFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "session-1",
          tenantId: "studio-1",
          instructorId: "teacher-1",
        },
      }),
    );
  });
});
