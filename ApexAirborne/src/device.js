// Device detection, phone fullscreen + landscape lock.
const mq = (q) => { try { return window.matchMedia(q).matches; } catch { return false; } };

export const IS_TOUCH = mq('(pointer: coarse)') || (navigator.maxTouchPoints > 0 && !mq('(any-hover: hover)'));
export const IS_PHONE = IS_TOUCH && Math.min(window.screen.width, window.screen.height) < 600;

// Only real QA flags switch the game into QA mode (share links often carry ?fbclid= / ?utm_*).
const QA_KEYS = ['map', 'car', 'quality', 'glow', 'postfx', 'gray', 'seed', 'layout', 'noramps', 'overview',
  'bench', 'carsheet', 'density', 'test', 'qa', 'pitstop', 'photo', 'opponents'];
export const QA_MODE = (() => {
  const q = new URLSearchParams(window.location.search);
  return QA_KEYS.some((k) => q.has(k));
})();

const isStandalone = () => mq('(display-mode: fullscreen)') || mq('(display-mode: standalone)') || window.navigator.standalone === true;
export const canFullscreen = () => !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
export const fullscreenEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;

const lockLandscape = () => { try { window.screen.orientation?.lock?.('landscape')?.catch(() => {}); } catch { /* unsupported */ } };

export function enterFullscreen() {
  if (fullscreenEl()) return;
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return;
  try {
    const p = req.call(el, { navigationUI: 'hide' });
    if (p?.then) p.then(lockLandscape).catch(() => {});
    else lockLandscape();
  } catch { /* gesture not accepted */ }
}

// Buttons that start or resume play. Browsers only allow fullscreen from a user gesture.
const PLAY_SELECTOR = '#btn-start-standard,#btn-start-quick,#btn-start-free,#btn-launch-run,#draft-cards button,'
  + '#pit-cards button,#btn-pause-resume,#btn-pause-restart,#btn-end-retry,#btn-results-next';

export function initDevice() {
  document.body.classList.toggle('is-touch', IS_TOUCH);
  document.body.classList.toggle('is-phone', IS_PHONE);
  if (!IS_TOUCH) return;
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  if (!IS_PHONE) return;
  // No element fullscreen (iPhone Safari): the home-screen app is the only fullscreen route.
  if (!canFullscreen() && !isStandalone()) document.body.classList.add('no-fullscreen-api');
  let firstTap = true;
  const onTap = (e) => {
    if (isStandalone()) return;
    if (firstTap || e.target.closest?.(PLAY_SELECTOR)) enterFullscreen();
    firstTap = false;
  };
  document.addEventListener('click', onTap, true);
  document.getElementById('touch-controls')?.addEventListener('pointerup', () => { if (!isStandalone()) enterFullscreen(); });
}
