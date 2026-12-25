// Listening and talking back.
//
// iPhones are unreliable here: a Home Screen web app may be refused the speech service, may go
// quiet without any error, or may never say it has finished. So nothing below waits on the phone
// alone: we time the silence ourselves, and fall back to the microphone on the phone's keyboard.

const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
const PAUSE = 2000; // this long without a new word = finished talking
const NOTHING = 9000; // listening, but no words at all
const BLOCKED = ['not-allowed', 'service-not-allowed', 'language-not-supported'];

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage off */ } };

/** True when built-in listening is missing or has failed on this phone before. */
export const keyboardOnly = () => !Speech || read('gb-keyboard') === '1';
export const canRetry = () => Boolean(Speech) && read('gb-keyboard') === '1';
export const useKeyboard = (on) => write('gb-keyboard', on ? '1' : null);

export const talksBack = () => read('gb-quiet') !== '1';
export const setTalksBack = (on) => { write('gb-quiet', on ? null : '1'); if (!on) hush(); };

let silentTries = 0;

/**
 * Listens for one sentence.
 * onWords(text) as words arrive, onSlow() if the phone hasn't started yet,
 * onDone(text) with the sentence, onFail('blocked' | 'silence' | 'trouble').
 * Returns { finish, cancel }.
 */
export function listen({ onWords, onSlow, onDone, onFail }) {
  hush(); // an iPhone hears nothing while it is speaking
  const me = new Speech(); // a new one every time: reused ones go deaf on iPhones
  let heard = '';
  let started = false;
  let over = false;
  let quiet;
  const end = (fn, ...args) => {
    if (over) return;
    over = true;
    clearTimeout(quiet); clearTimeout(slow); clearTimeout(limit);
    try { me.abort(); } catch { /* already stopped */ }
    fn?.(...args);
  };
  const settle = () => {
    if (heard) { silentTries = 0; useKeyboard(false); return end(onDone, heard); }
    silentTries++;
    if (silentTries >= 2) { silentTries = 0; useKeyboard(true); return end(onFail, 'trouble'); }
    return end(onFail, 'silence');
  };
  const begin = () => { if (!started) { started = true; clearTimeout(slow); quiet = setTimeout(settle, NOTHING); } };

  me.lang = navigator.language || 'en-US';
  me.interimResults = true;
  me.onstart = me.onaudiostart = begin;
  me.onresult = (e) => {
    begin();
    const now = [...e.results].map((r) => r[0].transcript.trim()).filter(Boolean).join(' ');
    if (!now || now === heard) return;
    heard = now;
    onWords(heard);
    clearTimeout(quiet);
    quiet = setTimeout(settle, PAUSE);
  };
  me.onerror = (e) => {
    if (heard || e.error === 'no-speech' || e.error === 'aborted') return; // onend or our own timer finishes it
    if (BLOCKED.includes(e.error)) useKeyboard(true);
    end(onFail, BLOCKED.includes(e.error) ? 'blocked' : 'trouble');
  };
  me.onend = settle;
  // Do not give up early: the phone may still be asking for permission.
  const slow = setTimeout(() => onSlow?.(), 3000);
  const limit = setTimeout(() => (started ? settle() : end(onFail, 'trouble')), 45000);
  try { me.start(); } catch { useKeyboard(true); setTimeout(() => end(onFail, 'trouble')); }
  return { finish: () => (heard ? settle() : end(onFail, 'silence')), cancel: () => end() };
}

export function hush() { try { window.speechSynthesis?.cancel(); } catch { /* no voice */ } }

/** iPhones only speak after a tap has made them speak once. Call from a tap, never while listening. */
let primed = false;
export function prime() {
  if (primed || !window.speechSynthesis || !talksBack()) return;
  primed = true;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { /* no voice */ }
}

/** Says something out loud. Always resolves, even if the phone stays silent. */
export function say(text) {
  if (!talksBack() || !window.speechSynthesis || !text) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      hush();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = navigator.language || 'en-US';
      u.rate = 0.95;
      const mute = setTimeout(resolve, 1500);
      u.onstart = () => clearTimeout(mute);
      u.onend = u.onerror = resolve;
      setTimeout(resolve, 9000);
      setTimeout(() => speechSynthesis.speak(u), 200); // let the microphone let go first
    } catch { resolve(); }
  });
}
