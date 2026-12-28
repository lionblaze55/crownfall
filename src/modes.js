'use strict';
// The game modes built on top of an ordinary battle: drafting decks, the Gauntlet, and boss fights. Also the buttons for
// picking a comeback power during a battle. ui.js calls in here; UI.kit has the helpers shared the other way.
const Modes = (() => {
  const $ = id => document.getElementById(id);
  const kit = () => UI.kit;

  // ==================== draft
  // 18 cards face up; the players take turns until both have eight. The order is 1, 2, 2, 2, ... 1, so going first is
  // no advantage. Online, both phones deal the same cards from the shared seed and only send their picks.
  const POOL = 18,
    PICKS = 16,
    TURN = 20; // seconds per pick
  let D = null, // the draft under way
    inbox = []; // picks that arrived before our screen was ready

  // The cards of a draft: enough attackers, spells and air defence for two decks, then anything.
  function dealPool(seed) {
    let q = (seed % 2147483646) + 1;
    const rnd = n => (q = (q * 16807) % 2147483647) % n;
    const pool = [];
    const add = (n, ok) => {
      for (let i = 0; i < n; i++) {
        const from = CARD_IDS.filter(c => pool.indexOf(c) < 0 && ok(CARDS[c]));
        pool.push(from[rnd(from.length)]);
      }
    };
    add(4, c => c.tags.includes('win') || c.tags.includes('tank'));
    add(4, c => c.type === 'spell' && c.dmg);
    add(5, c => c.type === 'troop' && c.tg === 'ag');
    add(POOL - 13, () => true);
    return pool.sort((a, b) => CARDS[a].cost - CARDS[b].cost || (a < b ? -1 : 1));
  }
  // Whose pick number i is: 0 or 1.
  const turnOf = i => (Math.floor((i + 1) / 2) + D.first) % 2;

  // Runs a draft, then calls o.done([deck of player 0, deck of player 1]).
  // o: seed, me, foe (name), conn (online) or smart (0..1, for a bot), quit (called if the player leaves)
  function draft(o) {
    stopDraft();
    D = { o, pool: dealPool(o.seed), taken: [[], []], n: 0, first: o.seed % 2, left: TURN, iv: 0, sel: null };
    UI.show('draft');
    $('dBack').onclick = leaveDraft;
    let last = performance.now();
    D.iv = setInterval(() => {
      const now = performance.now();
      tickDraft((now - last) / 1000);
      last = now;
    }, 200);
    drawDraft();
    for (const m of inbox.splice(0)) theirPick(m);
    nextTurn();
  }
  function stopDraft() {
    if (!D) return;
    clearInterval(D.iv);
    clearTimeout(D.bot);
    D = null;
  }
  function leaveDraft() {
    if (!D) return;
    const quit = D.o.quit;
    Sound.play('click');
    stopDraft();
    inbox = [];
    quit();
  }
  function nextTurn() {
    D.left = TURN;
    D.sel = null;
    if (D.n >= PICKS) {
      const { done, conn } = D.o,
        decks = D.taken;
      if (conn) conn.onmsg = null; // what arrives now belongs to the battle
      drawDraft();
      D.iv = clearInterval(D.iv);
      D.bot = setTimeout(() => {
        stopDraft();
        done(decks);
      }, 900);
      return;
    }
    drawDraft();
    if (!D.o.conn && turnOf(D.n) !== D.o.me)
      D.bot = setTimeout(() => take(bestPick(1 - D.o.me, D.o.smart)), 700 + Math.random() * 900);
  }
  // Records a pick for whoever's turn it is.
  function take(c) {
    const p = turnOf(D.n);
    if (D.taken[0].concat(D.taken[1]).indexOf(c) >= 0 || D.pool.indexOf(c) < 0) return;
    D.taken[p].push(c);
    if (D.o.conn && p === D.o.me) D.o.conn.send({ t: 'pick', i: D.n, c });
    D.n++;
    Sound.play('card', p === D.o.me ? 1 : 0.6);
    nextTurn();
  }
  // A pick from the other player.
  function theirPick(m) {
    if (!D) {
      inbox.push(m);
      return;
    }
    if (m.i !== D.n || turnOf(D.n) === D.o.me) return;
    take(m.c);
  }
  // Counts the turn down; when it runs out, a card is picked for you.
  function tickDraft(dt) {
    if (!D || D.n >= PICKS) return;
    D.left -= dt;
    const mine = turnOf(D.n) === D.o.me;
    $('dTime').style.width = Math.max(0, (D.left / TURN) * 100) + '%';
    if (D.left <= 0 && mine) take(D.sel || bestPick(D.o.me, 0.8));
  }
  // What a deck needs most, for bots and for a player who runs out of time. smart: 0 random .. 1 careful.
  function bestPick(p, smart) {
    const have = D.taken[p].map(c => CARDS[c]),
      count = f => have.filter(f).length,
      left = PICKS / 2 - have.length;
    let best = null,
      bv = -1e9;
    for (const id of D.pool) {
      if (D.taken[0].indexOf(id) >= 0 || D.taken[1].indexOf(id) >= 0) continue;
      const c = CARDS[id];
      let v = Math.random() * (3 - 2 * smart);
      if (c.tags.includes('win') || c.tags.includes('tank'))
        v += count(d => d.tags.includes('win') || d.tags.includes('tank')) ? -0.3 : 2 + (8 - left) * 0.4;
      if (c.type === 'spell') v += count(d => d.type === 'spell') < 2 ? 1 : -2;
      if (c.type === 'building' && count(d => d.type === 'building')) v -= 1.5;
      if (c.type === 'troop' && c.tg === 'ag') v += count(d => d.type === 'troop' && d.tg === 'ag') < 2 ? 1.6 : 0.2;
      const avg = (have.reduce((a, d) => a + d.cost, 0) + c.cost) / (have.length + 1);
      if (avg > 4.1) v -= (avg - 4.1) * 1.5;
      if (v > bv) {
        bv = v;
        best = id;
      }
    }
    return best;
  }
  function drawDraft() {
    const { cardEl } = kit(),
      { pool, taken, o } = D,
      done = D.n >= PICKS,
      mine = !done && turnOf(D.n) === o.me;
    const t = $('dTurn');
    t.className = 'dturn' + (mine ? '' : ' wait');
    t.textContent = done
      ? 'Decks ready!'
      : mine
        ? D.sel
          ? CARDS[D.sel].n + ': tap again to take'
          : 'Your pick'
        : o.foe + ' is picking…';
    $('dFoe').textContent = o.foe;
    $('dInfo').textContent = D.sel ? CARDS[D.sel].d : mine ? 'Tap a card to see what it does.' : '';
    const P = $('dPool');
    P.innerHTML = '';
    for (const id of pool) {
      const gone = taken[0].indexOf(id) >= 0 || taken[1].indexOf(id) >= 0;
      const el = cardEl(id, { cls: gone ? 'gone' : D.sel === id ? 'pick' : '' });
      el.dataset.card = id;
      el.onclick = () => {
        if (!mine) return;
        // the first tap shows what the card does, the second takes it
        if (D.sel === id) return take(id);
        D.sel = id;
        Sound.play('click');
        drawDraft();
      };
      P.appendChild(el);
    }
    for (const [box, list] of [
      ['dMine', taken[o.me]],
      ['dTheirs', taken[1 - o.me]],
    ]) {
      $(box).innerHTML = '';
      for (let i = 0; i < 8; i++) {
        const el = list[i] ? cardEl(list[i], { noName: true }) : document.createElement('div');
        if (!list[i]) el.className = 'slot';
        $(box).appendChild(el);
      }
    }
  }

  // ==================== the Gauntlet
  // Bot after bot, each stronger than the last. After every win you pick a new card or a perk; one loss ends the run.
  // The run lives in Save.d.run: {n wins, deck, perks {id: level}, foe (the next opponent), offer (rewards to pick from)}.
  const RUN_POOL = CARD_IDS.filter(c => CARDS[c].rar === 'common');

  function newRun() {
    const deck = ['giant'],
      add = from => {
        const c = kit().pickR(from.filter(c => deck.indexOf(c) < 0));
        if (c) deck.push(c);
      };
    add(['arrows', 'zap']);
    add(['archers', 'spearlings']);
    while (deck.length < 8) add(RUN_POOL);
    Save.d.run = { n: 0, deck, perks: {}, foe: newFoe(0), offer: null };
    Save.save();
  }
  // How strong opponent number n (0-based) is: a campaign bot's brain, and more health and damage every fight.
  function foePower(n) {
    const brain = STAGES[Math.min(STAGES.length - 1, 1 + n * 2)].ai,
      k = 0.8 + n * 0.035;
    return { ai: brain, mul: { hp: k, dmg: k } };
  }
  function newFoe(n) {
    const { pickR, randomAv, randomDeck, BOT_A, BOT_B, BOT_Q } = kit();
    return {
      name: pickR(BOT_A) + ' ' + pickR(BOT_B),
      av: randomAv(),
      theme: pickR(Object.keys(THEMES)),
      deck: n < 3 ? STAGES[n * 2 + 1].deck.slice() : randomDeck(),
      quote: pickR(BOT_Q),
    };
  }
  // Three rewards: usually two cards and a perk, and every third time three perks.
  function newOffer(run) {
    const { pickR } = kit(),
      out = [];
    const perk = () => {
      const free = PERK_IDS.filter(p => (run.perks[p] || 0) < PERKS[p].max && !out.some(o => o.perk === p));
      if (free.length) out.push({ perk: pickR(free) });
    };
    const card = () => {
      const free = CARD_IDS.filter(c => CARDS[c].rar !== 'common' && run.deck.indexOf(c) < 0 && !out.some(o => o.card === c));
      if (free.length) out.push({ card: pickR(free) });
    };
    if (run.n % 3 === 0) for (let i = 0; i < 3; i++) perk();
    else {
      card();
      card();
      perk();
    }
    while (out.length < 3) card();
    return out;
  }
  // Called by the results screen. Returns the line it shows.
  function runResult(win) {
    const run = Save.d.run;
    if (!run) return '';
    if (win) {
      run.n++;
      run.offer = newOffer(run);
      run.foe = newFoe(run.n);
      Save.d.runBest = Math.max(Save.d.runBest || 0, run.n);
      Save.d.wins++;
      return `<div class="up" style="color:var(--gold);font-size:15px">Gauntlet: ${wins(run.n)}. Pick a reward!</div>`;
    }
    Save.d.run = null;
    lastRun = run;
    return `<div class="up" style="color:var(--peach);font-size:15px">The run ends after ${wins(run.n)} · Best: ${Save.d.runBest || 0}</div>`;
  }
  const wins = n => n + (n === 1 ? ' win' : ' wins');
  let lastRun = null, // the run that just ended, to look back at
    pick = null; // the reward selected on screen: index into offer

  function runFight() {
    const { vsScreen, enterBattle, endScreen } = kit(),
      run = Save.d.run,
      f = run.foe,
      p = foePower(run.n),
      av = Art.avatar(f.av, 96, 1);
    vsScreen(f.name, av, f.quote, () => {
      Battle.start({
        mode: 'ai',
        me: 0,
        seed: Math.floor(Math.random() * 1e9),
        decks: [run.deck, f.deck],
        names: [Save.d.name, f.name],
        mods: [{ hp: 1, dmg: 1 }, p.mul],
        perks: [run.perks, {}],
        aiProf: Object.assign({}, p.ai, { taunts: ['Ha!', 'Nice!', 'Well played.', 'Oof.'] }),
        theme: f.theme,
        feat: ALL_FEAT,
        oppAvatar: av,
        oppSub: 'Gauntlet · fight ' + (run.n + 1),
        onEnd: r => endScreen(r, { run: true }),
      });
      enterBattle();
    });
  }
  // Takes the selected reward. slot: the card a new card replaces.
  function takeReward(slot) {
    const run = Save.d.run,
      o = run.offer[pick];
    if (o.perk) run.perks[o.perk] = (run.perks[o.perk] || 0) + 1;
    else run.deck[slot] = o.card;
    run.offer = null;
    pick = null;
    Save.save();
    Sound.play('crown');
    buildRun();
  }
  function perksHtml(perks) {
    const own = PERK_IDS.filter(p => perks[p]);
    if (!own.length) return '<div class="hint" style="margin:0;text-align:left">None yet.</div>';
    return `<div class="perks">${own.map(p => `<span title="${PERKS[p].d}">${PERKS[p].n}${perks[p] > 1 ? ' ×' + perks[p] : ''}</span>`).join('')}</div>`;
  }
  // The Gauntlet screen: the start, the reward to pick, or the next fight.
  function buildRun() {
    const { cardEl, cardInfo } = kit(),
      B = $('runBody'),
      run = Save.d.run;
    if (!run) {
      const l = lastRun;
      B.innerHTML = `<div class="panel" style="text-align:center">
        <div class="lbl">Best run: ${wins(Save.d.runBest || 0)}</div>
        ${l ? `<div class="hint">Your last run ended after ${wins(l.n)}.</div>` : ''}
        <p style="line-height:1.5">You start with a plain deck and fight one bot after another. After every win, pick a new card or a perk. Every opponent is tougher than the last, and one loss ends the run.</p>
        <div class="row"><button class="btn" id="rNew">Start a run</button></div></div>`;
      $('rNew').onclick = () => {
        Sound.play('click');
        newRun();
        buildRun();
      };
      return;
    }
    const o = run.offer,
      sel = o && pick !== null ? o[pick] : null;
    B.innerHTML = `<div class="panel">
      <div class="lbl" style="display:flex;justify-content:space-between"><span>${wins(run.n)}</span><span>Best: ${Save.d.runBest || 0}</span></div>
      ${
        o
          ? `<div class="dturn">${!sel ? 'Pick a reward' : sel.card ? 'Now tap the card it replaces' : PERKS[sel.perk].n}</div><div class="offers" id="rOffers"></div>${sel && sel.perk ? '<div class="row" style="margin:0 0 12px"><button class="btn" id="rTake">Take it</button></div>' : ''}`
          : `<div class="bossc"><div id="rAv"></div><div><div class="hint">Fight ${run.n + 1} · ${regionOf(run.foe.theme).name}</div><h3 class="ol">${UI.esc(run.foe.name)}</h3><button class="btn" id="rGo">Fight</button></div></div>`
      }
      <div class="lbl">Your deck</div><div class="deck8${sel && sel.card ? ' swap' : ''}" id="rDeck"></div>
      <div class="lbl" style="margin-top:14px">Perks</div>${perksHtml(run.perks)}
      <div class="row"><button class="btn small ghost" id="rQuit">Give up this run</button></div></div>`;
    run.deck.forEach((c, i) => {
      const el = cardEl(c);
      el.onclick = () => (sel && sel.card ? takeReward(i) : cardInfo(c));
      $('rDeck').appendChild(el);
    });
    if (o)
      o.forEach((x, i) => {
        const el = document.createElement('div');
        el.className = 'offer' + (pick === i ? ' on' : '');
        if (x.card) {
          el.appendChild(cardEl(x.card));
          el.insertAdjacentHTML('beforeend', `<span>${CARDS[x.card].d}</span>`);
        } else
          el.innerHTML = `<div class="pi">${PERKS[x.perk].n[0]}</div><b>${PERKS[x.perk].n}</b><span>${PERKS[x.perk].d}</span>`;
        el.onclick = () => {
          Sound.play('click');
          pick = i;
          buildRun();
        };
        $('rOffers').appendChild(el);
      });
    else {
      const av = Art.avatar(run.foe.av, 200, 1);
      $('rAv').appendChild(av);
      $('rGo').onclick = () => {
        Sound.play('click');
        runFight();
      };
    }
    if ($('rTake')) $('rTake').onclick = () => takeReward();
    let sure = false;
    $('rQuit').onclick = e => {
      Sound.play('click');
      if (!sure) {
        sure = true;
        e.currentTarget.textContent = 'Tap again to give up';
        return;
      }
      lastRun = run;
      Save.d.run = null;
      pick = null;
      Save.save();
      buildRun();
    };
  }

  // ==================== boss fights
  // Two players, one castle, one very large boss. Alone you get a bot partner; with a friend, pick "Boss fight together"
  // on the friend screen.
  const PARTNER = { name: 'Pell’s Cousin', ai: { think: 0.6, react: 0.5, err: 0.04, aggro: 7, jitter: 0.35, smart: 0.92 } };
  const HELPERS = { think: 0.9, react: 0.8, err: 0.06, aggro: 7.6, jitter: 0.4, smart: 0.8 }; // the boss's bot
  const bossRules = { rules: { erate: [1, 0.6] }, feat: { day: true, arena: false, bridge: true, power: true }, len: BOSS_LEN };
  function bossPic(id) {
    const src = Art.portrait(id, 96, 1),
      cv = document.createElement('canvas');
    cv.width = src.width;
    cv.height = src.height;
    cv.getContext('2d').drawImage(src, 0, 0);
    return cv;
  }
  // A square picture for the VS screen and the top bar.
  function bossFace(id) {
    const src = Art.portrait(id, 96, 1),
      cv = document.createElement('canvas');
    cv.width = cv.height = 96;
    cv.getContext('2d').drawImage(src, 0, src.height * 0.04, src.width, src.width, 0, 0, 96, 96);
    return cv;
  }
  function bossFight(id) {
    const { vsScreen, enterBattle, endScreen, randomDeck } = kit(),
      b = BOSSES[id],
      face = bossFace(id);
    vsScreen(UNITS[id].n, face, b.d, () => {
      Battle.start({
        mode: 'ai',
        me: 0,
        seed: Math.floor(Math.random() * 1e9),
        decks: [Save.d.deck, b.deck, randomDeck()],
        names: [Save.d.name, UNITS[id].n, PARTNER.name],
        aiProf: HELPERS,
        allyProf: PARTNER.ai,
        theme: b.theme,
        boss: id,
        ...bossRules,
        oppAvatar: face,
        oppSub: 'with ' + PARTNER.name,
        onEnd: r => endScreen(r, { boss: id }),
      });
      enterBattle();
    });
  }
  // The same with a friend. m: the host's start message, n: the connection (netCtx in ui.js).
  function bossNet(m, n, { netIdle }) {
    const { vsScreen, enterBattle, endScreen } = kit(),
      face = bossFace(m.boss),
      partner = m.names[n.isHost ? 2 : 0];
    vsScreen(UNITS[m.boss].n, face, 'You and ' + partner + ', against me?', () => {
      Battle.start({
        mode: 'net',
        me: 0,
        seat: n.isHost ? 0 : 2,
        conn: n.conn,
        delay: m.delay,
        seed: m.seed,
        decks: m.decks,
        names: m.names,
        aiProf: HELPERS,
        theme: m.theme,
        boss: m.boss,
        ...bossRules,
        oppAvatar: face,
        oppSub: 'with ' + partner,
        onEnd: r => endScreen(r, { boss: m.boss }),
        onNetIdle: netIdle,
      });
      enterBattle();
    });
  }
  function buildBoss() {
    const { crownSvg } = kit(),
      B = $('bossBody');
    B.innerHTML = `<div class="panel" style="margin-bottom:14px"><div class="hint" style="text-align:left;margin:0;line-height:1.5">Two players hold one castle against a giant. You have four minutes to bring it down. Here you fight beside a bot; to bring a friend, pick <b>Boss fight together</b> under Battle a friend.</div></div>`;
    for (const id of Object.keys(BOSSES)) {
      const el = document.createElement('div'),
        best = Save.d.bosses[id] || 0;
      el.className = 'panel bossc';
      el.appendChild(bossPic(id));
      el.insertAdjacentHTML(
        'beforeend',
        `<div><h3 class="ol">${UNITS[id].n}</h3><div class="hint">${BOSSES[id].d}</div><div style="display:flex;align-items:center;gap:12px"><button class="btn small" data-boss="${id}">Fight</button><div class="stars" style="display:flex;gap:3px">${[0, 1, 2].map(k => crownSvg(null, k >= best).replace('<svg ', '<svg style="width:22px" ')).join('')}</div></div></div>`,
      );
      el.querySelector('button').onclick = () => {
        Sound.play('click');
        bossFight(id);
      };
      B.appendChild(el);
    }
  }

  // ==================== comeback powers
  let shown = '',
    sentAt = -1e9;
  // Called every frame: shows the three buttons while there's a power to pick.
  function powerBar(on) {
    const offer = on ? Battle.offer : null,
      key = offer && performance.now() - sentAt > 1500 ? offer.join() : '';
    if (key === shown) return;
    shown = key;
    const el = $('power');
    el.classList.toggle('on', !!key);
    if (!key) return;
    el.innerHTML = `<div class="t">Pick a power</div><div class="r">${offer.map(id => `<button data-power="${id}"><b>${POWERS[id].n}</b>${POWERS[id].d}</button>`).join('')}</div>`;
    el.style.bottom = R.H - R.L.panelY + 10 + 'px';
    for (const b of el.querySelectorAll('button'))
      b.onclick = () => {
        sentAt = performance.now();
        Battle.pickPower(b.dataset.power);
        Sound.play('card');
      };
    Sound.play('gong', 0.4);
  }

  return {
    draft,
    drafting: () => !!D,
    stopDraft,
    leaveDraft,
    theirPick,
    dealPool,
    newRun,
    newOffer,
    foePower,
    buildRun,
    runResult,
    buildBoss,
    bossFight,
    bossNet,
    powerBar,
  };
})();
