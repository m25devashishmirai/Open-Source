import { beforeEach, describe, expect, it, vi } from "vitest";
import { getResponsivenessHistory } from "@/lib/cache/history";

const mocks = vi.hoisted(() => ({
  connectDatabase: vi.fn(),
  repositoryFindOne: vi.fn(),
  snapshotFind: vi.fn(),
}));

vi.mock("@/lib/database/connection", () => ({
  connectDatabase: mocks.connectDatabase,
}));
vi.mock("@/models", () => ({
  RepositoryModel: { findOne: mocks.repositoryFindOne },
  RepositorySnapshotModel: { find: mocks.snapshotFind },
}));

function configureRows(rows: unknown[]) {
  mocks.repositoryFindOne.mockReturnValue({
    lean: () => ({ exec: async () => ({ githubId: 7 }) }),
  });
  mocks.snapshotFind.mockReturnValue({
    sort: (ordering: Record<string, number>) => {
      expect(ordering).toEqual({ capturedAt: -1 });
      return ({
      limit: (size: number) => ({
        lean: () => ({ exec: async () => {
          expect(size).toBe(24);
          return rows;
        } }),
      }),
      });
    },
  });
}

describe("historical responsiveness", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MONGODB_URI = "mongodb://example";
    mocks.connectDatabase.mockResolvedValue({});
  });

  it("returns multiple snapshots in observation order and flags legacy methodology", async () => {
    configureRows([
      { capturedAt: "2026-02-02T00:00:00Z", configurationVersion: "2", analysis: { issues: { medianFirstResponseHours: 4, responses: 3 } } },
      { capturedAt: "2026-01-01T00:00:00Z", configurationVersion: "1", analysis: { issues: { medianFirstResponseHours: 8, responses: 2 } } },
    ]);
    const history = await getResponsivenessHistory("facebook/react");
    expect(history.persistent).toBe(true);
    expect(history.items.map((item) => item.capturedAt)).toEqual([
      "2026-01-01T00:00:00.000Z",
      "2026-02-02T00:00:00.000Z",
    ]);
    expect(history.items.map((item) => item.methodology)).toEqual([
      "legacy-repository-comments",
      "issue-specific-v1",
    ]);
  });

  it("preserves one point and does not turn a missing metric into zero", async () => {
    configureRows([
      { capturedAt: "2026-03-01T00:00:00Z", configurationVersion: "2", analysis: { issues: { responses: 0 } } },
    ]);
    const history = await getResponsivenessHistory("facebook/react");
    expect(history.items).toHaveLength(1);
    expect(history.items[0].medianFirstResponseHours).toBeNull();
    expect(history.items[0].observedReplies).toBe(0);
  });

  it("returns an empty persisted history when no snapshots exist", async () => {
    configureRows([]);
    await expect(getResponsivenessHistory("facebook/react")).resolves.toEqual({
      items: [],
      persistent: true,
    });
  });

  it("returns no persisted history when MongoDB is not configured", async () => {
    delete process.env.MONGODB_URI;
    const history = await getResponsivenessHistory("facebook/react");
    expect(history).toEqual({ items: [], persistent: false });
    expect(mocks.connectDatabase).not.toHaveBeenCalled();
  });
});
