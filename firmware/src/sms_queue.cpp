#include "sms_queue.h"
#include "../include/config.h"
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <vector>

const char* SmsAlertQueue::QUEUE_FILE_PATH = "/alerts.jsonl";
static HardwareSerial SimSerial(1);

bool SmsAlertQueue::begin() {
  SimSerial.begin(9600, SERIAL_8N1, PIN_SIM_UART_RX, PIN_SIM_UART_TX);
  pinMode(PIN_SIM_RST, OUTPUT);
  digitalWrite(PIN_SIM_RST, HIGH);

  if (!LittleFS.begin(true)) {
    return false;
  }
  return true;
}

bool SmsAlertQueue::enqueue(const QueuedSmsAlert& alert) {
  File f = LittleFS.open(QUEUE_FILE_PATH, FILE_APPEND);
  if (!f) return false;

  StaticJsonDocument<384> doc;
  doc["id"] = alert.id;
  doc["patient_id"] = alert.patientId;
  doc["bed_id"] = alert.bedId;
  doc["ts"] = (unsigned long long)alert.eventTimestampMs;
  doc["priority"] = priorityToStr(alert.priority);
  doc["rule_id"] = alert.triggeringRuleId;
  doc["payload"] = alert.smsPayload;
  doc["attempts"] = alert.attemptCount;

  serializeJson(doc, f);
  f.println();
  f.close();
  return true;
}

size_t SmsAlertQueue::pendingCount() {
  if (!LittleFS.exists(QUEUE_FILE_PATH)) return 0;
  File f = LittleFS.open(QUEUE_FILE_PATH, FILE_READ);
  if (!f) return 0;
  size_t count = 0;
  while (f.available()) {
    String line = f.readStringUntil('\n');
    line.trim();
    if (line.length() > 0) count++;
  }
  f.close();
  return count;
}

bool SmsAlertQueue::checkGsmRegistered() {
#if SIMULATION_MODE
  return true;
#else
  SimSerial.println("AT+CREG?");
  uint32_t start = millis();
  String resp;
  while (millis() - start < 1500) {
    while (SimSerial.available()) resp += (char)SimSerial.read();
    if (resp.indexOf("+CREG: 0,1") >= 0 || resp.indexOf("+CREG: 0,5") >= 0) {
      return true;
    }
  }
  return false;
#endif
}

bool SmsAlertQueue::sendViaSim800L(const char* recipient, const char* body) {
#if SIMULATION_MODE
  Serial.printf("[SIM800L-SIM] AT+CMGS=\"%s\" -> %s\n", recipient, body);
  return true;
#else
  SimSerial.println("AT+CMGF=1");
  delay(200);
  SimSerial.printf("AT+CMGS=\"%s\"\r\n", recipient);
  uint32_t waitPrompt = millis();
  bool gotPrompt = false;
  while (millis() - waitPrompt < 3000) {
    if (SimSerial.available() && SimSerial.read() == '>') {
      gotPrompt = true;
      break;
    }
  }
  if (!gotPrompt) return false;

  SimSerial.print(body);
  SimSerial.write(26); // Ctrl+Z to submit SMS

  uint32_t waitAck = millis();
  String ack;
  while (millis() - waitAck < 10000) {
    while (SimSerial.available()) ack += (char)SimSerial.read();
    if (ack.indexOf("+CMGS:") >= 0 && ack.indexOf("OK") >= 0) {
      return true; // Confirmed modem submission
    }
    if (ack.indexOf("ERROR") >= 0) {
      return false;
    }
  }
  return false;
#endif
}

size_t SmsAlertQueue::flushFifo(bool gsmSimulatedOnline) {
  if (!LittleFS.exists(QUEUE_FILE_PATH)) return 0;
  if (!gsmSimulatedOnline || !checkGsmRegistered()) return 0;

  File f = LittleFS.open(QUEUE_FILE_PATH, FILE_READ);
  if (!f) return 0;

  std::vector<String> remainingLines;
  size_t sentCount = 0;
  bool modemBlocked = false;

  while (f.available()) {
    String line = f.readStringUntil('\n');
    line.trim();
    if (line.length() == 0) continue;

    if (modemBlocked) {
      remainingLines.push_back(line);
      continue;
    }

    StaticJsonDocument<384> doc;
    if (deserializeJson(doc, line) != DeserializationError::Ok) continue;

    const char* payload = doc["payload"] | "";
    uint16_t attempts = (doc["attempts"] | 0) + 1;

    if (sendViaSim800L(ALERT_SMS_RECIPIENT, payload)) {
      sentCount++; // Confirmed submission: omit from remainingLines
    } else {
      doc["attempts"] = attempts;
      String updatedLine;
      serializeJson(doc, updatedLine);
      remainingLines.push_back(updatedLine);
      modemBlocked = true; // Preserve strict FIFO ordering on failure
    }
  }
  f.close();

  // Rewrite LittleFS queue atomically with any unsent tail
  File out = LittleFS.open("/alerts.tmp", FILE_WRITE);
  if (out) {
    for (const auto& l : remainingLines) {
      out.println(l);
    }
    out.close();
    LittleFS.remove(QUEUE_FILE_PATH);
    LittleFS.rename("/alerts.tmp", QUEUE_FILE_PATH);
  }

  return sentCount;
}
