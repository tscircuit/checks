import type { SourceComponentBase, SourceNet } from "circuit-json"
import { containsCircuitJsonId } from "../util/get-readable-names"

export function readableName(
  fallback: string,
  element?: SourceComponentBase | SourceNet,
) {
  if (!element?.name || containsCircuitJsonId(element.name)) return fallback
  const id =
    element.type === "source_net"
      ? element.source_net_id
      : element.source_component_id
  return id && element.name.includes(id) ? fallback : element.name
}
