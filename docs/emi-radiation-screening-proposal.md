# EMI radiation screening proposal (experimental)

## Objective
Identify candidate radiating conductors using PCB geometry and a bounded **RF current spectrum**. Compare a deliberately simplified isolated short-dipole estimate with an externally supplied limit. This is **not** a certified EMI DRC, a conservative whole-product upper bound, or a pass/fail determination.

## Circuit JSON proposal (not yet implemented)
Prefer a separate `source_emi_excitation` record keyed by `source_trace_id` or `source_net_id`, rather than pretending that a static trace has one current or one frequency.

```json
{
  "type": "source_emi_excitation",
  "source_emi_excitation_id": "emi1",
  "source_trace_id": "source_trace_1",
  "spectrum": [
    {"frequency_hz": 62500000, "current_rms_a": 0.00001,
     "basis": "measured", "measurement_bandwidth_hz": 120000}
  ],
  "current_mode": "common_mode",
  "confidence": "measured"
}
```

These are **proposed fields**, not existing Circuit JSON schema. Model a current bound at the specified frequency, not total device current or power. A clock frequency by itself cannot infer RF current at harmonics. Require a measurement, IBIS/signal-integrity model, or explicitly conservative assumption. Return `unknown` rather than zero if missing.

## Prototype in checks
`lib/check-emi-radiation-screening.ts` exports a pure function accepting geometric length and explicit RF current spectra. It estimates short-dipole radiation resistance and far-field E at a supplied distance. It returns `requires_detailed_model` for lengths > lambda/10. Its `screened_below_limit` label is conditional **only on the simplified isolated dipole model**, and must not be interpreted as product clearance.

## Next engineering steps
1. Add schema + Zod validation to circuit-json, and TSX authoring annotations to core.
2. Derive routed trace geometry, including segmentation, return paths, planes and vias. Do not sum all trace lengths into a single monopole.
3. Model differential-mode cancellation, common-mode conversion, cable radiation, and near/far-field applicability.
4. Obtain frequency-resolved current bounds and uncertainty. Compare against correct detector, bandwidth, measurement distance and regulatory frequency band.
5. Integrate with checks index and error types, add unit tests and golden boards; run a rendered NEMA17 Circuit JSON fixture, and correlate against measured emissions.

## Status
Only the prototype source file was created on a feature branch. No circuit-json/core changes, integration, automated tests, or RP2040 board evaluation have been completed. A static netlist cannot provide credible RF current spectra on its own.
