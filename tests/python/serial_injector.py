#!/usr/bin/env python3
"""
MaCare Watch — Serial / HTTP Synthetic Test-Vector Injector
Sends synthetic JSON vital-sign snapshots either to an ESP32 over USB UART
(in SIMULATION_MODE) or directly to the local clinic tablet HTTP endpoint.

Examples:
  python3 tests/python/serial_injector.py --scenario shock --http http://localhost:3000
  python3 tests/python/serial_injector.py --scenario stale_bp --port /dev/ttyUSB0
"""

import argparse
import json
import sys
import time
import urllib.request

SCENARIOS = {
    "normal": {
        "hr": 76, "spo2": 99, "skin_temp": 36.5, "sbp": 114, "dbp": 72,
        "hr_missing": False, "bp_age_ms": 0,
    },
    "shock": {
        "hr": 132, "spo2": 93, "skin_temp": 36.1, "sbp": 82, "dbp": 50,
        "hr_missing": False, "bp_age_ms": 0,
    },
    "preeclampsia": {
        "hr": 94, "spo2": 98, "skin_temp": 36.8, "sbp": 166, "dbp": 112,
        "hr_missing": False, "bp_age_ms": 0,
    },
    "stale_bp": {
        "hr": 116, "spo2": 98, "skin_temp": 36.7, "sbp": 118, "dbp": 76,
        "hr_missing": False, "bp_age_ms": 40 * 60 * 1000,
    },
    "missing_max30102": {
        "hr": None, "spo2": None, "skin_temp": 36.8, "sbp": 120, "dbp": 78,
        "hr_missing": True, "spo2_missing": True, "bp_age_ms": 0,
    },
}


def main():
    parser = argparse.ArgumentParser(description="Inject synthetic test vectors into ESP32 or Clinic Tablet")
    parser.add_argument("--scenario", choices=SCENARIOS.keys(), default="shock")
    parser.add_argument("--patient", default="PT-104")
    parser.add_argument("--bed", default="BED-04")
    parser.add_argument("--port", help="Serial port path (e.g. /dev/ttyUSB0)")
    parser.add_argument("--baud", type=int, default=115200)
    parser.add_argument("--http", help="Clinic Tablet URL (e.g. http://localhost:3000)")
    args = parser.parse_args()

    vec = SCENARIOS[args.scenario]

    if args.port:
        try:
            import serial  # type: ignore
        except ImportError:
            print("pyserial not installed; printing JSON vector for manual serial paste:", file=sys.stderr)
            print(json.dumps(vec))
            return
        with serial.Serial(args.port, args.baud, timeout=2) as ser:
            line = json.dumps(vec) + "\n"
            ser.write(line.encode("utf-8"))
            print(f"[SERIAL -> {args.port}] Sent: {line.strip()}")
    elif args.http:
        now_ms = int(time.time() * 1000)
        bp_ts = now_ms - vec["bp_age_ms"]
        payload = {
            "patientId": args.patient,
            "bedId": args.bed,
            "evaluatedAt": now_ms,
            "hr": {"value": vec["hr"], "disconnected": vec["hr_missing"], "source": "SIM_JSON", "timestamp": now_ms},
            "spo2": {"value": vec["spo2"], "disconnected": vec.get("spo2_missing", False), "source": "SIM_JSON", "timestamp": now_ms},
            "skinTemp": {"value": vec["skin_temp"], "source": "SIM_JSON", "timestamp": now_ms},
            "sbp": {"value": vec["sbp"], "source": "SIM_JSON", "timestamp": bp_ts},
            "dbp": {"value": vec["dbp"], "source": "SIM_JSON", "timestamp": bp_ts},
        }
        req = urllib.request.Request(
            f"{args.http.rstrip('/')}/api/telemetry",
            data=json.dumps(payload).encode("utf-8"),
            method="POST",
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            out = json.loads(resp.read().decode("utf-8"))
            print(json.dumps(out["patient"]["evaluation"], indent=2))
    else:
        print(json.dumps(vec, indent=2))


if __name__ == "__main__":
    main()
