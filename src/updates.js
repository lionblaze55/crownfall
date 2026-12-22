'use strict';
// The update popup and check, for the Android app. In a browser there's nothing to update and
// `available` is false.
//
// The work happens in Kotlin (app/.../UpdateBridge.kt), reached through window.AndroidUpdate:
//   check(manual)  asks GitHub for a newer release
//   install()      downloads what was found and opens Android's installer
// It answers by calling the on* functions below.
const Updates = (() => {
  // Shortest time between automatic checks, so opening the game a lot doesn't bother GitHub.
  const CHECK_GAP = 6 * 3600 * 1000;
  const LAST_KEY = 'crownfall.updateCheck';
  const available = typeof window !== 'undefined' && !!window.AndroidUpdate;
  let waiting = null; // a release found during a battle, shown afterwards

  const lastCheck = () => {
    try {
      return +localStorage.getItem(LAST_KEY) || 0;
    } catch (e) {
      return 0;
    }
  };
  // Is "Check for updates when the app opens" on? It is unless it was turned off.
  const autoOn = () => Save.d.set.upd !== 0;

  // Called once when the game opens.
  function autoCheck() {
    if (available && autoOn() && Date.now() - lastCheck() > CHECK_GAP) window.AndroidUpdate.check(false);
  }
  // The "Check now" button.
  function checkNow() {
    if (!available) return;
    UI.toast('Checking for updates…');
    window.AndroidUpdate.check(true);
  }
  // Shows a release that was found while a battle was on. ui.js calls this on the title screen.
  function showWaiting() {
    if (waiting) popup(waiting);
  }

  // The popup: what's new, and the choice to update, wait or never be asked again.
  function popup(release) {
    waiting = null;
    const mb = release.size ? ' · ' + (release.size / 1048576).toFixed(1) + ' MB' : '';
    const box = UI.modal(`<h3 class="ol">Update available</h3>
      <div class="hint" style="margin:0 0 8px">Crownfall ${UI.esc(release.version)}${mb}. You have ${VERSION}.</div>
      <div class="notes">${UI.esc(release.notes || 'No notes for this version.')}</div>
      <div class="status" id="uStatus"></div>
      <div class="row"><button class="btn blue small" id="uLater">Later</button><button class="btn small" id="uGo">Update</button></div>
      <button class="btn ghost small" id="uNever" style="margin-top:12px">Don't show again</button>`);
    const button = id => box.querySelector(id);
    button('#uLater').onclick = () => {
      Sound.play('click');
      UI.closeModal();
    };
    button('#uNever').onclick = () => {
      Sound.play('click');
      Save.d.set.upd = 0;
      Save.save();
      UI.closeModal();
      UI.toast('You can turn this back on in Settings', 3500);
    };
    button('#uGo').onclick = () => {
      Sound.play('click');
      for (const id of ['#uGo', '#uNever']) button(id).disabled = true;
      onProgress(0);
      window.AndroidUpdate.install();
    };
  }
  // Text under the notes, if the popup is still open.
  function status(text) {
    const el = document.getElementById('uStatus');
    if (el) el.textContent = text;
  }

  // ---------- answers from Kotlin

  // release: {version, notes, size}, or null when this is the latest version.
  function onChecked(release, manual) {
    try {
      localStorage.setItem(LAST_KEY, Date.now());
    } catch (e) {}
    UI.refreshUpdates();
    if (!release) {
      if (manual) UI.toast('You have the latest version');
    } else if (manual || UI.idle()) popup(release);
    else waiting = release;
  }
  // Automatic checks fail quietly: being offline is normal.
  function onCheckFailed(manual) {
    if (manual) UI.toast("Couldn't reach GitHub. Check your connection.", 3000);
  }
  function onProgress(percent) {
    status('Downloading… ' + percent + '%');
  }
  function onInstalling() {
    status('');
    UI.closeModal();
  }
  function onInstallFailed() {
    status("The download didn't work. Try again later.");
    for (const id of ['uGo', 'uNever']) {
      const button = document.getElementById(id);
      if (button) button.disabled = false;
    }
  }

  return {
    available,
    lastCheck,
    autoOn,
    autoCheck,
    checkNow,
    showWaiting,
    onChecked,
    onCheckFailed,
    onProgress,
    onInstalling,
    onInstallFailed,
  };
})();
// Kotlin looks for it on window.
window.Updates = Updates;
