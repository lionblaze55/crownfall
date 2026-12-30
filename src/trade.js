'use strict';
// Trading cards in the lobby. One player puts together an offer (any cards for any cards, or nothing in return, which
// makes it a gift) and the other accepts, declines or changes it. Accepted trades are final: the cards leave one
// collection for the other.
//
// An offer lists every copy, so two of the same card are in it twice. The last copy of a card can go too, except for the
// eight starting cards: everyone keeps one of each.
//
// Messages: offer { id, give, get }, off { id } (taken back or declined), take { id } (accepted), swap { id } (done on
// our side, now you), no { id } (that offer isn't open any more). Whoever made the offer moves the cards first. If the
// connection drops right then, the other one still has the trade in Save.d.deal and asks again (take) the next time the
// two meet, so no card gets lost or doubled for long.
const Trade = (() => {
  const $ = id => document.getElementById(id);
  let mine = [], // cards in the offer being put together: what we give
    theirs = [], // and what we'd like
    out = null, // our offer, waiting for an answer
    inc = null, // their offer to us
    tab = 'mine',
    sure = false; // Accept was tapped once
  const net = () => Lobby.net;
  const peer = () => net() && net().peer;
  const name = () => UI.esc(peer().name);
  // Who we are to the other player, to recognise each other later: a hash of the account id.
  const me = () => Account.sum(new TextEncoder().encode('trade' + Save.d.acct.id)).toString(36);

  const rank = c => TIERS.indexOf(CARDS[c].rar);
  const best = list => list.slice().sort((a, b) => rank(b) - rank(a) || CARDS[a].cost - CARDS[b].cost);
  // How many of each card we have: { id: n }. The other player gets this when we connect.
  const counts = () => Object.fromEntries(Save.d.unlocked.map(c => [c, Eco.copies(Save.d, c)]));
  // The same from the other player, made safe. Everyone has the starting cards.
  function readCounts(o) {
    const out = {};
    for (const c of CARD_IDS) {
      const n = Math.min(9999, Math.max(START_CARDS.indexOf(c) >= 0 ? 1 : 0, Math.floor(+(o && o[c])) || 0));
      if (n) out[c] = n;
    }
    return out;
  }
  const times = (list, c) => list.filter(x => x === c).length;
  // How many copies of a card we could give, and how many they could.
  const canGive = c => Eco.tradable(Save.d, c);
  const canGet = c => Math.max(0, (peer().cards[c] || 0) - (START_CARDS.indexOf(c) >= 0 ? 1 : 0));
  const fits = (give, get) =>
    give.length + get.length > 0 && give.every(c => times(give, c) <= canGive(c)) && get.every(c => times(get, c) <= canGet(c));
  const clean = list => (Array.isArray(list) ? list.filter(c => typeof c === 'string' && CARDS[c]).slice(0, 999) : []);

  function reset() {
    mine = [];
    theirs = [];
    out = inc = null;
    sure = false;
  }

  // Moves the cards on our side, for good.
  function swap({ id, give, get }) {
    const d = Save.d;
    for (const c of give) Eco.remove(d, c);
    for (const c of get) Eco.add(d, c);
    const lost = d.decks.some(deck => deck.some(c => !Eco.copies(d, c)));
    d.deals = [id, ...d.deals].slice(0, 20);
    d.deal = null;
    Save.use(Object.assign({}, d)); // repairs decks that lost a card
    Save.save();
    const p = peer();
    if (p) {
      for (const c of get) p.cards[c]--;
      for (const c of give) p.cards[c] = (p.cards[c] || 0) + 1;
      p.cards = readCounts(p.cards);
    }
    reset();
    if (UI.screen === 'trade') UI.show('lobby');
    done(give, get, lost);
    Lobby.draw();
  }
  // The dialog after a trade.
  function done(give, get, lost) {
    const top = get.length ? CARDS[best(get)[0]].rar : null;
    const box = UI.modal(
      `<h3 class="ol">${!get.length ? 'Gift sent' : !give.length ? 'A gift!' : 'Trade done'}</h3>
      ${get.length ? `<div class="hint">You got</div><div class="tcards" id="tdGet"></div>` : ''}
      ${give.length ? `<div class="hint">You gave</div><div class="tcards small" id="tdGive"></div>` : ''}
      ${lost ? '<div class="hint">You gave away the last copy of a card in your decks, so check those before you play.</div>' : ''}
      <div class="row"><button class="btn small" id="tdOk">OK</button></div>`,
    );
    if (get.length) fill(box.querySelector('#tdGet'), get);
    if (give.length) fill(box.querySelector('#tdGive'), give);
    box.querySelector('#tdOk').onclick = () => {
      Sound.play('click');
      UI.closeModal();
    };
    Sound.play({ legendary: 'reveal5', epic: 'reveal4', rare: 'reveal3' }[top] || 'reveal2', 0.7);
  }

  // ---------- offers
  function send() {
    const n = net();
    if (!fits(mine, theirs)) return;
    if (inc) decline(); // answering an offer with another one turns the first down
    out = { id: Net.randCode(10), give: mine.slice(), get: theirs.slice() };
    n.conn.send({ t: 'offer', ...out });
    Sound.play('card');
    draw();
  }
  // Takes our offer back.
  function withdraw() {
    if (!out) return;
    net().conn.send({ t: 'off', id: out.id });
    out = null;
    draw();
  }
  function decline() {
    if (!inc) return;
    net().conn.send({ t: 'off', id: inc.id });
    inc = null;
    sure = false;
  }
  function accept() {
    if (!inc || Save.d.deal) return;
    withdraw();
    // their "give" is our "get"
    const deal = { id: inc.id, give: inc.get, get: inc.give, who: peer().who };
    inc = null;
    sure = false;
    Save.d.deal = deal;
    Save.save();
    net().conn.send({ t: 'take', id: deal.id });
    Lobby.draw();
  }
  // Puts their offer on the table to change it.
  function change() {
    mine = inc.get.slice();
    theirs = inc.give.slice();
    UI.show('trade');
  }
  // After connecting: asks about a trade that was cut off with this player.
  function settle() {
    const deal = Save.d.deal;
    if (deal && deal.who === peer().who) net().conn.send({ t: 'take', id: deal.id });
  }
  // A message from the other player.
  function on(m) {
    if (!peer()) return;
    const say = (t, id) => net().conn.send({ t, id }),
      deal = Save.d.deal;
    if (m.t === 'offer') {
      const give = clean(m.give),
        get = clean(m.get);
      // seen from our side it's the other way round
      if (!fits(get, give)) return say('off', m.id);
      inc = { id: String(m.id).slice(0, 20), give, get };
      sure = false;
      if (!Battle.active()) {
        UI.toast(peer().name + (get.length ? ' wants to trade' : ' has a gift for you'));
        Sound.play('emote');
      }
    } else if (m.t === 'off') {
      if (inc && inc.id === m.id) {
        inc = null;
        UI.toast(peer().name + ' took the offer back');
      }
      if (out && out.id === m.id) {
        out = null;
        UI.toast(peer().name + ' said no');
        Sound.play('error');
      }
    } else if (m.t === 'take') {
      if (Save.d.deals.indexOf(m.id) >= 0) return say('swap', m.id); // already moved here, they missed the answer
      if (!out || out.id !== m.id || !fits(out.give, out.get)) return say('no', m.id);
      const offer = out;
      say('swap', m.id);
      return swap(offer);
    } else if (m.t === 'swap') {
      if (deal && deal.id === m.id) return swap(deal);
    } else if (m.t === 'no') {
      if (deal && deal.id === m.id) {
        Save.d.deal = null;
        Save.save();
        UI.toast('That offer isn’t open any more');
      }
    }
    Lobby.draw();
  }

  // ---------- screens
  // Puts these cards into an element, copies of the same one together. onTap(card) makes them buttons. num: how many to
  // show of each instead. isNew: marks cards that someone doesn't have yet, as [test, word].
  function fill(el, list, onTap, { num, isNew } = {}) {
    el.innerHTML = '';
    for (const c of best([...new Set(list)])) {
      const n = num ? num(c) : times(list, c),
        card = UI.kit.cardEl(c, { n, cls: n ? '' : 'spent' });
      if (isNew && isNew[0](c))
        card.insertAdjacentHTML('beforeend', `<div class="tag${isNew[1] === 'Your last' ? ' last' : ''}">${isNew[1]}</div>`);
      card.dataset.card = c;
      card.onclick = () => {
        if (!onTap) return;
        Sound.play('click');
        onTap(c);
      };
      el.appendChild(card);
    }
  }
  // Their offer, for the lobby and the trade screen.
  function panel(el) {
    el.style.display = inc && peer() ? '' : 'none';
    if (!inc || !peer()) return (el.innerHTML = '');
    const gift = !inc.get.length;
    el.innerHTML = `<div class="lbl">${gift ? name() + ' has a gift for you' : !inc.give.length ? name() + ' asks you for' : name() + ' wants to trade'}</div>
      ${inc.give.length ? `${gift ? '' : '<div class="hint">You get</div>'}<div class="tcards" data-k="get"></div>` : ''}
      ${gift ? '' : '<div class="hint">You give, for good</div><div class="tcards" data-k="give"></div>'}
      <div class="row"><button class="btn small red" id="tNo">No thanks</button><button class="btn small blue" id="tChange">Change it</button><button class="btn small green" id="tYes">${sure ? 'Tap again to trade' : 'Accept'}</button></div>`;
    if (inc.give.length)
      fill(el.querySelector('[data-k=get]'), inc.give, UI.kit.cardInfo, { isNew: [c => !Eco.copies(Save.d, c), 'New'] });
    if (!gift)
      fill(el.querySelector('[data-k=give]'), inc.get, UI.kit.cardInfo, {
        isNew: [c => times(inc.get, c) === Eco.copies(Save.d, c), 'Your last'],
      });
    $('tNo').onclick = () => {
      Sound.play('click');
      decline();
      Lobby.draw();
    };
    $('tChange').onclick = () => {
      Sound.play('click');
      change();
    };
    $('tYes').onclick = () => {
      Sound.play('click');
      // giving something away takes a second tap
      if (!gift && !sure) {
        sure = true;
        return Lobby.draw();
      }
      accept();
    };
  }
  function build() {
    if (!peer()) return UI.show(Lobby.open ? 'lobby' : 'friend');
    draw();
  }
  function draw() {
    if (UI.screen !== 'trade') return Lobby.draw();
    if (!peer()) return;
    const table = $('trTable');
    // the cards may have changed hands since they were put here
    const keep = (list, can) => list.filter((c, i) => times(list.slice(0, i), c) < can(c));
    mine = keep(mine, canGive);
    theirs = keep(theirs, canGet);
    // tapping a card below puts a copy on the table, tapping it on the table takes one off
    const move = (list, can, on) => c => {
      if (out) return UI.toast('Take your offer back first');
      if (!on) list.splice(list.indexOf(c), 1);
      else if (times(list, c) < can(c)) list.push(c);
      draw();
    };
    const say = out
      ? ''
      : !mine.length && !theirs.length
        ? 'Pick cards below'
        : !theirs.length
          ? 'Send as a gift'
          : !mine.length
            ? 'Ask for ' + (theirs.length > 1 ? 'these' : 'this')
            : 'Send offer';
    table.innerHTML = `<div class="side"><div class="lbl">You give</div><div class="tcards" data-k="mine"></div></div>
      <div class="side"><div class="lbl">You get</div><div class="tcards" data-k="theirs"></div></div>
      <div class="hint" style="margin:10px 0 0">${out ? '<span class="spinner"></span>Waiting for ' + name() + '…' : 'Trades are final. ' + name() + ' has to accept first.'}</div>
      <div class="row">${out ? '<button class="btn small blue" id="trOff">Take it back</button>' : `<button class="btn small" id="trSend"${mine.length || theirs.length ? '' : ' disabled'}>${say}</button>`}</div>`;
    const empty = '<div class="none">Nothing</div>';
    for (const [k, list, can] of [
      ['mine', mine, canGive],
      ['theirs', theirs, canGet],
    ]) {
      const el = table.querySelector(`[data-k=${k}]`);
      if (list.length) fill(el, list, move(list, can, false));
      else el.innerHTML = empty;
    }
    if ($('trSend')) $('trSend').onclick = send;
    if ($('trOff'))
      $('trOff').onclick = () => {
        Sound.play('click');
        withdraw();
      };
    panel($('trOffer'));

    const own = CARD_IDS.filter(canGive),
      other = CARD_IDS.filter(canGet);
    $('trMine').textContent = `Your cards (${own.length})`;
    $('trTheirs').textContent = `${peer().name}’s (${other.length})`;
    for (const [id, k] of [
      ['trMine', 'mine'],
      ['trTheirs', 'theirs'],
    ]) {
      $(id).classList.toggle('on', tab === k);
      $(id).onclick = () => {
        Sound.play('click');
        tab = k;
        draw();
      };
    }
    const [list, put, can] = tab === 'mine' ? [own, mine, canGive] : [other, theirs, canGet];
    fill($('trCards'), list, move(put, can, true), {
      num: c => can(c) - times(put, c),
      isNew: tab === 'mine' ? [c => !peer().cards[c], 'New to them'] : [c => !Eco.copies(Save.d, c), 'New to you'],
    });
    $('trHint').textContent = list.length
      ? 'Tap a card to add a copy. One of each starting card always stays with its owner.'
      : (tab === 'mine' ? 'You have' : peer().name + ' has') + ' nothing to trade yet. New cards come from chests.';
  }

  return { reset, me, counts, readCounts, on, settle, withdraw, panel, build, draw };
})();
