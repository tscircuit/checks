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
const models: Record<string, SwitchPins | undefined> = {
  // TI SLVSCM2D, pin functions and external current limit.
  TPS1H100AQPWPRQ1: {
    inputs: [8, 9, 10],
    outputs: [5, 6, 7],
    ground: 2,
    enable: 3,
    limitPin: 13,
  },
  // TI SLVSE94G, sections 8.3.1 and 8.3.3.
  TPS26630RGER: {
    inputs: [1, 2],
    outputs: [17, 18],
    ground: 8,
    enable: 12,
    rampPin: 9,
  },
  // TPS2552 DBV has a different pinout from the DRV package.
  TPS2552DBVR: { inputs: [1], outputs: [6], ground: 2, enable: 3 },
}

export type Pin = { port: SourcePort; net: string }
export function identifySwitch(mpn: string, pins: Pin[]) {
  const model = models[mpn.trim().toUpperCase()]
  if (model) {
    const byNumber = new Map(pins.map((p) => [p.port.pin_number, p.net]))
    const input = byNumber.get(model.inputs[0])
    const output = byNumber.get(model.outputs[0])
    if (
      model.inputs.some((pin) => byNumber.get(pin) !== input) ||
      model.outputs.some((pin) => byNumber.get(pin) !== output)
    )
      return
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
