'use strict';
// The store and everything around crowns: buying chests and the week's cards, the daily reward, the weekly challenges,
// and the dialogs for moving an account. The rules and prices are in economy.js, the unboxing in chest.js.
const Store = (() => {
  const $ = id => document.getElementById(id);
  const crown = () => UI.kit.crownSvg();
  const click = f => () => {
    Sound.play('click');
    f();
  };
  let tab = 'shop'; // or 'rewards'

  // "3 days", "5 hours": how long until the week turns.
  function until(ms) {
    const h = Math.ceil(ms / 36e5),
      n = h > 36 ? Math.round(h / 24) : h;
    return n + (h > 36 ? ' day' : ' hour') + (n === 1 ? '' : 's');
  }

  const cardCount = C => C.cards + (C.cards === 1 ? ' card' : ' cards');

  // ---------- the store screen
  function build() {
    const d = Save.d;
    if (Eco.turnWeek(d, new Date())) Save.save();
    $('stCrowns').innerHTML = `${crown()}<b>${d.crowns.toLocaleString()}</b>`;
    $('tabShop').classList.toggle('on', tab === 'shop');
    $('tabRewards').classList.toggle('on', tab === 'rewards');
    $('tabShop').onclick = click(() => go('shop'));
    $('tabRewards').onclick = click(() => go('rewards'));
    const B = $('storeBody');
    B.innerHTML = '';
    if (tab === 'shop') buildShop(B);
    else buildRewards(B);
  }
  function go(t) {
    tab = t;
    build();
  }
  const panel = (B, html, cls = '') => {
    B.insertAdjacentHTML('beforeend', `<div class="panel ${cls}">${html}</div>`);
    return B.lastElementChild;
  };
  function buildShop(B) {
    const d = Save.d;
    // chests won in the campaign and not opened yet
    if (d.chests.length) {
      const { kind, from } = d.chests[0],
        more = d.chests.length - 1,
        p = panel(
          B,
          `<div class="pic"></div><div><b>${CHESTS[kind].n}</b><div class="hint">${{ start: 'A gift to get you started.', week: 'For finishing the weekly challenges.', learn: 'For finishing the training.' }[from] || 'You won this in the campaign.'}${more ? ` ${more} more after this.` : ''}</div></div><button class="btn small" id="stFree">Open</button>`,
          'won',
        );
      p.querySelector('.pic').appendChild(Chests.picture(kind, 74));
      $('stFree').onclick = click(() => openWon(build));
    }
    const chests = panel(B, '<div class="lbl">Chests</div><div class="chests"></div>').lastElementChild;
    for (const id of CHEST_IDS) {
      const C = CHESTS[id],
        el = document.createElement('div');
      el.className = 'chest' + (d.crowns < C.price ? ' dear' : '');
      el.dataset.chest = id;
      el.appendChild(Chests.picture(id, 128));
      el.insertAdjacentHTML(
        'beforeend',
        `<b>${C.n}</b><span>${cardCount(C)}</span><div class="price">${C.price.toLocaleString()} ${crown()}</div>`,
      );
      el.onclick = click(() => chestInfo(id));
      chests.appendChild(el);
    }
    const p = panel(
      B,
      `<div class="lbl">Cards of the week <span>new ones in ${until(Eco.weekLeft(new Date()))}</span></div><div class="weekly"></div>`,
    );
    const list = p.lastElementChild;
    if (!d.week.cards.length) list.outerHTML = '<div class="hint">You own every card there is. Nothing left to sell you!</div>';
    for (const id of d.week.cards) {
      const own = d.unlocked.indexOf(id) >= 0,
        R = RARE[CARDS[id].rar],
        price = CARD_PRICE[CARDS[id].rar],
        el = document.createElement('div');
      el.className = 'sale' + (own ? ' own' : d.crowns < price ? ' dear' : '');
      el.dataset.card = id;
      el.appendChild(UI.kit.cardEl(id));
      el.insertAdjacentHTML(
        'beforeend',
        `<span style="color:${R.c1}">${R.n}</span><div class="price">${own ? 'Yours' : `${price.toLocaleString()} ${crown()}`}</div>`,
      );
      el.onclick = click(() => (own ? UI.kit.cardInfo(id) : cardOffer(id)));
      list.appendChild(el);
    }
  }
  // A Buy button, or how many crowns are missing.
  const buyBtn = (price, verb) =>
    Save.d.crowns >= price
      ? `<button class="btn small" id="stBuy">${verb} · ${price.toLocaleString()} ${crown()}</button>`
      : `<button class="btn small" disabled>${(price - Save.d.crowns).toLocaleString()} more ${crown()} needed</button>`;

  // The dialog for a chest: what can be in it, with the real odds.
  function chestInfo(id) {
    const C = CHESTS[id];
    const rows = TIERS.map((t, i) => {
      const left = CARD_IDS.filter(c => CARDS[c].rar === t && Save.d.unlocked.indexOf(c) < 0).length;
      return `<div class="odd"><span style="color:${RARE[t].c1}">${RARE[t].n}</span><i><u style="width:${Math.max(1.5, C.odds[i])}%;background:${RARE[t].c1}"></u></i><b>${C.odds[i]}%</b><small>${left ? left + ' to find' : 'all yours'}</small></div>`;
    }).join('');
    const box = UI.modal(
      `<div id="ciPic"></div><h3 class="ol">${C.n}</h3><div class="hint" style="margin:0 0 10px">${C.d}</div>
      <div class="lbl" style="margin-bottom:6px">${C.cards === 1 ? 'One card, with these odds' : `${C.cards} cards, each one with these odds`}</div>${rows}
      <div class="hint">${C.least === 'common' ? '' : `The last card is always ${RARE[C.least].n.toLowerCase()} or better. `}Duplicates can be traded or destroyed for crowns.</div>
      <div class="row"><button class="btn small blue" id="stNo">Back</button>${buyBtn(C.price, 'Open')}</div>`,
    );
    box.querySelector('#ciPic').appendChild(Chests.picture(id, 150));
    $('stNo').onclick = click(UI.closeModal);
    if ($('stBuy')) $('stBuy').onclick = click(() => (UI.closeModal(), buyChest(id)));
  }
  function buyChest(id) {
    if (!Eco.spend(Save.d, CHESTS[id].price)) return build();
    unbox(id, { price: CHESTS[id].price, go: () => buyChest(id) }, build);
  }
  // Opens a chest that was won or given, the oldest one or number i, then calls done.
  function openWon(done, i = 0) {
    const [c] = Save.d.chests.splice(i, 1);
    unbox(c.kind, null, done, c.from === 'start');
  }
  // Opens the last n of them, one after another.
  function openLast(n, done) {
    if (n < 1) return done();
    openWon(() => openLast(n - 1, done), Save.d.chests.length - n);
  }
  // What's inside is settled and saved before the show starts.
  function unbox(id, again, done, gift) {
    const got = Eco.open(Save.d, id, gift);
    Save.save();
    Unbox.open(id, got, { again, done });
  }
  function cardOffer(id) {
    const price = CARD_PRICE[CARDS[id].rar];
    UI.kit.cardInfo(id, buyBtn(price, 'Buy'));
    if ($('stBuy'))
      $('stBuy').onclick = () => {
        if (!Eco.spend(Save.d, price)) return;
        Save.d.unlocked.push(id);
        Save.save();
        UI.closeModal();
        Sound.play({ epic: 'reveal4', legendary: 'reveal5' }[CARDS[id].rar] || 'reveal3', 0.7);
        UI.toast(CARDS[id].n + ' is yours!');
        build();
      };
  }

  // ---------- the daily reward and the challenges
  // The seven days of the streak. next: the day that's being collected now, or null.
  function streakHtml(next) {
    const now = next || Save.d.daily.streak,
      n = Math.min(now, STREAK.length);
    return `<div class="streak">${STREAK.map(
      (pay, i) =>
        `<div class="${i + 1 < n || (!next && i + 1 === n) ? 'done' : i + 1 === n ? 'now' : ''}"><small>${i === STREAK.length - 1 ? 'Day 7+' : 'Day ' + (i + 1)}</small>${crown()}<b>${pay}</b></div>`,
    ).join('')}</div>`;
  }
  function buildRewards(B) {
    const d = Save.d,
      due = Eco.daily(d, new Date());
    panel(
      B,
      `<div class="lbl">Daily crowns <span>${due ? 'ready' : 'streak: ' + d.daily.streak + (d.daily.streak === 1 ? ' day' : ' days')}</span></div>${streakHtml(due && due.streak)}
      ${due ? '<div class="row"><button class="btn small" id="stDaily">Collect</button></div>' : '<div class="hint" style="margin-bottom:0">Come back tomorrow for more. If you miss a day, the streak starts over.</div>'}`,
    );
    if (due) $('stDaily').onclick = collect;
    const rows = d.week.tasks
      .map(({ id, have }) => {
        const T = TASKS[id],
          full = have >= T.goal;
        return `<div class="task${full ? ' done' : ''}"><div><b>${T.d}</b><i><u style="width:${(have / T.goal) * 100}%"></u></i><small>${full ? 'Done' : have + ' of ' + T.goal}</small></div><span>+${T.pay} ${crown()}</span></div>`;
      })
      .join('');
    const all = d.week.tasks.every(x => x.have >= TASKS[x.id].goal);
    const weekly = panel(
      B,
      `<div class="lbl">Weekly challenges <span>new ones in ${until(Eco.weekLeft(new Date()))}</span></div>${rows}<div class="task all${all ? ' done' : ''}"><div class="pic"></div><div><b>Finish all three</b><small>${all ? 'Done' : 'This week’s chest: ' + CHESTS[d.week.chest].n}</small></div></div><div class="hint" style="margin-bottom:0">Any battle counts. You get the crowns as soon as one is done.</div>`,
    );
    weekly.querySelector('.pic').appendChild(Chests.picture(d.week.chest, 64));
    panel(
      B,
      `<div class="lbl">How to earn crowns</div><div class="hint" style="text-align:left;margin:0">Every battle pays: ${PAY.win} for a win, ${PAY.loss} for a loss and ${PAY.crown} for each tower you take. Hard bots, bosses and friends pay more, and short matches pay less. Every new level gives ${LEVEL_CROWNS}, and the first win on a campaign stage gives a bonus.</div>`,
    );
  }
  function collect() {
    const w = Eco.takeDaily(Save.d, new Date());
    Save.save();
    UI.closeModal();
    if (w) {
      Sound.play('coins', 0.8);
      Sound.play('reveal2', 0.5);
      UI.toast('+' + w.pay + ' crowns');
    }
    UI.refresh();
  }

  // ---------- on the title screen: news first, then the daily reward
  function greet() {
    const d = Save.d;
    if (!UI.idle()) return;
    if (d.notice) {
      const [title, text] = {
        chests: [
          'Chests are here',
          'Battles now earn crowns, and crowns buy chests with new cards in the store. Everyone starts over with this version, so your cards, levels and campaign are back at the beginning. Your name and settings are the same, and there are a few chests to start you off.',
        ],
        moved: [
          'Account moved',
          'Your account was claimed on another device, so this one starts fresh. To bring it back, get a new code on the other device and enter it here.',
        ],
        welcome: [
          'Welcome to Crownfall',
          `Here are ${d.chests.length} chests to get you started. New to the game? Pell the crow will teach you, a few minutes at a time.`,
        ],
      }[d.notice] || ['', ''];
      const first = d.notice === 'welcome';
      const box = UI.modal(
        `<h3 class="ol">${title}</h3>${first ? '<div class="gifts"></div>' : ''}<p style="line-height:1.5;font-size:15px">${text}</p><div class="row">${first ? '<button class="btn" id="ntLearn">Teach me</button>' : ''}<button class="btn small${first ? ' blue' : ''}" id="ntOk">${first ? 'Open the chests' : 'OK'}</button>${first ? '<button class="btn small ghost" id="ntLater">Later</button>' : ''}</div>`,
      );
      if (first) for (const c of d.chests) box.querySelector('.gifts').appendChild(Chests.picture(c.kind, 92));
      const next = open => () => {
        // after the news, the free chests, if there are any
        d.notice = !first && d.chests.some(c => c.from === 'start') ? 'welcome' : '';
        Save.save();
        UI.closeModal();
        if (open === 'learn') Learn.start(0);
        else if (first && open) openLast(d.chests.length, () => UI.show('title'));
        else greet();
      };
      box.querySelector('#ntOk').onclick = click(next(true));
      if (first) box.querySelector('#ntLater').onclick = click(next(false));
      if (first) box.querySelector('#ntLearn').onclick = click(next('learn'));
      return;
    }
    const due = Eco.daily(d, new Date());
    if (!due || !d.xp) return; // new players get to play a battle first
    UI.modal(
      `<div class="lbl" style="margin-bottom:4px">Daily crowns</div><h3 class="ol">${due.streak > 1 ? due.streak + ' days in a row' : 'Welcome back'}</h3>${streakHtml(due.streak)}<div class="row"><button class="btn" id="dyGo">Collect ${due.pay} ${crown()}</button></div>`,
    );
    $('dyGo').onclick = collect;
  }

  // ---------- moving an account, from Settings
  function exportDialog() {
    const d = Save.d;
    d.acct.shared = true;
    Save.save();
    Seat.start();
    const code = Account.pack(d);
    const box = UI.modal(
      `<h3 class="ol">Move to another device</h3><p class="hint">On the other device, open <b>Settings › Enter a code</b> and paste this. Keep the game open here until it says it’s done: the account then moves over and this device starts fresh.</p>
      <textarea class="acode" id="acOut" readonly>${code}</textarea>
      <div class="hint">Anyone with this code can take your account, so don’t post it.</div>
      <div class="row"><button class="btn small blue" id="acClose">Close</button><button class="btn small" id="acCopy">${window.AndroidShare ? 'Send' : 'Copy'}</button></div>`,
    );
    box.querySelector('#acClose').onclick = click(UI.closeModal);
    box.querySelector('#acOut').onclick = e => e.target.select();
    box.querySelector('#acCopy').onclick = click(async () => {
      if (window.AndroidShare) return window.AndroidShare.share(code);
      try {
        await navigator.clipboard.writeText(code);
        UI.toast('Code copied');
      } catch (e) {
        box.querySelector('#acOut').select(); // no clipboard access: at least select it
      }
    });
  }
  function importDialog() {
    const box = UI.modal(
      `<h3 class="ol">Enter a code</h3><p class="hint">Paste the account code from your other device.</p><textarea class="acode" id="acIn" placeholder="CF…" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea><div class="row"><button class="btn small blue" id="acNo">Cancel</button><button class="btn small" id="acNext">Next</button></div>`,
    );
    box.querySelector('#acNo').onclick = click(UI.closeModal);
    box.querySelector('#acNext').onclick = () => {
      const got = Account.unpack(box.querySelector('#acIn').value);
      if (!got || got.acct.id === Save.d.acct.id) {
        Sound.play('error');
        return UI.toast(got ? 'This code is from this device' : 'That isn’t a complete account code', 3000);
      }
      Sound.play('click');
      confirmImport(got);
    };
  }
  function confirmImport(got) {
    const own = { cards: Save.d.unlocked.length, crowns: Save.d.crowns };
    const line = (n, cards, crowns) => `<b>${n}</b><br>${cards} cards · ${crowns.toLocaleString()} crowns`;
    const box = UI.modal(
      `<h3 class="ol">Move this account here?</h3><p style="line-height:1.6">${line(UI.esc(got.name), Save.count(got.unlocked), got.crowns)}</p>
      <p class="hint">It replaces what’s on this device (${own.cards} cards, ${own.crowns.toLocaleString()} crowns), which can’t be undone. The old device loses the account.</p>
      <div class="row"><button class="btn small blue" id="acNo">Cancel</button><button class="btn small" id="acYes">Move it here</button></div>`,
    );
    box.querySelector('#acNo').onclick = click(UI.closeModal);
    box.querySelector('#acYes').onclick = click(() => {
      const { set, custom, netRules } = Save.d;
      // claimed now, and in any case after whoever had it before, even if the clocks disagree
      got.acct.since = Math.max(Date.now(), got.acct.since + 1);
      // the code doesn't say which lessons are done; whoever has played has no need of them, or of their crowns
      Save.use({ ...got, learn: got.xp || got.beaten ? Learn.ids() : [], set, custom, ...(netRules ? { netRules } : {}) });
      Save.save();
      const done = UI.modal(
        `<h3 class="ol">Welcome, ${UI.esc(Save.d.name)}</h3><p>Your account is on this device now.</p><div class="status" id="acSt"></div><div class="row"><button class="btn small" id="acOk">OK</button></div>`,
      );
      done.querySelector('#acOk').onclick = click(() => (Seat.listen(null), UI.closeModal(), UI.show('title')));
      Seat.listen(s => {
        const el = $('acSt');
        if (!el) return Seat.listen(null);
        el.innerHTML =
          s === 'cleared'
            ? 'The old device has been cleared.'
            : s === 'alone'
              ? 'The old device isn’t online right now. It’s cleared the next time the game is open on both.'
              : '<span class="spinner"></span>Looking for the old device…';
      });
      Seat.start();
    });
  }

  return { build, go, greet, openWon, openLast, exportDialog, importDialog };
})();
