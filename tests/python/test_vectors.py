#!/usr/bin/env python3
"""
MaCare Watch — Synthetic Test-Vector Suite & Fault Simulator
Validates boundary conditions, derived metrics (SI, MAP, MSI), sensor faults
(MISSING, INVALID, STALE), and optional end-to-end integration against the
local Clinic Tablet server (http://localhost:3000).

Usage:
  python3 tests/python/test_vectors.py              # Run offline Python unit tests
  python3 tests/python/test_vectors.py --live       # Run integration test against localhost:3000
"""

import argparse
import json
import time
import unittest
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Dict, List, Optional


CONTINUOUS_STALE_MS = 120_000
BP_STALE_MS = 1_800_000


@dataclass
class VectorCase:
    name: str
    hr: Optional[float]
    spo2: Optional[float]
    skin_temp: Optional[float]
    sbp: Optional[float]
    dbp: Optional[float]
    hr_disconnected: bool = False
    bp_age_ms: int = 0
    expected_priority: str = "NORMAL"
    expected_rule_id: Optional[str] = None
    expected_bp_paired: bool = True


TEST_VECTORS: List[VectorCase] = [
    VectorCase(
        name="normal_postpartum_baseline",
        hr=78, spo2=98, skin_temp=36.5, sbp=116, dbp=74,
        expected_priority="NORMAL", expected_rule_id=None, expected_bp_paired=True,
    ),
    VectorCase(
        name="boundary_si_090_amber",
        hr=90, spo2=98, skin_temp=36.6, sbp=100, dbp=70,
        expected_priority="AMBER", expected_rule_id="R_SI_AMBER", expected_bp_paired=True,
    ),
    VectorCase(
        name="boundary_si_110_red",
        hr=110, spo2=97, skin_temp=36.6, sbp=100, dbp=70,
        expected_priority="RED", expected_rule_id="R_SI_RED", expected_bp_paired=True,
    ),
    VectorCase(
        name="pph_hemorrhagic_shock_red",
        hr=132, spo2=93, skin_temp=36.1, sbp=82, dbp=50,
        expected_priority="RED", expected_rule_id="R_SI_RED", expected_bp_paired=True,
    ),
    VectorCase(
        name="severe_preeclampsia_hypertension_red",
        hr=94, spo2=98, skin_temp=36.8, sbp=166, dbp=112,
        expected_priority="RED", expected_rule_id="R_SBP_HIGH_RED", expected_bp_paired=True,
    ),
    VectorCase(
        name="postpartum_fever_skin_temp_red",
        hr=108, spo2=97, skin_temp=38.2, sbp=118, dbp=74,
        expected_priority="RED", expected_rule_id="R_SKINTEMP_HIGH_RED", expected_bp_paired=True,
    ),
    VectorCase(
        name="disconnected_max30102_missing_not_zero",
        hr=None, spo2=None, skin_temp=36.6, sbp=118, dbp=76,
        hr_disconnected=True,
        expected_priority="NORMAL", expected_rule_id=None, expected_bp_paired=False,
    ),
    VectorCase(
        name="stale_bp_blocks_si_pairing",
        hr=126, spo2=98, skin_temp=36.6, sbp=82, dbp=52,
        bp_age_ms=BP_STALE_MS + 300_000,  # 35m old BP
        expected_priority="RED", expected_rule_id="R_HR_HIGH_RED", expected_bp_paired=False,
    ),
]


def evaluate_reference(case: VectorCase) -> Dict[str, object]:
    """Reference deterministic evaluator mirroring ESP32 C++ & TypeScript rules."""
    bp_fresh = case.sbp is not None and case.dbp is not None and case.bp_age_ms <= BP_STALE_MS
    hr_valid = (not case.hr_disconnected) and case.hr is not None and 25 <= case.hr <= 240
    sbp_valid = bp_fresh and case.sbp is not None and 40 <= case.sbp <= 260
    dbp_valid = bp_fresh and case.dbp is not None and 20 <= case.dbp <= 160 and (case.sbp or 0) > (case.dbp or 0)
    bp_paired = hr_valid and sbp_valid and (case.sbp or 0) > 0

    si = round(case.hr / case.sbp, 2) if bp_paired else None
    map_val = round((case.sbp + 2 * case.dbp) / 3, 1) if (sbp_valid and dbp_valid) else None
    msi = round(case.hr / map_val, 2) if (bp_paired and map_val and map_val > 0) else None

    rules = [
        ("R_SI_RED", si, ">=", 1.10, "RED"),
        ("R_SBP_LOW_RED", case.sbp if sbp_valid else None, "<", 90, "RED"),
        ("R_MAP_LOW_RED", map_val, "<", 65, "RED"),
        ("R_SPO2_LOW_RED", case.spo2 if (not case.hr_disconnected and case.spo2 is not None) else None, "<", 90, "RED"),
        ("R_HR_HIGH_RED", case.hr if hr_valid else None, ">=", 120, "RED"),
        ("R_SBP_HIGH_RED", case.sbp if sbp_valid else None, ">=", 160, "RED"),
        ("R_DBP_HIGH_RED", case.dbp if dbp_valid else None, ">=", 110, "RED"),
        ("R_SKINTEMP_HIGH_RED", case.skin_temp, ">=", 38.0, "RED"),
        ("R_MSI_HIGH_RED", msi, ">=", 1.40, "RED"),
        ("R_SI_AMBER", si, ">=", 0.90, "AMBER"),
        ("R_HR_HIGH_AMBER", case.hr if hr_valid else None, ">=", 100, "AMBER"),
    ]

    priority = "NORMAL"
    trigger_id = None
    rank = {"NORMAL": 1, "AMBER": 2, "RED": 3}

    for rule_id, val, op, thresh, prio in rules:
        if val is None:
            continue
        hit = (val >= thresh) if op == ">=" else (val < thresh)
        if hit and rank[prio] > rank[priority]:
            priority = prio
            trigger_id = rule_id

    return {"priority": priority, "rule_id": trigger_id, "bp_paired": bp_paired}


class TestMaCareVectors(unittest.TestCase):
    def test_all_synthetic_vectors(self):
        for case in TEST_VECTORS:
            with self.subTest(case=case.name):
                res = evaluate_reference(case)
                self.assertEqual(res["priority"], case.expected_priority)
                self.assertEqual(res["rule_id"], case.expected_rule_id)
                self.assertEqual(res["bp_paired"], case.expected_bp_paired)


def http_json(url: str, method: str = "GET", payload: Optional[dict] = None) -> dict:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


def run_live_integration(base_url: str) -> None:
    print(f"[LIVE] Testing MaCare Watch API at {base_url}...")
    now_ms = int(time.time() * 1000)

    # 1. Simulate GSM Outage
    http_json(f"{base_url}/api/gsm/status", "POST", {"online": False})

    # 2. Inject PPH Shock Vector onto PT-104
    res = http_json(
        f"{base_url}/api/telemetry",
        "POST",
        {
            "patientId": "PT-104",
            "bedId": "BED-04",
            "evaluatedAt": now_ms,
            "hr": {"value": 132, "source": "SIM_JSON", "timestamp": now_ms},
            "spo2": {"value": 93, "source": "SIM_JSON", "timestamp": now_ms},
            "skinTemp": {"value": 36.1, "source": "SIM_JSON", "timestamp": now_ms},
            "sbp": {"value": 82, "source": "SIM_JSON", "timestamp": now_ms},
            "dbp": {"value": 50, "source": "SIM_JSON", "timestamp": now_ms},
        },
    )
    assert res["patient"]["evaluation"]["priority"] == "RED", "Expected RED priority"
    assert res["alertCreated"]["modemStatus"] == "PENDING", "Expected alert queued while GSM offline"
    print(f"  -> PT-104 escalated to RED ({res['patient']['evaluation']['triggeringRuleId']}) & queued alert {res['alertCreated']['id']}")

    # 3. Restore GSM and flush FIFO queue
    http_json(f"{base_url}/api/gsm/status", "POST", {"online": True})
    flush_res = http_json(f"{base_url}/api/gsm/flush", "POST", {})
    assert res["alertCreated"]["id"] in flush_res["flushedIds"], "Queued alert should flush on recovery"
    print(f"  -> GSM restored & flushed {len(flush_res['flushedIds'])} queued SMS alerts in FIFO order.")

    # 4. Reset demo baseline so dashboard remains clean
    http_json(f"{base_url}/api/reset-demo", "POST", {})
    print("[LIVE] All integration checks passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", help="Run integration checks against localhost:3000")
    parser.add_argument("--url", default="http://localhost:3000")
    args, remaining = parser.parse_known_args()

    if args.live:
        run_live_integration(args.url)
    else:
        unittest.main(argv=[__file__] + remaining)
