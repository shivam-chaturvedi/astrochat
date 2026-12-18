import Foundation
import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    configureAstroStorageAndAtlas()
    return true
  }

  private func configureAstroStorageAndAtlas() {
    let fm = FileManager.default
    guard let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
      return
    }
    let astroDir = appSupport.appendingPathComponent("AstroChat", isDirectory: true)
    do {
      try fm.createDirectory(at: astroDir, withIntermediateDirectories: true, attributes: nil)
      try excludeFromBackup(url: astroDir)
    } catch {
      NSLog("[AstroChat] Failed creating Application Support/AstroChat directory: %@", String(describing: error))
      return
    }

    unpackBundledAtlasIfNeeded(in: astroDir)
    excludeKnownDbFilesFromBackup(in: astroDir)
    AstroTurboModuleDelegate.setDefaultAppDataDir(astroDir.path)
  }

  private func unpackBundledAtlasIfNeeded(in astroDir: URL) {
    let fm = FileManager.default
    let dbURL = astroDir.appendingPathComponent("astro_places.sqlite")
    let stampURL = astroDir.appendingPathComponent("astro_places.version")
    let targetVersion = "geonames_2026_12_v1"

    if let attrs = try? fm.attributesOfItem(atPath: dbURL.path),
       let size = attrs[.size] as? NSNumber,
       size.int64Value > 100_000_000,
       let existingStamp = try? String(contentsOf: stampURL, encoding: .utf8),
       existingStamp.trimmingCharacters(in: .whitespacesAndNewlines) == targetVersion {
      try? excludeFromBackup(url: dbURL)
      try? excludeFromBackup(url: stampURL)
      return
    }

    guard let gzURL = Bundle.main.url(forResource: "astro_places", withExtension: "sqlite.gz") else {
      NSLog("[AstroChat] Bundled astro_places.sqlite.gz not found in main bundle")
      return
    }

    let tmpURL = astroDir.appendingPathComponent("astro_places.sqlite.tmp")
    if fm.fileExists(atPath: tmpURL.path) {
      try? fm.removeItem(at: tmpURL)
    }
    guard AstroTurboModuleDelegate.gunzipFile(atPath: gzURL.path, toPath: tmpURL.path) else {
      NSLog("[AstroChat] Failed decompressing astro_places.sqlite.gz")
      try? fm.removeItem(at: tmpURL)
      return
    }

    do {
      if fm.fileExists(atPath: dbURL.path) {
        try fm.removeItem(at: dbURL)
      }
      try fm.moveItem(at: tmpURL, to: dbURL)
      try targetVersion.write(to: stampURL, atomically: true, encoding: .utf8)
      try excludeFromBackup(url: dbURL)
      try excludeFromBackup(url: stampURL)
    } catch {
      NSLog("[AstroChat] Failed finalizing astro_places.sqlite unpack: %@", String(describing: error))
    }
  }

  private func excludeKnownDbFilesFromBackup(in astroDir: URL) {
    let fm = FileManager.default
    let candidates = [
      "astro_user.sqlite",
      "astro_user.sqlite-wal",
      "astro_user.sqlite-shm",
      "astro_user.sqlite-journal",
      "astro_places.sqlite",
      "astro_places.version",
    ]
    for name in candidates {
      let url = astroDir.appendingPathComponent(name)
      if fm.fileExists(atPath: url.path) {
        try? excludeFromBackup(url: url)
      }
    }
    if let items = try? fm.contentsOfDirectory(at: astroDir, includingPropertiesForKeys: nil) {
      for url in items where url.lastPathComponent.hasPrefix("astro_user.corrupt.") {
        try? excludeFromBackup(url: url)
      }
    }
  }

  private func excludeFromBackup(url: URL) throws {
    var mutableUrl = url
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try mutableUrl.setResourceValues(values)
  }
}
