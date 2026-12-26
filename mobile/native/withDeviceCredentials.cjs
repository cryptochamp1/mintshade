const { withMainApplication } = require("expo/config-plugins");
const { copyFileSync } = require("node:fs");
const { join, dirname } = require("node:path");
module.exports = (config) =>
  withMainApplication(config, (mod) => {
    const main = mod.modResults;
    const registration = "packages.add(DeviceCredentialPackage())";
    if (!main.contents.includes(registration)) {
      if (!main.contents.includes("return packages"))
        throw Error("Check Android native module registration.");
      main.contents = main.contents.replace(
        "return packages",
        registration + "\n            return packages",
      );
    }
    copyFileSync(
      join(__dirname, "DeviceCredentialPackage.kt"),
      join(dirname(main.path), "DeviceCredentialPackage.kt"),
    );
    return mod;
  });
