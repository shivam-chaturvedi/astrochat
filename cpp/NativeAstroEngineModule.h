#pragma once

#include <AstroChatSpecJSI.h>
#include <memory>
#include <string>

namespace facebook::react {

class NativeAstroEngineModule : public NativeAstroEngineCxxSpec<NativeAstroEngineModule> {
 public:
  explicit NativeAstroEngineModule(std::shared_ptr<CallInvoker> jsInvoker);

  jsi::Value initEngine(jsi::Runtime& rt, jsi::String epheDir, jsi::String dbDir);
  jsi::Value computeBirthBatchAsync(jsi::Runtime& rt, jsi::Object req);
  jsi::Array computeInstantSync(
      jsi::Runtime& rt,
      double jdUt1,
      double ayanamsaCode,
      double nodeMode,
      double latitude,
      double longitude);
  jsi::Value computeTransitScanBatchAsync(
      jsi::Runtime& rt,
      double startJd,
      double endJd,
      double stepDays,
      double ayanamsaCode,
      double nodeMode);
  jsi::Value findPanchangaCrossingsBatchAsync(
      jsi::Runtime& rt,
      double birthJd,
      double ayanamsaCode);
  jsi::Array searchPlacesSync(
      jsi::Runtime& rt,
      jsi::String query,
      jsi::String countryBias,
      double limit);
  jsi::String execUserSql(
      jsi::Runtime& rt,
      jsi::String op,
      jsi::String key,
      jsi::String payload);
};

} // namespace facebook::react
