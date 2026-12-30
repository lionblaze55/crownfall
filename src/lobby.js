'use strict';
// Playing with a friend: connecting, the lobby where both wait, and starting matches. Trading is in trade.js, the
// connections themselves in net.js.
//
// Whoever creates a room sits in its lobby from the start; the other joins it. The match begins once both tap Ready, and
// afterwards both can come back to the lobby. Messages here: hi (who I am), rules (from the host), ready, ping and pong,
// start, bye, and the ones trade.js handles.
const Lobby = (() => {
  const $ = id => document.getElementById(id);
  const kit = () => UI.kit;
  let job = null, // a connection attempt under way
    room = null, // while hosting: { title, code, extra (html), status }
    net = null; // the connection once there is one, see handshake

  // ---------- match rules. The host's are saved; the guest only sees them.
  function cfg() {
    const c = Save.d.netRules || (Save.d.netRules = {}); // always this one object: the rule buttons write to it
    const std = { rate: 1, start: 5, arena: 'random', len: 180, draft: 0, game: 'versus', boss: 'gravemaw', feat: ALL_FEAT };
    for (const k of Object.keys(std)) if (c[k] === undefined) c[k] = std[k];
    return c;
  }
  // Changed match rules in a few words.
  function rulesText(c) {
    const p = [],
      { TWISTS, ARENA_N } = kit();
    if (c.game === 'boss' && BOSSES[c.boss]) return 'Boss fight together: ' + UNITS[c.boss].n;
    if (c.draft) p.push('draft');
    if (c.rate !== 1) p.push('×' + c.rate + ' mana');
    if (c.start !== 5) p.push(c.start + ' starting mana');
    if (c.len && c.len !== 180) p.push(c.len / 60 + ' minutes');
    if (c.arena && ARENA_N[c.arena]) p.push(ARENA_N[c.arena]);
    if (c.feat) for (const k of Object.keys(TWISTS)) if (!c.feat[k]) p.push('no ' + TWISTS[k].n.toLowerCase());
    return p.join(' · ');
  }
  // Tells the guest about the rules. New rules mean both have to say Ready again.
  function sendRules() {
    if (!net || !net.isHost) return;
    net.conn.send({ t: 'rules', cfg: cfg() });
    net.ready = net.theirReady = false;
    draw();
  }
  function buildRules() {
    const c = cfg(),
      { segUI, twistUI, LEN_OPTS, RATE_OPTS, START_OPTS, DRAFT_OPTS, arenaOpts } = kit();
    segUI('fLen', c, 'len', LEN_OPTS, sendRules);
    segUI('fRate', c, 'rate', RATE_OPTS, sendRules);
    segUI('fStart', c, 'start', START_OPTS, sendRules);
    segUI('fArena', c, 'arena', arenaOpts(), sendRules);
    segUI('fDraft', c, 'draft', DRAFT_OPTS, sendRules);
    twistUI('fTwist', c, sendRules);
    const kind = () => {
      $('rowBoss').style.display = c.game === 'boss' ? '' : 'none';
      $('rowVersus').style.display = c.game === 'boss' ? 'none' : '';
    };
    const games = [
      ['versus', 'Against each other'],
      ['boss', 'Boss fight together'],
    ];
    segUI('fGame', c, 'game', games, () => (kind(), sendRules()));
    segUI(
      'fBoss',
      c,
      'boss',
      Object.keys(BOSSES).map(b => [b, UNITS[b].n]),
      sendRules,
    );
    kind();
    $('fStd').onclick = () => {
      Sound.play('click');
      Object.assign(c, { rate: 1, start: 5, len: 180, arena: 'random', draft: 0, game: 'versus' });
      c.feat = Object.assign({}, ALL_FEAT);
      Save.save();
      buildRules();
      sendRules();
    };
  }

  // ---------- the friend screen: create or join
  function buildFriend() {
    $('lanOk').style.display = Net.lanAvailable() ? '' : 'none';
    $('lanNo').style.display = Net.lanAvailable() ? 'none' : '';
  }
  // Stops an attempt that's under way.
  function cancel() {
    if (job) job.cancel();
    job = room = null;
  }
  // "Couldn't connect" dialog.
  function failModal(msg) {
    const box = UI.modal(
      `<h3 class="ol">Couldn't connect</h3><div style="font-size:15px;margin:8px 0">${UI.esc(msg)}</div><div class="row"><button class="btn small" id="fOk">OK</button></div>`,
    );
    box.querySelector('#fOk').onclick = () => {
      Sound.play('click');
      UI.closeModal();
    };
  }
  // Runs a connection attempt from net.js, then sits both players down in the lobby. Someone who joins waits in a dialog
  // with this title; a host waits in the lobby, so there's no title.
  function run(j, title, status) {
    job = j;
    let show = s => {
      if (!room) return;
      room.status = s;
      draw();
    };
    if (title) {
      const box = UI.modal(
        `<h3 class="ol">${title}</h3><div class="status" id="wSt"></div><div class="row"><button class="btn red small" id="wCancel">Cancel</button></div>`,
      );
      box.querySelector('#wCancel').onclick = () => {
        Sound.play('click');
        cancel();
        UI.closeModal();
      };
      show = s => $('wSt') && ($('wSt').innerHTML = '<span class="spinner"></span>' + UI.esc(s));
    }
    show(status);
    j.status = show;
    j.promise
      .then(conn => {
        if (job !== j) {
          try {
            conn.close();
          } catch (e) {}
          return;
        }
        job = room = null;
        if (title) UI.closeModal();
        handshake(conn, j.isHost);
      })
      .catch(err => {
        if (job !== j) return;
        const hosting = !!room;
        job = room = null;
        if (hosting) UI.show('friend');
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
      UI.toast('Link copied');
    } catch (e) {
      // no clipboard access: select the link so it can be copied by hand
      getSelection().selectAllChildren($('invite'));
    }
  }
  // Create Room button.
  function hostOnline() {
    let st = null;
    const j = Net.hostOnline(s => st && st(s));
    j.isHost = true;
    room = {
      title: 'Room code',
      code: j.code,
      extra: `<button class="btn blue small" id="bInvite">Send invite link</button><div class="hint" id="invite">${UI.esc(inviteUrl(j.code))}</div>`,
    };
    run(j, '', 'Opening room…');
    st = j.status;
    UI.show('lobby');
  }
  // Join Room button.
  function joinOnline() {
    const code = Net.cleanCode($('joinCode').value);
    if (code.length < 4) return UI.toast("Enter your friend's room code");
    let st = null;
    const j = Net.joinOnline(code, s => st && st(s));
    j.isHost = false;
    run(j, 'Joining ' + code, 'Contacting matchmaking…');
    st = j.status;
  }
  // Host LAN Game button.
  function hostLan() {
    let st = null;
    const j = Net.hostLan(s => st && st(s));
    j.isHost = true;
    room = j.ips.length
      ? { title: 'LAN code', code: j.code, extra: `<div class="hint">IP: ${j.ips.slice(0, 3).join(' · ')}</div>` }
      : { title: '', code: '', extra: '<div class="hint">Could not detect your Wi-Fi address. Are you connected?</div>' };
    run(j, '', 'Waiting for a player…');
    st = j.status;
    UI.show('lobby');
  }
  // Join LAN Game button.
  function joinLan() {
    const v = $('lanCode').value.trim();
    if (!v) return UI.toast('Enter the LAN code from the host');
    let st = null;
    const j = Net.joinLan(v, s => st && st(s));
    j.isHost = false;
    run(j, 'Joining LAN game', 'Connecting…');
    st = j.status;
  }
  // Two tabs of one browser, for testing: ?local=host and ?local=join.
  function local(name, isHost) {
    const j = Net.local(name, isHost);
    j.isHost = isHost;
    run(j, 'Local link', 'Waiting for the other tab…');
  }

  // ---------- connected
  function handshake(conn, isHost) {
    net = {
      conn,
      isHost,
      peer: null, // { name, level, deck, cards (how many of each they have), who, v (their version) }
      rules: null, // the host's rules, on the guest's side
      ready: false,
      theirReady: false,
      starting: false, // both are ready, the match is about to begin
      pings: [],
    };
    Trade.reset();
    listen();
    conn.send({
      t: 'hi',
      v: VERSION,
      name: Save.d.name,
      level: UI.level(),
      deck: Save.d.deck,
      cards: Trade.counts(),
      who: Trade.me(),
    });
    if (UI.screen !== 'deck') UI.show('lobby');
    Sound.play('emote');
  }
  // Takes the connection back from the battle.
  function listen() {
    const conn = net.conn;
    conn.onclose = r => {
      if (!net || net.conn !== conn || Battle.active()) return;
      if (Modes.drafting()) Modes.stopDraft();
      gone(r || 'Your friend has left');
    };
    conn.setHandler(on);
  }
  // The connection is over: back to the friend screen.
  function gone(text) {
    net = null;
    Trade.reset();
    UI.closeModal();
    UI.show('friend');
    if (text) UI.toast(text, 3000);
  }
  // Leaves the room, whatever state it's in.
  function leave() {
    cancel();
    if (net) {
      try {
        net.conn.send({ t: 'bye' });
        net.conn.onclose = null;
        net.conn.close();
      } catch (e) {}
    }
    net = null;
    Trade.reset();
  }
  // A deck that came over the network: eight different cards that exist.
  function cleanDeck(deck) {
    const d = (Array.isArray(deck) ? deck : []).filter((c, i, a) => CARDS[c] && a.indexOf(c) === i).slice(0, 8);
    while (d.length < 8) d.push(DEFAULT_DECK.find(c => d.indexOf(c) < 0));
    return d;
  }
  const sameVersion = () => !!net && !!net.peer && net.peer.v === VERSION;

  // Messages between matches.
  function on(m) {
    const n = net;
    if (!n) return;
    if (m.t === 'hi') {
      n.peer = {
        name: String(m.name || 'Friend').slice(0, 16),
        level: Math.max(1, Math.floor(+m.level) || 1),
        deck: cleanDeck(m.deck),
        cards: Trade.readCounts(m.cards),
        who: String(m.who || ''),
        v: String(m.v),
      };
      if (n.isHost) sendRules();
      if (sameVersion()) Trade.settle();
      draw();
    } else if (m.t === 'rules') {
      n.rules = m.cfg || {};
      n.ready = n.theirReady = false;
      draw();
    } else if (m.t === 'ready') {
      n.theirReady = !!m.on;
      if (m.deck && n.peer) n.peer.deck = cleanDeck(m.deck);
      if (m.on && !n.ready && n.peer) UI.toast(n.peer.name + ' is ready');
      draw();
      maybeStart();
    } else if (m.t === 'ping') n.conn.send({ t: 'pong', ts: m.ts });
    else if (m.t === 'pong') {
      n.pings.push(performance.now() - m.ts);
      if (n.pings.length < 4) n.conn.send({ t: 'ping', ts: performance.now() });
      else sendStart();
    } else if (m.t === 'start') {
      // from here messages wait for the battle, except that a draft still needs the picks (it lets go after the last)
      if (!m.draft) n.conn.onmsg = null;
      begin(m);
    } else if (m.t === 'pick') Modes.theirPick(m);
    else if (m.t === 'bye') {
      if (!Battle.active()) {
        n.conn.onclose = null;
        n.conn.close();
        gone('Your friend has left');
      }
    } else Trade.on(m);
  }

  // ---------- ready, steady
  // Says whether we're ready, with the deck we'll use. Being ready takes back an open trade offer.
  function ready(yes) {
    if (!net || net.starting) return;
    if (yes) Trade.withdraw();
    net.ready = yes;
    net.conn.send({ t: 'ready', on: yes, deck: Save.d.deck });
    draw();
    maybeStart();
  }
  // Starts once both are ready, from the lobby or from the results of the last match.
  function maybeStart() {
    const n = net;
    if (!n || !n.ready || !n.theirReady) return;
    n.ready = n.theirReady = n.started = false;
    n.starting = true;
    Trade.reset();
    $('end').classList.remove('on');
    Battle.stop();
    listen();
    draw();
    if (n.isHost) pingThenStart();
  }
  // Host: measures the connection, then starts.
  function pingThenStart() {
    const n = net;
    n.pings = [];
    n.conn.send({ t: 'ping', ts: performance.now() });
    n.timer = setTimeout(() => sendStart(), 2500);
  }
  // Host: picks the seed, arena and input delay (from the ping) and sends them to the guest.
  function sendStart() {
    const n = net;
    if (!n || n.started || !n.starting) return;
    n.started = true;
    clearTimeout(n.timer);
    const rtt = n.pings.length ? n.pings.slice().sort((a, b) => a - b)[Math.floor(n.pings.length / 2)] : 150;
    const delay = Math.max(3, Math.min(10, Math.ceil(rtt / 2 / (1000 / TICK)) + 2));
    const themes = Object.keys(THEMES),
      c = cfg();
    const m = {
      t: 'start',
      seed: Math.floor(Math.random() * 1e9),
      decks: [Save.d.deck.slice(), n.peer.deck],
      names: [Save.d.name, n.peer.name],
      delay,
      theme: THEMES[c.arena] ? c.arena : themes[Math.floor(Math.random() * themes.length)],
      erate: c.rate,
      startE: c.start,
      len: c.len,
      feat: c.feat,
      draft: c.draft && c.game !== 'boss' ? 1 : 0,
    };
    if (c.game === 'boss' && BOSSES[c.boss]) {
      // both on the same side, with the boss between them in the lists
      m.boss = c.boss;
      m.theme = BOSSES[c.boss].theme;
      m.decks = [m.decks[0], BOSSES[c.boss].deck, m.decks[1]];
      m.names = [m.names[0], UNITS[c.boss].n, m.names[1]];
    }
    n.conn.send(m);
    if (!m.draft) n.conn.onmsg = null;
    begin(m);
  }
  // Starts the match with the settings the host sent.
  function begin(m) {
    const n = net,
      { vsScreen, enterBattle, endScreen } = kit();
    n.starting = false;
    UI.closeModal();
    if (m.boss && BOSSES[m.boss]) return Modes.bossNet(m, n, { netIdle: on });
    if (m.draft) {
      m.draft = 0;
      return Modes.draft({
        seed: m.seed,
        me: n.isHost ? 0 : 1,
        foe: m.names[n.isHost ? 1 : 0],
        conn: n.conn,
        done: decks => {
          m.decks = decks;
          if (net === n) begin(m);
        },
        quit: () => {
          leave();
          UI.show('friend');
        },
      });
    }
    const me = n.isHost ? 0 : 1;
    const oppAv = Art.avatar(THEIR_AV, 96, 1);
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
          onNetIdle: on,
        });
        enterBattle();
      },
    );
  }
  const THEIR_AV = { skin: '#f0c49c', hair: '#3a2a1a', helm: 'none', beard: false, coat: '#c0392b', eyes: 'focused' };

  // Rematch on the results screen.
  function rematch(b) {
    if (!net || net.conn._closed) return UI.toast('Your friend has left');
    b.disabled = true;
    b.innerHTML = '<span class="spinner"></span>Waiting…';
    ready(true);
  }
  // From the results back to the lobby.
  function back() {
    if (!net || net.conn._closed) {
      leave();
      UI.show('friend');
      return UI.toast('Your friend has left');
    }
    listen();
    if (net.ready) ready(false); // a rematch nobody answered
    UI.show('lobby');
  }

  // ---------- the lobby screen
  function build() {
    if (!net && !room) return UI.show('friend');
    if (!net || net.isHost) buildRules();
    $('lbLeave').onclick = askLeave;
    draw();
  }
  function askLeave() {
    Sound.play('click');
    if (!net) {
      leave();
      return UI.show('friend');
    }
    const box = UI.modal(
      `<h3 class="ol">Leave the room?</h3><div class="row"><button class="btn blue small" id="lNo">Stay</button><button class="btn red small" id="lYes">Leave</button></div>`,
    );
    box.querySelector('#lNo').onclick = () => (Sound.play('click'), UI.closeModal());
    box.querySelector('#lYes').onclick = () => {
      Sound.play('click');
      UI.closeModal();
      leave();
      UI.show('friend');
    };
  }
  // Brings the lobby up to date after anything changed. Does nothing on other screens.
  function draw() {
    if (UI.screen === 'trade') Trade.draw();
    if (UI.screen !== 'lobby' || (!net && !room)) return;
    const n = net,
      p = n && n.peer,
      seat = (av, name, line, state) =>
        `<div class="seat ${state}"><div class="av"></div><b>${UI.esc(name)}</b><small>${line}</small><span>${{ ok: 'Ready', wait: 'Not ready', empty: 'Empty seat' }[state]}</span></div>`;
    const S = $('lbSeats');
    S.innerHTML =
      seat(0, Save.d.name, 'Level ' + UI.level(), n && (n.ready || n.starting) ? 'ok' : 'wait') +
      (p
        ? seat(1, p.name, 'Level ' + p.level, n.theirReady || n.starting ? 'ok' : 'wait')
        : seat(1, 'Waiting…', '&nbsp;', 'empty'));
    const av = S.querySelectorAll('.av');
    av[0].appendChild(Art.avatar(kit().myAv, 96, 0));
    if (p) av[1].appendChild(Art.avatar(THEIR_AV, 96, 1));

    // the code, while the other seat is empty
    const W = $('lbWait');
    W.style.display = room ? '' : 'none';
    if (room) {
      if (W.dataset.code !== room.code || !W.firstChild) {
        W.dataset.code = room.code;
        W.innerHTML = `<div class="hint" style="margin:0">${room.title}</div>${room.code ? `<div class="code ol">${room.code}</div>` : ''}${room.extra}<div class="status" id="lbStatus"></div>`;
        if ($('bInvite'))
          $('bInvite').onclick = () => {
            Sound.play('click');
            shareInvite(room.code);
          };
      }
      $('lbStatus').innerHTML = '<span class="spinner"></span>' + UI.esc(room.status || '');
    } else W.innerHTML = W.dataset.code = '';

    // what to do, once there are two
    const B = $('lbGo');
    B.style.display = p ? '' : 'none';
    if (p) {
      const old = !sameVersion();
      $('lbNote').textContent = old
        ? `${p.name} has version ${p.v} and you have ${VERSION}. You both need the same one to play or trade.`
        : n.starting
          ? 'Here we go…'
          : n.ready
            ? 'Waiting for ' + p.name + '…'
            : 'The battle starts when you’re both ready.';
      const go = $('lbReady');
      go.disabled = old || n.starting;
      go.textContent = n.ready ? 'Not ready' : 'Ready';
      go.className = 'btn' + (n.ready ? ' ghost' : ' green');
      go.onclick = () => {
        Sound.play('click');
        ready(!n.ready);
      };
      $('lbTrade').disabled = old || n.starting;
      $('lbTrade').onclick = () => {
        Sound.play('click');
        if (n.ready) ready(false);
        UI.show('trade');
      };
    }
    $('lbDeck').disabled = !!(n && n.starting);
    $('lbDeck').onclick = () => {
      Sound.play('click');
      if (n && n.ready) ready(false);
      UI.show('deck');
    };
    Trade.panel($('lbOffer'));

    // the host sets the rules, the guest reads them
    const guest = n && !n.isHost;
    $('rulesPanel').style.display = guest ? 'none' : '';
    $('lbRules').style.display = guest ? '' : 'none';
    if (guest) $('lbRulesText').textContent = (n.rules && rulesText(n.rules)) || 'Standard three-minute battle';
  }

  // Wires up the friend screen. Called once at start-up.
  function boot() {
    const tab = lan => () => {
      $('tabOnline').classList.toggle('on', !lan);
      $('tabLan').classList.toggle('on', lan);
      $('paneOnline').style.display = lan ? 'none' : '';
      $('paneLan').style.display = lan ? '' : 'none';
      Sound.play('click');
    };
    $('tabOnline').onclick = tab(false);
    $('tabLan').onclick = tab(true);
    for (const [id, f] of [
      ['bHost', hostOnline],
      ['bJoin', joinOnline],
      ['bLanHost', hostLan],
      ['bLanJoin', joinLan],
    ])
      $(id).onclick = () => {
        Sound.play('click');
        f();
      };
    $('joinCode').addEventListener('keydown', e => {
      if (e.key === 'Enter') joinOnline();
    });
  }

  return {
    boot,
    buildFriend,
    build,
    draw,
    joinOnline,
    local,
    rematch,
    back,
    leave,
    askLeave,
    cancel,
    rulesText,
    // Are we in a room, alone or not?
    get open() {
      return !!(net || room);
    },
    // Is a dialog waiting for a connection?
    get joining() {
      return !!job && !room;
    },
    get net() {
      return net;
    },
  };
})();
