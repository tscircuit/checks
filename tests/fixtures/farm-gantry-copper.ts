import type { AnyCircuitElement } from "circuit-json"

// Reduced from two four-layer farming gantry routes. Keep all coordinates,
// widths, layer changes and duplicate points from the selected PCB traces.
const layers = ["top", "inner1", "inner2", "bottom"]
const board = {
  type: "pcb_board",
  pcb_board_id: "pcb_board_0",
  center: { x: 0, y: 0 },
  width: 190,
  height: 100,
  num_layers: 4,
  thickness: 1.6,
  material: "fr4",
}
const port = (id: number) => `pcb_port_${id}`
const sourcePort = (id: number) => `source_port_${id}`
const sourceTrace = (id: number) => `source_trace_${id}`

const headerPad = { outer_diameter: 1.7999964, hole_diameter: 1.1999976 }
const cameraPad = { outer_diameter: 1.499997, hole_diameter: 0.9000236 }

function terminal(
  id: number,
  ref: string,
  name: string,
  pin: number,
  x: number,
  y: number,
  pad?: typeof headerPad,
) {
  const source_component_id = `source_component_${ref}`
  const pcb_component_id = `pcb_component_${ref}`
  const location = { pcb_port_id: port(id), pcb_component_id, x, y }
  return [
    {
      type: "source_port",
      source_port_id: sourcePort(id),
      source_component_id,
      name,
      pin_number: pin,
    },
    {
      type: "pcb_port",
      source_port_id: sourcePort(id),
      ...location,
      layers: pad ? layers : ["top"],
    },
    pad
      ? {
          type: "pcb_plated_hole",
          pcb_plated_hole_id: `pcb_plated_hole_${id}`,
          ...location,
          layers,
          shape: "circle",
          ...pad,
        }
      : {
          type: "pcb_smtpad",
          pcb_smtpad_id: `pcb_smtpad_${id}`,
          ...location,
          layer: "top",
          shape: "rect",
          width: 0.8064754,
          height: 0.8640064,
        },
  ]
}
const component = (name: string) => ({
  type: "source_component",
  source_component_id: `source_component_${name}`,
  name,
  ftype: name.startsWith("R") ? "simple_resistor" : "simple_chip",
})
const source = (
  id: number,
  ports: number[],
  display_name: string,
  net?: number,
) => ({
  type: "source_trace",
  display_name,
  source_trace_id: sourceTrace(id),
  connected_source_port_ids: ports.map(sourcePort),
  connected_source_net_ids: net ? [`source_net_${net}`] : [],
})

type Layer = "top" | "inner2"
const wire = (layer: Layer, x: number, y: number, width: number) => ({
  route_type: "wire",
  layer,
  x,
  y,
  width,
})
const through = (
  start_layer: Layer,
  end_layer: Layer,
  x: number,
  y: number,
  width: number,
) => ({
  route_type: "through_pad",
  start: { x, y },
  end: { x, y },
  start_layer,
  end_layer,
  width,
})
const via = (from_layer: Layer, to_layer: Layer, x: number, y: number) => ({
  route_type: "via",
  from_layer,
  to_layer,
  x,
  y,
  via_diameter: 0.65,
  via_hole_diameter: 0.3,
})

function trace(
  pcb_trace_id: string,
  id: number,
  from: number,
  to: number,
  route: Array<ReturnType<typeof wire | typeof through | typeof via>>,
) {
  Object.assign(route[0], { start_pcb_port_id: port(from) })
  Object.assign(route.at(-1)!, { end_pcb_port_id: port(to) })
  return {
    type: "pcb_trace",
    pcb_trace_id,
    source_trace_id: sourceTrace(id),
    route,
  }
}

const camera = [
  board,
  { type: "source_net", source_net_id: "source_net_24", name: "CAM1_CS" },
  ...["J102", "J103", "R101"].map(component),
  ...terminal(142, "J102", "GP17", 19, -47.209999999999994, -7, headerPad),
  ...terminal(153, "J103", "nCS", 6, -30.99999, -11, cameraPad),
  ...terminal(163, "R101", "pin1", 1, -30.753364, -16.6),
  source(116, [142], ".J102 > .pin19 to net.CAM1_CS", 24),
  source(127, [153], ".J103 > .pin6 to net.CAM1_CS", 24),
  source(136, [163], ".R101 > .pin1 to net.CAM1_CS", 24),
]

// Both endpoints touch pads, but the transition misses the circular J102.19
// pad by 0.174756 mm after accounting for the 0.075 mm endcap radius.
export const camera04 = [
  ...camera,
  trace("source_net_24_mst0_0", 127, 153, 163, [
    wire("inner2", -30.99999, -11, 0.15),
    wire("inner2", -42.94334158067425, -11, 0.15),
    wire("inner2", -46.16530869939813, -7.778032881276121, 0.15),
    wire("inner2", -46.24746731872387, -7.778032881276121, 0.15),
    wire("inner2", -46.310001799999995, -7.715498399999999, 0.15),
    through("inner2", "top", -46.310001799999995, -7.715498399999999, 0.15),
    wire("top", -46.310001799999995, -7.715498399999999, 0.15),
    wire("top", -45.87025548243122, -8.2049982, 0.15),
    wire("top", -42.743949983119855, -8.2049982, 0.15),
    wire("top", -42.669034628946974, -6.76676395735238, 0.15),
    wire("top", -46.646110697903474, -2.896442255258016, 0.15),
    wire("top", -55.48584513862747, -2.9181510706682836, 0.15),
    wire("top", -58.62510798652165, -6.0443660392698835, 0.15),
    wire("top", -58.69089298974745, -7.892702276535538, 0.15),
    wire("top", -49.83971291991619, -16.601831424534165, 0.15),
    wire("top", -30.753, -16.6, 0.15),
    wire("top", -30.753364, -16.6, 0.15),
  ]),
  trace("source_net_24_mst1_0", 116, 142, 153, [
    wire("inner2", -47.209999999999994, -7, 0.25),
    wire("inner2", -43.209999999999994, -11, 0.25),
    wire("inner2", -30.99999, -11, 0.25),
  ]),
] as AnyCircuitElement[]

// A separate top trace now reaches the pull-up and both runs cross J103.6.
export const camera10 = [
  ...camera,
  source(138, [153, 163], "J103.pin6 to R101.pin1"),
  trace("pcb_trace_63", 138, 153, 163, [
    wire("top", -30.99999, -11, 0.25),
    wire("top", -31, -11.214, 0.25),
    wire("top", -31, -11.428, 0.25),
    wire("top", -31, -11.643, 0.25),
    wire("top", -30.946, -11.853, 0.25),
    wire("top", -30.867, -12.062, 0.25),
    wire("top", -30.867, -15.939519325477454, 0.25),
    wire("top", -30.841, -15.965519325477453, 0.25),
    wire("top", -30.772389566406787, -16.167997, 0.25),
    wire("top", -30.753364, -16.6, 0.25),
  ]),
  trace("source_net_24_mst0_0", 116, 142, 153, [
    wire("inner2", -47.209999999999994, -7, 0.25),
    wire("inner2", -43.42044836330716, -10.789551636692831, 0.25),
    wire("inner2", -31.4098264968502, -10.789551636692831, 0.25),
    wire("inner2", -31.34244836330717, -10.789551636692831, 0.25),
    wire("inner2", -31.322, -10.81, 0.25),
    through("inner2", "top", -31.322, -10.81, 0.25),
    wire("top", -31.322, -10.81, 0.25),
    wire("top", -31.189999999999998, -10.81, 0.25),
    wire("top", -30.99999, -11, 0.25),
  ]),
] as AnyCircuitElement[]

// The immediate strokes miss J101.14 too. The other top trace connects R103
// to J101.14 and the next inner2 stroke overlaps that same plated barrel.
export const driveArm04 = [
  board,
  { type: "source_net", source_net_id: "source_net_7", name: "DRIVE_ARM" },
  ...["J101", "J201", "R103"].map(component),
  ...terminal(117, "J101", "GP10", 14, -59.91, -24.78, headerPad),
  ...terminal(144, "R103", "pin1", 1, -59.553363999999995, -21.1),
  ...terminal(12, "J201", "nRESET", 5, -67.73, 13, headerPad),
  ...terminal(13, "J201", "nSLEEP", 6, -65.19, 13, headerPad),
  source(100, [117], ".J101 > .pin14 to net.DRIVE_ARM", 7),
  source(118, [144], ".R103 > .pin1 to net.DRIVE_ARM", 7),
  source(30, [12], ".J201 > .pin5 to net.DRIVE_ARM", 7),
  source(26, [12, 13], ".J201 > .pin5 to .J201 > .pin6"),
  trace("pcb_trace_26", 26, 12, 13, [
    wire("top", -67.73, 13, 0.35),
    wire("top", -67.73, 13, 0.35),
    wire("top", -65.19, 13, 0.35),
    wire("top", -65.19, 13, 0.35),
  ]),
  trace("source_net_7_mst0_0", 100, 117, 144, [
    wire("top", -59.91, -24.78, 0.25),
    wire("top", -59.91, -21.457, 0.25),
    wire("top", -59.553363999999995, -21.1, 0.25),
  ]),
  trace("source_net_7_mst1_0", 118, 144, 13, [
    wire("top", -59.553363999999995, -21.1, 0.15),
    wire("top", -60.584998199999994, -22.131998199999998, 0.15),
    wire("top", -60.584998199999994, -23.8800019, 0.15),
    through("top", "inner2", -60.584998199999994, -23.8800019, 0.15),
    wire("inner2", -60.584998199999994, -23.8800019, 0.15),
    wire("inner2", -60.72056659466577, -24.015570294665775, 0.15),
    wire("inner2", -60.72056659466577, -25.988458888544805, 0.15),
    wire("inner2", -61.443261572560445, -26.81983144739406, 0.15),
    wire("inner2", -63.84284613356051, -26.81983144739406, 0.15),
    wire("inner2", -64.21, -26.2199982, 0.15),
    via("inner2", "top", -64.21, -26.2199982),
    wire("top", -64.21, -26.2199982, 0.15),
    wire("top", -64.35133284773256, -26.202667152267434, 0.15),
    wire("top", -64.37714999192215, -26.202667152267434, 0.15),
    wire("top", -64.37848283965472, -26.204, 0.15),
    wire("top", -65.764, -26.2199982, 0.15),
    via("top", "inner2", -65.764, -26.2199982),
    wire("inner2", -65.764, -26.2199982, 0.15),
    wire("inner2", -65.71889526720786, -26.29889526720786, 0.15),
    wire("inner2", -65.71889526720786, -26.402234379809375, 0.15),
    wire("inner2", -66.22501237738408, -25.9849982, 0.15),
    wire("inner2", -73.8149982, -25.9849982, 0.15),
    wire("inner2", -73.8149982, 4.434766027307873, 0.15),
    wire("inner2", -65.19, 13, 0.15),
  ]),

  ...[-64.21, -65.764].map((x, i) => ({
    type: "pcb_via",
    pcb_via_id: `pcb_via_${10 + i}`,
    pcb_trace_id: "source_net_7_mst1_0",
    x,
    y: -26.2199982,
    outer_diameter: 0.65,
    hole_diameter: 0.3,
    layers,
  })),
] as AnyCircuitElement[]
