#pragma once

#include <AstroChatSpecJSI.h>
#include <memory>
#include <string>

namespace facebook::react {

class NativeAstroEngineModule : public NativeAstroEngineCxxSpec<NativeAstroEngineModule> {
 public:
  explicit NativeAstroEngineModule(std::shared_ptr<CallInvoker> jsInvoker);
  ~NativeAstroEngineModule() override;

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
  jsi::Array resolveUtcToLocalSync(
      jsi::Runtime& rt,
      double utcEpochSec,
      jsi::String ianaTimezone);
  jsi::Array resolveWallClockToUtcSync(
      jsi::Runtime& rt,
      double year,
      double month,
      double day,
      double hour,
      double minute,
      double second,
      jsi::String ianaTimezone,
      double dstFold);
  jsi::Array computeVedicDayBoundsSync(
      jsi::Runtime& rt,
      double year,
      double month,
      double day,
      jsi::String ianaTimezone,
      double latitude,
      double longitude,
      double sunriseFlags);
  jsi::String dbQuickCheckSync(jsi::Runtime& rt);
  jsi::String dbQuarantineCorruptSync(jsi::Runtime& rt);
  void dbPruneQuarantineFilesSync(jsi::Runtime& rt, double maxAgeDays, double maxCount);
  jsi::String dbBeginTxSync(jsi::Runtime& rt);
  jsi::String dbCommitTxSync(jsi::Runtime& rt, jsi::String txToken);
  jsi::String dbRollbackTxSync(jsi::Runtime& rt, jsi::String txToken);
  jsi::String dbQuerySync(jsi::Runtime& rt, jsi::String sql, jsi::String paramsJson, jsi::String txToken);
  jsi::String dbExecSync(jsi::Runtime& rt, jsi::String sql, jsi::String paramsJson, jsi::String txToken);
  jsi::String dbExecTransactionBatchSync(jsi::Runtime& rt, jsi::String opsJson);
  jsi::String dbExecScriptSync(jsi::Runtime& rt, jsi::String sqlScript, jsi::String txToken);
  jsi::String dbPurgeAllFilesSync(jsi::Runtime& rt);
  jsi::Array resolveTimePreviewSync(
      jsi::Runtime& rt,
      double year,
      double month,
      double day,
      double hour,
      double minute,
      double second,
      jsi::String ianaTimezone,
      bool hasManualOffset,
      double manualOffsetMinutes,
      double dstFold);
  jsi::Array computeVargaLagnaMarginsSync(
      jsi::Runtime& rt,
      double jdUt1,
      double ayanamsaCode,
      double latitude,
      double longitude,
      double houseSystem,
      jsi::Array vargaNumbers);
  jsi::String checkLocalModelFileSync(jsi::Runtime& rt, jsi::String filename);
};

} // namespace facebook::react
