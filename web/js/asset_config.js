// Build-time asset mode switch.
// The source tree defaults to remote assets; tools/build-static.mjs overwrites
// this file in the pure static release staging directory with "local".
export const ASSET_MODE = "remote";
