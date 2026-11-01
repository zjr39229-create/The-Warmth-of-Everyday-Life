import { LOCATIONS, THEME_META } from '../data/locations.js';

const THEME_ORDER = ['flavor', 'sound', 'light', 'lane'];
const SIDE = {
  flavor: 'side-left',
  sound: 'side-right',
  light: 'side-bottom-left',
  lane: 'side-bottom-right',
};
const KICKER = {
  flavor: '食味 · 灶火与碗沿',
  sound: '市声 · 人语与吆喝',
  light: '灯影 · 暮色与光',
  lane: '街巷 · 屋檐与脚步',
};
const DRAG_COPY = {
  flavor: ['左上 · 食味', 'A · FLAVOR · 曲线左移'],
  sound: ['右上 · 市声', 'D · SOUND · 曲线右移'],
  light: ['深入 · 灯影', 'W · LIGHT · 向前俯冲'],
  lane: ['后退 · 街巷', 'S · LANE · 后退收束'],
};

const $ = (id) => document.getElementById(id);

export function gallerySrc(loc, i) {
  const g = loc.gallery[i];
  return `/assets/gallery/${loc.id}-${g.kind}.jpg`;
}

export class UI {
  constructor({ onTheme, onNext, onJump, onClose, onEnter }) {
    this.onTheme = onTheme;
    this.onNext = onNext;
    this.onJump = onJump;
    this.onClose = onClose;
    this.onEnter = onEnter;
    this.loc = LOCATIONS[0];
    this.locIndex = 0;
    this.storyLoc = 0;
    this.themeKey = 'flavor';
    this.galleryIndex = 0;
    this.storyOpen = false;
    this.ready = false;
    this.swapTimer = 0;
    this.locTimer = 0;

    this.el = {
      app: $('app'),
      boot: $('boot'),
      bootBar: $('bootBar'),
      bootPct: $('bootPct'),
      bootStatus: $('bootStatus'),
      bootEnter: $('bootEnter'),
      loc: $('loc'),
      locNum: $('locNum'),
      locCity: $('locCity'),
      locName: $('locName'),
      locEn: $('locEn'),
      locIntro: $('locIntro'),
      locQuote: $('locQuote'),
      locBest: $('locBest'),
      locSign: $('locSign'),
      locWeather: $('locWeather'),
      locNav: $('locNav'),
      story: $('story'),
      storyClose: $('storyClose'),
      storyTabs: $('storyTabs'),
      stChar: $('stChar'),
      stEn: $('stEn'),
      stKicker: $('stKicker'),
      stNo: $('stNo'),
      stTitle: $('stTitle'),
      stBody: $('stBody'),
      stTags: $('stTags'),
      stMeta: $('stMeta'),
      stImg: $('stImg'),
      stCaption: $('stCaption'),
      stNote: $('stNote'),
      stThumbs: $('stThumbs'),
      stStamp: $('stStamp'),
      tkName: $('tkName'),
      tkSub: $('tkSub'),
      tkNo: $('tkNo'),
      tkCoord: $('tkCoord'),
      dials: $('dials'),
      dive: $('dive'),
      diveBtn: $('diveBtn'),
      hint: $('hint'),
      hudFocal: $('hudFocal'),
      hudDepth: $('hudDepth'),
      hudScene: $('hudScene'),
      hudCoord: $('hudCoord'),
      hudSplat: $('hudSplat'),
      topright: document.querySelector('.topright'),
      dragVeil: $('dragVeil'),
      dragPath: $('dragPath'),
      dragCurve: $('dragCurve'),
      dragCurveShadow: $('dragCurveShadow'),
      dragFrom: $('dragFrom'),
      dragTo: $('dragTo'),
      dragChip: $('dragChip'),
      dragChipAction: $('dragChipAction'),
      dragChipKey: $('dragChipKey'),
    };

    this._buildDials();
    this._buildNav();
    this._buildTabs();
    this._bind();
    this._buildCursor();
    this.setLocation(0);
  }

  _buildDials() {
    this.el.dials.querySelectorAll('.dial').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onTheme(btn.dataset.action);
      });
    });
  }

  _buildNav() {
    this.el.locNav.innerHTML = LOCATIONS.map((l, i) => `
      <button data-i="${i}" class="${i === this.locIndex ? 'active' : ''}" role="tab" aria-label="${l.city} ${l.name}">
        <b>${l.num}</b><span>${l.city}</span>
      </button>`).join('');
    this.el.locNav.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onJump(Number(b.dataset.i));
      });
    });
  }

  _buildTabs() {
    this.el.storyTabs.innerHTML = THEME_ORDER.map((k) => `
      <button data-theme="${k}" title="${THEME_META[k].label} · 快捷键 ${THEME_META[k].key}" aria-label="${THEME_META[k].label}">
        ${THEME_META[k].char}
      </button>`).join('');
    this.el.storyTabs.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onTheme(b.dataset.theme);
      });
    });
  }

  _bind() {
    this.el.storyClose.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onClose();
    });
    this.el.diveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onNext();
    });
    this.el.bootEnter.addEventListener('click', () => {
      if (!this.ready) return;
      this.el.boot.classList.add('boot-hidden');
      document.body.classList.add('ready');
      this.onEnter();
    });
  }

  _buildCursor() {
    this.cursor = document.createElement('div');
    this.cursor.className = 'cursor-ring';
    document.body.appendChild(this.cursor);
    this.cursorOn = false;
    this.cursorTimer = 0;
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.cursor.style.left = e.clientX + 'px';
      this.cursor.style.top = e.clientY + 'px';
      if (!this.cursorOn) {
        this.cursorOn = true;
        this.cursor.classList.add('on');
      }
      clearTimeout(this.cursorTimer);
      this.cursorTimer = setTimeout(() => {
        this.cursor.classList.remove('on');
        this.cursorOn = false;
      }, 1900);
      const hot = e.target.closest && e.target.closest('button, a, .story, .dial');
      this.cursor.classList.toggle('grow', !!hot);
    }, { passive: true });
    window.addEventListener('pointerdown', () => {
      clearTimeout(this.cursorTimer);
      this.cursor.classList.add('on', 'grow');
      this.cursorOn = true;
    });
    window.addEventListener('pointerup', () => this.cursor.classList.remove('grow'));
    document.addEventListener('pointerleave', () => {
      this.cursorOn = false;
      this.cursor.classList.remove('on');
    });
  }

  setLocation(index, { animate = false } = {}) {
    const loc = LOCATIONS[index];
    const changed = this.locIndex !== index;
    this.locIndex = index;
    this.loc = loc;

    if (animate && changed) {
      clearTimeout(this.locTimer);
      this.el.loc.classList.add('switching');
      if (this.el.topright) this.el.topright.classList.add('switching');
      this.locTimer = setTimeout(() => {
        this._fillLocation(loc);
        requestAnimationFrame(() => {
          this.el.loc.classList.remove('switching');
          if (this.el.topright) this.el.topright.classList.remove('switching');
        });
      }, 300);
    } else {
      clearTimeout(this.locTimer);
      this.el.loc.classList.remove('switching');
      if (this.el.topright) this.el.topright.classList.remove('switching');
      this._fillLocation(loc);
    }
  }

  _fillLocation(loc) {
    const root = document.documentElement;
    root.style.setProperty('--accent', loc.accent);
    root.style.setProperty('--accent-2', loc.accent2);
    if (this.el.app) this.el.app.dataset.scene = loc.id;

    this.el.locNum.textContent = loc.num;
    this.el.locCity.textContent = `${loc.city} · ${loc.district.split(' · ')[0]}`;
    this.el.locName.textContent = loc.name;
    this.el.locEn.textContent = loc.en;
    this.el.locIntro.textContent = loc.intro;
    this.el.locQuote.textContent = `“${loc.quote}”`;
    this.el.locBest.textContent = loc.best.split(' — ')[0];
    this.el.locSign.textContent = loc.signature.split(' · ')[0];
    this.el.locWeather.textContent = loc.weather;
    this.el.hudScene.textContent = `${loc.num} / 05`;
    this.el.hudCoord.textContent = loc.coord.replace(' / ', ' · ');

    this.el.locNav.querySelectorAll('button').forEach((b, i) => {
      b.classList.toggle('active', i === this.locIndex);
    });

    loc.gallery.forEach((g, i) => {
      const img = new Image();
      img.src = gallerySrc(loc, i);
    });

    if (this.storyOpen) this.openStory(this.themeKey);
  }

  _placeStory(key) {
    const side = SIDE[key];
    document.body.classList.add('story-open');
    ['side-left', 'side-right', 'side-bottom-left', 'side-bottom-right'].forEach((c) => {
      document.body.classList.remove(c);
      this.el.story.classList.remove(c);
    });
    document.body.classList.add(side);
    const swapping = this.el.story.classList.contains('swapping');
    this.el.story.className = `story open ${side}${swapping ? ' swapping' : ''}`;
    this.el.story.setAttribute('aria-hidden', 'false');
  }

  openStory(key) {
    const loc = this.loc;
    const theme = loc.themes[key];
    if (!theme) return;

    const wasOpen = this.storyOpen;
    const contentChanged = !wasOpen || this.themeKey !== key || this.storyLoc !== this.locIndex;
    this.themeKey = key;
    this.storyOpen = true;

    if (!wasOpen) {
      this._placeStory(key);
      this._fillStory(key, loc, theme);
      this.storyLoc = this.locIndex;
      this.setActiveDial(key);
      return;
    }

    if (!contentChanged) {
      this.setActiveDial(key);
      return;
    }

    clearTimeout(this.swapTimer);
    this.el.story.classList.add('swapping');
    this.swapTimer = setTimeout(() => {
      this._placeStory(key);
      this._fillStory(key, loc, theme);
      this.storyLoc = this.locIndex;
      this.setActiveDial(key);
      requestAnimationFrame(() => this.el.story.classList.remove('swapping'));
    }, 205);
  }

  _fillStory(key, loc, theme) {
    this.el.stChar.textContent = THEME_META[key].char;
    this.el.stEn.textContent = THEME_META[key].en;
    this.el.stKicker.textContent = KICKER[key];
    this.el.stNo.textContent = `${THEME_META[key].key}—${loc.num}`;
    this.el.stTitle.textContent = theme.title;
    this.el.stBody.textContent = theme.body;
    this.el.stTags.innerHTML = theme.tags.map((t) => `<span>${t}</span>`).join('');
    this.el.stMeta.innerHTML = theme.meta.map((m) => `<p>· ${m}</p>`).join('');
    this.el.stStamp.textContent = loc.name.slice(0, 2);
    this.el.tkName.textContent = loc.name;
    this.el.tkSub.textContent = loc.en;
    this.el.tkNo.textContent = `NO.${loc.num}`;
    this.el.tkCoord.textContent = loc.coord.split(' / ')[0];

    this.el.storyTabs.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('active', b.dataset.theme === key);
    });

    this._buildThumbs();
    this.setGallery(theme.image);
  }

  _buildThumbs() {
    const loc = this.loc;
    this.el.stThumbs.innerHTML = loc.gallery.map((g, i) => `
      <button data-i="${i}" aria-label="${g.caption}">
        <img src="${gallerySrc(loc, i)}" alt="${g.caption}" loading="lazy" />
        <span>${g.caption.split(' · ')[0]}</span>
      </button>`).join('');
    this.el.stThumbs.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setGallery(Number(b.dataset.i));
      });
    });
  }

  setGallery(i) {
    const loc = this.loc;
    const g = loc.gallery[i] || loc.gallery[0];
    this.galleryIndex = i;
    const img = this.el.stImg;
    img.style.opacity = '0';
    const src = gallerySrc(loc, i);
    const swap = () => {
      img.src = src;
      img.alt = `${loc.name} · ${g.caption}`;
      img.style.opacity = '1';
    };
    if (img.src && img.complete) {
      requestAnimationFrame(swap);
    } else {
      swap();
    }
    img.onerror = () => { img.src = `/assets/images/${loc.id}.jpg`; };
    this.el.stCaption.textContent = g.caption;
    this.el.stNote.textContent = g.note;
    this.el.stThumbs.querySelectorAll('button').forEach((b, idx) => {
      b.classList.toggle('active', idx === i);
    });
  }

  closeStory() {
    clearTimeout(this.swapTimer);
    this.swapTimer = 0;
    this.storyOpen = false;
    this.el.story.classList.remove('open', 'swapping');
    this.el.story.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('story-open', 'side-left', 'side-right', 'side-bottom-left', 'side-bottom-right');
    this.setActiveDial(null);
  }

  setActiveDial(key) {
    this.el.dials.querySelectorAll('.dial').forEach((b) => {
      b.classList.toggle('active', b.dataset.action === key);
    });
  }

  showDive(show) {
    clearTimeout(this.diveTimer);
    if (show) {
      this.el.dive.hidden = false;
      requestAnimationFrame(() => this.el.dive.classList.add('show'));
    } else {
      this.el.dive.classList.remove('show');
      this.diveTimer = setTimeout(() => { this.el.dive.hidden = true; }, 520);
    }
  }

  setShot(shot) {
    this.el.app.dataset.shot = shot;
    this.setActiveDial(shot === 'front' ? null : shot);
    this.showDive(shot === 'light');
  }

  setFov(fov) {
    const focal = Math.round(432 / Math.tan((fov * Math.PI) / 360));
    this.el.hudFocal.textContent = `${fov.toFixed(1)}° / ${focal}px`;
  }

  setDepth(z) {
    this.el.hudDepth.textContent = `DEPTH · ${Math.abs(z).toFixed(1)}m`;
  }

  setSplatCount(n) {
    this.el.hudSplat.textContent = `${n.toLocaleString('en-US')} PTS`;
  }

  setLoading(frac, label) {
    const pct = Math.round(frac * 100);
    this.el.bootBar.style.width = `${pct}%`;
    this.el.bootPct.textContent = `${pct}%`;
    if (label) this.el.bootStatus.textContent = label;
  }

  readyToEnter() {
    this.ready = true;
    this.el.bootEnter.disabled = false;
    this.el.bootStatus.textContent = '显影完成 · 请进入街市';
  }

  markInteracted() {
    document.body.classList.add('has-interacted');
  }

  showDrag(dx, dy, startX, startY, curX, curY, action = 'flavor') {
    const dist = Math.hypot(dx, dy);
    if (dist < 10) {
      this.hideDrag();
      return;
    }
    const copy = DRAG_COPY[action] || DRAG_COPY.flavor;

    this.el.dragVeil.classList.add('show');
    this.el.dragPath.classList.add('show');

    const bend = Math.min(dist * 0.16, 46);
    const nx = -dy / Math.max(dist, 1);
    const ny = dx / Math.max(dist, 1);
    const cx = (startX + curX) / 2 + nx * bend;
    const cy = (startY + curY) / 2 + ny * bend;
    const pathD = `M ${startX} ${startY} Q ${cx} ${cy} ${curX} ${curY}`;
    this.el.dragCurve.setAttribute('d', pathD);
    this.el.dragCurveShadow.setAttribute('d', pathD);
    this.el.dragFrom.setAttribute('cx', startX);
    this.el.dragFrom.setAttribute('cy', startY);
    this.el.dragTo.setAttribute('cx', curX);
    this.el.dragTo.setAttribute('cy', curY);

    this.el.dragChipAction.textContent = copy[0];
    this.el.dragChipKey.textContent = copy[1];
    this.el.dragChip.hidden = false;
    this.el.dragChip.classList.add('show');
    const left = Math.min(Math.max(curX + 20, 18), window.innerWidth - 190);
    const top = Math.min(Math.max(curY + 18, 64), window.innerHeight - 70);
    this.el.dragChip.style.left = `${left}px`;
    this.el.dragChip.style.top = `${top}px`;
  }

  hideDrag() {
    this.el.dragVeil.classList.remove('show');
    this.el.dragPath.classList.remove('show');
    this.el.dragChip.classList.remove('show');
  }

  hideHint() {
    document.body.classList.add('has-interacted');
  }
}
