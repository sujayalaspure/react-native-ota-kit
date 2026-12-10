#import "OtaUpdateModule.h"
#import <React/RCTReloadCommand.h>

#if __has_include("ReactNativeOtaKit/ReactNativeOtaKit-Swift.h")
#import "ReactNativeOtaKit/ReactNativeOtaKit-Swift.h"
#else
#import "ReactNativeOtaKit-Swift.h"
#endif

@implementation OtaUpdateModule {
    OtaUpdateModuleImpl *_impl;
}

RCT_EXPORT_MODULE(OtaUpdateModule)

- (instancetype)init {
    if (self = [super init]) {
        _impl = [OtaUpdateModuleImpl new];
    }
    return self;
}

+ (BOOL)requiresMainQueueSetup {
    return NO;
}

- (void)getPendingBundlePath:(RCTPromiseResolveBlock)resolve
                      reject:(RCTPromiseRejectBlock)reject {
    resolve([_impl getPendingBundlePath]);
}

- (void)setPendingBundle:(NSString *)path
                 resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject {
    [_impl setPendingBundle:path];
    resolve(nil);
}

- (void)clearPendingBundle:(RCTPromiseResolveBlock)resolve
                    reject:(RCTPromiseRejectBlock)reject {
    [_impl clearPendingBundle];
    resolve(nil);
}

- (void)getActiveBundlePath:(RCTPromiseResolveBlock)resolve
                     reject:(RCTPromiseRejectBlock)reject {
    resolve([_impl getActiveBundlePath]);
}

- (void)setActiveBundlePath:(NSString *)path
                    resolve:(RCTPromiseResolveBlock)resolve
                     reject:(RCTPromiseRejectBlock)reject {
    [_impl setActiveBundlePath:path];
    resolve(nil);
}

- (void)clearActiveBundlePath:(RCTPromiseResolveBlock)resolve
                       reject:(RCTPromiseRejectBlock)reject {
    [_impl clearActiveBundlePath];
    resolve(nil);
}

- (void)setPreviousBundlePath:(NSString * _Nullable)path
                      resolve:(RCTPromiseResolveBlock)resolve
                       reject:(RCTPromiseRejectBlock)reject {
    [_impl setPreviousBundlePath:path];
    resolve(nil);
}

- (void)getPreviousBundlePath:(RCTPromiseResolveBlock)resolve
                       reject:(RCTPromiseRejectBlock)reject {
    resolve([_impl getPreviousBundlePath]);
}

- (void)incrementCrashCount:(RCTPromiseResolveBlock)resolve
                     reject:(RCTPromiseRejectBlock)reject {
    [_impl incrementCrashCount];
    resolve(nil);
}

- (void)getCrashCount:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject {
    resolve(@([_impl getCrashCount]));
}

- (void)resetCrashCount:(RCTPromiseResolveBlock)resolve
                 reject:(RCTPromiseRejectBlock)reject {
    [_impl resetCrashCount];
    resolve(nil);
}

- (void)verifyRelease:(NSString *)zipPath
                label:(NSString *)label
              channel:(NSString *)channel
             sequence:(double)sequence
      appVersionRange:(NSString *)appVersionRange
            signature:(NSString * _Nullable)signature
              resolve:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject {
    [_impl verifyRelease:zipPath
                   label:label
                 channel:channel
                sequence:sequence
         appVersionRange:appVersionRange
               signature:signature
                 resolve:resolve
                  reject:reject];
}

- (void)commitSequence:(double)sequence
               resolve:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject {
    [_impl commitSequence:sequence resolve:resolve reject:reject];
}

- (void)restartApp:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject {
    dispatch_async(dispatch_get_main_queue(), ^{
        RCTTriggerReloadCommandListeners(@"OTA Update");
        resolve(nil);
    });
}

- (void)getOrCreateOtaDir:(NSString *)label
                  resolve:(RCTPromiseResolveBlock)resolve
                   reject:(RCTPromiseRejectBlock)reject {
    [_impl getOrCreateOtaDir:label resolve:resolve reject:reject];
}

- (void)writeBase64File:(NSString *)path
             base64Data:(NSString *)base64Data
                resolve:(RCTPromiseResolveBlock)resolve
                 reject:(RCTPromiseRejectBlock)reject {
    [_impl writeBase64File:path base64Data:base64Data resolve:resolve reject:reject];
}

- (void)sha256File:(NSString *)path
           resolve:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject {
    [_impl sha256File:path resolve:resolve reject:reject];
}

- (void)unzipFile:(NSString *)zipPath
          destDir:(NSString *)destDir
          resolve:(RCTPromiseResolveBlock)resolve
           reject:(RCTPromiseRejectBlock)reject {
    [_impl unzipFile:zipPath destDir:destDir resolve:resolve reject:reject];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params {
    return std::make_shared<facebook::react::NativeOtaUpdateModuleSpecJSI>(params);
}

@end
