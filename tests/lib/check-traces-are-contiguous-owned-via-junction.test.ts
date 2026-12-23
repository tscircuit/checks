import { expect, test } from "bun:test"
import type { AnyCircuitElement, PcbTrace } from "circuit-json"
import { checkTracesAreContiguous } from "lib/check-traces-are-contiguous/check-traces-are-contiguous"

const owner: PcbTrace = {
  type: "pcb_trace",
  pcb_trace_id: "owner",
  source_trace_id: "owner_source",
  route: [
    { route_type: "wire", x: 0.85, y: 0, layer: "inner2", width: 0.1 },
    { route_type: "wire", x: 1, y: 0, layer: "inner2", width: 0.1 },
    { route_type: "via", x: 1, y: 0, from_layer: "inner2", to_layer: "bottom" },
    { route_type: "wire", x: 1, y: 0, layer: "bottom", width: 0.1 },
    { route_type: "wire", x: 2, y: 0, layer: "bottom", width: 0.1 },
  ],
}

const circuit: AnyCircuitElement[] = [
  {
    type: "pcb_board",
    pcb_board_id: "board",
    center: { x: 1, y: 0 },
    width: 5,
    height: 3,
    thickness: 1.6,
    material: "fr4",
    num_layers: 4,
  },
  {
    type: "source_net",
    source_net_id: "net",
    name: "SIGNAL",
    member_source_group_ids: [],
  },
  {
    type: "source_trace",
    source_trace_id: "owner_source",
    connected_source_port_ids: [],
    connected_source_net_ids: ["net"],
  },
  {
    type: "source_trace",
    source_trace_id: "branch_source",
    connected_source_port_ids: [],
    connected_source_net_ids: ["net"],
  },
  {
    type: "pcb_smtpad",
    pcb_smtpad_id: "owner_pad",
    pcb_port_id: "owner_port",
    shape: "rect",
    x: 2,
    y: 0,
    width: 0.3,
    height: 0.3,
    layer: "bottom",
  },
  {
    type: "pcb_smtpad",
    pcb_smtpad_id: "branch_pad",
    pcb_port_id: "branch_port",
    shape: "rect",
    x: 0,
    y: 0,
    width: 0.3,
    height: 0.3,
    layer: "inner1",
  },
  owner,
  {
    type: "pcb_trace",
    pcb_trace_id: "branch",
    source_trace_id: "branch_source",
    route: [
      { route_type: "wire", x: 0, y: 0, layer: "inner1", width: 0.08 },
      { route_type: "wire", x: 0.85, y: 0, layer: "inner1", width: 0.08 },
    ],
  },
  {
    type: "pcb_via",
    pcb_via_id: "junction",
    pcb_trace_id: "owner",
    x: 1,
    y: 0,
    hole_diameter: 0.15,
    outer_diameter: 0.35,
    layers: ["top", "inner1", "inner2", "bottom"],
  },
]

const ownerHasDisconnectedStart = (elements: AnyCircuitElement[]): boolean =>
  checkTracesAreContiguous(elements).some(
    (error) => error.pcb_trace_error_id === "disconnected_endpoint_owner_start",
  )

test("an owned via can join an endpoint to independent copper on another physical layer", (): void => {
  // Reduced from the complete H616 board: both wire caps enter one barrel,
  // while their center lines lie on different inner layers.
  const original = structuredClone(circuit)
  expect(checkTracesAreContiguous(circuit)).toEqual([])
  expect(circuit).toEqual(original)
  expect(
    ownerHasDisconnectedStart(
      circuit.filter(
        (element) =>
          element.type !== "pcb_trace" || element.pcb_trace_id !== "branch",
      ),
    ),
  ).toBe(true)
  expect(
    ownerHasDisconnectedStart(
      circuit.map((element) =>
        element.type === "source_trace" &&
        element.source_trace_id === "branch_source"
          ? { ...element, connected_source_net_ids: ["foreign"] }
          : element,
      ),
    ),
  ).toBe(true)
  expect(
    ownerHasDisconnectedStart(
      circuit.map((element) =>
        element.type === "pcb_via"
          ? { ...element, layers: ["inner2", "bottom"] }
          : element,
      ),
    ),
  ).toBe(true)
  expect(
    ownerHasDisconnectedStart(
      circuit.map((element) =>
        element.type === "pcb_trace" && element.pcb_trace_id === "branch"
          ? {
              ...element,
              route: element.route.map((point) =>
                point.route_type === "wire" && point.x > 0
                  ? { ...point, x: 0.7 }
                  : point,
              ),
            }
          : element,
      ),
    ),
  ).toBe(true)
  expect(
    ownerHasDisconnectedStart(
      circuit.map((element) =>
        element === owner
          ? {
              ...owner,
              route: owner.route.map((point, index) =>
                index === 0 && point.route_type === "wire"
                  ? { ...point, x: 0.7 }
                  : point,
              ),
            }
          : element,
      ),
    ),
  ).toBe(true)
})
