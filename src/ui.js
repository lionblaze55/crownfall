'use strict';
// Everything outside the battle itself: saves, menus, campaign map, story scenes, deck builder, matchmaking,
// results, settings and the update popup. The markup and styles are in shell.html; screens are <section>
// elements with ids scr-*, switched by show().
const DECK_SLOTS = 5; // deck presets
const Save = {
  d: null,
  def() {
    const d = this.blank();
    // d.deck, the deck in use, is always the same array as the chosen preset, so editing one edits the other
    d.decks = Array.from({ length: DECK_SLOTS }, () => DEFAULT_DECK.slice());
    d.deck = d.decks[0];
    return d;
  },
  blank() {
    return {
      v: 2,
      xp: 0, // experience from every kind of match
      paid: 0, // levels whose cards have been handed out
      custom: null,
      name: 'Player',
      unlocked: START_CARDS.slice(),
      deck: DEFAULT_DECK.slice(),
      decks: null,
      deckSel: 0,
      stars: {},
      beaten: 0,
      wins: 0,
      run: null, // the Gauntlet run under way, see modes.js
      runBest: 0,
      bosses: {}, // most crowns per boss beaten
      set: { sfx: 1, mus: 1, vol: 30, shake: 1, hq: 1 },
    };
  },
  load() {
    try {
      const s = JSON.parse(localStorage.getItem('crownfall.save') || 'null');
      this.d = Object.assign(this.blank(), s || {});
      this.d.set = Object.assign(this.blank().set, (s && s.set) || {});
      // Before v2 the default volume was 80. Lower it for players who never moved the slider.
      if (this.d.v < 2) {
        if (this.d.set.vol === 80) this.d.set.vol = this.blank().set.vol;
        this.d.v = 2;
      }
      this.d.unlocked = this.d.unlocked.filter(c => CARDS[c]);
    } catch (e) {
      this.d = this.blank();
    }
    // Every preset is eight different cards that exist. A save from before presets keeps its deck as preset 1.
    const fix = deck => {
      const d = (Array.isArray(deck) ? deck : []).filter((c, i, a) => CARDS[c] && a.indexOf(c) === i).slice(0, 8);
      while (d.length < 8) d.push(this.d.unlocked.concat(START_CARDS).find(u => d.indexOf(u) < 0));
      return d;
    };
    const old = Array.isArray(this.d.decks) ? this.d.decks : [this.d.deck];
    this.d.decks = Array.from({ length: DECK_SLOTS }, (_, i) => fix(old[i] || DEFAULT_DECK));
    this.d.deckSel = this.d.deckSel >= 0 && this.d.deckSel < DECK_SLOTS ? Math.floor(this.d.deckSel) : 0;
    this.d.deck = this.d.decks[this.d.deckSel];
  },
  save() {
    try {
      localStorage.setItem('crownfall.save', JSON.stringify(this.d));
    } catch (e) {}
  },
};

const UI = (() => {
  const $ = id => document.getElementById(id);
  let cur = 'title',
    inBattle = false,
    netCtx = null,
    pendingJob = null,
    selColl = null;
  const myAv = { skin: '#f1c19a', hair: '#6e4321', helm: 'none', beard: false, coat: '#2f80ff', eyes: 'happy' };
  // low-poly faceted crown
  const crownSvg = (gem, dim) => {
    const a = dim ? '#5a4a6e' : '#f2c14e',
      b = dim ? '#4a3d5c' : '#d99a2b',
      c2 = dim ? '#6a5a80' : '#ffd970',
      d = dim ? '#3a2f4a' : '#b5652a';
    return `<svg viewBox="0 0 64 54"><polygon points="6,44 3,12 19,27" fill="${a}"/><polygon points="6,44 19,27 32,44" fill="${b}"/><polygon points="19,27 32,4 32,44" fill="${c2}"/><polygon points="32,4 45,27 32,44" fill="${a}"/><polygon points="32,44 45,27 58,44" fill="${b}"/><polygon points="45,27 61,12 58,44" fill="${c2}"/><polygon points="5,41 59,41 57,52 7,52" fill="${d}"/><polygon points="32,24 37,31 32,38 27,31" fill="${dim ? '#2a2238' : gem || '#e8604c'}"/></svg>`;
  };
  // Firewatch-style low-poly mountain poster (procedural SVG)
  const POSTERS = [
    {
      sky: ['#2f2350', '#6a3d6e', '#c4596a', '#f08a5a', '#f8c27a'],
      sun: '#fff0c4',
      layers: ['#e8a07a', '#c4706a', '#8a4a62', '#5a3456', '#2e1f3e'],
    },
    {
      sky: ['#13283a', '#1f4a5a', '#3a7a7a', '#7fb39a', '#f0d6a0'],
      sun: '#fff6d8',
      layers: ['#8cc0a8', '#5f9a8a', '#3d7472', '#26505a', '#152e3a'],
    },
    {
      sky: ['#3a1f2e', '#7a3a3a', '#d0623e', '#f39a4a', '#ffd27a'],
      sun: '#fff3c8',
      layers: ['#f0a860', '#d0763e', '#9a4a34', '#62302c', '#2e1a1e'],
    },
  ];
  // The layered mountain landscape behind the menus, drawn as SVG. k picks one of POSTERS.
  function posterSVG(k) {
    const P = POSTERS[k % POSTERS.length];
    let sd = 99 + k * 7;
    const r = () => {
      sd = (sd * 9301 + 49297) % 233280;
      return sd / 233280;
    };
    const W = 400,
      H = 860;
    let out = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">`;
    const bh = [0, 150, 270, 360, 430, 520];
    P.sky.forEach(
      (c, i) => (out += `<rect x="0" y="${bh[i]}" width="${W}" height="${(bh[i + 1] || H) - bh[i] + 2}" fill="${c}"/>`),
    );
    out += `<polygon points="${[...Array(8)]
      .map((_, i) => {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        return (300 + Math.cos(a) * 44).toFixed(1) + ',' + (120 + Math.sin(a) * 44).toFixed(1);
      })
      .join(' ')}" fill="${P.sun}" opacity=".95"/>`;
    for (let L = 0; L < 5; L++) {
      const base = 430 + L * 95,
        amp = 120 - L * 12,
        n = 7 + L * 2,
        pts = [];
      for (let i = 0; i <= n; i++) pts.push([(i / n) * (W + 80) - 40, base - amp * (0.35 + r() * 0.65) * (i % 2 ? 1 : 0.55)]);
      out += `<polygon points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')} ${W + 40},${H} -40,${H}" fill="${P.layers[L]}"/>`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i],
          q = pts[i + 1],
          top = p[1] < q[1] ? p : q;
        out += `<polygon points="${top[0].toFixed(1)},${top[1].toFixed(1)} ${((p[0] + q[0]) / 2).toFixed(1)},${(base + 40).toFixed(1)} ${(p[1] < q[1] ? q : p)[0].toFixed(1)},${(p[1] < q[1] ? q : p)[1].toFixed(1)}" fill="#000" opacity="${(0.06 + r() * 0.06).toFixed(2)}"/>`;
      }
      if (L >= 3)
        for (let t = 0; t < 14 + L * 4; t++) {
          const x = r() * W,
            y = base - amp * 0.25 + r() * 120,
            h = 30 + r() * 40 + L * 10,
            w = h * 0.36;
          out += `<polygon points="${x},${y - h} ${x + w},${y} ${x - w},${y}" fill="${P.layers[L]}" />`;
          out += `<polygon points="${x},${y - h} ${x + w},${y} ${x},${y}" fill="#000" opacity=".12"/>`;
        }
    }
    for (let i = 0; i < 5; i++) {
      const x = 60 + r() * 220,
        y = 160 + r() * 140;
      out += `<path d="M${x} ${y} l7 -5 l7 5 l7 -5 l7 5" stroke="#2e1f3e" stroke-width="2.4" fill="none" opacity=".7"/>`;
    }
    return out + '</svg>';
  }
  let posterK = Math.floor(Math.random() * 3);
  // Shows or hides that landscape.
  function setPoster(on, k) {
    const p = $('poster');
    if (k !== undefined && k !== posterK) {
      posterK = k;
      p.innerHTML = posterSVG(k);
    }
    if (!p.innerHTML) p.innerHTML = posterSVG(posterK);
    p.classList.toggle('on', on);
  }
  const lockSvg =
    '<svg class="lock" viewBox="0 0 26 30"><polygon points="5,13 5,8 9,3 13,1 17,3 21,8 21,13 17,13 17,9 15,6 13,5 11,6 9,9 9,13" fill="#fff4e3"/><polygon points="2,13 24,13 24,29 2,29" fill="#fff4e3"/><polygon points="13,18 15,21 13,24 11,21" fill="#1b1830"/></svg>';

  // Switches to a screen (scr-<id>) and refreshes it. null hides them all, for the battle.
  function show(id) {
    for (const s of document.querySelectorAll('.screen')) s.classList.remove('on');
    cur = id;
    setPoster(!!id);
    if (id) {
      const el = $('scr-' + id);
      el.classList.add('on');
    }
    if (id === 'title') {
      refreshTitle();
      Updates.showWaiting();
    }
    if (id === 'campaign') buildCampaign();
    if (id === 'deck') buildDeck();
    if (id === 'friend') buildFriend();
    if (id === 'settings') buildSettings();
    if (id === 'play') buildPlay();
    if (id === 'run') Modes.buildRun();
    if (id === 'boss') Modes.buildBoss();
  }
  // Short message near the top of the screen.
  function toast(s, ms) {
    const t = $('toast');
    t.textContent = s;
    t.classList.remove('on');
    void t.offsetWidth;
    t.classList.add('on');
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove('on'), ms || 2200);
  }
  // Opens the dialog with this HTML and returns its element so the caller can wire up buttons.
  function modal(html, cls) {
    $('modalBox').innerHTML = html;
    $('modal').classList.add('on');
    return $('modalBox');
  }
  // Closes the dialog.
  function closeModal() {
    $('modal').classList.remove('on');
  }
  // A card as an HTML element: art, cost and name.
  function cardEl(id, opts) {
    opts = opts || {};
    const d = CARDS[id],
      el = document.createElement('div');
    el.className = 'card' + (opts.cls ? ' ' + opts.cls : '');
    const rar = RARE[d.rar];
    el.style.background = `linear-gradient(${rar.c1},${rar.c2})`;
    el.style.padding = '3px';
    const cv = document.createElement('canvas');
    const src = Art.portrait(id, 96, 0);
    cv.width = src.width;
    cv.height = src.height;
    cv.getContext('2d').drawImage(src, 0, 0);
    cv.style.borderRadius = '7px';
    el.appendChild(cv);
    const cost = document.createElement('div');
    cost.className = 'cost ol';
    cost.textContent = d.cost;
    el.appendChild(cost);
    if (!opts.noName) {
      const nm = document.createElement('div');
      // long words (Shieldbearer) get smaller letters so they fit the card
      nm.className = 'nm ol' + (d.n.split(' ').some(w => w.length > 8) ? ' long' : '');
      nm.textContent = d.n;
      el.appendChild(nm);
    }
    return el;
  }
  // Total campaign crowns.
  function stars() {
    return Object.values(Save.d.stars).reduce((a, b) => a + b, 0);
  }

  // ---------- experience and unlocks
  // Every match gives experience, every level hands out the next cards in UNLOCK_ORDER. Locked cards are only
  // there to keep the first few matches simple, so levels come quickly.
  function level() {
    return 1 + Math.floor(Save.d.xp / XP_LEVEL);
  }
  // Experience for a finished match. Losing still counts, but not giving up in the first seconds.
  function xpFor(r, ctx, win, draw) {
    const played = r.S.tick >= 45 * TICK || r.S.reason === 'king';
    if (r.mode === 'net' && !ctx.boss) return !played ? 0 : win ? 100 : draw ? 70 : 60;
    if (ctx.boss) return win ? 80 : played ? 25 : 0;
    if (ctx.run) return win ? 30 : played ? 10 : 0;
    if (ctx.stage !== undefined) return ctx.stage < 0 ? 0 : win ? (ctx.stage >= Save.d.beaten ? 60 : 30) : played ? 10 : 0;
    return win ? 40 : played ? 15 : 0;
  }
  // Adds experience and unlocks the cards of every level reached. Returns the new cards.
  function gainXp(n) {
    Save.d.xp += n;
    const got = [];
    while (Save.d.paid < level() - 1) {
      Save.d.paid++;
      for (const c of UNLOCK_ORDER.filter(c => Save.d.unlocked.indexOf(c) < 0).slice(0, LEVEL_CARDS)) {
        Save.d.unlocked.push(c);
        got.push(c);
      }
    }
    return got;
  }
  // The level at which a locked card unlocks by itself.
  function unlockLevel(id) {
    const i = UNLOCK_ORDER.filter(c => Save.d.unlocked.indexOf(c) < 0).indexOf(id);
    return i < 0 ? 0 : Save.d.paid + 2 + Math.floor(i / LEVEL_CARDS);
  }
  // Updates the name, crown count and version on the title screen.
  function refreshTitle() {
    $('pName').textContent = Save.d.name;
    $('tStars').innerHTML = crownSvg() + ' ' + stars() + ' / ' + STAGES.length * 3;
    const xp = Save.d.xp % XP_LEVEL;
    $('tLvl').innerHTML =
      `<b>Level ${level()}</b><span class="xpbar"><i style="width:${xp}%"></i></span><span>${xp} / ${XP_LEVEL} XP</span>`;
    $('verLbl').textContent = 'v' + VERSION + (Net.lanAvailable() ? ' · Android' : '');
  }

  // ---------- story scenes
  const avCache = {};
  // Name and portrait for a line of dialogue. 'foe' is the stage's opponent.
  function speaker(who, stageIdx) {
    let name,
      av,
      right = false;
    if (who === 'foe') {
      const st = STAGES[stageIdx];
      name = st.name;
      av = st.av;
      right = true;
    } else {
      const c = CAST[who];
      name = c.name;
      av = c.av || STAGES[c.stage].av;
      right = who === 'hollow' || (who === 'seraphine' && stageIdx === 19) || (who === 'aurelian' && stageIdx === 9);
    }
    const key = who + '|' + (who === 'foe' ? stageIdx : '');
    if (!avCache[key]) avCache[key] = Art.avatar(av, 128, right ? 1 : 0);
    return { name, cv: avCache[key], right };
  }
  // The rule twists, as the menus name them.
  const TWISTS = {
    day: {
      n: 'Day and night',
      d: 'Night falls with double mana. Some cards are stronger by day, others by night. A small sun or moon on a card shows its best time.',
    },
    arena: { n: 'Arena effects', d: 'Thickets, sandstorms, ice, rockfalls or lava, depending on the region.' },
    bridge: { n: 'Breakable bridges', d: 'Heavy troops wear a bridge down until it falls for 15 seconds.' },
    power: { n: 'Comeback powers', d: 'Lose a tower and you pick one of three powers to use at once.' },
  };
  // The list of a stage's special rules, in words.
  function rulesHtml(st) {
    const r = st.rules || {},
      i = STAGES.indexOf(st),
      f = stageFeat(i),
      out = [];
    for (const k of ['day', 'power', 'bridge'])
      if (FEAT_FROM[k] === i) out.push(['good', '<b>New: ' + TWISTS[k].n + '.</b> ' + TWISTS[k].d]);
    if (f.arena) {
      const fx = ARENA_FX[regionOf(st.theme).id];
      out.push([
        FEAT_FROM.arena === i ? 'good' : '',
        (FEAT_FROM.arena === i ? '<b>New: every region has its own effect.</b> ' : '') + fx.n + ': ' + fx.d,
      ]);
    }
    if (!out.length && !st.rules) return '';
    if (r.storm) out.push(['', 'Storm: lightning strikes the field every ' + r.storm + 's, hurting both sides']);
    if (r.erate && r.erate[1] > 1) out.push(['', 'Enemy mana flows ' + Math.round((r.erate[1] - 1) * 100) + '% faster']);
    if (r.towerHp && r.towerHp[1] > 1)
      out.push(['', 'Enemy towers have ' + Math.round((r.towerHp[1] - 1) * 100) + '% more health']);
    if (r.startE && r.startE[0] > 5) out.push(['good', "Seraphine's light: you start with " + r.startE[0] + ' mana']);
    return '<div class="rules">' + out.map(o => `<div class="${o[0]}">${o[1]}</div>`).join('') + '</div>';
  }
  let storyDone = null;
  // Plays a list of story items (act cards, dialogue lines, the epilogue), then calls done. Tap to go on, Skip to jump
  // to the end.
  function playStory(seq, done) {
    if (!seq.length) {
      done();
      return;
    }
    const el = $('story'),
      body = $('stBody');
    let k = 0,
      typing = null;
    Sound.music('story');
    storyDone = () => {
      clearInterval(typing);
      el.classList.remove('on', 'act');
      storyDone = null;
      setPoster(!!cur);
      Sound.music('menu');
      done();
    };
    const next = () => {
      clearInterval(typing);
      if (k >= seq.length) {
        storyDone();
        return;
      }
      const it = seq[k++];
      if (it.act || it.epi) {
        const A = it.act ? ACTS[it.act - 1] : { title: 'Epilogue', name: 'Sunrise', lines: EPILOGUE };
        el.classList.add('act');
        body.innerHTML = `<div class="actbg">${posterSVG(it.act ? [0, 2, 1][it.act - 1] : 2)}<div class="actdim"></div></div><div class="actcard"><div class="k">${A.title}</div><h2>${A.name}</h2>${A.lines.map((l, n) => `<p style="animation-delay:${0.5 + n * 0.9}s">${fmt(l)}</p>`).join('')}<div class="more" style="position:static;margin-top:10px">Tap to continue</div></div>`;
        Sound.play('chapter');
        return;
      }
      el.classList.remove('act');
      const [who, text] = it.line,
        sp = speaker(who, it.stage);
      body.innerHTML = `<div class="box${sp.right ? ' right' : ''}"><div class="pt"></div><div class="bub"><div class="who">${sp.name}</div><div class="txt"></div><div class="more">Tap ▸</div></div></div>`;
      body.querySelector('.pt').appendChild(sp.cv);
      const full = fmt(text),
        tx = body.querySelector('.txt');
      let n = 0;
      Sound.play(who === 'pell' ? 'caw' : who === 'hollow' ? 'hollow' : 'talk');
      typing = setInterval(() => {
        n += 2;
        tx.textContent = full.slice(0, n);
        if (n >= full.length) {
          clearInterval(typing);
          typing = null;
        }
      }, 18);
      el._finish = () => {
        if (typing) {
          clearInterval(typing);
          typing = null;
          tx.textContent = full;
          return true;
        }
        return false;
      };
    };
    el.onclick = e => {
      if (e.target.id === 'stSkip') return;
      if (el._finish && el._finish()) return;
      Sound.play('tick', 0.4);
      next();
    };
    $('stSkip').onclick = e => {
      e.stopPropagation();
      Sound.play('click');
      storyDone && storyDone();
    };
    el.classList.add('on');
    el._finish = null;
    next();
  }
  // Puts the player's name into a line of dialogue.
  function fmt(t) {
    return String(t).replace(/\{you\}/g, Save.d.name || 'champion');
  }
  // Are story scenes turned on in Settings?
  function storyOn() {
    return Save.d.set.story !== 0;
  }
  // The scenes before a battle: the act card the first time an act starts, then the stage's dialogue.
  function preStory(i, go) {
    const st = STAGES[i],
      seq = [];
    Save.d.seen = Save.d.seen || {};
    const firstOfAct = i === 0 || (STAGES[i - 1].act || 1) !== (st.act || 1);
    if (firstOfAct && !Save.d.seen['act' + (st.act || 1)]) {
      seq.push({ act: st.act || 1 });
      Save.d.seen['act' + (st.act || 1)] = 1;
      Save.save();
    }
    if (storyOn() && STORY[i] && STORY[i].pre) for (const l of STORY[i].pre) seq.push({ line: l, stage: i });
    playStory(seq, go);
  }
  // The scenes after a battle, and the epilogue after the last one.
  function postStory(i, win, go) {
    const seq = [];
    if (storyOn() && STORY[i]) for (const l of (win ? STORY[i].win : STORY[i].lose) || []) seq.push({ line: l, stage: i });
    if (win && i === STAGES.length - 1) seq.push({ epi: 1 });
    playStory(seq, go);
  }

  // ---------- world map of the regions, with every stage as a node on the road
  const MAPR = {
    ice: {
      poly: [
        [0, 0],
        [130, 0],
        [120, 70],
        [80, 110],
        [0, 120],
      ],
      c: [52, 50],
    },
    stone: {
      poly: [
        [130, 0],
        [240, 0],
        [230, 60],
        [180, 95],
        [120, 70],
      ],
      c: [180, 38],
    },
    lava: {
      poly: [
        [240, 0],
        [360, 0],
        [360, 120],
        [280, 110],
        [230, 60],
      ],
      c: [305, 50],
    },
    forest: {
      poly: [
        [0, 120],
        [80, 110],
        [140, 150],
        [130, 240],
        [0, 240],
      ],
      c: [60, 185],
    },
    desert: {
      poly: [
        [280, 110],
        [360, 120],
        [360, 240],
        [220, 240],
        [210, 170],
      ],
      c: [295, 185],
    },
    hollow: {
      poly: [
        [120, 70],
        [180, 95],
        [230, 60],
        [280, 110],
        [210, 170],
        [140, 150],
        [80, 110],
      ],
      c: [180, 125],
    },
  };
  // The campaign map as SVG: the regions, a dotted trail and a numbered node per stage.
  function worldMap() {
    const sh = (h, f) => Art.shade(h, f);
    let svg = `<svg viewBox="0 0 360 240" style="width:100%;display:block;border-radius:14px">`;
    let q = 77;
    const r = () => {
      q = (q * 16807) % 2147483647;
      return q / 2147483647;
    };
    for (const R of REGIONS) {
      const M = MAPR[R.id];
      svg += `<polygon points="${M.poly.map(p => p.join(',')).join(' ')}" fill="${R.col}"/>`;
      // facets: fan triangles from the centre, alternating light and shade
      M.poly.forEach((p, i) => {
        const n = M.poly[(i + 1) % M.poly.length];
        svg += `<polygon points="${M.c.join(',')} ${p.join(',')} ${n.join(',')}" fill="${i % 2 ? sh(R.col, -0.08) : sh(R.col, 0.05)}"/>`;
      });
      // a few glyphs per region
      for (let k = 0; k < 7; k++) {
        const a = r() * 6.28,
          d = 14 + r() * 30,
          x = M.c[0] + Math.cos(a) * d * 1.3,
          y = M.c[1] + Math.sin(a) * d * 0.8;
        if (R.id === 'forest') svg += `<polygon points="${x},${y - 9} ${x + 5},${y + 3} ${x - 5},${y + 3}" fill="${R.dk}"/>`;
        else if (R.id === 'ice')
          svg += `<polygon points="${x},${y - 10} ${x + 4},${y + 3} ${x - 4},${y + 3}" fill="#ffffff" opacity=".8"/>`;
        else if (R.id === 'stone')
          svg += `<polygon points="${x},${y - 11} ${x + 7},${y + 3} ${x - 7},${y + 3}" fill="${R.dk}"/><polygon points="${x},${y - 11} ${x + 2.5},${y - 6} ${x - 2.5},${y - 6}" fill="#fff"/>`;
        else if (R.id === 'lava')
          svg += `<polygon points="${x},${y - 7} ${x + 7},${y + 3} ${x - 7},${y + 3}" fill="#2a2226"/><polygon points="${x - 1.5},${y - 7} ${x + 1.5},${y - 7} ${x},${y - 3}" fill="#ff7a2a"/>`;
        else if (R.id === 'desert')
          svg += `<path d="M${x - 8} ${y + 2} q8 -8 16 0" fill="none" stroke="${R.dk}" stroke-width="2"/>`;
        else svg += `<polygon points="${x},${y - 5} ${x + 3},${y} ${x},${y + 5} ${x - 3},${y}" fill="#c6a0ff" opacity=".7"/>`;
      }
      svg += `<text x="${M.c[0]}" y="${R.id === 'hollow' ? M.c[1] + 4 : R.id === 'forest' || R.id === 'desert' ? 234 : 13}" text-anchor="middle" font-size="9" font-weight="800" letter-spacing="1.5" fill="${R.id === 'hollow' || R.id === 'lava' ? '#fff4e3' : '#1b1830'}" opacity=".85">${R.name.toUpperCase()}</text>`;
    }
    // stage nodes, spread around each region's centre in story order
    // place nodes inside their region polygon, away from labels and from each other
    const inside = (pt, poly) => {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i],
          b = poly[j];
        if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
      }
      return c;
    };
    const pos = [];
    STAGES.forEach((st, i) => {
      const R = regionOf(st.theme),
        M = MAPR[R.id];
      let best = null;
      for (let k = 0; k < 140; k++) {
        const a = k * 2.399 + i,
          d = 4 + k * 0.9,
          pt = [M.c[0] + Math.cos(a) * d * 1.4, M.c[1] + Math.sin(a) * d * 0.85];
        if (!inside(pt, M.poly) || pt[1] < 22 || pt[1] > 222 || pt[0] < 12 || pt[0] > 348) continue;
        if (Math.abs(pt[0] - M.c[0]) < 40 && Math.abs(pt[1] - (R.id === 'hollow' ? M.c[1] : -999)) < 9) continue;
        const near = pos.reduce((m, q) => Math.min(m, Math.hypot(q[0] - pt[0], q[1] - pt[1])), 99);
        if (near >= 17) {
          best = pt;
          break;
        }
        if (!best || near > best.n) best = Object.assign(pt, { n: near });
      }
      pos.push(best);
    });
    const trail = pos.slice(0, Math.min(STAGES.length, Save.d.beaten + 1));
    if (trail.length > 1)
      svg += `<polyline points="${trail.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" fill="none" stroke="#fff4e3" stroke-width="1.6" stroke-dasharray="3 3" opacity=".6"/>`;
    pos.forEach((p, i) => {
      const done = i < Save.d.beaten,
        nxt = i === Save.d.beaten,
        rr = nxt ? 8 : 6.5;
      const pts = [0, 1, 2, 3, 4, 5]
        .map(k => {
          const a = (k / 6) * 6.283 + 0.524;
          return (p[0] + Math.cos(a) * rr).toFixed(1) + ',' + (p[1] + Math.sin(a) * rr).toFixed(1);
        })
        .join(' ');
      svg += `<g class="mnode${i <= Save.d.beaten ? ' open' : ''}" data-i="${i}"><polygon points="${pts}" fill="${done ? '#f2c14e' : nxt ? '#e8604c' : '#3a2d55'}" stroke="#1b1830" stroke-width="1.5">${nxt ? '<animate attributeName="opacity" values="1;.55;1" dur="1.4s" repeatCount="indefinite"/>' : ''}</polygon><text x="${p[0].toFixed(1)}" y="${(p[1] + 3).toFixed(1)}" text-anchor="middle" font-size="${nxt ? 8 : 7}" font-weight="900" fill="${done ? '#1b1830' : '#fff4e3'}">${i + 1}</text></g>`;
    });
    return svg + '</svg>';
  }

  // ---------- campaign
  function buildCampaign() {
    const L = $('stageList');
    L.innerHTML = '';
    const got = SHARDS.filter(k => k < Save.d.beaten).length;
    const sh = document.createElement('div');
    sh.className = 'shards';
    sh.innerHTML =
      'Sunfall shards ' +
      SHARDS.map(
        (k, n) =>
          `<svg viewBox="0 0 16 20"><polygon points="8,1 15,8 8,19 1,8" fill="${n < got ? '#f2c14e' : 'rgba(255,244,227,.18)'}"/><polygon points="8,1 15,8 8,8" fill="${n < got ? '#ffe6a0' : 'rgba(255,244,227,.1)'}"/></svg>`,
      ).join('');
    L.appendChild(sh);
    const wm = document.createElement('div');
    wm.className = 'wmap';
    wm.innerHTML = worldMap();
    L.insertBefore(wm, sh);
    wm.querySelectorAll('.mnode.open').forEach(n => {
      n.style.cursor = 'pointer';
      n.onclick = () => {
        Sound.play('click');
        stageModal(+n.dataset.i);
      };
    });
    // training
    const tr = document.createElement('div');
    tr.className = 'stage';
    tr.style.animationDelay = '0s';
    tr.innerHTML = `<div class="av train"><svg viewBox="0 0 60 60" style="width:52px;height:52px"><polygon points="30,4 53,17 53,43 30,56 7,43 7,17" fill="#e8604c"/><polygon points="30,14 44,22 44,38 30,46 16,38 16,22" fill="#fff4e3"/><polygon points="30,23 37,27 37,33 30,37 23,33 23,27" fill="#e8604c"/></svg></div><div class="info"><div class="nm">Training Camp</div><div class="ar">Practice vs a straw dummy</div></div>`;
    tr.onclick = () => {
      Sound.play('click');
      startAi(-1);
    };
    L.appendChild(tr);
    STAGES.forEach((st, i) => {
      if (i === 0 || (st.act || 1) !== (STAGES[i - 1].act || 1)) {
        const A = ACTS[(st.act || 1) - 1],
          h = document.createElement('div');
        h.className = 'act';
        h.textContent = A.title + ' · ' + A.name;
        if (i <= Save.d.beaten) {
          h.style.cursor = 'pointer';
          h.title = 'Replay the act intro';
          h.onclick = () => {
            Sound.play('click');
            playStory([{ act: A.n }], () => {});
          };
          h.textContent += '  ▸';
        }
        L.appendChild(h);
      }
      const el = document.createElement('div');
      const locked = i > Save.d.beaten;
      el.className = 'stage' + (locked ? ' locked' : '') + (i === Save.d.beaten ? ' next' : '');
      el.style.animationDelay = 0.04 * (i + 1) + 's';
      const s = Save.d.stars[i] || 0;
      el.innerHTML = `<div class="num">${i + 1}</div><div class="av"></div><div class="info"><div class="nm">${st.name}</div><div class="ar">${regionOf(st.theme).name} · ${st.title}</div><div class="deckrow"></div></div><div class="stars">${[0, 1, 2].map(k => crownSvg(null, k >= s)).join('')}</div>${locked ? lockSvg : ''}`;
      el.querySelector('.av').appendChild(Art.avatar(st.av, 128, 1));
      const dr = el.querySelector('.deckrow');
      for (const c of st.deck) {
        const cv = document.createElement('canvas');
        const src = Art.portrait(c, 48, 1);
        cv.width = src.width;
        cv.height = src.height;
        cv.getContext('2d').drawImage(src, 0, 0);
        dr.appendChild(cv);
      }
      el.onclick = () => {
        Sound.play('click');
        stageModal(i);
      };
      L.appendChild(el);
    });
    setTimeout(() => {
      const n = L.querySelector('.stage.next');
      if (n) n.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 120);
  }
  // The dialog for a stage: opponent, rules, reward and the Battle button.
  function stageModal(i) {
    const st = STAGES[i];
    const rw = st.reward.filter(c => Save.d.unlocked.indexOf(c) < 0);
    const box =
      modal(`<div style="display:flex;justify-content:center"><div id="mAv" style="width:110px;height:110px;border-radius:18px;overflow:hidden;border:4px solid #ffd34d"></div></div>
      <div class="lbl" style="margin:10px 0 0">${ACTS[(st.act || 1) - 1].title} · Chapter ${i + 1}</div>
      <h3 class="ol">${st.name}</h3><div class="hint">${regionOf(st.theme).name} · ${st.title}${i === 0 ? ' · Tutorial' : ''}</div>${rulesHtml(st)}
      <div class="q" style="font-style:italic;color:#ffe0dc;margin:8px 0">“${st.quote}”</div>
      ${rw.length ? `<div class="hint">Victory reward:</div><div id="mRw" style="display:flex;gap:8px;justify-content:center"></div>` : ''}
      <div class="row"><button class="btn red small" id="mNo">Back</button><button class="btn" id="mGo"><span class="shine"></span>Battle!</button></div>`);
    box.querySelector('#mAv').appendChild(Art.avatar(st.av, 220, 1));
    box.querySelector('#mAv canvas').style.width = '100%';
    if (rw.length) {
      const r = box.querySelector('#mRw');
      for (const c of rw) {
        const e = cardEl(c);
        e.style.width = '74px';
        r.appendChild(e);
      }
    }
    box.querySelector('#mNo').onclick = () => {
      Sound.play('click');
      closeModal();
    };
    box.querySelector('#mGo').onclick = () => {
      Sound.play('click');
      closeModal();
      preStory(i, () => startAi(i));
    };
  }
  // Starts campaign stage i. -1 is the training dummy.
  function startAi(i) {
    const st =
      i >= 0
        ? STAGES[i]
        : {
            name: 'Training Dummy',
            title: 'Training Camp',
            theme: 'meadow',
            deck: ['knight', 'archers', 'goblins', 'giant', 'arrows', 'fireball', 'cannon', 'bonehorde'],
            ai: {},
            mul: { hp: 1, dmg: 1 },
            av: { skin: '#d8b48a', hair: '#8a6a4a', helm: 'none', beard: false, coat: '#8a6a4a', eyes: 'wide' },
            quote: 'I am but a humble straw dummy.',
          };
    const av = Art.avatar(st.av, 96, 1);
    vsScreen(st.name, av, st.quote, () => {
      Battle.start({
        mode: 'ai',
        me: 0,
        seed: Math.floor(Math.random() * 1e9),
        decks: [Save.d.deck, st.deck],
        names: [Save.d.name, st.name],
        mods: [{ hp: 1, dmg: 1 }, st.mul],
        aiProf: Object.assign({}, st.ai, { taunts: st.taunts }),
        passive: i <= 0,
        theme: st.theme,
        oppAvatar: av,
        oppSub: st.title,
        rules: st.rules || null,
        len: st.len,
        feat: stageFeat(i),
        onEv: i === 0 ? Tut.onEv : null,
        onEnd: r => {
          Tut.stop();
          endScreen(r, { stage: i });
        },
      });
      enterBattle();
      if (i === 0) Tut.start();
    });
  }
  // Hides the menus and shows the battle.
  function enterBattle() {
    inBattle = true;
    show(null);
    const hb = $('hudBtns');
    hb.classList.add('on');
    placeHud();
  }
  // Puts the emote button under the top bar.
  function placeHud() {
    const hb = $('hudBtns');
    const L = R.L;
    hb.style.right = '8px';
    hb.style.top = L.top + 22 + 'px';
  }
  // Back to the menus after a battle.
  function leaveBattle() {
    inBattle = false;
    Battle.stop();
    $('hudBtns').classList.remove('on');
    $('emotes').classList.remove('on');
    Battle.resetDemo();
    Sound.stopAmb();
    Sound.music('menu');
    Sound.setIntense(0);
  }

  // ---------- skirmish & custom battles
  const DIFF = {
    easy: { n: 'Easy', ai: { think: 2.0, react: 1.8, err: 0.35, aggro: 9.2, jitter: 1.3, smart: 0.3 }, mul: 0.9 },
    normal: { n: 'Normal', ai: { think: 1.1, react: 0.95, err: 0.13, aggro: 8.0, jitter: 0.6, smart: 0.7 }, mul: 0.97 },
    hard: { n: 'Hard', ai: { think: 0.55, react: 0.45, err: 0.04, aggro: 7.3, jitter: 0.3, smart: 0.92 }, mul: 1.03 },
    brutal: { n: 'Brutal', ai: { think: 0.3, react: 0.24, err: 0, aggro: 6.8, jitter: 0.12, smart: 1 }, mul: 1.1 },
  };
  const ARENA_N = {
    meadow: 'Meadow',
    forest: 'Forest',
    boneyard: 'Boneyard',
    canyon: 'Canyon',
    farm: 'Farm',
    cliffs: 'Cliffs',
    forge: 'Forge',
    snow: 'Glacier',
    volcano: 'Volcano',
    royal: 'Throne',
    autumn: 'Amberwood',
    marsh: 'Marsh',
    dusk: 'Moonwell',
    badlands: 'Mesa',
    desert: 'Dunes',
    ice: 'Ice Fields',
    stone: 'Highlands',
    lava: 'Magma Rift',
    ruins: 'Drowned Ruins',
    storm: 'Thunderhead',
    eclipse: 'Eclipse',
  };
  const CUSTOM_DEF = { diff: 'normal', rate: 1, start: 5, deck: 'random', arena: 'random', len: 180, draft: 0, feat: ALL_FEAT };
  // A random deck that can actually win: something to push with, a damage spell, something that hits air, and a sensible
  // average cost.
  // pool: the cards to choose from (everything for bots, the unlocked ones for the player's Shuffle).
  function randomDeck(pool) {
    const all = (pool || CARD_IDS).slice();
    for (let tries = 0; tries < 200; tries++) {
      const d = [];
      const pick = f => {
        const pool = all.filter(c => d.indexOf(c) < 0 && f(CARDS[c]));
        if (pool.length) d.push(pool[Math.floor(Math.random() * pool.length)]);
      };
      pick(c => c.tags.includes('win') || c.tags.includes('tank'));
      pick(c => c.type === 'spell' && c.dmg);
      pick(c => c.type === 'troop' && c.tg === 'ag' && !c.kamikaze);
      while (d.length < 8) pick(() => true);
      const avg = d.reduce((a, c) => a + CARDS[c].cost, 0) / 8;
      if (
        avg <= 4.3 &&
        avg >= 2.9 &&
        d.filter(c => CARDS[c].type === 'spell').length <= 3 &&
        d.filter(c => CARDS[c].type === 'building').length <= 2
      )
        return d;
    }
    if (!pool) return DEFAULT_DECK.slice();
    // too few cards to be picky: any eight
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    return all.slice(0, 8);
  }
  const BOT_A = ['Captain', 'Old', 'Lady', 'Sir', 'Mad', 'Grand', 'Little', 'Brother', 'Duchess', 'Warden', 'Baron', 'Auntie'];
  const BOT_B = [
    'Thorn',
    'Bramble',
    'Cinder',
    'Wick',
    'Moss',
    'Flint',
    'Hollow',
    'Ember',
    'Quill',
    'Rook',
    'Fennel',
    'Brass',
    'Pike',
    'Juniper',
  ];
  const BOT_Q = [
    'Shall we dance?',
    'I brought snacks. For after I win.',
    'Do not look at my deck. It is a surprise.',
    'One more round. Then dinner.',
    'I have been practising. On scarecrows.',
    'May the best crown win. That is mine.',
  ];
  const pickR = a => a[Math.floor(Math.random() * a.length)];
  // A random portrait for a bot.
  function randomAv() {
    return {
      skin: pickR(['#f2c7a0', '#e0ac7e', '#c98d6a', '#a8705a', '#f6d2c0', '#86d64f']),
      hair: pickR(['#3a2a1a', '#c8742b', '#f0e8dc', '#2a1a3a', '#b5462a', '#e9c46a']),
      helm: pickR(['none', 'feather', 'hood', 'tiara', 'horned', 'crown', 'shaggy', 'witch', 'goblin']),
      beard: Math.random() < 0.35,
      coat: pickR(['#5f7a3a', '#8a3a22', '#3e6f9a', '#7b2d8e', '#c97a20', '#4a3d6e']),
      eyes: pickR(['happy', 'sly', 'focused', 'angry', 'cool']),
    };
  }
  // Starts a skirmish (everything random) or a custom battle (cfg from the Custom screen).
  function startCustom(cfg, skirm) {
    let c;
    if (skirm)
      c = {
        diff: pickR(['easy', 'normal', 'normal', 'hard', 'hard', 'brutal']),
        rate: 1,
        start: 5,
        deck: 'random',
        arena: 'random',
        len: 180,
        feat: ALL_FEAT,
      };
    else c = Object.assign({}, CUSTOM_DEF, cfg || {});
    const D = DIFF[c.diff] || DIFF.normal;
    const theme = c.arena === 'random' || !THEMES[c.arena] ? pickR(Object.keys(THEMES)) : c.arena;
    let deck;
    if (c.deck === 'mirror') deck = Save.d.deck.slice();
    else if (c.deck === 'campaign') deck = pickR(STAGES).deck.slice();
    else deck = randomDeck();
    const name = pickR(BOT_A) + ' ' + pickR(BOT_B),
      av = randomAv(),
      avc = Art.avatar(av, 96, 1);
    const sub =
      D.n +
      ' · ' +
      (ARENA_N[theme] || theme) +
      (c.len !== 180 ? ' · ' + c.len / 60 + ' min' : '') +
      (c.rate !== 1 ? ' · ×' + c.rate + ' mana' : '');
    const fight = decks =>
      vsScreen(name, avc, skirm ? D.n + ' difficulty. ' + pickR(BOT_Q) : pickR(BOT_Q), () => {
        Battle.start({
          mode: 'ai',
          me: 0,
          seed: Math.floor(Math.random() * 1e9),
          decks,
          feat: c.feat,
          names: [Save.d.name, name],
          mods: [
            { hp: 1, dmg: 1 },
            { hp: D.mul, dmg: D.mul },
          ],
          aiProf: Object.assign({}, D.ai, { taunts: ['Ha!', 'Nice!', 'Well played.', 'Oof.'] }),
          theme,
          oppAvatar: avc,
          oppSub: sub,
          erate: c.rate,
          startE: c.start,
          len: c.len,
          onEnd: r => endScreen(r, { custom: true, skirm, cfg: c }),
        });
        enterBattle();
      });
    if (c.draft)
      Modes.draft({
        seed: Math.floor(Math.random() * 1e9),
        me: 0,
        foe: name,
        smart: D.ai.smart,
        done: fight,
        quit: () => show('play'),
      });
    else fight([Save.d.deck, deck]);
  }
  // Fills a row of option buttons bound to cfg[key].
  function segUI(id, cfg, key, opts, onChange) {
    const el = $(id);
    el.innerHTML = '';
    for (const [v, label] of opts) {
      const b = document.createElement('button');
      b.textContent = label;
      if (cfg[key] === v) b.className = 'on';
      b.onclick = () => {
        cfg[key] = v;
        Save.save();
        Sound.play('click');
        for (const x of el.children) x.classList.remove('on');
        b.classList.add('on');
        if (onChange) onChange();
      };
      el.appendChild(b);
    }
  }
  // Fills a row of switches for the rule twists in cfg.feat.
  function twistUI(id, cfg) {
    const el = $(id);
    el.innerHTML = '';
    cfg.feat = Object.assign({}, ALL_FEAT, cfg.feat || {});
    for (const k of Object.keys(TWISTS)) {
      const b = document.createElement('button');
      b.textContent = TWISTS[k].n;
      b.title = TWISTS[k].d;
      b.classList.toggle('on', !!cfg.feat[k]);
      b.onclick = () => {
        cfg.feat[k] = !cfg.feat[k];
        b.classList.toggle('on', cfg.feat[k]);
        Save.save();
        Sound.play('click');
        toast(TWISTS[k].n + (cfg.feat[k] ? ' on. ' + TWISTS[k].d : ' off'), 3600);
      };
      el.appendChild(b);
    }
  }
  const DRAFT_OPTS = [
    [0, 'Your own deck'],
    [1, 'Draft'],
  ];
  const RATE_OPTS = [
      [0.5, '½×'],
      [1, '1×'],
      [1.5, '1.5×'],
      [2, '2×'],
      [3, '3×'],
    ],
    START_OPTS = [
      [3, '3'],
      [5, '5'],
      [7, '7'],
      [10, '10'],
    ];
  const LEN_OPTS = MATCH_LENGTHS.map(s => [s, s / 60 + ' min']);
  const arenaOpts = () => [['random', 'Random']].concat(Object.keys(THEMES).map(k => [k, ARENA_N[k] || k]));
  // The saved settings of the Custom screen.
  function customCfg() {
    return (Save.d.custom = Object.assign({}, CUSTOM_DEF, Save.d.custom || {}));
  }
  // The saved match rules for playing a friend.
  function netCfg() {
    return (Save.d.netRules = Object.assign(
      { rate: 1, start: 5, arena: 'random', len: 180, draft: 0, game: 'versus', boss: 'gravemaw', feat: ALL_FEAT },
      Save.d.netRules || {},
    ));
  }
  // Changed match rules in a few words, for the VS screen.
  function rulesText(c) {
    const p = [];
    if (c.rate !== 1) p.push('×' + c.rate + ' mana');
    if (c.start !== 5) p.push(c.start + ' starting mana');
    if (c.len && c.len !== 180) p.push(c.len / 60 + ' minutes');
    if (c.feat) for (const k of Object.keys(TWISTS)) if (!c.feat[k]) p.push('no ' + TWISTS[k].n.toLowerCase());
    return p.join(' · ');
  }
  // Fills in the Custom screen.
  function buildPlay() {
    const cfg = customCfg();
    segUI('cDiff', cfg, 'diff', [
      ['easy', 'Easy'],
      ['normal', 'Normal'],
      ['hard', 'Hard'],
      ['brutal', 'Brutal'],
    ]);
    segUI('cLen', cfg, 'len', LEN_OPTS);
    segUI('cRate', cfg, 'rate', RATE_OPTS);
    segUI('cStart', cfg, 'start', START_OPTS);
    segUI('cDeck', cfg, 'deck', [
      ['random', 'Random'],
      ['mirror', 'Mirror mine'],
      ['campaign', 'Campaign'],
    ]);
    segUI('cArena', cfg, 'arena', arenaOpts());
    const own = () => ($('rowDeck').style.display = cfg.draft ? 'none' : '');
    segUI('cDraft', cfg, 'draft', DRAFT_OPTS, own);
    own();
    twistUI('cTwist', cfg);
  }
  // Fills in the match rules on the friend screen.
  function buildRules() {
    const cfg = netCfg();
    segUI('fLen', cfg, 'len', LEN_OPTS);
    segUI('fRate', cfg, 'rate', RATE_OPTS);
    segUI('fStart', cfg, 'start', START_OPTS);
    segUI('fArena', cfg, 'arena', arenaOpts());
    segUI('fDraft', cfg, 'draft', DRAFT_OPTS);
    twistUI('fTwist', cfg);
    const kind = () => {
      $('rowBoss').style.display = cfg.game === 'boss' ? '' : 'none';
      $('rowVersus').style.display = cfg.game === 'boss' ? 'none' : '';
    };
    segUI(
      'fGame',
      cfg,
      'game',
      [
        ['versus', 'Against each other'],
        ['boss', 'Boss fight together'],
      ],
      kind,
    );
    segUI(
      'fBoss',
      cfg,
      'boss',
      Object.keys(BOSSES).map(b => [b, UNITS[b].n]),
    );
    kind();
    $('fStd').onclick = () => {
      Sound.play('click');
      cfg.rate = 1;
      cfg.start = 5;
      cfg.len = 180;
      cfg.arena = 'random';
      cfg.draft = 0;
      cfg.game = 'versus';
      cfg.feat = Object.assign({}, ALL_FEAT);
      Save.save();
      buildRules();
    };
  }

  // ---------- VS splash
  function vsScreen(oppName, oppAv, quote, then) {
    const v = $('vs');
    v.innerHTML = `<div class="half top"><div id="vsO"></div><div><div class="ol">${esc(oppName)}</div><div class="q">“${esc(quote || 'Prepare yourself!')}”</div></div></div>
      <div class="half bot"><div class="ol">${esc(Save.d.name)}</div><div id="vsM"></div></div><div class="vsx ol">VS</div>`;
    const oc = document.createElement('canvas');
    oc.width = oc.height = 96;
    oc.getContext('2d').drawImage(oppAv, 0, 0, 96, 96);
    v.querySelector('#vsO').appendChild(oc);
    v.querySelector('#vsM').appendChild(Art.avatar(myAv, 96, 0));
    v.classList.add('on');
    show(null);
    Sound.play('whoosh');
    setTimeout(() => Sound.play('boom', 0.5), 420);
    setTimeout(() => {
      v.style.transition = 'opacity .35s';
      v.style.opacity = '0';
      then();
      setTimeout(() => {
        v.classList.remove('on');
        v.style.opacity = '';
        v.style.transition = '';
      }, 380);
    }, 1900);
  }
  // Escapes text for HTML. Names come from other players, so always use this.
  function esc(s) {
    return String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  }

  // Seconds as 1:05.
  const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  // ---------- end screen
  function endScreen(r, ctx) {
    const e = $('end');
    closeModal(); // the match menu may still be open
    const win = r.winner === r.me,
      draw = r.winner === -1,
      disc = r.winner === -2;
    const myC = r.crowns[r.me],
      opC = r.crowns[1 - r.me];
    let title = win ? 'VICTORY!' : draw ? 'DRAW' : disc ? 'MATCH ENDED' : 'DEFEAT';
    const col = win ? 'var(--sun)' : draw ? 'var(--plum)' : 'var(--coral)';
    let rewardHtml = '',
      newCards = [];
    const xp = xpFor(r, ctx, win, draw),
      lvl0 = level();
    if (ctx.stage !== undefined && ctx.stage >= 0 && win) {
      const i = ctx.stage,
        st = STAGES[i];
      Save.d.stars[i] = Math.max(Save.d.stars[i] || 0, myC);
      const firstWin = i >= Save.d.beaten;
      if (i >= Save.d.beaten) Save.d.beaten = i + 1;
      for (const c of st.reward)
        if (Save.d.unlocked.indexOf(c) < 0) {
          Save.d.unlocked.push(c);
          newCards.push(c);
        }
      Save.d.wins++;
      if (i === STAGES.length - 1)
        rewardHtml += `<div class="up" style="color:var(--gold);font-size:15px">The sun returns · Campaign complete</div>`;
      else if (STAGES[i + 1] && (STAGES[i + 1].act || 1) !== (st.act || 1))
        rewardHtml += `<div class="up" style="color:var(--gold);font-size:15px">${ACTS[(st.act || 1) - 1].title} complete · ${ACTS[st.act || 1].title}: ${ACTS[st.act || 1].name}</div>`;
      if (SHARDS.indexOf(i) >= 0 && firstWin)
        rewardHtml += `<div class="up" style="color:var(--peach);font-size:13px">Sunfall shard recovered · ${SHARDS.indexOf(i) + 1} of 7</div>`;
    }
    if (ctx.run) rewardHtml += Modes.runResult(win);
    if (ctx.boss && win) {
      Save.d.bosses[ctx.boss] = Math.max(Save.d.bosses[ctx.boss] || 0, myC);
      Save.d.wins++;
    }
    // experience from every kind of match, and the cards of any level it reaches
    if (xp) {
      for (const c of gainXp(xp)) newCards.push(c);
      const now = Save.d.xp % XP_LEVEL;
      rewardHtml += `<div class="xpline"><b>+${xp} XP</b>${level() > lvl0 ? '<span class="lvlup">Level ' + level() + '!</span>' : '<span>Level ' + level() + '</span>'}<span class="xpbar"><i style="width:${now}%"></i></span></div>`;
    }
    Save.save();
    const sub = disc
      ? esc(r.reason || 'Opponent disconnected')
      : r.reason === 'tiebreak'
        ? 'Decided by tower health'
        : r.reason === 'sudden'
          ? 'Sudden death'
          : r.reason === 'boss'
            ? UNITS[ctx.boss].n + ' beaten with ' + clock(Sim.timeLeft(r.S)) + ' to spare'
            : ctx.boss && r.reason === 'time'
              ? 'Out of time'
              : r.reason === 'king'
                ? ctx.boss
                  ? 'Your castle fell'
                  : 'King tower destroyed!'
                : r.reason === 'Forfeit'
                  ? 'You forfeited'
                  : r.reason === 'Opponent forfeited' || r.reason === 'Your partner gave up'
                    ? r.reason
                    : '';
    e.innerHTML = `<div class="res" style="background:${col};color:${win ? 'var(--ink)' : 'var(--cream)'};clip-path:polygon(4% 0,100% 0,96% 100%,0 100%)">${title}</div>
      <div class="vsline">${sub}</div>
      <div class="crowns">${[0, 1, 2].map(k => `<div class="c ${k < myC ? 'on' : ''}" style="animation-delay:${0.5 + k * 0.35}s">${crownSvg('#2e8c88', k >= myC)}</div>`).join('')}</div>
      ${ctx.boss ? '' : `<div class="vsline">You ${myC} – ${opC} ${esc(r.S.players[1 - r.me].name)}</div>`}
      ${rewardHtml}
      ${newCards.length ? `<div class="reward"><div class="lbl ol">New card${newCards.length > 1 ? 's' : ''} unlocked!</div><div style="display:flex;gap:10px" id="rwC"></div></div>` : ''}
      <div class="row" id="endBtns"></div>`;
    if (newCards.length) {
      const rc = e.querySelector('#rwC');
      newCards.forEach((c, k) => {
        const ce = cardEl(c);
        ce.style.animationDelay = 1.4 + k * 0.3 + 's';
        rc.appendChild(ce);
      });
      setTimeout(() => Sound.play('crown'), 1500);
    }
    for (let k = 0; k < myC; k++) setTimeout(() => Sound.play('pop'), 500 + k * 350);
    const B = e.querySelector('#endBtns');
    const mk = (txt, cls, fn) => {
      const b = document.createElement('button');
      b.className = 'btn ' + cls;
      b.innerHTML = txt;
      b.onclick = () => {
        Sound.play('click');
        fn(b);
      };
      B.appendChild(b);
      return b;
    };
    if (r.mode === 'net') {
      const rb = mk('🔁 Rematch', '', b => {
        if (!netCtx || !netCtx.conn || netCtx.conn._closed) {
          toast('Your opponent has left.');
          return;
        }
        netCtx.wantRe = true;
        netCtx.conn.send({ t: 'rematch' });
        b.disabled = true;
        b.innerHTML = '<span class="spinner"></span>Waiting…';
        maybeRematch();
      });
      if (disc || !netCtx || (netCtx.conn && netCtx.conn._closed)) rb.disabled = true;
      mk('Leave', 'blue', () => {
        endNet();
        e.classList.remove('on');
        leaveBattle();
        show('friend');
      });
    } else {
      if (ctx.stage !== undefined && !win && ctx.stage >= 0)
        mk('↻ Retry', 'blue', () => {
          e.classList.remove('on');
          leaveBattle();
          startAi(ctx.stage);
        });
      if (ctx.boss)
        mk(win ? 'Fight again' : '↻ Retry', 'blue', () => {
          e.classList.remove('on');
          leaveBattle();
          Modes.bossFight(ctx.boss);
        });
      if (ctx.custom)
        mk(ctx.skirm ? 'New skirmish' : 'Play again', 'blue', () => {
          e.classList.remove('on');
          leaveBattle();
          startCustom(ctx.skirm ? null : ctx.cfg, ctx.skirm);
        });
      mk(win ? 'Continue ▸' : 'OK', win ? '' : 'green', () => {
        e.classList.remove('on');
        leaveBattle();
        const dest = ctx.run
          ? 'run'
          : ctx.boss
            ? 'boss'
            : ctx.custom
              ? ctx.skirm
                ? 'title'
                : 'play'
              : ctx.stage !== undefined
                ? 'campaign'
                : 'title';
        if (ctx.stage !== undefined && ctx.stage >= 0) {
          show(dest);
          postStory(ctx.stage, win, () => {});
        } else show(dest);
      });
    }
    e.classList.add('on');
    $('hudBtns').classList.remove('on');
    $('emotes').classList.remove('on');
  }

  // ---------- deck builder
  let deckUndo = null; // what Shuffle or Starter deck replaced: {slot, cards}
  // Switches to another preset.
  function useDeck(i) {
    Save.d.deckSel = i;
    Save.d.deck = Save.d.decks[i];
    selColl = null;
    Save.save();
    buildDeck();
  }
  // Replaces the cards of the preset in use, remembering the old ones for Undo.
  function setDeck(cards, undo) {
    deckUndo = undo ? { slot: Save.d.deckSel, cards: Save.d.deck.slice() } : null;
    Save.d.deck.splice(0, 8, ...cards);
    selColl = null;
    Save.save();
    Sound.play('card');
    buildDeck();
  }
  // A new random deck from the cards you own, built to be playable: something to push with, a damage spell
  // and something that hits air.
  function shuffleDeck() {
    if (Save.d.unlocked.length <= 8) {
      toast('You only have eight cards so far. Play a match or two to unlock more.', 3000);
      Sound.play('error');
      return;
    }
    const same = d => d.every(c => Save.d.deck.indexOf(c) >= 0);
    let d = randomDeck(Save.d.unlocked);
    for (let i = 0; i < 5 && same(d); i++) d = randomDeck(Save.d.unlocked);
    setDeck(d, true);
  }
  function buildDeck() {
    const D = $('deck8'),
      C = $('coll'),
      tabs = $('deckTabs');
    D.innerHTML = '';
    C.innerHTML = '';
    tabs.innerHTML = '';
    Save.d.decks.forEach((_, i) => {
      const b = document.createElement('button');
      b.textContent = i + 1;
      b.title = 'Preset ' + (i + 1);
      if (i === Save.d.deckSel) b.className = 'on';
      b.onclick = () => {
        Sound.play('click');
        useDeck(i);
      };
      tabs.appendChild(b);
    });
    $('bUndo').style.display = deckUndo && deckUndo.slot === Save.d.deckSel ? '' : 'none';
    $('bShuffle').onclick = shuffleDeck;
    $('bStarter').onclick = () => {
      if (DEFAULT_DECK.every((c, i) => Save.d.deck[i] === c)) return toast('This is the starter deck already.');
      setDeck(DEFAULT_DECK, true);
    };
    $('bUndo').onclick = () => setDeck(deckUndo.cards, false);
    Save.d.deck.forEach((id, i) => {
      const el = cardEl(id);
      el.onclick = () => {
        if (selColl) {
          // swap
          const j = Save.d.deck.indexOf(selColl);
          if (j >= 0) {
            Save.d.deck[j] = Save.d.deck[i];
          }
          Save.d.deck[i] = selColl;
          selColl = null;
          deckUndo = null;
          Save.save();
          Sound.play('card');
          buildDeck();
          return;
        }
        cardInfo(id);
      };
      D.appendChild(el);
    });
    const avg = Save.d.deck.reduce((a, c) => a + CARDS[c].cost, 0) / 8;
    $('avgE').textContent = avg.toFixed(1);
    $('deckHint').textContent = selColl ? 'Tap a deck slot to place ' + CARDS[selColl].n : '';
    const all = CARD_IDS.slice().sort((a, b) => CARDS[a].cost - CARDS[b].cost);
    $('collCount').textContent = '(' + Save.d.unlocked.length + '/' + all.length + ')';
    for (const id of all) {
      const own = Save.d.unlocked.indexOf(id) >= 0,
        inDeck = Save.d.deck.indexOf(id) >= 0;
      const el = cardEl(id, { cls: (own ? '' : 'locked') + (inDeck ? ' indeck' : '') + (selColl === id ? ' sel' : '') });
      el.onclick = () => {
        if (!own) {
          const st = STAGES.findIndex(s => s.reward.indexOf(id) >= 0);
          toast(
            (st >= 0 ? 'Beat ' + STAGES[st].name + ' (stage ' + (st + 1) + ') or reach' : 'Reach') +
              ' level ' +
              unlockLevel(id) +
              ' to unlock. Any match gives XP.',
            3200,
          );
          Sound.play('error');
          return;
        }
        if (inDeck) {
          cardInfo(id);
          return;
        }
        selColl = selColl === id ? null : id;
        Sound.play('click');
        buildDeck();
      };
      C.appendChild(el);
    }
  }
  // The dialog with a card's description and numbers.
  function cardInfo(id) {
    const d = CARDS[id];
    const st = [];
    if (d.hp) st.push(['Hitpoints', d.hp]);
    if (d.dmg) st.push([d.type === 'spell' ? 'Damage' : 'Damage', d.dmg + (d.waves ? ' ×' + d.waves : '')]);
    if (d.hs) st.push(['Hit speed', d.hs + 's']);
    if (d.spd) st.push(['Speed', d.spd >= 1.75 ? 'Very fast' : d.spd >= 1.5 ? 'Fast' : d.spd >= 1 ? 'Medium' : 'Slow']);
    if (d.rng) st.push(['Range', d.rng < 1.3 ? 'Melee' : d.rng]);
    if (d.count) st.push(['Count', '×' + d.count]);
    if (d.tg) st.push(['Targets', d.tg === 'b' ? 'Buildings' : d.tg === 'ag' ? 'Air & Ground' : 'Ground']);
    if (d.rad) st.push(['Radius', d.rad]);
    if (d.life) st.push(['Lifetime', d.life + 's']);
    if (d.frz) st.push(['Freeze', d.frz + 's']);
    if (d.stun) st.push(['Stun', d.stun + 's']);
    if (d.air) st.push(['Flying', 'Yes']);
    if (d.splash) st.push(['Splash', 'Yes']);
    const box = modal(
      `<div id="ciC" style="width:110px;margin:0 auto"></div><h3 class="ol">${d.n}</h3><div class="hint" style="color:${RARE[d.rar].c1}">${RARE[d.rar].n} ${d.type}</div><div style="font-size:15px;margin:6px 0">${d.d}</div>${WHEN[id] ? `<div class="hint" style="color:var(--gold)">${WHEN[id].d}</div>` : ''}<div class="stats">${st.map(s => `<div>${s[0]}<b>${s[1]}</b></div>`).join('')}</div><div class="row"><button class="btn small" id="ciOk">OK</button></div>`,
    );
    box.querySelector('#ciC').appendChild(cardEl(id));
    box.querySelector('#ciOk').onclick = () => {
      Sound.play('click');
      closeModal();
    };
  }

  // ---------- friends
  function buildFriend() {
    buildRules();
    $('lanOk').style.display = Net.lanAvailable() ? '' : 'none';
    $('lanNo').style.display = Net.lanAvailable() ? 'none' : '';
  }
  // "Connecting..." dialog with a Cancel button. Returns a function that updates its text.
  function waitModal(title, codeHtml, status) {
    const box = modal(
      `<h3 class="ol">${title}</h3>${codeHtml || ''}<div class="status" id="wSt"><span class="spinner"></span>${esc(status || 'Connecting…')}</div><div class="row"><button class="btn red small" id="wCancel">Cancel</button></div>`,
    );
    box.querySelector('#wCancel').onclick = () => {
      Sound.play('click');
      if (pendingJob) pendingJob.cancel();
      pendingJob = null;
      closeModal();
    };
    return s => {
      const el = $('wSt');
      if (el) el.innerHTML = '<span class="spinner"></span>' + esc(s);
    };
  }
  // "Couldn't connect" dialog.
  function failModal(msg) {
    const box = modal(
      `<h3 class="ol">Couldn't connect</h3><div style="font-size:15px;margin:8px 0">${esc(msg)}</div><div class="row"><button class="btn small" id="fOk">OK</button></div>`,
    );
    box.querySelector('#fOk').onclick = () => {
      Sound.play('click');
      closeModal();
    };
  }
  // Runs a connection attempt from net.js with its dialogs, then starts the match.
  function runJob(job, title, codeHtml, status) {
    pendingJob = job;
    const st = waitModal(title, codeHtml, status);
    job.status = st;
    job.promise
      .then(conn => {
        if (pendingJob !== job) {
          try {
            conn.close();
          } catch (e) {}
          return;
        }
        pendingJob = null;
        st('Connected! Setting up the match…');
        handshake(conn, job.isHost);
      })
      .catch(err => {
        if (pendingJob !== job) return;
        pendingJob = null;
        failModal(err.message || String(err));
      });
  }
  // Web address that opens the game in a browser and joins this room.
  function inviteUrl(code) {
    const web = /^https?:$/.test(location.protocol)
      ? location.origin + location.pathname
      : 'https://lionblaze55.github.io/crownfall/play/';
    return web + '?join=' + code;
  }
  // Offers the invite link through the phone's share sheet, or copies it where there isn't one.
  async function shareInvite(code) {
    const url = inviteUrl(code),
      text = 'Play Crownfall with me: ' + url;
    if (window.AndroidShare) return window.AndroidShare.share(text);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        return await navigator.share({ title: 'Crownfall', text: 'Play Crownfall with me', url });
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    } catch (e) {
      // no clipboard access: select the link so it can be copied by hand
      getSelection().selectAllChildren($('invite'));
    }
  }
  // Create Room button.
  function hostOnline() {
    let st = null;
    const job = Net.hostOnline(s => st && st(s));
    job.isHost = true;
    const invite = `<button class="btn blue small" id="bInvite">Send invite link</button><div class="hint" id="invite">${esc(inviteUrl(job.code))}</div>`;
    runJob(job, 'Your room', `<div class="hint">Room code</div><div class="code ol">${job.code}</div>${invite}`, 'Opening room…');
    $('bInvite').onclick = () => {
      Sound.play('click');
      shareInvite(job.code);
    };
    st = job.status;
  }
  // Join Room button.
  function joinOnline() {
    const code = Net.cleanCode($('joinCode').value);
    if (code.length < 4) {
      toast("Enter your friend's room code");
      return;
    }
    let st = null;
    const job = Net.joinOnline(code, s => st && st(s));
    job.isHost = false;
    runJob(job, 'Joining ' + code, '', 'Contacting matchmaking…');
    st = job.status;
  }
  // Host LAN Game button.
  function hostLan() {
    let st = null;
    const job = Net.hostLan(s => st && st(s));
    job.isHost = true;
    const ipLine = job.ips.length
      ? `<div class="hint">LAN code</div><div class="code ol">${job.code}</div><div class="hint">IP: ${job.ips.slice(0, 3).join(' · ')}</div>`
      : '<div class="hint">Could not detect your Wi-Fi address. Are you connected?</div>';
    runJob(job, 'LAN game', ipLine, 'Waiting for a player…');
    st = job.status;
  }
  // Join LAN Game button.
  function joinLan() {
    const v = $('lanCode').value.trim();
    if (!v) {
      toast('Enter the LAN code from the host');
      return;
    }
    let st = null;
    const job = Net.joinLan(v, s => st && st(s));
    job.isHost = false;
    runJob(job, 'Joining LAN game', '', 'Connecting…');
    st = job.status;
  }

  // handshake + rematch
  function handshake(conn, isHost) {
    netCtx = { conn, isHost, peer: null, pings: [], wantRe: false, theirRe: false };
    conn.onclose = r => {
      if (netCtx && netCtx.conn === conn) {
        if (!Battle.active()) {
          if (Modes.drafting()) {
            Modes.stopDraft();
            show('friend');
          }
          closeModal();
          toast(r || 'Disconnected');
        }
      }
    };
    conn.setHandler(m => netIdle(m));
    conn.send({ t: 'hi', v: VERSION, name: Save.d.name, deck: Save.d.deck });
  }
  // Messages between matches: greeting, ping, start, rematch.
  function netIdle(m) {
    const n = netCtx;
    if (!n) return;
    if (m.t === 'hi') {
      n.peer = { name: String(m.name || 'Friend').slice(0, 16), deck: (m.deck || []).filter(c => CARDS[c]).slice(0, 8) };
      while (n.peer.deck.length < 8) n.peer.deck.push(DEFAULT_DECK.find(c => n.peer.deck.indexOf(c) < 0));
      if (m.v !== VERSION) toast('Version mismatch (' + m.v + ' vs ' + VERSION + ') — results may differ');
      if (n.isHost) pingThenStart();
    } else if (m.t === 'ping') n.conn.send({ t: 'pong', ts: m.ts });
    else if (m.t === 'pong') {
      n.pings.push(performance.now() - m.ts);
      if (n.pings.length < 4) n.conn.send({ t: 'ping', ts: performance.now() });
      else sendStart();
    } else if (m.t === 'start') {
      // from here messages wait for the battle, except that a draft still needs the picks (it lets go after the last)
      if (!m.draft) n.conn.onmsg = null;
      beginNet(m);
    } else if (m.t === 'pick') {
      Modes.theirPick(m);
    } else if (m.t === 'rematch') {
      n.theirRe = true;
      toast(n.peer ? n.peer.name + ' wants a rematch!' : 'Rematch requested');
      maybeRematch();
    } else if (m.t === 'bye') {
      toast('Opponent left');
    }
  }
  // Host: measures the connection, then starts.
  function pingThenStart() {
    const n = netCtx;
    n.pings = [];
    n.conn.send({ t: 'ping', ts: performance.now() });
    n._st = setTimeout(() => sendStart(), 2500);
  }
  // Host: picks the seed, arena and input delay (from the ping) and sends them to the guest.
  function sendStart() {
    const n = netCtx;
    if (!n || n.started) return;
    n.started = true;
    clearTimeout(n._st);
    const rtt = n.pings.length ? n.pings.slice().sort((a, b) => a - b)[Math.floor(n.pings.length / 2)] : 150;
    const delay = Math.max(3, Math.min(10, Math.ceil(rtt / 2 / (1000 / TICK)) + 2));
    const themes = Object.keys(THEMES),
      cfg = netCfg();
    const m = {
      t: 'start',
      seed: Math.floor(Math.random() * 1e9),
      decks: [Save.d.deck.slice(), n.peer.deck],
      names: [Save.d.name, n.peer.name],
      delay,
      theme: THEMES[cfg.arena] ? cfg.arena : themes[Math.floor(Math.random() * themes.length)],
      erate: cfg.rate,
      startE: cfg.start,
      len: cfg.len,
      feat: cfg.feat,
      draft: cfg.draft && cfg.game !== 'boss' ? 1 : 0,
    };
    if (cfg.game === 'boss' && BOSSES[cfg.boss]) {
      // both on the same side, with the boss between them in the lists
      m.boss = cfg.boss;
      m.theme = BOSSES[cfg.boss].theme;
      m.decks = [m.decks[0], BOSSES[cfg.boss].deck, m.decks[1]];
      m.names = [m.names[0], UNITS[cfg.boss].n, m.names[1]];
    }
    n.conn.send(m);
    if (!m.draft) n.conn.onmsg = null;
    beginNet(m);
  }
  // Starts again once both players want to.
  function maybeRematch() {
    const n = netCtx;
    if (!n || !n.wantRe || !n.theirRe) return;
    n.wantRe = n.theirRe = false;
    n.started = false;
    $('end').classList.remove('on');
    Battle.stop();
    n.conn.setHandler(netIdle);
    if (n.isHost) pingThenStart();
  }
  // Starts the match with the settings the host sent.
  function beginNet(m) {
    const n = netCtx;
    closeModal();
    if (m.boss && BOSSES[m.boss]) return Modes.bossNet(m, n, { netIdle });
    if (m.draft) {
      m.draft = 0;
      return Modes.draft({
        seed: m.seed,
        me: n.isHost ? 0 : 1,
        foe: m.names[n.isHost ? 1 : 0],
        conn: n.conn,
        done: decks => {
          m.decks = decks;
          if (netCtx === n) beginNet(m);
        },
        quit: () => {
          endNet();
          show('friend');
        },
      });
    }
    const me = n.isHost ? 0 : 1;
    const oppAv = Art.avatar(
      { skin: '#f0c49c', hair: '#3a2a1a', helm: 'none', beard: false, coat: '#c0392b', eyes: 'focused' },
      96,
      1,
    );
    const erate = +m.erate > 0 ? +m.erate : 1,
      startE = m.startE >= 0 ? +m.startE : 5,
      len = MATCH_LENGTHS.indexOf(+m.len) >= 0 ? +m.len : 180,
      feat = Object.assign({}, m.feat || {}),
      rt = rulesText({ rate: erate, start: startE, len, feat });
    vsScreen(
      m.names[1 - me],
      oppAv,
      (n.conn.kind === 'lan' ? 'LAN battle!' : 'Online battle!') + (rt ? ' Custom rules: ' + rt + '.' : ''),
      () => {
        Battle.start({
          mode: 'net',
          me,
          conn: n.conn,
          delay: m.delay,
          seed: m.seed,
          decks: m.decks,
          names: m.names,
          theme: m.theme,
          erate,
          startE,
          len,
          feat,
          oppAvatar: oppAv,
          oppSub: (n.conn.kind === 'lan' ? 'LAN' : 'Room') + (rt ? ' · ' + rt : ''),
          onEnd: r => endScreen(r, {}),
          onNetIdle: netIdle,
        });
        enterBattle();
      },
    );
  }
  // Leaves the room.
  function endNet() {
    if (netCtx && netCtx.conn) {
      try {
        netCtx.conn.send({ t: 'bye' });
        netCtx.conn.close();
      } catch (e) {}
    }
    netCtx = null;
  }

  // ---------- settings
  function buildSettings() {
    const s = Save.d.set;
    const tog = (id, key, fn) => {
      const el = $(id);
      el.classList.toggle('on', !!s[key]);
      el.onclick = () => {
        s[key] = s[key] ? 0 : 1;
        el.classList.toggle('on', !!s[key]);
        Save.save();
        applySettings();
        Sound.play('click');
        fn && fn();
      };
    };
    if (s.story === undefined) s.story = 1;
    if (s.upd === undefined) s.upd = 1;
    tog('tUpd', 'upd');
    refreshUpdates();
    $('bUpd').onclick = () => {
      Sound.play('click');
      Updates.checkNow();
    };
    tog('tSfx', 'sfx');
    tog('tMus', 'mus');
    tog('tShake', 'shake');
    tog('tHq', 'hq');
    tog('tStory', 'story');
    const rv = $('rVol');
    rv.value = s.vol;
    rv.oninput = () => {
      s.vol = +rv.value;
      Save.save();
      applySettings();
    };
    $('bName').onclick = nameModal;
    $('bCheats').onclick = () => {
      Sound.play('click');
      cheatsModal();
    };
    $('bReset').onclick = () => {
      const box = modal(
        `<h3 class="ol">Reset progress?</h3><div style="margin:8px 0">This clears campaign crowns, XP and unlocked cards.</div><div class="row"><button class="btn blue small" id="rNo">Cancel</button><button class="btn red small" id="rYes">Reset</button></div>`,
      );
      box.querySelector('#rNo').onclick = closeModal;
      box.querySelector('#rYes').onclick = () => {
        const name = Save.d.name,
          set = Save.d.set;
        Save.d = Save.def();
        Save.d.name = name;
        Save.d.set = set;
        Save.save();
        closeModal();
        toast('Progress reset');
      };
    };
  }
  // The cheat codes. They're secret: the Cheats box in Settings only takes typed codes and lists nothing.
  const CHEATS = {
    // every card
    unlockall() {
      Save.d.unlocked = CARD_IDS.slice();
      return 'All ' + CARD_IDS.length + ' cards unlocked';
    },
    // back to 0 XP and the starter cards; the campaign goes too
    resetall() {
      const name = Save.d.name,
        set = Save.d.set;
      Save.d = Save.def();
      Save.d.name = name;
      Save.d.set = set;
      return 'Everything reset: 0 XP, starter cards only';
    },
  };
  // Runs a cheat by name. Returns false for an unknown code.
  function cheat(code) {
    const run = CHEATS[String(code).trim().toLowerCase()];
    if (!run) return false;
    const msg = run();
    Save.save();
    refreshTitle();
    toast(msg);
    Sound.play('crown');
    return true;
  }
  // The Cheats dialog in Settings: a box to type a code into.
  function cheatsModal() {
    const box = modal(
      `<h3 class="ol">Cheats</h3><input class="txt" id="chIn" placeholder="Enter a code" autocapitalize="off" autocomplete="off" spellcheck="false" style="font-size:16px;letter-spacing:.04em;text-transform:none"><div class="row"><button class="btn blue small" id="chClose">Close</button><button class="btn small" id="chGo">Enter</button></div>`,
    );
    const inp = box.querySelector('#chIn');
    const run = () => {
      if (cheat(inp.value)) closeModal();
      else {
        toast('No such code');
        Sound.play('error');
        inp.select();
      }
    };
    setTimeout(() => inp.focus(), 50);
    inp.onkeydown = e => {
      if (e.key === 'Enter') run();
    };
    box.querySelector('#chGo').onclick = run;
    box.querySelector('#chClose').onclick = () => {
      Sound.play('click');
      closeModal();
    };
  }
  // The update rows in Settings. They stay hidden in the browser, where there's nothing to update.
  function refreshUpdates() {
    $('updRows').style.display = Updates.available ? '' : 'none';
    const last = Updates.lastCheck();
    $('updLast').textContent = 'Version ' + VERSION + (last ? ' · checked ' + new Date(last).toLocaleString() : '');
  }
  // Passes the settings on to sound and graphics.
  function applySettings() {
    const s = Save.d.set;
    Sound.setOn(!!s.sfx);
    Sound.setMusic(!!s.mus);
    Sound.setVol(s.vol / 100);
    Battle.ui.shake = !!s.shake;
    R.setQuality(s.hq ? 2 : 1);
  }
  // The dialog for changing your name.
  function nameModal() {
    const box = modal(
      `<h3 class="ol">Your name</h3><input class="txt name" id="nIn" maxlength="16" value="${esc(Save.d.name)}"><div class="row"><button class="btn small" id="nOk">Save</button></div>`,
    );
    const inp = box.querySelector('#nIn');
    setTimeout(() => inp.focus(), 50);
    box.querySelector('#nOk').onclick = () => {
      const v = inp.value.trim().slice(0, 16);
      if (v) Save.d.name = v;
      Save.save();
      closeModal();
      refreshTitle();
      Sound.play('click');
    };
  }

  // ---------- tutorial: the first campaign stage
  // Pip stands still while a few panels explain the basics and wait for the player to try each thing, then he
  // starts fighting back. Steps: say (the text), hold (pause until Next), ring/drag (what to point at),
  // enter (runs when the step starts), on (an event that completes it), done (a check that completes it, given the
  // seconds so far), wait (seconds after which it moves on anyway).
  const Tut = (() => {
    let i = -1,
      since = 0,
      seen = false,
      iv = null,
      fly = null;
    const foes = () => Battle.S.ents.filter(e => e.owner === 1 && e.k === 'troop').length;
    const handHas = type => Battle.S.players[0].hand.findIndex(c => CARDS[c].type === type);
    const STEPS = [
      {
        say: 'Welcome to the Training Meadow! Your castle is at the bottom, with a tower guarding each of the two lanes.',
        hold: true,
      },
      {
        say: 'Pip’s towers and castle are at the top. Each tower you knock down is a crown. Knock down his castle and you win at once.',
        hold: true,
      },
      { say: 'Mana fills up at the bottom of the screen. The number on a card is what it costs.', hold: true, ring: true },
      {
        say: 'Drag a troop from your hand onto your half of the field.',
        drag: 'troop',
        to: [3.5, 21],
        on: ev => ev.e === 'deploy' && ev.p === 0,
      },
      {
        say: 'Troops walk to the enemy by themselves and cross the river at the bridge. Play more cards as your mana comes back.',
        done: secs => secs > 3 && Battle.S.ents.some(e => e.owner === 0 && e.k === 'troop' && e.y < RY0),
        wait: 10,
      },
      {
        say: 'Pip is sending Scamps down the left lane! Drop a troop in front of your tower to stop them.',
        enter: () => Battle.foePlay('goblins', 3.5, 11),
        done: secs => (seen = seen || foes() > 0) && foes() === 0 && secs > 2,
        wait: 18,
      },
      {
        say: 'Spells land anywhere, even on Pip’s side. Drag one onto one of his towers.',
        // make sure there is a spell to try
        enter() {
          const P = Battle.S.players[0],
            q = P.queue.findIndex(c => CARDS[c].type === 'spell');
          if (handHas('spell') < 0 && q >= 0) [P.hand[3], P.queue[q]] = [P.queue[q], P.hand[3]];
        },
        drag: 'spell',
        to: [3.5, 6.5],
        on: ev => ev.e === 'cast' && ev.owner === 0,
        wait: 20,
      },
      {
        say: 'That’s everything. When the clock runs out, the side with more crowns wins. Pip fights back from here. Good luck!',
        hold: true,
        last: true,
      },
    ];
    // Shows step n, or ends the tutorial after the last one.
    function show(n) {
      const st = STEPS[n],
        box = $('tut');
      if (!st || !Battle.S || Battle.S.over) return stop(true);
      i = n;
      since = performance.now();
      seen = false;
      if (st.enter) st.enter();
      box.innerHTML = `<div class="tx">${st.say}</div><div class="row">${st.hold ? `<button class="btn small" id="tutNext">${st.last ? 'Fight!' : 'Next'}</button>` : ''}${st.last ? '' : '<button class="btn small ghost" id="tutSkip">Skip tutorial</button>'}</div>`;
      // panels that pause the match sit mid-field; the others stay up out of the way
      box.style.top = (st.hold ? Math.round(R.H * 0.34) : R.L.top + 30) + 'px';
      box.classList.add('on');
      if (st.hold)
        $('tutNext').onclick = () => {
          Sound.play('click');
          show(i + 1);
        };
      if (!st.last)
        $('tutSkip').onclick = () => {
          Sound.play('click');
          stop(true);
        };
      Battle.pause(!!st.hold);
      mark(st);
    }
    // Points at the mana bar, or drags a ghost finger from a card to the field.
    function mark(st) {
      const ring = $('tutRing'),
        hand = $('tutHand'),
        L = R.L;
      ring.classList.remove('on');
      hand.classList.remove('on');
      if (fly) fly.cancel();
      fly = null;
      if (st.ring) {
        const x0 = L.elix.gx - L.elix.gr;
        Object.assign(ring.style, {
          left: x0 - 4 + 'px',
          top: L.elix.y - 8 + 'px',
          width: L.elix.x + L.elix.w - x0 + 12 + 'px',
          height: L.elix.h + 16 + 'px',
        });
        ring.classList.add('on');
      }
      if (st.drag) {
        const card = L.cards[Math.max(0, handHas(st.drag))],
          to = R.project(st.to[0], st.to[1], 0);
        const a = `translate(${card.x + card.w / 2}px,${card.y + card.h / 2}px)`,
          b = `translate(${to[0]}px,${to[1]}px)`;
        hand.classList.add('on');
        fly = hand.animate(
          [
            { transform: a, opacity: 0 },
            { transform: a, opacity: 1, offset: 0.15 },
            { transform: b, opacity: 1, offset: 0.75 },
            { transform: b, opacity: 0 },
          ],
          { duration: 2000, iterations: Infinity, easing: 'ease-in-out' },
        );
      }
    }
    // Hides the tutorial. fight: let Pip start playing.
    function stop(fight) {
      clearInterval(iv);
      i = -1;
      if (fly) fly.cancel();
      for (const id of ['tut', 'tutRing', 'tutHand']) $(id).classList.remove('on');
      if (fight === true && Battle.S && !Battle.S.over) {
        Battle.pause(false);
        Battle.setPassive(false);
      }
    }
    // Checks a few times a second whether the current step is done.
    function poll() {
      const st = STEPS[i];
      if (!st || st.hold || !Battle.S || Battle.paused) return;
      const secs = (performance.now() - since) / 1000;
      if ((st.done && st.done(secs)) || (st.wait && secs > st.wait)) show(i + 1);
    }
    return {
      start() {
        iv = setInterval(poll, 200);
        show(0);
      },
      // Battle events: some steps wait for the player to do something.
      onEv(evs) {
        const st = STEPS[i];
        if (!st || !st.on || !evs.some(st.on)) return;
        const n = i + 1;
        i = -1;
        setTimeout(() => show(n), 700);
      },
      stop,
      // Is the tutorial holding the match paused for a panel?
      holding: () => !!(STEPS[i] && STEPS[i].hold),
      get step() {
        return i;
      },
    };
  })();

  // ---------- pause & emotes
  function pause() {
    // against the computer the match stops; against a friend it can't, so the menu just opens over it
    const net = Battle.mode !== 'ai';
    if (!net) Battle.pause(true);
    const box = modal(
      `<h3 class="ol">${net ? 'Match menu' : 'Paused'}</h3>${net ? '<div class="hint">The match keeps going while this is open.</div>' : ''}<div class="row" style="flex-direction:column;align-items:center"><button class="btn green" id="pRes">${net ? 'Keep playing' : '▶ Resume'}</button><button class="btn red small" id="pQuit">Forfeit match</button></div>`,
    );
    box.querySelector('#pRes').onclick = () => {
      Sound.play('click');
      closeModal();
      Battle.pause(Tut.holding());
    };
    // forfeiting takes two taps, so a slip of the finger doesn't end the match
    let sure = false;
    box.querySelector('#pQuit').onclick = e => {
      Sound.play('click');
      if (!sure) {
        sure = true;
        e.currentTarget.textContent = 'Tap again to forfeit';
        return;
      }
      closeModal();
      Battle.pause(false);
      Battle.forfeit();
    };
  }
  const EMOTES = ['Good luck!', 'Well played!', 'Wow!', 'Thanks!', 'Oops!', 'Grrr…'];
  // Opens or closes the emote list.
  function emotesMenu() {
    const em = $('emotes');
    if (em.classList.contains('on')) {
      em.classList.remove('on');
      return;
    }
    em.innerHTML = '';
    for (const s of EMOTES) {
      const b = document.createElement('button');
      b.textContent = s;
      b.onclick = () => {
        Battle.emote(s);
        em.classList.remove('on');
      };
      em.appendChild(b);
    }
    em.style.right = '8px';
    em.style.top = R.L.top + 70 + 'px';
    em.classList.add('on');
  }

  // ---------- back button (Android) & boot
  function back() {
    if ($('modal').classList.contains('on')) {
      if (pendingJob) {
        pendingJob.cancel();
        pendingJob = null;
      }
      closeModal();
      if (Battle.paused) Battle.pause(false);
      return;
    }
    if ($('end').classList.contains('on')) {
      const b = $('end').querySelector('#endBtns button:last-child');
      if (b) b.click();
      return;
    }
    if (inBattle) {
      if (Battle.mode === 'ai') pause();
      else {
        const box = modal(
          `<h3 class="ol">Leave match?</h3><div class="row"><button class="btn blue small" id="lNo">Stay</button><button class="btn red small" id="lYes">Forfeit</button></div>`,
        );
        box.querySelector('#lNo').onclick = closeModal;
        box.querySelector('#lYes').onclick = () => {
          closeModal();
          Battle.forfeit();
        };
      }
      return;
    }
    if (cur === 'draft') {
      Modes.leaveDraft();
      return;
    }
    if (cur !== 'title') {
      show('title');
      return;
    }
    if (window.AndroidLan && window.AndroidLan.quit) {
      const box = modal(
        `<h3 class="ol">Quit Crownfall?</h3><div class="row"><button class="btn blue small" id="qNo">No</button><button class="btn red small" id="qYes">Quit</button></div>`,
      );
      box.querySelector('#qNo').onclick = closeModal;
      box.querySelector('#qYes').onclick = () => window.AndroidLan.quit();
    }
  }

  // Start-up: loads the save, wires every button and runs the frame loop.
  function boot() {
    Save.load();
    R.init($('cv'));
    applySettings();
    const unlockAudio = () => {
      Sound.init();
      applySettings();
      Sound.music(inBattle ? 'battle' : 'menu');
    };
    window.addEventListener('pointerdown', unlockAudio, { once: false, passive: true });
    for (const b of document.querySelectorAll('[data-back]'))
      b.onclick = () => {
        Sound.play('click');
        show('title');
      };
    $('bCampaign').onclick = () => {
      Sound.play('click');
      show('campaign');
    };
    $('bFriend').onclick = () => {
      Sound.play('click');
      show('friend');
    };
    $('bPlay').onclick = () => {
      Sound.play('click');
      show('play');
    };
    $('bSkirm').onclick = () => {
      Sound.play('click');
      startCustom(null, true);
    };
    $('bCustomGo').onclick = () => {
      Sound.play('click');
      startCustom(Save.d.custom, false);
    };
    $('bRun').onclick = () => {
      Sound.play('click');
      show('run');
    };
    $('bBoss').onclick = () => {
      Sound.play('click');
      show('boss');
    };
    $('bDeck').onclick = () => {
      Sound.play('click');
      selColl = null;
      show('deck');
    };
    $('bSettings').onclick = () => {
      Sound.play('click');
      show('settings');
    };
    $('namePill').onclick = () => {
      Sound.play('click');
      nameModal();
    };
    $('tabOnline').onclick = () => {
      $('tabOnline').classList.add('on');
      $('tabLan').classList.remove('on');
      $('paneOnline').style.display = '';
      $('paneLan').style.display = 'none';
      Sound.play('click');
    };
    $('tabLan').onclick = () => {
      $('tabLan').classList.add('on');
      $('tabOnline').classList.remove('on');
      $('paneLan').style.display = '';
      $('paneOnline').style.display = 'none';
      Sound.play('click');
    };
    $('bHost').onclick = () => {
      Sound.play('click');
      hostOnline();
    };
    $('bJoin').onclick = () => {
      Sound.play('click');
      joinOnline();
    };
    $('bLanHost').onclick = () => {
      Sound.play('click');
      hostLan();
    };
    $('bLanJoin').onclick = () => {
      Sound.play('click');
      joinLan();
    };
    $('joinCode').addEventListener('keydown', e => {
      if (e.key === 'Enter') joinOnline();
    });
    $('bEmote').onclick = () => {
      Sound.play('click');
      emotesMenu();
    };
    $('modal').addEventListener('pointerdown', e => {
      if (e.target === $('modal') && !pendingJob && !inBattle) closeModal();
    });
    window.__back = back;
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') back();
    });
    window.addEventListener('resize', () => {
      R.resize();
      placeHud();
    });
    // battle input
    const cv = $('cv');
    const pos = e => {
      const r = cv.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    cv.addEventListener('pointerdown', e => {
      if (!inBattle) return;
      try {
        cv.setPointerCapture(e.pointerId);
      } catch (er) {}
      $('emotes').classList.remove('on');
      const [x, y] = pos(e);
      Battle.down(x, y);
      e.preventDefault();
    });
    cv.addEventListener('pointermove', e => {
      if (!inBattle) return;
      const [x, y] = pos(e);
      Battle.move(x, y);
    });
    cv.addEventListener('pointerup', e => {
      if (!inBattle) return;
      const [x, y] = pos(e);
      Battle.up(x, y);
    });
    cv.addEventListener('pointercancel', () => Battle.cancelDrag());
    cv.addEventListener('contextmenu', e => e.preventDefault());
    // dev / test hooks
    const q = new URLSearchParams(location.search);
    if (q.get('sig')) {
      const [h, p] = q.get('sig').split(':');
      Net.cfg.host = h;
      Net.cfg.port = +p || 9000;
      Net.cfg.secure = false;
    }
    if (q.get('debug')) {
      const box = document.createElement('pre');
      box.id = 'debug';
      document.body.appendChild(box);
      const start = Date.now();
      Net.setLog(text => {
        box.textContent += ((Date.now() - start) / 1000).toFixed(1) + ' ' + text + '\n';
        box.scrollTop = box.scrollHeight;
      });
    }
    if (q.get('local')) {
      const isHost = q.get('local') === 'host';
      if (q.get('name')) Save.d.name = q.get('name');
      const job = Net.local(q.get('room') || 'test', isHost);
      job.isHost = isHost;
      runJob(job, 'Local link', '', 'Waiting for the other tab…');
    }
    show('title');
    // opened from an invite link: join that room right away
    if (q.get('join')) {
      history.replaceState(null, '', location.pathname); // so reloading doesn't join again
      show('friend');
      $('joinCode').value = Net.cleanCode(q.get('join')).slice(0, 5);
      joinOnline();
    } else Updates.autoCheck();
    let last = performance.now();
    const perf = { n: 0, t: 0 };
    const loop = t => {
      const dt = Math.min(0.1, Math.max(0, (t - last) / 1000));
      last = t;
      try {
        if (Battle.active()) Battle.frame(dt);
        Modes.powerBar(inBattle && !Battle.paused);
      } catch (e) {
        console.error(e);
      }
      // auto performance mode: sustained low FPS in battle -> lower resolution, no outlines
      if (inBattle && Save.d.set.hq && !document.hidden) {
        perf.n++;
        perf.t += dt;
        if (perf.n >= 180) {
          if (perf.t / perf.n > 1 / 36) {
            Save.d.set.hq = 0;
            Save.save();
            applySettings();
            toast('Switched to performance mode (Settings → graphics)');
          }
          perf.n = 0;
          perf.t = 0;
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  return {
    boot,
    pause,
    show,
    tut: Tut,
    cheat,
    level,
    // for modes.js
    kit: {
      $,
      cardEl,
      cardInfo,
      vsScreen,
      enterBattle,
      endScreen,
      randomDeck,
      randomAv,
      pickR,
      BOT_A,
      BOT_B,
      BOT_Q,
      crownSvg,
      myAv,
    },
    toast,
    modal,
    closeModal,
    esc,
    refreshUpdates,
    // Is the player on the title screen with nothing open? (A good moment for the update popup.)
    idle: () =>
      cur === 'title' && !inBattle && !pendingJob && !$('modal').classList.contains('on') && !$('vs').classList.contains('on'),
    get netCtx() {
      return netCtx;
    },
  };
})();
window.UI = UI;
window.addEventListener('load', () => UI.boot());
