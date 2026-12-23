import type { PcbTrace } from "circuit-json"

export interface ResolvedRouteVia {
  routeIndex: number
  x: number
  y: number
  diameter: number
  layers: string[]
}

const CONTACT_EPSILON = 1e-9

export function findViaToViaSelfShort({
  trace,
  vias,
}: {
  trace: PcbTrace
  vias: ResolvedRouteVia[]
}): { x: number; y: number } | null {
  for (let i = 0; i < vias.length; i++) {
    const viaA = vias[i]!
    const radiusA = viaA.diameter / 2
    for (let j = i + 1; j < vias.length; j++) {
      const viaB = vias[j]!
      if (!viaA.layers.some((layer) => viaB.layers.includes(layer))) continue

      const radiusB = viaB.diameter / 2
      const dx = viaB.x - viaA.x
      const dy = viaB.y - viaA.y
      const distance = Math.hypot(dx, dy)
      if (distance - (radiusA + radiusB) > CONTACT_EPSILON) continue

      let leavesViaCopper = false
      for (let k = viaA.routeIndex + 1; k < viaB.routeIndex; k++) {
        const point = trace.route[k]!
        if (point.route_type !== "wire" && point.route_type !== "via") continue
        if (
          Math.hypot(point.x - viaA.x, point.y - viaA.y) >
            radiusA + CONTACT_EPSILON &&
          Math.hypot(point.x - viaB.x, point.y - viaB.y) >
            radiusB + CONTACT_EPSILON
        ) {
          leavesViaCopper = true
          break
        }
        if (k + 1 < viaB.routeIndex) {
          const next = trace.route[k + 1]!
          if (
            point.route_type === "wire" &&
            next.route_type === "wire" &&
            point.layer === next.layer
          ) {
            const midX = (point.x + next.x) / 2
            const midY = (point.y + next.y) / 2
            if (
              Math.hypot(midX - viaA.x, midY - viaA.y) >
                radiusA + CONTACT_EPSILON &&
              Math.hypot(midX - viaB.x, midY - viaB.y) >
                radiusB + CONTACT_EPSILON
            ) {
              leavesViaCopper = true
              break
            }
          }
        }
      }
      if (!leavesViaCopper) continue

      if (distance <= CONTACT_EPSILON) {
        return { x: viaA.x, y: viaA.y }
      }
      const overlapStart = Math.max(-radiusA, distance - radiusB)
      const overlapEnd = Math.min(radiusA, distance + radiusB)
      const t = (overlapStart + overlapEnd) / 2
      return {
        x: viaA.x + (dx / distance) * t,
        y: viaA.y + (dy / distance) * t,
      }
    }
  }
  return null
}
