import {
  type AnyCircuitElement,
  type SourceComponentMisconfiguredError,
  type SourcePort,
  source_component_misconfigured_error,
} from "circuit-json"
import { getReadableNameForSourcePort } from "./util/get-readable-names"

/**
 * A no-connect flag applies to the physical terminal. A connection inside
 * the package, or a trace on a sibling pin, is not an external wire here.
 */
export function checkDoNotConnectPins(
  circuitJson: AnyCircuitElement[],
): SourceComponentMisconfiguredError[] {
  const marked = new Map<string, SourcePort>()
  const components = new Map<string, AnyCircuitElement>()
  for (const element of circuitJson) {
    if (element.type === "source_port" && element.do_not_connect) {
      marked.set(element.source_port_id, element)
    }
    if (element.type === "source_component") {
      components.set(element.source_component_id, element)
    }
  }

  const errors: SourceComponentMisconfiguredError[] = []
  for (const trace of circuitJson) {
    if (marked.size === 0) break
    if (trace.type !== "source_trace") continue
    const ports = trace.connected_source_port_ids ?? []
    // Repeated occurrences of one endpoint do not establish a connection.
    if (
      !trace.connected_source_net_ids?.length &&
      !ports.some((id) => id !== ports[0])
    ) {
      continue
    }

    for (const id of ports) {
      const port = marked.get(id)
      if (!port) continue
      marked.delete(id)
      const component = port.source_component_id
        ? components.get(port.source_component_id)
        : undefined
      const name = getReadableNameForSourcePort(
        component ? [component] : [],
        port,
      )
      errors.push(
        source_component_misconfigured_error.parse({
          type: "source_component_misconfigured_error",
          message: `${name} is marked no-connect but has an external connection. Remove the trace or clear the no-connect flag.`,
          source_component_ids: port.source_component_id
            ? [port.source_component_id]
            : [],
          source_port_ids: [id],
          is_fatal: false,
        }),
      )
    }
  }
  return errors
}
