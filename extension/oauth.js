// The release packager pins shared OAuth to its registered extension ID.
// A local build can still use an independently configured Google client.
export const expectedId = null;
export function oauthState(runtime) {
  const manifest = runtime.getManifest();
  const configured = !!manifest.oauth2?.client_id;
  const shared = !!expectedId;
  const wrongId = shared && runtime.id !== expectedId;
  return { shared, wrongId, configured: configured && !wrongId };
}
