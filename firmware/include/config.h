#pragma once

#include <Arduino.h>
#include "types.h"

// Toggle to 1 to run full rule engine, LittleFS queue, and Wi-Fi telemetry without physical sensors
#define SIMULATION_MODE 1

// Coded patient/bed identifiers (never store patient names on device)
static const char* DEVICE_NODE_ID = "ESP32-NODE-04";
static const char* DEFAULT_PATIENT_ID = "PT-104";
static const char* DEFAULT_BED_ID = "BED-04";

// Local Clinic Tablet Wi-Fi AP (no internet required)
static const char* CLINIC_WIFI_SSID = "MaCare_Ward_Local";
static const char* CLINIC_WIFI_PASS = "macare_clinic_local";
static const char* CLINIC_API_URL = "http://192.168.4.1:3000/api/telemetry";

// SMS Recipient (Ward Duty Midwife Phone)
static const char* ALERT_SMS_RECIPIENT = "+254700000101";

// Hardware Pinout (ESP32-WROOM-32D)
static const int PIN_I2C_SDA = 21;
static const int PIN_I2C_SCL = 22;
static const int PIN_MAX30102_INT = 19;

static const int PIN_BP_UART_RX = 16;
static const int PIN_BP_UART_TX = 17;

static const int PIN_SIM_UART_RX = 26;
static const int PIN_SIM_UART_TX = 27;
static const int PIN_SIM_RST = 25;

static const int PIN_VBAT_ADC = 34;

// Data Quality & Staleness Windows (milliseconds)
static const uint32_t SENSOR_DISCONNECT_TIMEOUT_MS = 1800; // < 2.0s requirement
static const uint32_t CONTINUOUS_STALE_MS = 120000;        // 2 minutes
static const uint32_t BP_STALE_MS = 1800000;               // 30 minutes
static const uint64_t DEEP_SLEEP_INTERVAL_US = 30ULL * 1000000ULL;

// Physiological Validity Bounds
static const float HR_MIN = 25.0f, HR_MAX = 240.0f;
static const float SPO2_MIN = 40.0f, SPO2_MAX = 100.0f;
static const float SKINTEMP_MIN = 28.0f, SKINTEMP_MAX = 43.0f;
static const float SBP_MIN = 40.0f, SBP_MAX = 260.0f;
static const float DBP_MIN = 20.0f, DBP_MAX = 160.0f;

// Clinician-Reviewable Threshold Rule Table (non-diagnostic review flags)
static const RuleThreshold RULES_TABLE[] = {
  { "R_SI_RED",           METRIC_SI,        OP_GTE, 1.10f, PRIORITY_RED,   "Shock Index >= 1.10; urgent bedside review recommended" },
  { "R_SBP_LOW_RED",      METRIC_SBP,       OP_LT,  90.0f, PRIORITY_RED,   "Systolic BP < 90 mmHg; urgent clinical review recommended" },
  { "R_MAP_LOW_RED",      METRIC_MAP,       OP_LT,  65.0f, PRIORITY_RED,   "MAP < 65 mmHg; urgent bedside perfusion review recommended" },
  { "R_SPO2_LOW_RED",     METRIC_SPO2,      OP_LT,  90.0f, PRIORITY_RED,   "SpO2 < 90%; urgent oxygenation review recommended" },
  { "R_HR_HIGH_RED",      METRIC_HR,        OP_GTE, 120.0f,PRIORITY_RED,   "Pulse rate >= 120 bpm; urgent clinical review recommended" },
  { "R_SBP_HIGH_RED",     METRIC_SBP,       OP_GTE, 160.0f,PRIORITY_RED,   "Systolic BP >= 160 mmHg; urgent hypertension review recommended" },
  { "R_DBP_HIGH_RED",     METRIC_DBP,       OP_GTE, 110.0f,PRIORITY_RED,   "Diastolic BP >= 110 mmHg; urgent hypertension review recommended" },
  { "R_SKINTEMP_HIGH_RED",METRIC_SKIN_TEMP, OP_GTE, 38.0f, PRIORITY_RED,   "Skin temp >= 38.0 C; verify core temp and review for infection" },
  { "R_MSI_HIGH_RED",     METRIC_MSI,       OP_GTE, 1.40f, PRIORITY_RED,   "Modified Shock Index >= 1.40; urgent bedside review recommended" },
  { "R_SI_AMBER",         METRIC_SI,        OP_GTE, 0.90f, PRIORITY_AMBER, "Shock Index >= 0.90; closer repeat observation advised" },
  { "R_HR_HIGH_AMBER",    METRIC_HR,        OP_GTE, 100.0f,PRIORITY_AMBER, "Pulse rate >= 100 bpm; bedside assessment advised" },
  { "R_SPO2_LOW_AMBER",   METRIC_SPO2,      OP_LT,  95.0f, PRIORITY_AMBER, "SpO2 < 95%; verify probe contact and respiratory check" },
  { "R_SBP_HIGH_AMBER",   METRIC_SBP,       OP_GTE, 140.0f,PRIORITY_AMBER, "Systolic BP >= 140 mmHg; repeat cuff check in 15m" },
  { "R_DBP_HIGH_AMBER",   METRIC_DBP,       OP_GTE, 90.0f, PRIORITY_AMBER, "Diastolic BP >= 90 mmHg; repeat cuff check" },
  { "R_SKINTEMP_HIGH_AMB",METRIC_SKIN_TEMP, OP_GTE, 37.5f, PRIORITY_AMBER, "Skin temp >= 37.5 C; confirm with core thermometer" },
  { "R_SKINTEMP_LOW_AMB", METRIC_SKIN_TEMP, OP_LT,  35.0f, PRIORITY_AMBER, "Skin temp < 35.0 C; check ambient exposure and perfusion" }
};

static const size_t RULES_COUNT = sizeof(RULES_TABLE) / sizeof(RULES_TABLE[0]);
