import { describe, expect, it } from "vitest";
import { parseHldSnapshot } from "@buildment/learning-ui/labs/HldBoard";

describe("parseHldSnapshot", () => {
  it("accepts a valid v1 snapshot with positions, handles, and load", () => {
    const raw = {
      version: 1,
      board: {
        nodes: [
          { id: "client", kind: "client", x: 0, y: 0 },
          { id: "app", kind: "app-server", x: 1, y: 0, props: { size: "m", count: 3 } },
        ],
        edges: [{ from: "client", to: "app" }],
      },
      positions: {
        client: { x: 40, y: 20 },
        app: { x: 300, y: 120 },
        ghost: { x: 0, y: 0 },
      },
      handles: { "client-app": ["r", "l"] },
      load: 4000,
    };

    const parsed = parseHldSnapshot(raw);
    expect(parsed).toEqual({
      version: 1,
      board: {
        nodes: [
          { id: "client", kind: "client", x: 0, y: 0 },
          { id: "app", kind: "app-server", x: 1, y: 0, props: { size: "m", count: 3 } },
        ],
        edges: [{ from: "client", to: "app" }],
      },
      positions: {
        client: { x: 40, y: 20 },
        app: { x: 300, y: 120 },
      },
      handles: { "client-app": ["r", "l"] },
      load: 4000,
    });
  });

  it("drops dangling edges and rejects unknown component kinds or wrong versions", () => {
    const withDangling = parseHldSnapshot({
      version: 1,
      board: {
        nodes: [{ id: "client", kind: "client", x: 0, y: 0 }],
        edges: [{ from: "client", to: "missing" }],
      },
    });
    expect(withDangling?.board.edges).toEqual([]);

    expect(parseHldSnapshot(null)).toBeNull();
    expect(parseHldSnapshot({ version: 2, board: { nodes: [], edges: [] } })).toBeNull();
    expect(
      parseHldSnapshot({
        version: 1,
        board: { nodes: [{ id: "bad", kind: "made-up-component", x: 0, y: 0 }], edges: [] },
      })
    ).toBeNull();
    expect(
      parseHldSnapshot({
        version: 1,
        board: {
          nodes: [
            { id: "dup", kind: "client", x: 0, y: 0 },
            { id: "dup", kind: "app", x: 1, y: 0 },
          ],
          edges: [],
        },
      })
    ).toBeNull();
  });
});
