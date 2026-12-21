import type { SourcePort } from "circuit-json"

type SwitchPins = {
  inputs: number[]
  outputs: number[]
  enable: number
  ground: number
  limitPin?: number
  rampPin?: number
}

// Exact orderable parts. An IN/OUT label alone could be a regulator or signal IC.
const models = new Map<string, SwitchPins>([
  // TI SLVSCM2D, pin functions and external current limit
  [
    "TPS1H100AQPWPRQ1",
    {
      inputs: [8, 9, 10],
      outputs: [5, 6, 7],
      ground: 2,
      enable: 3,
      limitPin: 13,
    },
  ],
  // TI SLVSE94G, sections 8.3.1 and 8.3.3
  [
    "TPS26630RGER",
    { inputs: [1, 2], outputs: [17, 18], ground: 8, enable: 12, rampPin: 9 },
  ],
  // TPS2552 DBV has a different pinout from the DRV package.
  ["TPS2552DBVR", { inputs: [1], outputs: [6], ground: 2, enable: 3 }],
])

export type Pin = { port: SourcePort; net: string }
export function identifySwitch(mpn: string | undefined, pins: Pin[]) {
  const model = models.get(mpn?.trim().toUpperCase() ?? "")
  if (model) {
    const byNumber = new Map(pins.map((p) => [p.port.pin_number, p.net]))
    const common = (numbers: number[]) => {
      const net = byNumber.get(numbers[0])
      return net && numbers.every((n) => byNumber.get(n) === net)
        ? net
        : undefined
    }
    const input = common(model.inputs)
    const output = common(model.outputs)
    const ground = byNumber.get(model.ground)
    const enable = byNumber.get(model.enable)
    if (!input || !output || !ground || !enable) return
    return {
      input,
      output,
      ground,
      enable,
      limit: model.limitPin ? byNumber.get(model.limitPin) : undefined,
      // PGTH must be grounded. Fast recovery can otherwise bypass the ramp.
      ramp:
        model.rampPin && byNumber.get(15) === ground
          ? byNumber.get(model.rampPin)
          : undefined,
    }
  }

  // Unmodeled switched supplies can prompt for data but cannot predict current.
  // Require explicit power roles and separate enable and limit/control pins.
  const input = pins.filter((p) => p.port.requires_power)
  const output = pins.filter((p) => p.port.provides_power)
  const enable = pins.find((p) =>
    /^(?:n_?)?(?:en|enable|shdn)$/i.test(p.port.name),
  )
  const ground = pins.find((p) => p.port.requires_ground)
  if (
    !enable ||
    !ground ||
    new Set(input.map((p) => p.net)).size !== 1 ||
    new Set(output.map((p) => p.net)).size !== 1 ||
    !pins.some((p) => /^(?:ilim|cl|dvdt)$/i.test(p.port.name))
  )
    return
  return {
    input: input[0].net,
    output: output[0].net,
    ground: ground.net,
    enable: enable.net,
  }
}

export const nominalLimit = (ohms: number) => (1.233 * 2000) / ohms

// Screening assumptions, not guaranteed tolerances: allow +20% load capacitance
// and 50% effective timing capacitance. Table 6.5 gives gain and charge current.
export const rampEstimate = (load: number, timing: number) =>
  (load * 1.2 * 26 * 2.225e-6) / (timing * 0.5)
