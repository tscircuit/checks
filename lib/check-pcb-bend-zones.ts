import { getBoardOwnerResolver } from "./util/get-board-owner-resolver"
import {
  getReadableNameForElementId,
  getReadableNameForTrace,
} from "lib/util/get-readable-names"
import { getPrimaryId } from "@tscircuit/circuit-json-util"
import type {
  AnyCircuitElement,
  PCBKeepout,
  PcbBend,
  PcbBoard,
  PcbComponent,
  PcbPlacementError,
  PcbStiffener,
  PcbTraceError,
  PcbVia,
  Point,
} from "circuit-json"
import {
  getRotatedRectPoints,
  getSegmentToPolygonClearanceFromPoints,
} from "./check-each-pcb-trace-non-overlapping/segment-to-polygon-clearance"
import { getPads, getPadToPadGap } from "./check-pad-clearance/common"

const GEOMETRY_EPSILON = 1e-9
const MAX_BEND_COMPONENT_SAG_MM = 0.01

function getMinBendRadiusMultiplier(numLayers: number): number {
  if (numLayers <= 1) return 6
  if (numLayers === 2) return 10
  return 20
}

function getMinBendRadius(board: PcbBoard): number | undefined {
  if (
    typeof board.thickness !== "number" ||
    !Number.isFinite(board.thickness) ||
    board.thickness <= 0 ||
    typeof board.num_layers !== "number" ||
    !Number.isFinite(board.num_layers) ||
    board.num_layers < 1
  )
    return undefined
  return getMinBendRadiusMultiplier(board.num_layers) * board.thickness
}

function formatMm(value: number): string {
  return Number(value.toFixed(4)).toString()
}

/** Checks each active PCB bend radius against simplified IPC-2223 static
 * minimums derived from board thickness and layer count (1-layer: 6x,
 * 2-layer: 10x, multilayer: 20x). */
export function checkPcbBendRadius(
  circuitJson: AnyCircuitElement[],
): PcbPlacementError[] {
  const boards = new Map(
    circuitJson
      .filter((element): element is PcbBoard => element.type === "pcb_board")
      .map((board) => [board.pcb_board_id, board]),
  )
  const errors: PcbPlacementError[] = []
  for (const bend of circuitJson) {
    if (bend.type !== "pcb_bend") continue
    const board = boards.get(bend.pcb_board_id)
    if (!board) continue
    const length = Math.hypot(
      bend.end.x - bend.start.x,
      bend.end.y - bend.start.y,
    )
    if (
      !Number.isFinite(length) ||
      length <= GEOMETRY_EPSILON ||
      !Number.isFinite(bend.bend_angle) ||
      Math.abs(bend.bend_angle) <= GEOMETRY_EPSILON ||
      !Number.isFinite(bend.bend_radius)
    )
      continue
    const minRadius = getMinBendRadius(board)
    if (minRadius === undefined) continue
    if (bend.bend_radius + GEOMETRY_EPSILON >= minRadius) continue
    const layerLabel = `${board.num_layers}-layer`
    const boardType = board.material === "flex" ? "flex board" : "board"
    errors.push({
      type: "pcb_placement_error",
      pcb_placement_error_id: `bend_radius_${bend.pcb_bend_id}`,
      error_type: "pcb_placement_error",
      message: `PCB bend ${getReadableNameForElementId(circuitJson, bend.pcb_bend_id)} radius ${formatMm(bend.bend_radius)} mm is below the ${formatMm(minRadius)} mm minimum for a ${layerLabel} ${formatMm(board.thickness)} mm ${boardType}`,
      subcircuit_id: bend.subcircuit_id,
    })
  }
  return errors
}

/** Returns true when a component's board sag across the bend axis
 * (span^2 / (8 * bend_radius)) stays within MAX_BEND_COMPONENT_SAG_MM and the
 * bend radius meets the board's minimum bend radius. */
function isComponentAllowedInBendZone(
  component: PcbComponent,
  bend: PcbBend,
  board: PcbBoard,
  tangent: Point,
): boolean {
  if (
    !Number.isFinite(component.width) ||
    !Number.isFinite(component.height) ||
    component.width <= 0 ||
    component.height <= 0
  )
    return false
  const minRadius = getMinBendRadius(board)
  if (
    minRadius !== undefined &&
    bend.bend_radius + GEOMETRY_EPSILON < minRadius
  )
    return false
  // component.width and component.height are post-rotation world AABB dimensions.
  const normalX = -tangent.y
  const normalY = tangent.x
  const spanAcrossBend =
    Math.abs(normalX) * component.width + Math.abs(normalY) * component.height
  const sag = (spanAcrossBend * spanAcrossBend) / (8 * bend.bend_radius)
  return sag <= MAX_BEND_COMPONENT_SAG_MM + GEOMETRY_EPSILON
}

function getBendZones(circuitJson: AnyCircuitElement[]) {
  const boards = new Map(
    circuitJson
      .filter((element): element is PcbBoard => element.type === "pcb_board")
      .map((board) => [board.pcb_board_id, board]),
  )
  return circuitJson.flatMap((bend) => {
    if (bend.type !== "pcb_bend") return []
    const board = boards.get(bend.pcb_board_id)
    if (!board) return []
    const dx = bend.end.x - bend.start.x
    const dy = bend.end.y - bend.start.y
    const length = Math.hypot(dx, dy)
    const width = bend.bend_radius * Math.abs((bend.bend_angle * Math.PI) / 180)
    if (
      !Number.isFinite(length) ||
      !Number.isFinite(width) ||
      length <= GEOMETRY_EPSILON ||
      width <= GEOMETRY_EPSILON
    )
      return []
    const tangent = { x: dx / length, y: dy / length }
    const offset = { x: (-tangent.y * width) / 2, y: (tangent.x * width) / 2 }
    const start = {
      x: board.center.x + bend.start.x,
      y: board.center.y + bend.start.y,
    }
    const end = {
      x: board.center.x + bend.end.x,
      y: board.center.y + bend.end.y,
    }
    const outline = [
      { x: start.x + offset.x, y: start.y + offset.y },
      { x: end.x + offset.x, y: end.y + offset.y },
      { x: end.x - offset.x, y: end.y - offset.y },
      { x: start.x - offset.x, y: start.y - offset.y },
    ]
    const keepout: Extract<PCBKeepout, { shape: "outline" }> = {
      type: "pcb_keepout",
      pcb_keepout_id: bend.pcb_bend_id,
      shape: "outline",
      outline,
      stroke_width: 0,
      layers: ["top", "bottom"],
    }
    return [{ bend, board, tangent, keepout }]
  })
}

function getStiffenerOutline(
  stiffener: PcbStiffener,
  board: PcbBoard,
): Point[] {
  const points =
    stiffener.shape === "polygon"
      ? stiffener.outline
      : getRotatedRectPoints({
          x: stiffener.center.x,
          y: stiffener.center.y,
          width: stiffener.width,
          height: stiffener.height,
          ccwRotation: stiffener.rotation ?? 0,
        })
  return points.map((point) => ({
    x: point.x + board.center.x,
    y: point.y + board.center.y,
  }))
}

/** The bend zone is a finite rectangle centered on the bend segment. Its
 * neutral-surface width is radius * abs(angle in radians), independent of side.
 * Pads and vias already use world coordinates; bends and stiffeners are local
 * to the board center. All geometry is in mm in the right-handed flat PCB frame
 * (+X right, +Y up, +Z above). Both attachment faces are checked. */
export function checkPcbBendZonePlacement(
  circuitJson: AnyCircuitElement[],
): PcbPlacementError[] {
  const zones = getBendZones(circuitJson)
  if (zones.length === 0) return []
  const getBoardOwner = getBoardOwnerResolver(circuitJson)
  const copper = [
    ...getPads(circuitJson),
    ...circuitJson.filter((element) => element.type === "pcb_via"),
  ].map((element) => ({ element, boardId: getBoardOwner(element) }))
  // Primitive pcbtraces can carry vias without materialized pcb_via records.
  for (const trace of circuitJson) {
    if (trace.type !== "pcb_trace") continue
    const boardId = getBoardOwner(trace)
    for (const [index, point] of trace.route.entries()) {
      if (point.route_type !== "via") continue
      const outerDiameter = point.outer_diameter ?? point.hole_diameter ?? 0
      const alreadyMaterialized = copper.some(
        ({ element, boardId: viaBoardId }) =>
          element.type === "pcb_via" &&
          !(boardId && viaBoardId && boardId !== viaBoardId) &&
          Math.hypot(element.x - point.x, element.y - point.y) <=
            GEOMETRY_EPSILON &&
          element.layers.includes(point.from_layer) &&
          element.layers.includes(point.to_layer) &&
          (point.outer_diameter === undefined ||
            Math.abs(element.outer_diameter - outerDiameter) <=
              GEOMETRY_EPSILON) &&
          (point.hole_diameter === undefined ||
            Math.abs(element.hole_diameter - point.hole_diameter) <=
              GEOMETRY_EPSILON),
      )
      if (alreadyMaterialized) continue
      const element: PcbVia = {
        type: "pcb_via",
        pcb_via_id: `${trace.pcb_trace_id}_route_via_${index}`,
        pcb_trace_id: trace.pcb_trace_id,
        x: point.x,
        y: point.y,
        outer_diameter: outerDiameter,
        hole_diameter: point.hole_diameter ?? 0,
        layers: [point.from_layer, point.to_layer],
        subcircuit_id: trace.subcircuit_id,
      }
      copper.push({ element, boardId })
    }
  }
  const components = new Map(
    circuitJson
      .filter(
        (element): element is PcbComponent => element.type === "pcb_component",
      )
      .map((component) => [component.pcb_component_id, component]),
  )
  const stiffeners = circuitJson.filter(
    (element): element is PcbStiffener => element.type === "pcb_stiffener",
  )
  const errors: PcbPlacementError[] = []
  const report = (elementId: string, bend: PcbBend, subcircuitId?: string) => {
    errors.push({
      type: "pcb_placement_error",
      pcb_placement_error_id: `bend_zone_${bend.pcb_bend_id}_${elementId}`,
      error_type: "pcb_placement_error",
      message: `${getReadableNameForElementId(circuitJson, elementId)} overlaps PCB bend zone ${getReadableNameForElementId(circuitJson, bend.pcb_bend_id)}`,
      subcircuit_id: subcircuitId ?? bend.subcircuit_id,
    })
  }
  for (const { bend, board, tangent, keepout } of zones) {
    for (const { element, boardId } of copper) {
      if (boardId && boardId !== board.pcb_board_id) continue
      if (getPadToPadGap(element, keepout) <= GEOMETRY_EPSILON) {
        if (element.type === "pcb_smtpad" && element.pcb_component_id) {
          const component = components.get(element.pcb_component_id)
          if (
            component &&
            isComponentAllowedInBendZone(component, bend, board, tangent)
          ) {
            continue
          }
        }
        report(getPrimaryId(element), bend, element.subcircuit_id)
      }
    }
    for (const stiffener of stiffeners) {
      if (stiffener.pcb_board_id !== board.pcb_board_id) continue
      const outline = getStiffenerOutline(stiffener, board)
      if (outline.length < 3) continue
      if (
        getPadToPadGap(
          { ...keepout, outline, pcb_keepout_id: stiffener.pcb_stiffener_id },
          keepout,
        ) <= GEOMETRY_EPSILON
      ) {
        report(stiffener.pcb_stiffener_id, bend, stiffener.subcircuit_id)
      }
    }
  }
  return errors
}

/** Straight copper may cross a bend perpendicular to its axis. Direction
 * changes and copper running along or diagonally across the zone are invalid.
 * Tapered segments use their maximum outgoing width for the overlap test. */
export function checkPcbBendZoneTraces(
  circuitJson: AnyCircuitElement[],
): PcbTraceError[] {
  const zones = getBendZones(circuitJson)
  if (zones.length === 0) return []
  const getBoardOwner = getBoardOwnerResolver(circuitJson)
  const errors: PcbTraceError[] = []
  for (const trace of circuitJson) {
    if (trace.type !== "pcb_trace") continue
    const boardId = getBoardOwner(trace)
    for (const { bend, tangent, keepout } of zones) {
      if (boardId && boardId !== bend.pcb_board_id) continue
      let violation: { center: Point; reason: string } | undefined
      for (let i = 1; i < trace.route.length; i++) {
        const a = trace.route[i - 1]!
        const b = trace.route[i]!
        const wire =
          a.route_type === "wire" ? a : b.route_type === "wire" ? b : undefined
        if (!wire) continue
        const aPoint =
          a.route_type === "through_pad"
            ? a.end_layer === wire.layer
              ? a.end
              : a.start_layer === wire.layer
                ? a.start
                : undefined
            : a.route_type === "wire"
              ? a.layer === wire.layer
                ? a
                : undefined
              : a.to_layer === wire.layer
                ? a
                : undefined
        const bPoint =
          b.route_type === "through_pad"
            ? b.start_layer === wire.layer
              ? b.start
              : b.end_layer === wire.layer
                ? b.end
                : undefined
            : b.route_type === "wire"
              ? b.layer === wire.layer
                ? b
                : undefined
              : b.from_layer === wire.layer
                ? b
                : undefined
        if (!aPoint || !bPoint) continue
        const dx = bPoint.x - aPoint.x
        const dy = bPoint.y - aPoint.y
        const length = Math.hypot(dx, dy)
        if (length <= GEOMETRY_EPSILON) continue
        const alongBend = Math.abs(dx * tangent.x + dy * tangent.y) / length
        if (alongBend <= GEOMETRY_EPSILON) continue
        const radius =
          Math.max(wire.width, wire.start_width ?? 0, wire.end_width ?? 0) / 2
        const clearance = getSegmentToPolygonClearanceFromPoints(
          aPoint,
          bPoint,
          keepout.outline,
        )
        if (clearance.distance > radius + GEOMETRY_EPSILON) continue
        violation = {
          center: clearance.center,
          reason: "Non-perpendicular trace copper",
        }
        break
      }
      // A reversal is also a corner even though both segments are perpendicular.
      // Ignore duplicate samples so repeated route points cannot hide a corner.
      for (let i = 1; !violation && i < trace.route.length - 1; i++) {
        const point = trace.route[i]!
        if (point.route_type !== "wire") continue
        let previousIndex = i - 1
        let nextIndex = i + 1
        while (previousIndex >= 0) {
          const previous = trace.route[previousIndex]!
          if (
            previous.route_type !== "wire" ||
            previous.layer !== point.layer ||
            Math.hypot(previous.x - point.x, previous.y - point.y) >
              GEOMETRY_EPSILON
          )
            break
          previousIndex--
        }
        while (nextIndex < trace.route.length) {
          const next = trace.route[nextIndex]!
          if (
            next.route_type !== "wire" ||
            next.layer !== point.layer ||
            Math.hypot(next.x - point.x, next.y - point.y) > GEOMETRY_EPSILON
          )
            break
          nextIndex++
        }
        const previous = trace.route[previousIndex]
        const next = trace.route[nextIndex]
        if (
          previous?.route_type !== "wire" ||
          next?.route_type !== "wire" ||
          previous.layer !== point.layer ||
          next.layer !== point.layer
        )
          continue
        const incoming = { x: point.x - previous.x, y: point.y - previous.y }
        const outgoing = { x: next.x - point.x, y: next.y - point.y }
        const lengths =
          Math.hypot(incoming.x, incoming.y) *
          Math.hypot(outgoing.x, outgoing.y)
        if (lengths <= GEOMETRY_EPSILON) continue
        const dot =
          (incoming.x * outgoing.x + incoming.y * outgoing.y) / lengths
        const cross =
          (incoming.x * outgoing.y - incoming.y * outgoing.x) / lengths
        if (dot > 0 && Math.abs(cross) <= GEOMETRY_EPSILON) continue
        const radius =
          Math.max(
            previous.width,
            previous.end_width ?? 0,
            point.width,
            point.start_width ?? 0,
          ) / 2
        const clearance = getSegmentToPolygonClearanceFromPoints(
          point,
          point,
          keepout.outline,
        )
        if (clearance.distance > radius + GEOMETRY_EPSILON) continue
        violation = { center: point, reason: "Trace corner" }
      }
      if (!violation) continue
      errors.push({
        type: "pcb_trace_error",
        pcb_trace_error_id: `bend_zone_${bend.pcb_bend_id}_${trace.pcb_trace_id}`,
        error_type: "pcb_trace_error",
        message: `${violation.reason} for ${getReadableNameForTrace(circuitJson, trace.pcb_trace_id)} overlaps PCB bend zone ${getReadableNameForElementId(circuitJson, bend.pcb_bend_id)}`,
        center: violation.center,
        pcb_trace_id: trace.pcb_trace_id,
        source_trace_id: trace.source_trace_id ?? "",
        pcb_component_ids: trace.pcb_component_id
          ? [trace.pcb_component_id]
          : [],
        pcb_port_ids: [],
        subcircuit_id: trace.subcircuit_id ?? bend.subcircuit_id,
      })
    }
  }
  return errors
}
