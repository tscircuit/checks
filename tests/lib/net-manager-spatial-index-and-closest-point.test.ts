import { describe, expect, test } from "bun:test"
import { getClosestPointBetweenSegmentAndBounds } from "lib/check-each-pcb-trace-non-overlapping/getClosestPointBetweenSegmentAndBounds"
import { SpatialObjectIndex } from "lib/data-structures/SpatialIndex"
import { NetManager } from "lib/net-manager"

describe("NetManager", () => {
  test("merges existing networks even when unrelated networks exist in between", () => {
    const nm = new NetManager()
    nm.setConnected(["A", "B"])
    nm.setConnected(["X", "Y"])
    nm.setConnected(["C", "D"])

    nm.setConnected(["A", "C"])

    expect(nm.isConnected(["A", "D"])).toBe(true)
    expect(nm.isConnected(["B", "D"])).toBe(true)
    expect(nm.isConnected(["A", "X"])).toBe(false)
  })

  test("merges three or more existing networks in a single setConnected call", () => {
    const nm = new NetManager()
    nm.setConnected(["A1", "A2"])
    nm.setConnected(["B1", "B2"])
    nm.setConnected(["C1", "C2"])

    nm.setConnected(["A1", "B1", "C1"])

    expect(nm.isConnected(["A2", "B2", "C2"])).toBe(true)
  })
})

describe("getClosestPointBetweenSegmentAndBounds", () => {
  const bounds = { minX: 0, minY: 0, maxX: 2, maxY: 2 }
  const makeSegment = (
    id: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ) => ({
    type: "pcb_trace_segment" as const,
    _pcbTrace: {
      type: "pcb_trace" as const,
      pcb_trace_id: id,
      route: [],
    },
    pcb_trace_id: id,
    x1,
    y1,
    x2,
    y2,
    thickness: 0.2,
    layer: "top",
  })

  test("does not falsely treat a horizontal segment outside bounds as intersecting", () => {
    const point = getClosestPointBetweenSegmentAndBounds(
      makeSegment("t1", 0, 10, 2, 10),
      bounds,
    )

    expect(point.x).toBeGreaterThanOrEqual(bounds.minX)
    expect(point.x).toBeLessThanOrEqual(bounds.maxX)
    expect(point.y).toBe(bounds.maxY)
  })

  test("does not falsely treat a vertical segment outside bounds as intersecting", () => {
    const point = getClosestPointBetweenSegmentAndBounds(
      makeSegment("t2", -5, 0, -5, 2),
      bounds,
    )

    expect(point.x).toBe(bounds.minX)
    expect(point.y).toBeGreaterThanOrEqual(bounds.minY)
    expect(point.y).toBeLessThanOrEqual(bounds.maxY)
  })

  test("still finds the entry point for axis-aligned segments that genuinely intersect bounds", () => {
    const point = getClosestPointBetweenSegmentAndBounds(
      makeSegment("t3", -2, 1, 4, 1),
      bounds,
    )

    expect(point).toEqual({ x: 0, y: 1 })
  })
})

describe("SpatialObjectIndex", () => {
  test("removes stale bucket entries when re-adding an object with the same ID at a new position", () => {
    type Item = { id: string; x: number; y: number }
    const index = new SpatialObjectIndex<Item>({
      objects: [{ id: "p1", x: 0, y: 0 }],
      getId: (item) => item.id,
      getBounds: (item) => ({
        minX: item.x,
        minY: item.y,
        maxX: item.x + 0.1,
        maxY: item.y + 0.1,
      }),
      CELL_SIZE: 1,
    })

    // Move p1 to (10, 10)
    index.addObject({ id: "p1", x: 10, y: 10 })

    expect(
      index.getObjectsInBounds({ minX: 0, minY: 0, maxX: 0.5, maxY: 0.5 }),
    ).toHaveLength(0)
    expect(
      index.getObjectsInBounds({
        minX: 9.5,
        minY: 9.5,
        maxX: 10.5,
        maxY: 10.5,
      }),
    ).toHaveLength(1)
  })

  test("rejects non-positive or non-finite CELL_SIZE", () => {
    expect(
      () =>
        new SpatialObjectIndex({
          objects: [],
          getBounds: () => ({ minX: 0, minY: 0, maxX: 1, maxY: 1 }),
          CELL_SIZE: 0,
        }),
    ).toThrow(RangeError)

    expect(
      () =>
        new SpatialObjectIndex({
          objects: [],
          getBounds: () => ({ minX: 0, minY: 0, maxX: 1, maxY: 1 }),
          CELL_SIZE: -1,
        }),
    ).toThrow(RangeError)

    expect(
      () =>
        new SpatialObjectIndex({
          objects: [],
          getBounds: () => ({ minX: 0, minY: 0, maxX: 1, maxY: 1 }),
          CELL_SIZE: Number.NaN,
        }),
    ).toThrow(RangeError)
  })
})
