// 讀題語音：同一個聲音只改快慢（0.5～2 倍），預設 Google 國語（臺灣）
// 暫停會停在當下那個字，再按就從那個字接著唸。
const KEY = 'hcl-voice';
const S = { text: '', at: 0, base: 0, playing: false, paused: false, onState: () => {} };

export function voices() {
  const all = (window.speechSynthesis && speechSynthesis.getVoices()) || [];
  return all.filter(v => /zh[-_]TW|zh[-_]Hant|國語|臺灣|台灣/i.test(v.lang + v.name)).concat(all.filter(v => /^zh/i.test(v.lang) && !/zh[-_]TW|Hant/i.test(v.lang)));
}
export function prefs() {
  try { return { voice: '', rate: 1, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { voice: '', rate: 1 }; }
}
export function savePrefs(p) { try { localStorage.setItem(KEY, JSON.stringify({ ...prefs(), ...p })); } catch { /* 存不了沒關係 */ } }
function pickVoice() {
  const list = voices(), want = prefs().voice;
  return list.find(v => v.name === want) || list.find(v => /Google/.test(v.name) && /TW/i.test(v.lang)) || list.find(v => /TW/i.test(v.lang)) || list[0] || null;
}

function speakFrom(i) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(S.text.slice(i));
  const v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'zh-TW';
  u.rate = Math.min(2, Math.max(0.5, Number(prefs().rate) || 1));
  S.base = i; S.at = i;
  u.onboundary = e => { S.at = S.base + (e.charIndex || 0); };
  u.onend = () => { if (!S.paused) { S.playing = false; S.onState('stopped'); } };
  S.playing = true; S.paused = false;
  speechSynthesis.speak(u);
  S.onState('playing');
}

export function speak(text, onState) {
  if (!window.speechSynthesis) return false;
  S.text = String(text || ''); S.onState = onState || (() => {});
  speakFrom(0);
  return true;
}
// 暫停／繼續
export function togglePause() {
  if (!window.speechSynthesis || !S.text) return;
  if (S.playing && !S.paused) { S.paused = true; speechSynthesis.cancel(); S.onState('paused'); return 'paused'; }
  if (S.paused) { speakFrom(S.at); return 'playing'; }
}
export function stop() { if (window.speechSynthesis) { S.paused = false; S.playing = false; speechSynthesis.cancel(); S.onState('stopped'); } }
export const state = () => (S.paused ? 'paused' : S.playing ? 'playing' : 'stopped');

// 設定頁：聲音與速度
export function voiceControlsHtml() {
  const p = prefs();
  return `<label>聲音 <select class="tts-voice"></select></label>
    <label>速度 <input class="tts-rate" type="range" min="0.5" max="2" step="0.1" value="${p.rate}"> <b class="tts-rate-v">${Number(p.rate).toFixed(1)}x</b></label>
    <button type="button" class="tts-try">🔊 試聽</button>`;
}
export function bindVoiceControls(root) {
  const sel = root.querySelector('.tts-voice');
  const fill = () => {
    const list = voices(), cur = pickVoice();
    sel.innerHTML = list.length ? list.map(v => `<option ${cur && v.name === cur.name ? 'selected' : ''}>${v.name}</option>`).join('') : '<option>（這台裝置沒有中文語音）</option>';
  };
  fill();
  if (window.speechSynthesis) speechSynthesis.onvoiceschanged = fill;
  sel.onchange = () => savePrefs({ voice: sel.value });
  const r = root.querySelector('.tts-rate');
  r.oninput = () => { savePrefs({ rate: Number(r.value) }); root.querySelector('.tts-rate-v').textContent = Number(r.value).toFixed(1) + 'x'; };
  root.querySelector('.tts-try').onclick = () => speak('老鷹在天空滑翔，慢慢飛向遠方。');
}
