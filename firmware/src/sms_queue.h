#pragma once

#include <Arduino.h>
#include "../include/types.h"

class SmsAlertQueue {
public:
  bool begin();
  bool enqueue(const QueuedSmsAlert& alert);
  size_t pendingCount();

  // Attempts FIFO transmission via SIM800L AT commands; removes/marks sent ONLY after +CMGS confirmation
  size_t flushFifo(bool gsmSimulatedOnline = true);

  bool checkGsmRegistered();

private:
  static const char* QUEUE_FILE_PATH;
  bool sendViaSim800L(const char* recipient, const char* body);
};
