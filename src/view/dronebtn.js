// The camera drone's button (D146), top right of the game: a drone icon that launches the drone, parks it while it
// flies, and flies it again while it is parked. It does what {drone} does (Q, LB): a press of the 'drone' counter,
// which main.js reads. On touch screens it sits under the settings gear.

const CSS = `
#drnBtn { position: fixed; z-index: 16; top: calc(10px + env(safe-area-inset-top)); right: calc(12px + env(safe-area-inset-right)); width: 58px; height: 58px;
  border-radius: 50%; border: 2px solid rgba(255,255,255,.7); background: rgba(20,27,18,.6); padding: 0; cursor: pointer; color: #fff;
  display: none; flex-direction: column; align-items: center; justify-content: center; gap: 0; touch-action: manipulation; }
#drnBtn svg { width: 34px; height: 26px; pointer-events: none; }
#drnBtn .w { font: 600 10px/1 system-ui, sans-serif; text-shadow: 0 1px 2px #000; pointer-events: none; margin-top: 1px; }
#drnBtn .k { position: absolute; bottom: -9px; right: -11px; width: 22px; height: 22px; border-radius: 5px; background: #201400; color: #ffe9a8; font: 700 13px/22px system-ui, sans-serif; text-align: center; border: 1px solid #ffe9a8; }
#drnBtn.fly { background: rgba(232,162,58,.9); color: #201400; border-color: #fff; }
#drnBtn.fly .w { text-shadow: none; }
#drnBtn.park { border-color: #ffd36a; box-shadow: 0 0 10px 2px rgba(255,211,106,.6); }
body.touchui #drnBtn { right: calc(8px + env(safe-area-inset-right)); top: calc(56px + env(safe-area-inset-top)); width: 48px; height: 48px; }
body.touchui #drnBtn svg { width: 28px; height: 21px; }
body.touchui #drnBtn .k { display: none; }
`;
// a quadcopter from the front: body, two arms, two spinning rotors
const ICON = '<svg viewBox="0 0 34 26" fill="currentColor"><rect x="12" y="11" width="10" height="7" rx="2.5"/><rect x="3" y="12" width="28" height="2.4" rx="1.2"/>' +
  '<rect x="5" y="7" width="2" height="6"/><rect x="27" y="7" width="2" height="6"/><ellipse cx="6" cy="6.5" rx="5.5" ry="1.4"/><ellipse cx="28" cy="6.5" rx="5.5" ry="1.4"/>' +
  '<circle cx="17" cy="19.5" r="1.8" fill="#3a6db0"/></svg>';

export class DroneButton {
  /** press: called on a click or tap (main counts it as a {drone} press). */
  constructor(press) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const b = this.el = document.createElement('button');
    b.id = 'drnBtn'; b.innerHTML = ICON + '<span class="w"></span><span class="k">Q</span>';
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); press(); });
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(b);
    this.state = null;
  }

  /** Once a frame. state: null (hidden: not in a game), 'none', 'fly' or 'park'. key: what the {drone} key is called on this device. */
  sync(state, key) {
    const s = state + '|' + key;
    if (s === this.state) return;
    this.state = s;
    const b = this.el;
    b.style.display = state ? 'flex' : 'none';
    document.body.classList.toggle('drn', !!state);       // (the sticker button moves over: stickerui.js)
    if (!state) return;
    const w = state === 'fly' ? 'Park' : state === 'park' ? 'Fly' : 'Drone';
    b.querySelector('.w').textContent = w;
    b.querySelector('.k').textContent = key;
    b.title = (state === 'fly' ? 'Park the drone: it hovers where it is' : state === 'park' ? 'Fly the drone again' : 'Launch the camera drone') + ` (${key})`;
    b.classList.toggle('fly', state === 'fly'); b.classList.toggle('park', state === 'park');
  }
}
