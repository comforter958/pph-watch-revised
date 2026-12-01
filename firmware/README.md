# MaCare Watch — ESP32-WROOM-32D Bedside Firmware

Modular C/C++ firmware (Arduino/ESP-IDF core via PlatformIO or Arduino IDE) for low-resource postpartum vital-sign monitoring over a 72-hour observation window.

## Hardware Pinout & Wiring Table

| Subsystem / Sensor | Interface | ESP32-WROOM-32D Pins | Voltage & Notes |
| --- | --- | --- | --- |
| **MAX30102** (HR & SpO2) | I2C (`0x57`) | `SDA = GPIO21`, `SCL = GPIO22`, `INT = GPIO19` | 3.3V regulated; 4.7kΩ I2C pull-ups; disconnect detected in `<1.8s` via I2C ACK/FIFO stall check |
| **MLX90614** (Skin Temp) | I2C (`0x5A`) | `SDA = GPIO21`, `SCL = GPIO22` | 3.3V regulated; shared I2C bus; **reads object/skin temperature only (never equated to core temp)** |
| **Oscillometric BP Cuff** | UART2 (`9600 8N1`) | `RX2 = GPIO16` (from BP TX), `TX2 = GPIO17` (to BP RX) | Intermittent readings; 3.3V logic level shifter if cuff outputs 5V TTL; timestamped per cuff cycle |
| **SIM800L GSM Modem** | UART1 (`9600 8N1`) | `RX1 = GPIO26` (from SIM TX), `TX1 = GPIO27` (to SIM RX), `RST = GPIO25` | **3.7V–4.2V dedicated rail** capable of 2A burst + 1000µF low-ESR capacitor; plain-text SMS only (no mobile data) |
| **18650 Li-Ion + TP4056** | Power / ADC | `VBAT_ADC = GPIO34` (100kΩ / 100kΩ divider) | TP4056 1A charger + protection board; 3.3V LDO (HT7333 / MCP1700) for ESP32 & sensors |
| **USB Serial / Test Bench** | UART0 (`115200 8N1`) | `GPIO1 (TX0)`, `GPIO3 (RX0)` | Used for `SIMULATION_MODE` synthetic JSON test-vector injection and diagnostic logs |

## Sensor-Free Simulation Mode

Set `#define SIMULATION_MODE 1` in `include/config.h` to compile and run the full rule engine, LittleFS store-and-forward SMS queue, and local Wi-Fi HTTP telemetry sync without physical sensors attached. Inject synthetic JSON vectors over USB Serial (115200 baud) using `tests/python/serial_injector.py`.

## Power & Deep-Sleep Duty Cycling

- **Active Monitoring Window**: Samples continuous MAX30102 + MLX90614 every `5s` (`2s` disconnect watchdog), evaluates rules, posts JSON to local clinic tablet (`192.168.4.1:3000/api/telemetry`), and flushes LittleFS SMS queue when SIM800L reports cellular registration (`AT+CREG?`).
- **Light/Deep-Sleep Duty Cycle**: Between 60-second telemetry intervals on stable `NORMAL` patients, ESP32 can enter `esp_deep_sleep` (`SLEEP_INTERVAL_US`) while retaining LittleFS queue persistence across sleep/wake and brownout resets.
