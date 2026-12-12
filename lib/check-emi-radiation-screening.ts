/**
 * Experimental EMI source-screening calculation, NOT an FCC compliance test.
 *
 * Input current is RMS common-mode RF current at each frequency, NOT DC load
 * current, clock frequency, or the total switching current of a differential pair.
 * The short-dipole model is only valid for an isolated electrically short
 * conductor with a triangular current distribution (length <= lambda/10).
 * No PCB ground plane, return-path cancellation, cables, enclosure or
 * near-field effects are modeled.
 */
export interface EmiRadiationCandidate {
  id: string
  length_mm: number
  /** Explicit measured or conservatively bounded RF-current spectrum. */
  rf_current_rms_a_by_frequency: Array<{
    frequency_hz: number
    current_rms_a: number
  }>
}

export interface EmiRadiationScreeningResult {
  id: string
  frequency_hz: number
  wavelength_m: number
  electrical_length: number
  radiation_resistance_ohm: number | null
  radiated_power_w: number | null
  /** Far-field free-space maximum-axis E, approximate, at distance_m. */
  field_dbuv_per_m: number | null
  status: "requires_detailed_model" | "screened_below_limit" | "potential_concern"
  margin_db: number | null
}

export function checkEmiRadiationScreening(
  candidates: EmiRadiationCandidate[],
  options: { distance_m: number; limit_dbuv_per_m: number; guard_band_db?: number },
): EmiRadiationScreeningResult[] {
  const { distance_m, limit_dbuv_per_m, guard_band_db = 6 } = options
  if (!(distance_m > 0) || !Number.isFinite(limit_dbuv_per_m))
    throw new Error("Invalid EMI screening options")
  const out: EmiRadiationScreeningResult[] = []
  for (const candidate of candidates) {
    if (!(candidate.length_mm >= 0)) throw new Error("Invalid length")
    for (const point of candidate.rf_current_rms_a_by_frequency) {
      const { frequency_hz, current_rms_a } = point
      if (!(frequency_hz > 0) || !(current_rms_a >= 0) ||
          !Number.isFinite(frequency_hz) || !Number.isFinite(current_rms_a))
        throw new Error("Invalid RF spectrum")
      const wavelength_m = 299792458 / frequency_hz
      const electrical_length = candidate.length_mm / 1000 / wavelength_m
      if (electrical_length > 0.1) {
        out.push({ id: candidate.id, frequency_hz, wavelength_m,
          electrical_length, radiation_resistance_ohm: null,
          radiated_power_w: null, field_dbuv_per_m: null,
          status: "requires_detailed_model", margin_db: null })
        continue
      }
      // Short center-fed dipole with triangular current, Rrad=20*pi^2*(L/lambda)^2.
      const radiation_resistance_ohm = 20 * Math.PI ** 2 * electrical_length ** 2
      const radiated_power_w = current_rms_a ** 2 * radiation_resistance_ohm
      // Approximate far-field peak-axis E for short dipole, RMS current at feed:
      // E_rms = eta*k*I_rms*L/(8*pi*r) (triangular current distribution).
      const e_v_per_m = 376.730313668 * (2 * Math.PI / wavelength_m) *
        current_rms_a * (candidate.length_mm / 1000) / (8 * Math.PI * distance_m)
      const field_dbuv_per_m = e_v_per_m > 0 ? 20 * Math.log10(e_v_per_m * 1e6) : -Infinity
      const margin_db = limit_dbuv_per_m - field_dbuv_per_m
      out.push({ id: candidate.id, frequency_hz, wavelength_m,
        electrical_length, radiation_resistance_ohm, radiated_power_w,
        field_dbuv_per_m, margin_db,
        status: margin_db >= guard_band_db ? "screened_below_limit" : "potential_concern" })
    }
  }
  return out
}
