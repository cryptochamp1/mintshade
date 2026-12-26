const { withAppBuildGradle } = require("expo/config-plugins");

// Keep the APK's declared ABIs consistent with the compiled Expo modules.
// A release must never silently use the template debug certificate.
module.exports = (config) =>
  withAppBuildGradle(config, (mod) => {
    const tag = "// Mintshade signing and ABI selection";
    if (mod.modResults.contents.includes(tag)) return mod;
    mod.modResults.contents += `
${tag}
def msKey = System.getenv('MINTSHADE_ANDROID_KEYSTORE')
android {
    defaultConfig {
        ndk {
            abiFilters.clear()
            abiFilters.addAll((findProperty('reactNativeArchitectures') ?: 'arm64-v8a,armeabi-v7a').split(',') as List)
        }
    }
    if (msKey) {
        signingConfigs {
            mintshade {
                storeFile file(msKey)
                storePassword System.getenv('MINTSHADE_STORE_PASSWORD')
                keyAlias System.getenv('MINTSHADE_KEY_ALIAS')
                keyPassword System.getenv('MINTSHADE_KEY_PASSWORD')
            }
        }
    }
    buildTypes.release.signingConfig = msKey ? signingConfigs.mintshade : null
}
`;
    return mod;
  });
