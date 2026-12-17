#include "NativeAstroEngineModule.h"
#include "AstroEngineCore.h"

#include <react/bridging/Promise.h>
#include <thread>
#include <vector>

namespace facebook::react {

namespace {
jsi::Array vectorToJsiArray(jsi::Runtime& rt, const std::vector<double>& vec) {
  jsi::Array arr(rt, vec.size());
  for (size_t i = 0; i < vec.size(); ++i) {
    arr.setValueAtIndex(rt, i, vec[i]);
  }
  return arr;
}
} // namespace

NativeAstroEngineModule::NativeAstroEngineModule(std::shared_ptr<CallInvoker> jsInvoker)
    : NativeAstroEngineCxxSpec(std::move(jsInvoker)) {}

jsi::Value NativeAstroEngineModule::initEngine(jsi::Runtime& rt, jsi::String epheDir, jsi::String dbDir) {
  auto promise = std::make_shared<AsyncPromise<jsi::Object>>(rt, jsInvoker_);
  std::string eDir = epheDir.utf8(rt);
  std::string dDir = dbDir.utf8(rt);
  auto invoker = jsInvoker_;

  std::thread([promise, invoker, eDir = std::move(eDir), dDir = std::move(dDir)]() {
    try {
      auto info = astro::initEngineCore(eDir, dDir);
      invoker->invokeAsync([promise, info = std::move(info)](jsi::Runtime& runtime) {
        jsi::Object obj(runtime);
        obj.setProperty(runtime, "swephVersion", jsi::String::createFromUtf8(runtime, info.swephVersion));
        obj.setProperty(runtime, "tzdataVersion", jsi::String::createFromUtf8(runtime, info.tzdataVersion));
        obj.setProperty(runtime, "ephemerisAssetHash", jsi::String::createFromUtf8(runtime, info.ephemerisAssetHash));
        obj.setProperty(runtime, "placesCount", static_cast<double>(info.placesCount));
        promise->resolve(std::move(obj));
      });
    } catch (const std::exception& ex) {
      std::string msg = ex.what();
      invoker->invokeAsync([promise, msg](jsi::Runtime&) {
        promise->reject(Error(msg));
      });
    }
  }).detach();

  return promise->get(rt);
}

jsi::Value NativeAstroEngineModule::computeBirthBatchAsync(jsi::Runtime& rt, jsi::Object reqObj) {
  auto promise = std::make_shared<AsyncPromise<std::vector<double>>>(rt, jsInvoker_);

  astro::BatchRequest req{};
  req.year = static_cast<int>(reqObj.getProperty(rt, "year").asNumber());
  req.month = static_cast<int>(reqObj.getProperty(rt, "month").asNumber());
  req.day = static_cast<int>(reqObj.getProperty(rt, "day").asNumber());
  req.hour = static_cast<int>(reqObj.getProperty(rt, "hour").asNumber());
  req.minute = static_cast<int>(reqObj.getProperty(rt, "minute").asNumber());
  req.second = static_cast<int>(reqObj.getProperty(rt, "second").asNumber());
  req.ianaTimezone = reqObj.getProperty(rt, "ianaTimezone").asString(rt).utf8(rt);
  req.hasManualOffset = reqObj.getProperty(rt, "hasManualOffset").asBool();
  req.manualOffsetMinutes = static_cast<int32_t>(reqObj.getProperty(rt, "manualOffsetMinutes").asNumber());
  req.dstFold = static_cast<int>(reqObj.getProperty(rt, "dstFold").asNumber());
  req.latitude = reqObj.getProperty(rt, "latitude").asNumber();
  req.longitude = reqObj.getProperty(rt, "longitude").asNumber();
  req.altitudeMeters = reqObj.getProperty(rt, "altitudeMeters").asNumber();
  req.ayanamsaCode = static_cast<int>(reqObj.getProperty(rt, "ayanamsaCode").asNumber());
  req.nodeMode = static_cast<int>(reqObj.getProperty(rt, "nodeMode").asNumber());
  req.houseSystem = static_cast<int>(reqObj.getProperty(rt, "houseSystem").asNumber());
  req.sunriseFlags = static_cast<int>(reqObj.getProperty(rt, "sunriseFlags").asNumber());
  req.ephemModeReq = static_cast<int>(reqObj.getProperty(rt, "ephemModeReq").asNumber());
  req.includeSensitivityScan = reqObj.getProperty(rt, "includeSensitivityScan").asBool();

  std::thread([promise, req = std::move(req)]() {
    try {
      auto vec = astro::computeBirthBatch(req);
      promise->resolve(std::move(vec));
    } catch (const std::exception& ex) {
      promise->reject(Error(ex.what()));
    }
  }).detach();

  return promise->get(rt);
}

jsi::Array NativeAstroEngineModule::computeInstantSync(
    jsi::Runtime& rt,
    double jdUt1,
    double ayanamsaCode,
    double nodeMode,
    double latitude,
    double longitude) {
  auto vec = astro::computeInstantProbe(
      jdUt1,
      static_cast<int>(ayanamsaCode),
      static_cast<int>(nodeMode),
      latitude,
      longitude);
  return vectorToJsiArray(rt, vec);
}

jsi::Value NativeAstroEngineModule::computeTransitScanBatchAsync(
    jsi::Runtime& rt,
    double startJd,
    double endJd,
    double stepDays,
    double ayanamsaCode,
    double nodeMode) {
  auto promise = std::make_shared<AsyncPromise<std::vector<double>>>(rt, jsInvoker_);
  std::thread([promise, startJd, endJd, stepDays, ay = static_cast<int>(ayanamsaCode), nm = static_cast<int>(nodeMode)]() {
    try {
      auto vec = astro::computeTransitScanBatch(startJd, endJd, stepDays, ay, nm);
      promise->resolve(std::move(vec));
    } catch (const std::exception& ex) {
      promise->reject(Error(ex.what()));
    }
  }).detach();
  return promise->get(rt);
}

jsi::Value NativeAstroEngineModule::findPanchangaCrossingsBatchAsync(
    jsi::Runtime& rt,
    double birthJd,
    double ayanamsaCode) {
  auto promise = std::make_shared<AsyncPromise<std::vector<double>>>(rt, jsInvoker_);
  std::thread([promise, birthJd, ay = static_cast<int>(ayanamsaCode)]() {
    try {
      auto vec = astro::findPanchangaCrossingsBatch(birthJd, ay);
      promise->resolve(std::move(vec));
    } catch (const std::exception& ex) {
      promise->reject(Error(ex.what()));
    }
  }).detach();
  return promise->get(rt);
}

jsi::Array NativeAstroEngineModule::searchPlacesSync(
    jsi::Runtime& rt,
    jsi::String query,
    jsi::String countryBias,
    double limit) {
  auto hits = astro::searchPlacesDb(query.utf8(rt), countryBias.utf8(rt), static_cast<int>(limit));
  jsi::Array arr(rt, hits.size());
  for (size_t i = 0; i < hits.size(); ++i) {
    const auto& h = hits[i];
    jsi::Object obj(rt);
    obj.setProperty(rt, "geonameId", static_cast<double>(h.geonameId));
    obj.setProperty(rt, "name", jsi::String::createFromUtf8(rt, h.name));
    obj.setProperty(rt, "district", jsi::String::createFromUtf8(rt, h.district));
    obj.setProperty(rt, "state", jsi::String::createFromUtf8(rt, h.state));
    obj.setProperty(rt, "countryCode", jsi::String::createFromUtf8(rt, h.countryCode));
    obj.setProperty(rt, "countryName", jsi::String::createFromUtf8(rt, h.countryName));
    obj.setProperty(rt, "latitude", h.latitude);
    obj.setProperty(rt, "longitude", h.longitude);
    obj.setProperty(rt, "timezone", jsi::String::createFromUtf8(rt, h.timezone));
    obj.setProperty(rt, "population", static_cast<double>(h.population));
    obj.setProperty(rt, "featureCode", jsi::String::createFromUtf8(rt, h.featureCode));
    arr.setValueAtIndex(rt, i, std::move(obj));
  }
  return arr;
}

jsi::String NativeAstroEngineModule::execUserSql(
    jsi::Runtime& rt,
    jsi::String op,
    jsi::String key,
    jsi::String payload) {
  auto res = astro::execUserSqlJson(op.utf8(rt), key.utf8(rt), payload.utf8(rt));
  return jsi::String::createFromUtf8(rt, res);
}

} // namespace facebook::react
