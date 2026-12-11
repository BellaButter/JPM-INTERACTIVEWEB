// One first-use signal per demo per page load, including keyboard/touch play.
// No player input, uploaded media, names or scores are included.
const started = new Set();
// Camera games add play_mode: camera, tap or camera_failed (camera chosen but blocked, so the game fell back to tapping).
export function demoStarted(demoId, extra = {}) {
  if (started.has(demoId)) return;
  started.add(demoId);
  document.dispatchEvent(new CustomEvent('jpm:demo-start', { detail: { demo_id: demoId, ...extra } }));
}
