#if DEBUG
#import <React/RCTBridgeModule.h>
#import <Security/Security.h>
#import <LocalAuthentication/LocalAuthentication.h>

@interface PulseSecureMetadata : NSObject <RCTBridgeModule>
@end
@implementation PulseSecureMetadata
RCT_EXPORT_MODULE()
+ (BOOL)requiresMainQueueSetup { return NO; }

RCT_EXPORT_METHOD(listMetadata:(BOOL)showNames
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    NSMutableArray *out = [NSMutableArray array];
    LAContext *context = [LAContext new];
    context.interactionNotAllowed = YES;
    NSDictionary *classes = @{
      (__bridge id)kSecClassGenericPassword: @"Generic password",
      (__bridge id)kSecClassInternetPassword: @"Internet password",
      (__bridge id)kSecClassKey: @"Key"
    };
    NSDictionary *access = @{
      (__bridge id)kSecAttrAccessibleWhenUnlocked: @"When unlocked",
      (__bridge id)kSecAttrAccessibleAfterFirstUnlock: @"After first unlock",
      (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly: @"After first unlock · this device",
      (__bridge id)kSecAttrAccessibleWhenUnlockedThisDeviceOnly: @"Unlocked · this device",
      (__bridge id)kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly: @"Passcode · this device"
    };
    for (id cls in classes) {
      NSDictionary *query = @{
        (__bridge id)kSecClass: cls,
        (__bridge id)kSecMatchLimit: (__bridge id)kSecMatchLimitAll,
        (__bridge id)kSecReturnAttributes: @YES,
        (__bridge id)kSecUseAuthenticationContext: context
      };
      CFTypeRef result = NULL;
      OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
      if (status == errSecItemNotFound) continue;
      if (status != errSecSuccess) {
        reject(@"unavailable", @"Keychain metadata unavailable", nil);
        return;
      }
      NSArray *items = CFBridgingRelease(result);
      for (NSDictionary *item in items) {
        NSMutableDictionary *row = [@{@"kind": classes[cls]} mutableCopy];
        NSString *name = item[(__bridge id)kSecAttrService] ?: item[(__bridge id)kSecAttrLabel];
        if (showNames && [name isKindOfClass:NSString.class]) row[@"name"] = name;
        NSString *protection = access[item[(__bridge id)kSecAttrAccessible] ?: @""];
        if (protection) row[@"protection"] = protection;
        NSNumber *size = item[(__bridge id)kSecAttrKeySizeInBits];
        if (size) row[@"bits"] = size;
        [out addObject:row];
      }
    }
    resolve(out);
  });
}
@end
#endif
