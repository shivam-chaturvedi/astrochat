#import "AstroTurboModuleDelegate.h"

#include "NativeAstroEngineModule.h"
#include "NativePaths.h"

#include <cstdio>
#include <memory>
#include <string>
#include <zlib.h>

@implementation AstroTurboModuleDelegate

+ (void)setDefaultAppDataDir:(NSString *)dir {
  astro::setDefaultAppDataDir(std::string([dir UTF8String] ?: ""));
}

+ (BOOL)gunzipFileAtPath:(NSString *)srcPath toPath:(NSString *)dstPath {
  const char *src = [srcPath fileSystemRepresentation];
  const char *dst = [dstPath fileSystemRepresentation];
  if (!src || !dst) return NO;

  gzFile gz = gzopen(src, "rb");
  if (!gz) return NO;

  FILE *out = std::fopen(dst, "wb");
  if (!out) {
    gzclose(gz);
    return NO;
  }

  char buf[65536];
  bool ok = true;
  int n = 0;
  while ((n = gzread(gz, buf, sizeof(buf))) > 0) {
    if (std::fwrite(buf, 1, static_cast<size_t>(n), out) != static_cast<size_t>(n)) {
      ok = false;
      break;
    }
  }
  if (n < 0) ok = false;

  std::fclose(out);
  gzclose(gz);
  return ok ? YES : NO;
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:(const std::string &)name
                                                      jsInvoker:(std::shared_ptr<facebook::react::CallInvoker>)jsInvoker {
  if (name == facebook::react::NativeAstroEngineModule::kModuleName) {
    return std::make_shared<facebook::react::NativeAstroEngineModule>(jsInvoker);
  }
  return [super getTurboModule:name jsInvoker:jsInvoker];
}

@end
