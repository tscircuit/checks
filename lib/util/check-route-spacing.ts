import type { SourceBusTraceSpacing } from "circuit-json"
import type { RouteSegment } from "./measure-route"
type Interval = [number, number]
type Point = { x: number; y: number }
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y
const subtract = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })

/** On each interval the vector from the nearest point of b to a(t)
 * is affine. Break where the projection passes an endpoint of b. */
function projectedRanges(
  a: RouteSegment,
  b: RouteSegment,
  visit: (
    lo: number,
    hi: number,
    base: Point,
    velocity: Point,
    start: number,
    slope: number,
  ) => void,
) {
  const v = subtract(a.b, a.a),
    u = subtract(b.b, b.a),
    d = subtract(a.a, b.a)
  const uu = dot(u, u)
  if (uu === 0) return
  const start = dot(d, u) / uu,
    slope = dot(v, u) / uu
  const cuts = [0, 1]
  if (Math.abs(slope) > 1e-15)
    for (const t of [-start / slope, (1 - start) / slope])
      if (t > 0 && t < 1) cuts.push(t)
  cuts.sort((x, y) => x - y)
  for (let i = 0; i < cuts.length - 1; i++) {
    const lo = cuts[i]!,
      hi = cuts[i + 1]!,
      projection = start + (slope * (lo + hi)) / 2
    let base = d,
      velocity = v
    if (projection >= 1) base = subtract(a.a, b.b)
    else if (projection > 0) {
      base = { x: d.x - u.x * start, y: d.y - u.y * start }
      velocity = { x: v.x - u.x * slope, y: v.y - u.y * slope }
    }
    visit(lo, hi, base, velocity, start, slope)
  }
}

/** Exact parametric intervals where a line lies inside another line's capsule.
 * Splitting at projection endpoints handles crossings and diagonal segments,
 * without sampling that can miss brief clearance violations. */
export function capsuleIntervals(
  a: RouteSegment,
  b: RouteSegment,
  radius: number,
): Interval[] {
  const intervals: Interval[] = []
  projectedRanges(a, b, (lo, hi, base, velocity) => {
    const A = dot(velocity, velocity),
      B = 2 * dot(base, velocity),
      C = dot(base, base) - radius * radius
    if (A < 1e-20) {
      if (C < -1e-12) intervals.push([lo, hi])
      return
    }
    const discriminant = B * B - 4 * A * C
    if (discriminant <= 0) return
    const root = Math.sqrt(discriminant)
    const from = Math.max(lo, (-B - root) / (2 * A)),
      to = Math.min(hi, (-B + root) / (2 * A))
    if (to - from > 1e-10) intervals.push([from, to])
  })
  return intervals
}
export const unionLength = (intervals: Interval[]) => {
  intervals.sort((a, b) => a[0] - b[0])
  let total = 0,
    last = -1
  for (const [from, to] of intervals) {
    total += Math.max(0, to - Math.max(from, last))
    last = Math.max(last, to)
  }
  return total
}

/** Minimum Euclidean centerline separation in board-world XY mm. */
export function segmentSeparation(a: RouteSegment, b: RouteSegment): number {
  const cross = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const overlap = (p: number, q: number, r: number, s: number) =>
    Math.max(Math.min(p, q), Math.min(r, s)) <=
    Math.min(Math.max(p, q), Math.max(r, s))
  if (
    overlap(a.a.x, a.b.x, b.a.x, b.b.x) &&
    overlap(a.a.y, a.b.y, b.a.y, b.b.y) &&
    cross(a.a, a.b, b.a) * cross(a.a, a.b, b.b) <= 0 &&
    cross(b.a, b.b, a.a) * cross(b.a, b.b, a.b) <= 0
  )
    return 0
  const pointDistance = (p: Point, segment: RouteSegment) => {
    const dx = segment.b.x - segment.a.x,
      dy = segment.b.y - segment.a.y
    const lengthSquared = dx * dx + dy * dy
    const t = lengthSquared
      ? Math.max(
          0,
          Math.min(
            1,
            ((p.x - segment.a.x) * dx + (p.y - segment.a.y) * dy) /
              lengthSquared,
          ),
        )
      : 0
    return Math.hypot(p.x - segment.a.x - t * dx, p.y - segment.a.y - t * dy)
  }
  return Math.min(
    pointDistance(a.a, b),
    pointDistance(a.b, b),
    pointDistance(b.a, a),
    pointDistance(b.b, a),
  )
}

function narrowFirst(s: RouteSegment): RouteSegment {
  const p = s.profile
  if (!p || p.start <= p.end) return s
  return {
    ...s,
    a: s.b,
    b: s.a,
    profile: { start: p.end, end: p.start, quadratic: p.quadratic },
  }
}

function localWidth(s: RouteSegment, t: number) {
  const p = s.profile
  if (!p || t === 1) return s.width
  return p.start + (p.end - p.start) * (p.quadratic ? t * t : t)
}

/** A violation exists iff either wire's own width requires more than the
 * distance to its nearest point on the other wire. Test both directions.
 * Report distance and threshold at the same pair of points. */
export function spacingViolation(
  first: RouteSegment,
  second: RouteSegment,
  spacing: SourceBusTraceSpacing,
  epsilon: number,
) {
  if (typeof spacing === "number" || (!first.profile && !second.profile)) {
    const required =
      typeof spacing === "number"
        ? spacing
        : spacing.width_multiplier * Math.max(first.width, second.width)
    if (capsuleIntervals(first, second, required - epsilon).length)
      return { actual: segmentSeparation(first, second), required }
    return
  }
  // A repeated vertex (common at vias) has no planar run. Check here
  // so the spatial index keeps its original order for fixed-distance rules.
  if (
    (first.a.x === first.b.x && first.a.y === first.b.y) ||
    (second.a.x === second.b.x && second.a.y === second.b.y)
  )
    return
  const factor = spacing.width_multiplier
  let best: { actual: number; required: number } | undefined
  const inspect = (a: RouteSegment, b: RouteSegment) => {
    const narrow = a.profile?.start ?? a.width
    const r = factor * narrow - epsilon
    const k = factor * (a.width - narrow)
    projectedRanges(a, b, (lo, hi, base, velocity, start, slope) => {
      const check = (t: number) => {
        const u = Math.max(0, Math.min(1, start + t * slope))
        const required = factor * Math.max(localWidth(a, t), localWidth(b, u))
        const actual = Math.hypot(
          base.x + t * velocity.x,
          base.y + t * velocity.y,
        )
        if (!(actual < required - epsilon)) return
        if (
          !best ||
          actual < best.actual - epsilon ||
          (Math.abs(actual - best.actual) <= epsilon &&
            required > best.required)
        )
          best = { actual, required }
      }
      check(lo)
      check(hi)
      // Between the boundaries minimize squared distance minus squared
      // radius. For a linear profile the radius is r + k*t.
      const A = dot(velocity, velocity)
      const B = dot(base, velocity)
      if (!a.profile?.quadratic) {
        const curvature = A - k * k
        if (curvature <= 0) return
        const t = (r * k - B) / curvature
        if (lo < t && t < hi) check(t)
        return
      }

      // From the narrow end a quadratic taper has radius r + k*t².
      // Half the derivative is B + m*t - n*t³. Only its increasing
      // branch can yield an interior minimum. Bisect that single root.
      const m = A - 2 * r * k
      const n = 2 * k * k
      if (m <= 0) return
      const derivative = (t: number) => B + t * (m - n * t * t)
      let left = lo
      let right = Math.min(hi, Math.sqrt(m / (3 * n)))
      if (right <= left || derivative(left) >= 0 || derivative(right) <= 0)
        return
      for (let i = 0; i < 54; i++) {
        const mid = (left + right) / 2
        if (derivative(mid) > 0) right = mid
        else left = mid
      }
      check((left + right) / 2)
    })
  }
  const a = narrowFirst(first)
  const b = narrowFirst(second)
  inspect(a, b)
  inspect(b, a)
  return best
}
