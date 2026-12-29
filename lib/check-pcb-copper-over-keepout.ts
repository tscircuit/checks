import { BooleanOperations, Circle, Point, Polygon } from "@flatten-js/core"
import { getReadableNameForElementId } from "lib/util/get-readable-names"
import { cju, getPourPolygon, getPrimaryId } from "@tscircuit/circuit-json-util"
import type {
  AnyCircuitElement,
  PcbCopperPour,
  PCBKeepout,
  PcbPlacementError,
  PcbKeepoutOverlapWarning,
  PcbVia,
} from "circuit-json"
import {
  type PadClearanceElement,
  getPadToPadGap,
  getPads,
} from "./check-pad-clearance/common"
import { EPSILON } from "./drc-defaults"
import { getReadableNameForComponent } from "./util/get-readable-names"
import { getLayersOfPcbElement } from "./util/getLayersOfPcbElement"

const OVERLAP_AREA_EPSILON = 1e-9

const getKeepoutPolygon = (keepout: PCBKeepout): Polygon => {
  if (keepout.shape === "circle") {
    if (keepout.radius <= 0) return new Polygon()
    return new Polygon(
      new Circle(new Point(keepout.center.x, keepout.center.y), keepout.radius),
    )
  }

  if (keepout.shape === "outline") {
    if (keepout.outline.length < 3) return new Polygon()
    return new Polygon(keepout.outline.map((p) => new Point(p.x, p.y)))
  }

  if (keepout.width <= 0 || keepout.height <= 0) return new Polygon()
  const halfW = keepout.width / 2
  const halfH = keepout.height / 2
  return new Polygon([
    new Point(keepout.center.x - halfW, keepout.center.y - halfH),
    new Point(keepout.center.x + halfW, keepout.center.y - halfH),
    new Point(keepout.center.x + halfW, keepout.center.y + halfH),
    new Point(keepout.center.x - halfW, keepout.center.y + halfH),
  ])
}

const getPolygonOverlapCenter = (
  pourPolygon: Polygon,
  keepoutPolygon: Polygon,
): { x: number; y: number } | null => {
  if (
    pourPolygon.isEmpty() ||
    keepoutPolygon.isEmpty() ||
    !pourPolygon.box.intersect(keepoutPolygon.box)
  ) {
    return null
  }
  const intersection = BooleanOperations.intersect(pourPolygon, keepoutPolygon)
  if (intersection.isEmpty() || intersection.area() <= OVERLAP_AREA_EPSILON) {
    return null
  }
  const box = intersection.box
  return {
    x: (box.xmin + box.xmax) / 2,
    y: (box.ymin + box.ymax) / 2,
  }
}

const getErrorOwnerId = (copper: PadClearanceElement) =>
  "pcb_component_id" in copper && copper.pcb_component_id
    ? copper.pcb_component_id
    : getPrimaryId(copper)

const getReadableCopperName = (
  circuitJson: AnyCircuitElement[],
  copper: PadClearanceElement,
) => {
  if ("pcb_component_id" in copper && copper.pcb_component_id) {
    const pcbComponent = circuitJson.find(
      (element) =>
        element.type === "pcb_component" &&
        element.pcb_component_id === copper.pcb_component_id,
    )
    const sourceComponent =
      pcbComponent?.type === "pcb_component"
        ? circuitJson.find(
            (element) =>
              element.type === "source_component" &&
              element.source_component_id === pcbComponent.source_component_id,
          )
        : undefined
    const componentName =
      sourceComponent?.type === "source_component" && sourceComponent.name
        ? sourceComponent.name
        : getReadableNameForComponent(circuitJson, copper.pcb_component_id)

    return `component ${componentName}`
  }

  return copper.type === "pcb_via"
    ? `via ${getReadableNameForElementId(circuitJson, copper.pcb_via_id)}`
    : getReadableNameForElementId(circuitJson, getPrimaryId(copper))
}

export function checkPcbCopperOverKeepout(
  circuitJson: AnyCircuitElement[],
): (PcbPlacementError | PcbKeepoutOverlapWarning)[] {
  const keepouts = cju(circuitJson).pcb_keepout.list() as PCBKeepout[]
  if (keepouts.length === 0) return []

  const copper: PadClearanceElement[] = [
    ...getPads(circuitJson),
    ...(cju(circuitJson).pcb_via.list() as PcbVia[]),
  ]
  const errors = new Map<string, PcbPlacementError | PcbKeepoutOverlapWarning>()

  for (const keepout of keepouts) {
    const excludedComponentIds = new Set(
      keepout.excluded_pcb_component_ids ?? [],
    )

    for (const copperElement of copper) {
      if (keepout.allow_placements && copperElement.type !== "pcb_via") continue

      const copperComponentId =
        "pcb_component_id" in copperElement
          ? copperElement.pcb_component_id
          : undefined
      if (copperComponentId && excludedComponentIds.has(copperComponentId)) {
        continue
      }

      const copperLayers = getLayersOfPcbElement(copperElement)
      if (!copperLayers.some((layer) => keepout.layers.includes(layer))) {
        continue
      }

      if (getPadToPadGap(copperElement, keepout) > EPSILON) continue

      const ownerId = getErrorOwnerId(copperElement)
      const errorId = `copper_over_keepout_${ownerId}_${keepout.pcb_keepout_id}`
      if (keepout.warning_only) {
        const copperIdField =
          copperElement.type === "pcb_smtpad"
            ? "pcb_smtpad_ids"
            : copperElement.type === "pcb_plated_hole"
              ? "pcb_plated_hole_ids"
              : "pcb_via_ids"
        const existing = errors.get(errorId)
        if (existing?.type === "pcb_keepout_overlap_warning") {
          existing[copperIdField] = Array.from(
            new Set([
              ...(existing[copperIdField] ?? []),
              getPrimaryId(copperElement),
            ]),
          )
        } else {
          errors.set(errorId, {
            type: "pcb_keepout_overlap_warning",
            warning_type: "pcb_keepout_overlap_warning",
            pcb_keepout_overlap_warning_id: `pcb_keepout_overlap_warning_${errorId}`,
            pcb_keepout_id: keepout.pcb_keepout_id,
            message: `Copper for ${getReadableCopperName(circuitJson, copperElement)} overlaps advisory PCB keepout "${getReadableNameForElementId(circuitJson, keepout.pcb_keepout_id)}"`,
            ...(copperComponentId
              ? { pcb_component_ids: [copperComponentId] }
              : {}),
            [copperIdField]: [getPrimaryId(copperElement)],
            subcircuit_id: copperElement.subcircuit_id ?? keepout.subcircuit_id,
          })
        }
        continue
      }
      if (errors.has(errorId)) continue

      errors.set(errorId, {
        type: "pcb_placement_error",
        pcb_placement_error_id: errorId,
        error_type: "pcb_placement_error",
        message: `Copper for ${getReadableCopperName(
          circuitJson,
          copperElement,
        )} overlaps ${
          keepout.description
            ? `PCB keepout "${keepout.description}"`
            : "a PCB keepout"
        }`,
        subcircuit_id: copperElement.subcircuit_id ?? keepout.subcircuit_id,
      })
    }
  }

  const copperPours = cju(circuitJson).pcb_copper_pour.list() as PcbCopperPour[]
  if (copperPours.length > 0) {
    const pourPolygons = copperPours.map((pour) => ({
      pour,
      polygon: getPourPolygon(pour),
    }))
    for (const keepout of keepouts) {
      const keepoutPolygon = getKeepoutPolygon(keepout)
      if (keepoutPolygon.isEmpty()) continue

      for (const { pour, polygon: pourPolygon } of pourPolygons) {
        if (!keepout.layers.includes(pour.layer)) continue
        const overlapCenter = getPolygonOverlapCenter(
          pourPolygon,
          keepoutPolygon,
        )
        if (!overlapCenter) continue

        const errorId = `copper_over_keepout_${pour.pcb_copper_pour_id}_${keepout.pcb_keepout_id}`
        if (errors.has(errorId)) continue

        const pourName = getReadableNameForElementId(
          circuitJson,
          pour.pcb_copper_pour_id,
        )
        if (keepout.warning_only) {
          errors.set(errorId, {
            type: "pcb_keepout_overlap_warning",
            warning_type: "pcb_keepout_overlap_warning",
            pcb_keepout_overlap_warning_id: `pcb_keepout_overlap_warning_${errorId}`,
            pcb_keepout_id: keepout.pcb_keepout_id,
            message: `Copper for ${pourName} overlaps advisory PCB keepout "${getReadableNameForElementId(circuitJson, keepout.pcb_keepout_id)}"`,
            center: overlapCenter,
            subcircuit_id: pour.subcircuit_id ?? keepout.subcircuit_id,
          })
        } else {
          errors.set(errorId, {
            type: "pcb_placement_error",
            pcb_placement_error_id: errorId,
            error_type: "pcb_placement_error",
            message: `Copper for ${pourName} overlaps ${
              keepout.description
                ? `PCB keepout "${keepout.description}"`
                : "a PCB keepout"
            }`,
            subcircuit_id: pour.subcircuit_id ?? keepout.subcircuit_id,
          })
        }
      }
    }
  }

  return [...errors.values()]
}
