import { DATA_QUALITY_LIMITS, PHYSIOLOGICAL_BOUNDS } from './rulesConfig';
import type { SensorSource, ValidityStatus, VitalReading } from './types';

export type RawSensorKey = 'hr' | 'spo2' | 'skinTemp' | 'sbp' | 'dbp';

export interface ValidateReadingInput {
  key: RawSensorKey;
  rawValue: number | null | undefined;
  timestamp: number | undefined;
  source: SensorSource;
  evaluatedAt: number;
  disconnected?: boolean;
  explicitStatus?: ValidityStatus;
  explicitFaultReason?: string;
}

/**
 * Validates an individual vital-sign reading.
 * - Never converts missing/disconnected sensors into 0.
 * - Flags MISSING if disconnected or null/undefined/NaN.
 * - Flags INVALID if outside physiological bounds.
 * - Flags STALE if reading age exceeds sensor freshness window.
 */
export function validateVitalReading(input: ValidateReadingInput): VitalReading {
  const bounds = PHYSIOLOGICAL_BOUNDS[input.key];
  const timestamp = input.timestamp ?? input.evaluatedAt;

  if (input.explicitStatus === 'MISSING' || input.disconnected) {
    return {
      value: null,
      unit: bounds.unit,
      timestamp,
      source: input.source,
      validity_status: 'MISSING',
      faultReason: input.explicitFaultReason ?? 'Sensor disconnected or no response within 1.8s',
    };
  }

  if (
    input.rawValue === null ||
    input.rawValue === undefined ||
    Number.isNaN(input.rawValue) ||
    !Number.isFinite(input.rawValue)
  ) {
    return {
      value: null,
      unit: bounds.unit,
      timestamp,
      source: input.source,
      validity_status: 'MISSING',
      faultReason: input.explicitFaultReason ?? 'No numeric value received from sensor',
    };
  }

  // Note: 0 for vital signs (HR=0, SpO2=0, SBP=0, SkinTemp=0) is never valid physiological input here;
  // check physiological range before staleness so corrupted zero/negative packets surface as INVALID.
  if (input.explicitStatus === 'INVALID' || input.rawValue < bounds.min || input.rawValue > bounds.max) {
    return {
      value: null,
      unit: bounds.unit,
      timestamp,
      source: input.source,
      validity_status: 'INVALID',
      faultReason:
        input.explicitFaultReason ??
        `Value ${input.rawValue} ${bounds.unit} outside valid bounds (${bounds.min}–${bounds.max})`,
    };
  }

  const maxAgeMs =
    input.key === 'sbp' || input.key === 'dbp'
      ? DATA_QUALITY_LIMITS.BP_STALE_MS
      : DATA_QUALITY_LIMITS.CONTINUOUS_STALE_MS;

  const ageMs = Math.max(0, input.evaluatedAt - timestamp);
  if (input.explicitStatus === 'STALE' || ageMs > maxAgeMs) {
    const ageMinutes = Math.round(ageMs / 60_000);
    return {
      value: Number(input.rawValue.toFixed(input.key === 'skinTemp' ? 1 : 0)),
      unit: bounds.unit,
      timestamp,
      source: input.source,
      validity_status: 'STALE',
      faultReason:
        input.explicitFaultReason ??
        (ageMinutes >= 1
          ? `Reading is ${ageMinutes}m old (exceeds freshness window)`
          : `Reading age (${Math.round(ageMs / 1000)}s) exceeds freshness window`),
    };
  }

  return {
    value: Number(input.rawValue.toFixed(input.key === 'skinTemp' ? 1 : 0)),
    unit: bounds.unit,
    timestamp,
    source: input.source,
    validity_status: 'VALID',
  };
}

/**
 * Cross-validates paired SBP and DBP readings:
 * SBP must be strictly greater than DBP (pulse pressure > 0).
 */
export function validateBloodPressurePair(
  sbp: VitalReading,
  dbp: VitalReading
): { sbp: VitalReading; dbp: VitalReading } {
  if (
    sbp.value !== null &&
    dbp.value !== null &&
    (sbp.validity_status === 'VALID' || sbp.validity_status === 'STALE') &&
    (dbp.validity_status === 'VALID' || dbp.validity_status === 'STALE') &&
    sbp.value <= dbp.value
  ) {
    const reason = `Systolic (${sbp.value}) must exceed Diastolic (${dbp.value})`;
    return {
      sbp: { ...sbp, value: null, validity_status: 'INVALID', faultReason: reason },
      dbp: { ...dbp, value: null, validity_status: 'INVALID', faultReason: reason },
    };
  }
  return { sbp, dbp };
}

/**
 * Checks whether an intermittent BP reading can be safely paired with current HR
 * to compute Shock Index (SI) and Modified Shock Index (MSI).
 */
export function canPairBpWithHr(
  hr: VitalReading,
  sbp: VitalReading,
  evaluatedAt: number
): { ok: boolean; reason?: string } {
  if (hr.validity_status !== 'VALID' || hr.value === null) {
    return { ok: false, reason: `HR status is ${hr.validity_status}` };
  }
  if (sbp.validity_status !== 'VALID' || sbp.value === null) {
    return { ok: false, reason: `BP status is ${sbp.validity_status}; cannot pair with current HR` };
  }
  if (sbp.value <= 0) {
    return { ok: false, reason: 'SBP <= 0; division by zero guarded' };
  }
  const skewMs = Math.abs(hr.timestamp - sbp.timestamp);
  if (skewMs > DATA_QUALITY_LIMITS.MAX_BP_HR_PAIRING_SKEW_MS || evaluatedAt - sbp.timestamp > DATA_QUALITY_LIMITS.BP_STALE_MS) {
    const mins = Math.round(skewMs / 60_000);
    return { ok: false, reason: `BP reading (${mins}m skew) too stale to pair with live HR` };
  }
  return { ok: true };
}
