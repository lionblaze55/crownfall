'use strict';
// Connections between two players. Whatever the route, the rest of the game gets the same Conn object:
// send(obj), setHandler(fn), onclose, close().
//   - Room codes: WebRTC data channels. PeerJS's free public server only introduces the two browsers.
//   - LAN: a TCP socket through the Android app's AndroidLan bridge (app/.../LanBridge.kt).
//   - Local: two tabs of the same browser, for testing (?local=host and ?local=join).
const Net = (() => {
  // STUN servers tell a device its public address, so two devices can usually connect directly. When their
  // networks don't allow that, the TURN servers pass the messages along instead. These are the public ones
  // that PeerJS uses by default.
  const TURN = ['eu-0.turn.peerjs.com:3478', 'us-0.turn.peerjs.com:3478'];
  const ICE = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
    { urls: TURN.flatMap(t => ['turn:' + t, 'turn:' + t + '?transport=tcp']), username: 'peerjs', credential: 'peerjsp' },
  ];
  // How long to wait for the room to answer, and then for the connection to open, in ms.
  const FIND_MS = 12000,
    CONNECT_MS = 25000;
  const PREFIX = 'crownfall-v1-';
  const LAN_PORT = 47613;
  const cfg = { host: '0.peerjs.com', port: 443, secure: true, path: '/', key: 'peerjs', ice: { iceServers: ICE } };
  const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  // With ?debug=1 in the address, ui.js sets this to show each step of connecting on screen.
  let log = () => {};

  // What the game sees of a connection. The functions below add send() and close() for each kind.
  class Conn {
    constructor(kind) {
      this.kind = kind;
      this.onmsg = null;
      this.onclose = null;
      this.open = false;
      this._closed = false;
      this._q = [];
    }
    // Passes a message on, or keeps it until there's a handler.
    _emit(m) {
      if (this.onmsg) this.onmsg(m);
      else this._q.push(m);
    }
    // Sets who gets messages, and delivers any that were waiting.
    setHandler(fn) {
      this.onmsg = fn;
      while (this._q.length) fn(this._q.shift());
    }
    // Marks the connection closed and tells the game, once.
    _closedBy(r) {
      if (this._closed) return;
      this._closed = true;
      this.open = false;
      if (this.onclose) this.onclose(r || 'closed');
    }
  }

  // Random code of n characters, without the look-alikes 0, O, 1 and I.
  function randCode(n) {
    let s = '';
    for (let i = 0; i < n; i++) s += ALPH[Math.floor(Math.random() * ALPH.length)];
    return s;
  }
  // Tidies a typed code: capitals, letters and digits only.
  function cleanCode(s) {
    return String(s || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
  }

  // ---- PeerJS server protocol (WebSocket): OPEN / OFFER / ANSWER / CANDIDATE / LEAVE / EXPIRE / ERROR / ID-TAKEN
  class Sig {
    constructor(id, h) {
      this.id = id;
      this.h = h;
      this.alive = true;
      const token = Math.random().toString(36).slice(2);
      const proto = cfg.secure ? 'wss' : 'ws';
      const url = `${proto}://${cfg.host}:${cfg.port}${cfg.path}peerjs?key=${cfg.key}&id=${encodeURIComponent(id)}&token=${token}&version=1.5.4`;
      try {
        this.ws = new WebSocket(url);
      } catch (e) {
        setTimeout(() => h.err && h.err('Could not reach the matchmaking server.'), 0);
        return;
      }
      this.ws.onmessage = ev => {
        let m;
        try {
          m = JSON.parse(ev.data);
        } catch (e) {
          return;
        }
        log('got ' + m.type + (m.payload && m.payload.msg ? ': ' + m.payload.msg : ''));
        if (m.type === 'OPEN') h.open && h.open();
        else if (m.type === 'ID-TAKEN') h.taken ? h.taken() : h.err && h.err('That room code is already in use.');
        else if (m.type === 'ERROR' || m.type === 'INVALID-KEY')
          h.err && h.err('Matchmaking error: ' + ((m.payload && m.payload.msg) || m.type));
        else h.msg && h.msg(m);
      };
      this.ws.onerror = () => {
        if (this.alive) h.err && h.err('Could not reach the matchmaking server. Check your internet connection.');
      };
      this.ws.onclose = e => {
        log('server closed ' + e.code + ' ' + e.reason);
        clearInterval(this.hb);
        if (this.alive && h.lost) h.lost();
        this.alive = false;
      };
      this.hb = setInterval(() => {
        if (this.ws.readyState === 1) this.ws.send(JSON.stringify({ type: 'HEARTBEAT' }));
      }, 5000);
    }
    // Sends a message to another peer through the server.
    send(type, dst, payload) {
      const open = this.ws && this.ws.readyState === 1;
      log((open ? 'sent ' : 'could not send ') + type);
      if (open) this.ws.send(JSON.stringify({ type, dst, payload }));
    }
    close() {
      this.alive = false;
      clearInterval(this.hb);
      try {
        this.ws.close();
      } catch (e) {}
    }
  }

  // A bare line to the server under a name of our own, for short messages without a match (see Seat in account.js).
  // h: open(), taken() (someone else has that name), msg(m), err(text), lost().
  const line = (id, h) => new Sig(PREFIX + id, h);
  const lineName = id => PREFIX + id;

  // Wraps an open WebRTC data channel as a Conn.
  function rtcConn(pc, dc, sig) {
    const c = new Conn('rtc');
    c.send = o => {
      if (dc.readyState === 'open') {
        try {
          dc.send(JSON.stringify(o));
        } catch (e) {}
      }
    };
    c.close = () => {
      try {
        dc.close();
      } catch (e) {}
      try {
        pc.close();
      } catch (e) {}
      if (sig) sig.close();
      c._closedBy('closed');
    };
    dc.onmessage = e => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch (er) {
        return;
      }
      c._emit(m);
    };
    dc.onclose = () => c._closedBy('Opponent disconnected');
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') c._closedBy('Connection lost');
    };
    return c;
  }
  // New peer connection. Network candidates that arrive before the other side's description wait in a queue.
  // connectionId names the attempt; the server's own client puts it on every message, so we do too.
  function makePc(sig, peerId, connectionId) {
    const pc = new RTCPeerConnection(cfg.ice);
    const pend = [];
    pc._relay = false; // has a TURN server answered?
    pc.onicecandidate = e => {
      if (e.candidate && / typ relay /.test(e.candidate.candidate)) pc._relay = true;
      if (e.candidate)
        sig.send('CANDIDATE', peerId(), {
          candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate,
          type: 'data',
          connectionId,
        });
    };
    pc.addEventListener('iceconnectionstatechange', () => log('link ' + pc.iceConnectionState));
    pc.addEventListener('icecandidateerror', e => log('no answer from ' + e.url + ' ' + e.errorCode));
    pc._addCand = async cand => {
      if (pc.remoteDescription) {
        try {
          await pc.addIceCandidate(cand);
        } catch (e) {}
      } else pend.push(cand);
    };
    pc._flush = async () => {
      while (pend.length) {
        try {
          await pc.addIceCandidate(pend.shift());
        } catch (e) {}
      }
    };
    return pc;
  }

  // Calls fn once if the connection fails or takes too long. Returns a function that stops watching.
  function watchPc(pc, fn) {
    const stop = () => {
      clearTimeout(timer);
      pc.onconnectionstatechange = null;
    };
    const fail = () => {
      stop();
      fn();
    };
    const timer = setTimeout(fail, CONNECT_MS);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') fail();
    };
    return stop;
  }
  function closePc(pc) {
    try {
      if (pc) pc.close();
    } catch (e) {}
  }

  // Host an online room. Returns {code, promise, cancel}.
  // The room stays open until someone is really connected: if an attempt fails, or the other player tries
  // again, it starts over with the newest attempt.
  function hostOnline(status) {
    const code = randCode(5);
    let sig,
      pc = null,
      peer = null,
      stopWatch = null,
      done = false;
    // Gives up on the current attempt and waits for the next one.
    const drop = text => {
      if (stopWatch) stopWatch();
      closePc(pc);
      pc = peer = stopWatch = null;
      if (text && status) status(text);
    };
    const p = new Promise((res, rej) => {
      const answer = async (src, { sdp, connectionId }) => {
        drop();
        peer = src;
        const mine = (pc = makePc(sig, () => src, connectionId));
        const retry = () =>
          pc === mine && !done && drop("Couldn't connect. The room is still open, so your friend can try again.");
        stopWatch = watchPc(mine, retry);
        mine.ondatachannel = e => {
          const dc = e.channel;
          const fin = () => {
            if (done || pc !== mine) return;
            done = true;
            stopWatch();
            const c = rtcConn(mine, dc, null);
            c.open = true;
            setTimeout(() => sig.close(), 1500);
            res(c);
          };
          if (dc.readyState === 'open') fin();
          else dc.onopen = fin;
        };
        try {
          await mine.setRemoteDescription(sdp);
          await mine._flush();
          const ans = await mine.createAnswer();
          await mine.setLocalDescription(ans);
          if (pc !== mine) return;
          sig.send('ANSWER', src, { sdp: { type: ans.type, sdp: ans.sdp }, type: 'data', connectionId });
          if (status) status('Opponent found! Connecting…');
        } catch (e) {
          retry();
        }
      };
      sig = new Sig(PREFIX + code, {
        open: () => status && status('Room open. Share the code with your friend!'),
        err: m => {
          if (!done) {
            done = true;
            drop();
            rej(new Error(m));
          }
        },
        // Without the server nobody can find the room any more, unless someone is already connecting.
        lost: () => {
          if (done || pc) return;
          done = true;
          rej(new Error('The room closed because the matchmaking server went away. Create a new one.'));
        },
        msg: m => {
          if (done) return;
          if (m.type === 'OFFER') answer(m.src, m.payload);
          else if (m.type === 'CANDIDATE' && pc && m.src === peer) pc._addCand(m.payload.candidate);
        },
      });
    });
    return {
      code,
      promise: p,
      cancel: () => {
        done = true;
        drop();
        if (sig) sig.close();
      },
    };
  }
  // Joins a room by code. Returns {code, promise, cancel}.
  function joinOnline(codeIn, status) {
    const code = cleanCode(codeIn);
    const hostId = PREFIX + code;
    let sig,
      pc,
      done = false,
      timer,
      stopWatch = () => {};
    const p = new Promise((res, rej) => {
      if (code.length < 4) {
        rej(new Error('Enter the room code from your friend.'));
        return;
      }
      const fail = m => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        stopWatch();
        if (sig) sig.close();
        closePc(pc);
        rej(new Error(m));
      };
      sig = new Sig(PREFIX + code + '-' + randCode(6).toLowerCase(), {
        err: fail,
        open: async () => {
          status && status('Looking for room ' + code + '…');
          const connectionId = 'dc_' + randCode(8).toLowerCase();
          pc = makePc(sig, () => hostId, connectionId);
          const dc = pc.createDataChannel('game', { ordered: true });
          dc.onopen = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            stopWatch();
            const c = rtcConn(pc, dc, null);
            c.open = true;
            setTimeout(() => sig.close(), 1500);
            res(c);
          };
          try {
            const off = await pc.createOffer();
            await pc.setLocalDescription(off);
            sig.send('OFFER', hostId, {
              sdp: { type: off.type, sdp: off.sdp },
              type: 'data',
              connectionId,
              label: 'game',
              serialization: 'json',
              reliable: true,
            });
          } catch (e) {
            fail('Connection setup failed.');
          }
          timer = setTimeout(() => fail('Room ' + code + " didn't answer. Check the code with your friend."), FIND_MS);
        },
        msg: async m => {
          if (m.type === 'ANSWER') {
            clearTimeout(timer);
            stopWatch();
            stopWatch = watchPc(pc, () =>
              fail(
                "Found the room, but your networks won't connect to each other. Try another network, or Local Wi-Fi if you're together." +
                  (pc._relay ? '' : ' (No relay server answered.)'),
              ),
            );
            try {
              await pc.setRemoteDescription(m.payload.sdp);
              await pc._flush();
              status && status('Room found! Connecting…');
            } catch (e) {
              fail('Connection setup failed.');
            }
          } else if (m.type === 'CANDIDATE') pc._addCand(m.payload.candidate);
          else if (m.type === 'EXPIRE' || m.type === 'LEAVE')
            fail('Room ' + code + ' not found. Check the code with your friend.');
        },
      });
    });
    return {
      code,
      promise: p,
      cancel: () => {
        done = true;
        clearTimeout(timer);
        stopWatch();
        if (sig) sig.close();
        closePc(pc);
      },
    };
  }

  // ---- Android LAN bridge (TCP, newline-delimited JSON)
  const lanAvailable = () => typeof window !== 'undefined' && !!window.AndroidLan;
  // An IP address as a short code that's easier to read out than four numbers.
  function ipToCode(ip) {
    const p = ip.split('.').map(Number);
    if (p.length !== 4 || p.some(v => !(v >= 0 && v <= 255))) return '';
    return (((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0).toString(36).toUpperCase();
  }
  // The IP address from a LAN code. A typed IP address works too.
  function codeToIp(code) {
    const s = String(code || '').trim();
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s;
    const n = parseInt(cleanCode(s), 36);
    if (!(n >= 0) || n > 4294967295) return '';
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  }
  // This phone's addresses, home networks first.
  function localIps() {
    if (!lanAvailable()) return [];
    let s = '';
    try {
      s = window.AndroidLan.ips() || '';
    } catch (e) {}
    const all = s.split(',').filter(Boolean);
    const site = all.filter(ip => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip));
    return site.concat(all.filter(ip => site.indexOf(ip) < 0));
  }
  // Conn over the Android socket. The bridge can't call into the page, so this polls it every 12 ms. '\\u0001' from the
  // bridge means a player joined, '\\u0002' that the connection is gone.
  function lanConn() {
    const c = new Conn('lan');
    const B = window.AndroidLan;
    let buf = '',
      timer = null;
    c.send = o => {
      try {
        B.send(JSON.stringify(o).replace(/[\u007f-￿]/g, ch => '\\u' + ('000' + ch.charCodeAt(0).toString(16)).slice(-4)) + '\n');
      } catch (e) {}
    };
    c.close = () => {
      clearInterval(timer);
      try {
        B.close();
      } catch (e) {}
      c._closedBy('closed');
    };
    c._start = onOpen => {
      timer = setInterval(() => {
        for (let k = 0; k < 64; k++) {
          let s = '';
          try {
            s = B.poll();
          } catch (e) {
            s = '\u0002';
          }
          if (!s) break;
          if (s === '\u0001') {
            c.open = true;
            onOpen && onOpen();
            continue;
          }
          if (s === '\u0002') {
            clearInterval(timer);
            c._closedBy('Opponent disconnected');
            return;
          }
          buf += s;
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i);
            buf = buf.slice(i + 1);
            if (line) {
              try {
                c._emit(JSON.parse(line));
              } catch (e) {}
            }
          }
        }
      }, 12);
    };
    return c;
  }
  // Waits for a player on the same Wi-Fi. Returns {ips, code, promise, cancel}.
  function hostLan(status) {
    let c = null,
      cancelled = false;
    const p = new Promise((res, rej) => {
      if (!lanAvailable()) {
        rej(new Error('LAN play needs the Android app.'));
        return;
      }
      let r = '';
      try {
        r = window.AndroidLan.host(LAN_PORT);
      } catch (e) {}
      if (r !== 'ok') {
        rej(new Error('Could not open a LAN game on this device (port ' + LAN_PORT + ').'));
        return;
      }
      status && status('Waiting for a player on your Wi-Fi…');
      c = lanConn();
      c._start(() => {
        if (!cancelled) res(c);
      });
    });
    const ips = localIps();
    return {
      ips,
      code: ips.length ? ipToCode(ips[0]) : '',
      promise: p,
      cancel: () => {
        cancelled = true;
        if (c) c.close();
        else
          try {
            window.AndroidLan.close();
          } catch (e) {}
      },
    };
  }
  // Connects to a host by LAN code or IP address.
  function joinLan(codeOrIp, status) {
    let c = null;
    const p = new Promise((res, rej) => {
      if (!lanAvailable()) {
        rej(new Error('LAN play needs the Android app.'));
        return;
      }
      const ip = codeToIp(codeOrIp);
      if (!ip) {
        rej(new Error('Enter the LAN code (or IP address) shown on the host phone.'));
        return;
      }
      status && status('Connecting to ' + ip + '…');
      setTimeout(() => {
        let r = '';
        try {
          r = window.AndroidLan.join(ip, LAN_PORT);
        } catch (e) {}
        if (r !== 'ok') {
          rej(new Error('Could not reach ' + ip + '. Are both phones on the same Wi-Fi?'));
          return;
        }
        c = lanConn();
        c.open = true;
        c._start(null);
        res(c);
      }, 60);
    });
    return {
      promise: p,
      cancel: () => {
        if (c) c.close();
      },
    };
  }

  // ---- same-device test link (two browser tabs)
  function local(room, isHost) {
    const ch = new BroadcastChannel('crownfall-' + room);
    const me = isHost ? 'h' : 'g',
      other = isHost ? 'g' : 'h';
    const c = new Conn('local');
    c.send = o => ch.postMessage({ from: me, o });
    c.close = () => {
      try {
        ch.postMessage({ from: me, bye: 1 });
        ch.close();
      } catch (e) {}
      c._closedBy('closed');
    };
    const p = new Promise(res => {
      ch.onmessage = e => {
        const d = e.data;
        if (!d || d.from !== other) return;
        if (d.hello) {
          if (!c.open) {
            c.open = true;
            ch.postMessage({ from: me, hello: 1 });
            res(c);
          }
          return;
        }
        if (d.bye) {
          c._closedBy('Opponent disconnected');
          return;
        }
        c._emit(d.o);
      };
      ch.postMessage({ from: me, hello: 1 });
    });
    return { promise: p, cancel: () => c.close() };
  }

  return {
    setLog: fn => (log = fn),
    hostOnline,
    joinOnline,
    line,
    lineName,
    randCode,
    hostLan,
    joinLan,
    local,
    lanAvailable,
    ipToCode,
    codeToIp,
    localIps,
    cfg,
    cleanCode,
    LAN_PORT,
  };
})();
