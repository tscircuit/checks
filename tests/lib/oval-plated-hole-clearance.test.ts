import { expect, test } from "bun:test"
import type {
  AnyCircuitElement,
  PCBKeepout,
  PcbPlatedHole,
  PcbSmtPad,
  PcbTrace,
  PcbVia,
} from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { checkEachPcbTraceNonOverlapping } from "lib/check-each-pcb-trace-non-overlapping/check-each-pcb-trace-non-overlapping"
import { checkPadPadClearance } from "lib/check-pad-pad-clearance"
import { checkPadTraceClearance } from "lib/check-pad-trace-clearance"
import { checkPcbCopperOverKeepout } from "lib/check-pcb-copper-over-keepout"
import { checkViaPadClearance } from "lib/check-via-pad-clearance"
import { checkViasInPads } from "lib/check-vias-in-pads"

const makeShoulderGeometry = ({
  rx,
  ry,
  thetaRadians,
  gap,
  traceWidth,
  halfSpan,
}: {
  rx: number
  ry: number
  thetaRadians: number
  gap: number
  traceWidth: number
  halfSpan: number
}) => {
  const boundaryPoint = {
    x: rx * Math.cos(thetaRadians),
    y: ry * Math.sin(thetaRadians),
  }
  const gx = Math.cos(thetaRadians) / rx
  const gy = Math.sin(thetaRadians) / ry
  const gradLen = Math.hypot(gx, gy)
  const normal = { x: gx / gradLen, y: gy / gradLen }
  const tangent = { x: -normal.y, y: normal.x }
  const centerlineOffset = gap + traceWidth / 2
  const centerPoint = {
    x: boundaryPoint.x + normal.x * centerlineOffset,
    y: boundaryPoint.y + normal.y * centerlineOffset,
  }
  return {
    boundaryPoint,
    normal,
    tangent,
    expectedMarker: {
      x: boundaryPoint.x + normal.x * (gap / 2),
      y: boundaryPoint.y + normal.y * (gap / 2),
    },
    start: {
      x: centerPoint.x - tangent.x * halfSpan,
      y: centerPoint.y - tangent.y * halfSpan,
    },
    end: {
      x: centerPoint.x + tangent.x * halfSpan,
      y: centerPoint.y + tangent.y * halfSpan,
    },
  }
}

test("oval plated holes use elliptical copper geometry instead of stadium pill bounds", async () => {
  const ovalPad: PcbPlatedHole = {
    type: "pcb_plated_hole",
    pcb_plated_hole_id: "oval_pad",
    shape: "oval",
    x: 0,
    y: 0,
    outer_width: 4,
    outer_height: 2,
    hole_width: 2.4,
    hole_height: 0.8,
    ccw_rotation: 0,
    layers: ["top", "bottom"],
  }
  const traceWidth = 0.1
  const minClearance = 0.15
  const passingGap = 0.18

  const passingShoulder = makeShoulderGeometry({
    rx: ovalPad.outer_width / 2,
    ry: ovalPad.outer_height / 2,
    thetaRadians: Math.PI / 3,
    gap: passingGap,
    traceWidth,
    halfSpan: 0.45,
  })

  const passingTrace: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "passing_trace",
    route: [
      {
        route_type: "wire",
        ...passingShoulder.start,
        width: traceWidth,
        layer: "top",
      },
      {
        route_type: "wire",
        ...passingShoulder.end,
        width: traceWidth,
        layer: "top",
      },
    ],
  }

  // Passes 0.15 mm clearance against the oval (0.18 mm actual gap).
  expect(
    checkEachPcbTraceNonOverlapping([ovalPad, passingTrace], { minClearance }),
  ).toEqual([])
  expect(
    checkPadTraceClearance([ovalPad, passingTrace], { minClearance }),
  ).toEqual([])

  // Under a stricter 0.20 mm rule, reports the true 0.18 mm gap and midpoint marker.
  const strictErrors = checkPadTraceClearance([ovalPad, passingTrace], {
    minClearance: 0.2,
  })
  expect(strictErrors).toHaveLength(1)
  const strictError = strictErrors[0]
  const strictCenter = strictError?.center
  if (
    !strictError ||
    typeof strictCenter?.x !== "number" ||
    typeof strictCenter.y !== "number"
  ) {
    throw new Error("Expected strict clearance error with numeric center")
  }
  expect(strictError.actual_clearance).toBeCloseTo(passingGap, 3)
  const markerNormalOffset =
    (strictCenter.x - passingShoulder.boundaryPoint.x) *
      passingShoulder.normal.x +
    (strictCenter.y - passingShoulder.boundaryPoint.y) *
      passingShoulder.normal.y
  expect(markerNormalOffset).toBeCloseTo(passingGap / 2, 3)
  expect(
    Math.hypot(
      strictCenter.x - passingShoulder.expectedMarker.x,
      strictCenter.y - passingShoulder.expectedMarker.y,
    ),
  ).toBeLessThan(0.025)

  // A pill plated hole of the same 4x2 mm outer dimensions extends further at the shoulder and fails 0.15 mm.
  const pillPad: PcbPlatedHole = {
    ...ovalPad,
    pcb_plated_hole_id: "pill_pad",
    shape: "pill",
  }
  expect(
    checkPadTraceClearance([pillPad, passingTrace], { minClearance }),
  ).toHaveLength(1)

  // A close non-touching trace (0.04 mm gap on the opposite shoulder) must report
  // a clearance error rather than a false accidental-contact overlap.
  const closeGap = 0.04
  const closeShoulder = makeShoulderGeometry({
    rx: ovalPad.outer_width / 2,
    ry: ovalPad.outer_height / 2,
    thetaRadians: (2 * Math.PI) / 3,
    gap: closeGap,
    traceWidth,
    halfSpan: 0.35,
  })
  const closeTrace: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "close_trace",
    route: [
      {
        route_type: "wire",
        ...closeShoulder.start,
        width: traceWidth,
        layer: "top",
      },
      {
        route_type: "wire",
        ...closeShoulder.end,
        width: traceWidth,
        layer: "top",
      },
    ],
  }
  expect(
    checkEachPcbTraceNonOverlapping([ovalPad, closeTrace], { minClearance }),
  ).toEqual([])
  const closeErrors = checkPadTraceClearance([ovalPad, closeTrace], {
    minClearance,
  })
  expect(closeErrors).toHaveLength(1)
  expect(closeErrors[0]!.actual_clearance).toBeCloseTo(closeGap, 3)

  const board: AnyCircuitElement = {
    type: "pcb_board",
    pcb_board_id: "board",
    center: { x: 0, y: 0 },
    width: 6,
    height: 4,
    thickness: 1.6,
    num_layers: 2,
    material: "fr4",
  }
  await expect(
    convertCircuitJsonToPcbSvg(
      [board, ovalPad, passingTrace, closeTrace, ...closeErrors],
      {
        shouldDrawErrors: true,
        showErrorsInTextOverlay: true,
        includeVersion: false,
      },
    ),
  ).toMatchSvgSnapshot(import.meta.path)
})

test("rotated oval plated holes and pad/via/keepout checks respect elliptical copper", () => {
  const angleDeg = 35
  const angleRad = (angleDeg * Math.PI) / 180
  const rotate = (p: { x: number; y: number }) => ({
    x: p.x * Math.cos(angleRad) - p.y * Math.sin(angleRad),
    y: p.x * Math.sin(angleRad) + p.y * Math.cos(angleRad),
  })

  const rotatedOval: PcbPlatedHole = {
    type: "pcb_plated_hole",
    pcb_plated_hole_id: "rotated_oval",
    shape: "oval",
    x: 0,
    y: 0,
    outer_width: 4,
    outer_height: 2,
    hole_width: 2.4,
    hole_height: 0.8,
    ccw_rotation: angleDeg,
    layers: ["top", "bottom"],
  }

  const shoulder = makeShoulderGeometry({
    rx: 2,
    ry: 1,
    thetaRadians: Math.PI / 3,
    gap: 0.16,
    traceWidth: 0.1,
    halfSpan: 0.35,
  })
  const rotatedTrace: PcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "rotated_trace",
    route: [
      {
        route_type: "wire",
        ...rotate(shoulder.start),
        width: 0.1,
        layer: "top",
      },
      {
        route_type: "wire",
        ...rotate(shoulder.end),
        width: 0.1,
        layer: "top",
      },
    ],
  }
  expect(
    checkPadTraceClearance([rotatedOval, rotatedTrace], { minClearance: 0.15 }),
  ).toEqual([])
  expect(
    checkPadTraceClearance([rotatedOval, rotatedTrace], { minClearance: 0.18 }),
  ).toHaveLength(1)

  // Via, SMT pad, and keepout placed near the unrotated oval shoulder (at 0.94 mm vertical, x = 1.0 mm):
  // On the 4x2 oval, y(1.0) = sqrt(3)/2 ≈ 0.866 mm; on a 4x2 pill, y(1.0) = 1.000 mm.
  const unrotatedOval: PcbPlatedHole = {
    ...rotatedOval,
    pcb_plated_hole_id: "unrotated_oval",
    ccw_rotation: 0,
  }
  const probeCenter = {
    x: shoulder.boundaryPoint.x + shoulder.normal.x * 0.36,
    y: shoulder.boundaryPoint.y + shoulder.normal.y * 0.36,
  }
  const neighborVia: PcbVia = {
    type: "pcb_via",
    pcb_via_id: "via_near_shoulder",
    x: probeCenter.x,
    y: probeCenter.y,
    outer_diameter: 0.4,
    hole_diameter: 0.2,
    layers: ["top", "bottom"],
  }
  // Exact via-copper-to-oval gap = 0.36 - 0.20 = 0.16 mm (>= 0.15 mm), and drill does not touch the oval.
  expect(
    checkViaPadClearance([unrotatedOval, neighborVia], { minClearance: 0.15 }),
  ).toEqual([])
  expect(checkViasInPads([unrotatedOval, neighborVia])).toEqual([])

  const neighborSmtPad: PcbSmtPad = {
    type: "pcb_smtpad",
    pcb_smtpad_id: "smt_near_shoulder",
    shape: "circle",
    x: probeCenter.x,
    y: probeCenter.y,
    radius: 0.2,
    layer: "top",
  }
  expect(
    checkPadPadClearance([unrotatedOval, neighborSmtPad], {
      minClearance: 0.15,
    }),
  ).toEqual([])

  const shoulderKeepout: PCBKeepout = {
    type: "pcb_keepout",
    pcb_keepout_id: "keepout_near_shoulder",
    shape: "circle",
    center: probeCenter,
    radius: 0.3,
    layers: ["top"],
  }
  // Circle of radius 0.30 at normal distance 0.36 clears the oval by 0.06 mm,
  // whereas it would overlap a 4x2 pill.
  expect(checkPcbCopperOverKeepout([unrotatedOval, shoulderKeepout])).toEqual(
    [],
  )
  expect(
    checkPcbCopperOverKeepout([
      { ...unrotatedOval, shape: "pill" },
      shoulderKeepout,
    ]),
  ).toHaveLength(1)
})
