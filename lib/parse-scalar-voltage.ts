import { voltage } from "circuit-json"

const SCALAR_NUMBER_LITERAL_PATTERN =
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
const RKM_UNITY_VOLTAGE_PATTERN = /^([+-]?\d*)[vV](\d+)$/
const SCALAR_SI_VOLTAGE_PATTERN =
  /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([fpnuµμmkKMGT])?[vV]$/

/** Only compare documented scalar voltages; legacy ranges/prose return null. */
export const parseScalarVoltage = (rawVoltage: unknown): number | null => {
  if (rawVoltage === undefined || rawVoltage === null) return null
  if (typeof rawVoltage === "number") {
    return Number.isFinite(rawVoltage)
      ? rawVoltage === 0
        ? 0
        : rawVoltage
      : null
  }
  if (typeof rawVoltage !== "string") return null

  const trimmed = rawVoltage.trim()
  if (trimmed === "") return null

  if (SCALAR_NUMBER_LITERAL_PATTERN.test(trimmed)) {
    const numericVolts = Number(trimmed)
    return Number.isFinite(numericVolts)
      ? numericVolts === 0
        ? 0
        : numericVolts
      : null
  }

  const rkmMatch = trimmed.match(RKM_UNITY_VOLTAGE_PATTERN)
  if (rkmMatch) {
    const rawInt = rkmMatch[1]!
    const intPart =
      rawInt === "" || rawInt === "+" ? "0" : rawInt === "-" ? "-0" : rawInt
    const rkmVolts = Number(`${intPart}.${rkmMatch[2]}`)
    return Number.isFinite(rkmVolts) ? (rkmVolts === 0 ? 0 : rkmVolts) : null
  }

  const siMatch = trimmed.match(SCALAR_SI_VOLTAGE_PATTERN)
  if (!siMatch) return null

  try {
    const mantissa = Number(siMatch[1])
    if (!Number.isFinite(mantissa)) return null
    const unitScale = siMatch[2] ? voltage.parse(`1${siMatch[2]}V`) : 1
    const volts = mantissa * unitScale
    if (!Number.isFinite(volts)) return null
    return volts === 0 ? 0 : Number.parseFloat(volts.toPrecision(12))
  } catch {
    return null
  }
}
