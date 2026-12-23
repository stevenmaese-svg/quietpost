// Vendor the pinned npm package locally. The SDK's public tracking options
// don't cover every internal diagnostic. Disable those paths too. Fail closed
// on upstream changes rather than silently re-enabling uploads.
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
const path = "node_modules/@inboxsdk/core/";
let code = readFileSync(path + "inboxsdk.js", "utf8");
function replaceOnce(original, replacement) {
  if (code.split(original).length !== 2)
    throw Error("Review InboxSDK privacy settings before updating the SDK");
  code = code.replace(original, replacement);
}
for (const header of [
  "function _trackEvent(appId, type, eventName, properties) {",
  "const sendError = rateLimit(function (report) {",
])
  replaceOnce(header, header + " return; // Quietpost: local diagnostics only");
replaceOnce(
  "const _extensionIsLoggerMaster = function () {",
  "const _extensionIsLoggerMaster = function () { return false; // Quietpost: leave other extensions alone",
);
replaceOnce(
  "if (_extensionIsLoggerMaster && typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {",
  "if (false) { // Quietpost: no shared telemetry queue uploads",
);
writeFileSync("extension/inboxsdk.js", code);
copyFileSync(path + "pageWorld.js", "extension/pageWorld.js");
