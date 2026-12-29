import { cju, getPrimaryId } from "@tscircuit/circuit-json-util"
import type {
  AnyCircuitElement,
  PCBKeepout,
  PcbPlacementError,
  PcbKeepoutOverlapWarning,
} from "circuit-json"
import {
  type PadClearanceElement,
  getPadToPadGap,
} from "./check-pad-clearance/common"
import { EPSILON } from "./drc-defaults"
import { getBoardOwnerResolver } from "./util/get-board-owner-resolver"
import {
  getPlacementCopper,
  type PlacementCopper,
} from "./util/get-placement-copper"
import {
  getReadableNameForComponent,
  getReadableNameForElementId,
  getReadableNameForTrace,
} from "./util/get-readable-names"
import { getLayersOfPcbElement } from "./util/getLayersOfPcbElement"

const getErrorOwnerId = (copper: PadClearanceElement) =>
  "pcb_component_id" in copper && copper.pcb_component_id
    ? copper.pcb_component_id
    : getPrimaryId(copper)

const getReadableCopperName = (
  circuitJson: AnyCircuitElement[],
  { element: copper, routeTraceId }: PlacementCopper,
) => {
  if (routeTraceId)
    return `via on ${getReadableNameForTrace(circuitJson, routeTraceId)}`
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

  const getBoardOwner = getBoardOwnerResolver(circuitJson)
  const copper = getPlacementCopper(circuitJson, getBoardOwner)
  const errors = new Map<string, PcbPlacementError | PcbKeepoutOverlapWarning>()

  for (const keepout of keepouts) {
    const keepoutBoardId = getBoardOwner(keepout)
    const excludedComponentIds = new Set(
      keepout.excluded_pcb_component_ids ?? [],
    )

    for (const entry of copper) {
      const { element: copperElement, boardId, routeTraceId } = entry
      if (boardId && keepoutBoardId && boardId !== keepoutBoardId) continue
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
        const copperId = routeTraceId ?? getPrimaryId(copperElement)
        const copperIdField = routeTraceId
          ? "pcb_trace_ids"
          : copperElement.type === "pcb_smtpad"
            ? "pcb_smtpad_ids"
            : copperElement.type === "pcb_plated_hole"
              ? "pcb_plated_hole_ids"
              : "pcb_via_ids"
        const existing = errors.get(errorId)
        if (existing?.type === "pcb_keepout_overlap_warning") {
          existing[copperIdField] = Array.from(
            new Set([...(existing[copperIdField] ?? []), copperId]),
          )
        } else {
          errors.set(errorId, {
            type: "pcb_keepout_overlap_warning",
            warning_type: "pcb_keepout_overlap_warning",
            pcb_keepout_overlap_warning_id: `pcb_keepout_overlap_warning_${errorId}`,
            pcb_keepout_id: keepout.pcb_keepout_id,
            message: `Copper for ${getReadableCopperName(circuitJson, entry)} overlaps advisory PCB keepout "${getReadableNameForElementId(circuitJson, keepout.pcb_keepout_id)}"`,
            ...(copperComponentId
              ? { pcb_component_ids: [copperComponentId] }
              : {}),
            [copperIdField]: [copperId],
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
        message: `Copper for ${getReadableCopperName(circuitJson, entry)} overlaps ${
          keepout.description
            ? `PCB keepout "${keepout.description}"`
            : "a PCB keepout"
        }`,
        subcircuit_id: copperElement.subcircuit_id ?? keepout.subcircuit_id,
      })
    }
  }

  return [...errors.values()]
}
