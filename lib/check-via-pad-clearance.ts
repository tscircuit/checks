import { cju, getPrimaryId } from "@tscircuit/circuit-json-util"
import { jlcMinTolerances } from "@tscircuit/jlcpcb-manufacturing-specs"
import type {
  AnyCircuitElement,
  PcbPadPadClearanceError,
  PcbVia,
} from "circuit-json"
import {
  ConnectivityMap,
  getFullConnectivityMapFromCircuitJson,
} from "circuit-json-to-connectivity-map"
import { formatMm } from "format-si-unit"
import { SpatialObjectIndex } from "lib/data-structures/SpatialIndex"
import { EPSILON, getBoardDrcValue, getPcbBoard } from "lib/drc-defaults"
import { getReadableNameForElementId as getReadableNameForElement } from "lib/util/get-readable-names"
import { getLayersOfPcbElement } from "lib/util/getLayersOfPcbElement"
import {
  type PadElement,
  getPadBounds,
  getPadToPadGap,
  getPads,
  getViaPadClearanceCenter,
} from "./check-pad-clearance/common"

type SourcePortId = string
type PcbPortId = string
type SubcircuitConnectivityKey = string

export function checkViaPadClearance(
  circuitJson: AnyCircuitElement[],
  {
    connMap,
    minClearance,
  }: { connMap?: ConnectivityMap; minClearance?: number } = {},
): PcbPadPadClearanceError[] {
  const vias: PcbVia[] = cju(circuitJson).pcb_via.list()
  const pads = getPads(circuitJson)
  if (vias.length === 0 || pads.length === 0) return []

  const board = getPcbBoard(circuitJson)
  const requiredClearance =
    minClearance ??
    getBoardDrcValue(board, "min_via_edge_to_pad_edge_clearance") ??
    getBoardDrcValue(board, "min_pad_edge_to_pad_edge_clearance") ??
    jlcMinTolerances.min_pad_edge_to_pad_edge_clearance!
  connMap ??= getFullConnectivityMapFromCircuitJson(circuitJson)
  const useCircuitConnectivityKeys = connMap instanceof ConnectivityMap
  const sourcePortConnectivityKey = new Map<
    SourcePortId,
    SubcircuitConnectivityKey
  >()
  const pcbPortConnectivityKey = new Map<PcbPortId, SubcircuitConnectivityKey>()
  if (useCircuitConnectivityKeys) {
    for (const sourcePort of cju(circuitJson).source_port.list()) {
      if (sourcePort.subcircuit_connectivity_map_key) {
        sourcePortConnectivityKey.set(
          sourcePort.source_port_id,
          sourcePort.subcircuit_connectivity_map_key,
        )
      }
    }
    for (const pcbPort of cju(circuitJson).pcb_port.list()) {
      const connectivityKey = pcbPort.source_port_id
        ? sourcePortConnectivityKey.get(pcbPort.source_port_id)
        : undefined
      if (connectivityKey) {
        pcbPortConnectivityKey.set(pcbPort.pcb_port_id, connectivityKey)
      }
    }
  }

  const padIndex = new SpatialObjectIndex<PadElement>({
    objects: pads,
    getBounds: getPadBounds,
    getId: getPrimaryId,
  })
  const errors: PcbPadPadClearanceError[] = []

  for (const via of vias) {
    const nearbyPads = padIndex.getObjectsInBounds(
      getPadBounds(via),
      requiredClearance,
    )
    const viaConnectedIds = [via.pcb_via_id, ...(via.pcb_port_ids ?? [])]

    for (const pad of nearbyPads) {
      const padId = getPrimaryId(pad)
      if (
        !getLayersOfPcbElement(via).some((layer) =>
          getLayersOfPcbElement(pad).includes(layer),
        )
      ) {
        continue
      }
      if (
        viaConnectedIds.some((viaConnectedId) =>
          connMap.areIdsConnected(viaConnectedId, padId),
        )
      ) {
        continue
      }
      if (
        useCircuitConnectivityKeys &&
        via.subcircuit_connectivity_map_key &&
        pad.pcb_port_id &&
        (!via.subcircuit_id ||
          !pad.subcircuit_id ||
          via.subcircuit_id === pad.subcircuit_id) &&
        pcbPortConnectivityKey.get(pad.pcb_port_id) ===
          via.subcircuit_connectivity_map_key
      ) {
        continue
      }

      const gap = getPadToPadGap(via, pad)
      if (gap + EPSILON >= requiredClearance) continue

      errors.push({
        type: "pcb_pad_pad_clearance_error",
        pcb_pad_pad_clearance_error_id: `via_pad_clearance_${via.pcb_via_id}_${padId}`,
        error_type: "pcb_pad_pad_clearance_error",
        message: `Via ${getReadableNameForElement(circuitJson, via.pcb_via_id)} and pad ${getReadableNameForElement(circuitJson, padId)} are too close (clearance: ${formatMm(gap)}, minimum: ${formatMm(requiredClearance)})`,
        pcb_pad_ids: [via.pcb_via_id, padId],
        minimum_clearance: requiredClearance,
        actual_clearance: gap,
        center: getViaPadClearanceCenter(via, pad),
      })
    }
  }

  return errors
}
