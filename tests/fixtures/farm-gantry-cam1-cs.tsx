type Terminal = { x: number; y: number; pcb_port_id: string }
type Request = { connections: { name: string; pointsToConnect: Terminal[] }[] }

// Reproduce the farm Route 04 through-obstacle result without depending on
// a solver version or seed. Core converts the handoff into a through_pad.
function replayCameraRoute(connected: boolean) {
  return async ({ connections: [net] }: Request) => {
    const [header, camera, pullUp] = [...net.pointsToConnect].sort(
      (a, b) => b.y - a.y || a.x - b.x,
    )
    const handoff = {
      x: header.x + (connected ? 0.5 : 0.8999982),
      y: header.y - 0.7154984,
    }
    const wire = (
      { x, y }: { x: number; y: number },
      layer: "top" | "inner2",
      width = 0.15,
    ) => ({ route_type: "wire", layer, x, y, width })
    const traces = [
      {
        type: "pcb_trace",
        pcb_trace_id: "pcb_trace_camera",
        connection_name: net.name,
        route: [
          { ...wire(camera, "inner2"), start_pcb_port_id: camera.pcb_port_id },
          wire({ x: camera.x - 0.7154984, y: handoff.y }, "inner2"),
          wire(handoff, "inner2"),
          {
            route_type: "through_obstacle",
            start: handoff,
            end: handoff,
            from_layer: "inner2",
            to_layer: "top",
            width: 0.15,
          },
          wire(handoff, "top"),
          wire({ x: handoff.x + handoff.y - pullUp.y, y: pullUp.y }, "top"),
          { ...wire(pullUp, "top"), end_pcb_port_id: pullUp.pcb_port_id },
        ],
      },
      {
        type: "pcb_trace",
        pcb_trace_id: "pcb_trace_header",
        connection_name: net.name,
        route: [
          {
            ...wire(header, "inner2", 0.25),
            start_pcb_port_id: header.pcb_port_id,
          },
          {
            ...wire(camera, "inner2", 0.25),
            end_pcb_port_id: camera.pcb_port_id,
          },
        ],
      },
    ]
    let finish: (event: { traces: typeof traces }) => void
    return {
      on(event: string, handler: typeof finish) {
        if (event === "complete") finish = handler
      },
      start() {
        finish({ traces })
      },
      stop() {},
    }
  }
}

export default function FarmGantryCam1Cs({
  connected = false,
}: { connected?: boolean } = {}) {
  return (
    <board
      width={9}
      height={6}
      layers={4}
      schematicDisabled
      autorouter={{ algorithmFn: replayCameraRoute(connected) }}
    >
      <net name="CAM1_CS" />
      <chip
        name="J102"
        pinLabels={{ pin19: "GP17" }}
        pcbX={-2.5}
        pcbY={1}
        footprint={
          <footprint>
            <platedhole
              shape="circle"
              outerDiameter={1.7999964}
              holeDiameter={1.1999976}
              portHints={["19"]}
            />
            <silkscreentext text="J102.19" pcbY={1.4} fontSize={0.35} />
          </footprint>
        }
      />
      <chip
        name="J103"
        pinLabels={{ pin6: "nCS" }}
        pcbX={2.5}
        pcbY={1}
        footprint={
          <footprint>
            <platedhole
              shape="circle"
              outerDiameter={1.499997}
              holeDiameter={0.9000236}
              portHints={["6"]}
            />
            <silkscreentext text="J103.6" pcbY={1.4} fontSize={0.35} />
          </footprint>
        }
      />
      <resistor
        name="R101"
        resistance="10k"
        pcbX={1.5}
        pcbY={-1.5}
        footprint="0603"
      />
      <trace from="J102.GP17" to="net.CAM1_CS" />
      <trace from="J103.nCS" to="net.CAM1_CS" />
      <trace from="R101.1" to="net.CAM1_CS" />
    </board>
  )
}
