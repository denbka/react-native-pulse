package dev.pulsern.secure;

import android.content.pm.ApplicationInfo;
import android.security.keystore.KeyInfo;
import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.*;
import com.facebook.react.uimanager.ViewManager;
import java.security.*;
import java.util.*;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;

public final class PulseSecurePackage implements ReactPackage {
  @Override public List<NativeModule> createNativeModules(ReactApplicationContext context) {
    if ((context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) {
      return Collections.emptyList();
    }
    return Collections.singletonList(new MetadataModule(context));
  }
  @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) {
    return Collections.emptyList();
  }

  public static final class MetadataModule extends ReactContextBaseJavaModule {
    MetadataModule(ReactApplicationContext context) { super(context); }
    @Override public String getName() { return "PulseSecureMetadata"; }

    @SuppressWarnings("deprecation")
    @ReactMethod public void listMetadata(boolean showNames, Promise promise) {
      try {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        WritableArray rows = Arguments.createArray();
        for (String alias : Collections.list(store.aliases())) {
          WritableMap row = Arguments.createMap();
          if (showNames) row.putString("name", alias);
          boolean isKey = store.isKeyEntry(alias);
          row.putString("kind", isKey ? "Key" : "Certificate");
          if (isKey) {
            try {
              // Use the system provider's handle for KeyInfo only. Never export key material.
              Key handle = store.getKey(alias, null);
              if (handle != null) {
                String algorithm = handle.getAlgorithm();
                row.putString("algorithm", algorithm);
                KeyInfo info = handle instanceof SecretKey
                  ? (KeyInfo) SecretKeyFactory.getInstance(algorithm, "AndroidKeyStore")
                      .getKeySpec((SecretKey)handle, KeyInfo.class)
                  : KeyFactory.getInstance(algorithm, "AndroidKeyStore")
                      .getKeySpec(handle, KeyInfo.class);
                row.putInt("bits", info.getKeySize());
                row.putBoolean("auth", info.isUserAuthenticationRequired());
                row.putString("protection", info.isInsideSecureHardware() ? "Hardware" : "Software");
              }
            } catch (GeneralSecurityException | RuntimeException unavailable) {
              // Some providers omit KeyInfo. Leave missing fields unset.
            }
          }
          rows.pushMap(row);
        }
        promise.resolve(rows);
      } catch (Exception unavailable) {
        promise.reject("unavailable", "Keystore metadata unavailable");
      }
    }
  }
}
