#import <Foundation/Foundation.h>
#import <React_RCTAppDelegate/RCTDefaultReactNativeFactoryDelegate.h>

NS_ASSUME_NONNULL_BEGIN

@interface AstroTurboModuleDelegate : RCTDefaultReactNativeFactoryDelegate

+ (void)setDefaultAppDataDir:(NSString *)dir;
+ (BOOL)gunzipFileAtPath:(NSString *)srcPath toPath:(NSString *)dstPath;

@end

NS_ASSUME_NONNULL_END
