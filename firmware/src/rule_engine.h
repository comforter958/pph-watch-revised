#pragma once

#include "../include/types.h"

DerivedMetrics computeDerived(const PatientVitalsSnapshot& v, uint64_t nowMs);
RuleEvaluation evaluateRules(const PatientVitalsSnapshot& v, const DerivedMetrics& d);
