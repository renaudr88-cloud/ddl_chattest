// All chat data lives in Firebase (Firestore). This file keeps one shared state for the whole app and offers the
// same actions the screens already use: chat.request('send', {...}), chat.requestHere('friendly.post', {...}), ...
// Who may do what is decided by firebase/firestore.rules; the checks here only give quick, friendly feedback.
import { useEffect, useState } from 'react';
import { AppState, Platform, Image } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  signInAnonymously, signInWithCustomToken, signOut, onAuthStateChanged,
} from 'firebase/auth';
import {
  collection, doc, query, where, orderBy, limit, startAfter, onSnapshot, getDoc, getDocs, setDoc, addDoc, updateDoc,
  deleteDoc, writeBatch, serverTimestamp, Timestamp, arrayUnion, getCountFromServer, FieldPath, deleteField, documentId,
} from 'firebase/firestore';
import { auth, db, FIREBASE_READY } from './firebase';
import { TEST_MODE, LOGIN_URL, UPLOAD_URL } from './config';
import { PLATFORMS } from './platforms';
import { hasBad, isQuestion } from './filter';
import { toast } from './components';
import { ping, visible } from './sound';
import { isInstalled, deviceKind } from './install';

const TOKEN_KEY = 'ddl-chat-token';       // DDL token for picture uploads (live mode)
const READ_KEY = 'ddl-chat-read';
const PLATFORM_KEY = 'ddl-chat-platform';
const SEEN_MATCHES_KEY = 'ddl-chat-seen-matches';
const PAGE = 40;                          // messages loaded per room (keeps Firestore reads low)
const MIN = 60_000;
const FRIENDLY_MINUTES = 15;              // friendlies disappear after this
const P_KEYS = PLATFORMS.map(p => p.key);
export const REACTIONS = ['👍', '🎯', '🔥', '😂', '👏', '💯'];   // keep in line with firebase/firestore.rules
export const RAFFLE_PLATFORM = 'dartsmind';             // raffles only exist on Dartsmind
const RAFFLE_ROOM = 'raffle:' + RAFFLE_PLATFORM;
export const PREMIER_ROOM = 'premier:dartsmind';          // Premier League chat: staff put players in it

const initial = {
  status: 'idle',          // idle | connecting | online | offline
  me: null,                // {id,name,role,avatar,sanction}
  online: 0,
  rooms: {},               // room -> messages[] (oldest first)
  more: {},                // room -> bool (older messages available)
  platform: PLATFORMS[0].key,
  dms: [],                 // [{room, platform, other, lastAt}]
  read: {},                // room -> time (ms) of the last message seen
  friendlies: {}, swap: {}, help: {}, // per platform: { dartsmind: [...], scolia: [...] }
  members: [], log: [],
  notices: [], noticesUnread: 0,   // the website's notifications (ddl-online.com, php/chat-notifications.php)
  raffle: { status: null, requests: [] },
  premier: { member: false, members: [] },  // Premier League chat: am I in it; staff: everyone in it // my raffle access (null|pending|approved|declined|removed); staff: all requests
  blocked: null,           // {reason:'banned'|'kicked', until}
  hiddenDms: {},           // private chats I deleted: room -> time (ms); they come back when a newer message arrives
  pins: {},                // room -> pinned message {text, name, messageId, ts} (staff pin one per channel)
  closed: {},              // room -> {name, ts} when staff closed that group chat (only staff can still write)
  hidden: {},              // room -> true when staff hid that fixed chat (tournament, premier, raffle): only staff see it
  blockedUsers: [],        // players I blocked: [{id, name}] (blocks/{me}); their messages are hidden for me
  reports: [],             // staff: open reports from players (reports/*)
  myMatches: [],           // my open matches on ddl-online.com: "Your match: vs ..." (php/chat-matches.php)
  seenMatches: {},         // match id -> true: matches I have seen in the Tournament chat (red dot until then)
  checkinDue: [],          // [{id, name}] my tournaments with check-in open where I have not checked in yet (php/chat-matches.php)
  channels: [],            // chat rooms staff made: [{id, name, desc, emoji, platform, access, members: [{id, name, s}], my}]
  myddl: null,             // My DDL tab: {tournaments: {mine, open}, leagues, avg, at} (php/chat-myddl.php)
  career: null,            // Career tab: {tester: false, canStart} or the whole Career hub (php/chat-career.php)
  tour: null,              // Career Tour (php/chat-career-tour.php): tournament, Order of Merit, bank, trophies, Hall of Fame, bots, players
};

// Players I blocked: their messages, private chats, friendlies and listings are hidden for me.
export const blockedSet = st => new Set((st.blockedUsers || []).map(u => u.id));
// Private chats to show: not with players I blocked, not the ones I deleted (unless a newer message came in).
export const visibleDms = st => {
  const hide = blockedSet(st), gone = st.hiddenDms || {};
  return st.dms.filter(d => !hide.has(d.other.id) && !(gone[d.room] && d.lastAt <= gone[d.room]));
};
export const REPORT_REASONS = ['Spam', 'Insults or abuse', 'Cheating', 'Inappropriate picture', 'Other'];

class Fail extends Error { constructor(code, message) { super(message); this.code = code; } }
const fail = (code, message) => { throw new Fail(code, message); };
const ms = t => (t && t.toMillis ? t.toMillis() : typeof t === 'number' ? t : Date.now());
const ts0 = Timestamp.fromMillis(0);
const sortedPair = (a, b) => [String(a), String(b)].sort();
const dmRoom = (p, a, b) => `dm:${p}:` + sortedPair(a, b).join(':');
const roomPlatform = room => room.split(':')[1];
const userOf = d => ({ id: d.uid, name: d.name || 'Unknown', role: d.role || 'player', avatar: d.avatar || null });
function friendly(e) {
  const c = e?.code || '';
  if (c === 'permission-denied') return new Fail(c, 'Not allowed. (Staff: are the newest Firebase rules published?)');
  if (c === 'unavailable') return new Fail(c, 'No connection. Check your internet and try again.');
  return e instanceof Fail ? e : new Fail(c || 'error', e?.message || 'Something went wrong. Try again.');
}
function sanctionFrom(d) {
  const now = Date.now(), mu = ms(d?.mutedUntil || 0), ku = ms(d?.kickedUntil || 0);
  return { muted_until: mu > now ? mu : 0, kicked_until: ku > now ? ku : 0, banned: !!d?.banned };
}

class ChatClient {
  state = initial;
  listeners = new Set();
  subs = new Map();          // name -> unsubscribe
  roomOf = new Map();        // message id -> room
  older = {};                // room -> older messages loaded with loadOlder()
  cursor = {};               // room -> oldest document snapshot (for loadOlder)
  live = {};                 // room -> live window
  posts = [];                // recent post times (spam brake)
  activeRoom = null;

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  // The state changes at once; the screens are told once per frame, not after every single update.
  // (At start-up many listeners answer within milliseconds: that was dozens of re-draws on a phone.)
  set(patch) {
    this.state = { ...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch) };
    if (this.flushing) return;
    this.flushing = true;
    const go = () => { this.flushing = false; this.listeners.forEach(f => f(this.state)); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go); else setTimeout(go, 16);
  }

  /* ---------- login ---------- */
  async restore() {
    try {
      const [r, p] = await Promise.all([AsyncStorage.getItem(READ_KEY), AsyncStorage.getItem(PLATFORM_KEY)]);
      if (r) this.set({ read: JSON.parse(r) });
      if (P_KEYS.includes(p)) this.set({ platform: p });
      const sm = await AsyncStorage.getItem(SEEN_MATCHES_KEY);
      if (sm) this.set({ seenMatches: JSON.parse(sm) });
    } catch {}
    if (!FIREBASE_READY) return false;
    // Firebase remembers who was logged in.
    const user = await new Promise(res => { const off = onAuthStateChanged(auth, u => { off(); res(u); }); });
    if (!user) return false;
    // After the switch to DDL accounts, old test logins (anonymous) must log in again with their DDL account.
    if (!TEST_MODE && user.isAnonymous) { await signOut(auth).catch(() => {}); return false; }
    // Live: fresh tokens from the website, so the chat name (Dartsmind name), staff role and photo are up to date
    // without logging in again. No connection to the website? Then we go on with what Firebase remembers.
    if (!TEST_MODE) {
      const fresh = await this.refreshLogin().catch(() => null);
      if (fresh) {
        try { await this.start(fresh.user.name, true); } catch { this.set({ status: 'offline' }); }
        return true;
      }
    }
    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      if (!snap.exists()) { await signOut(auth); return false; }
      await this.start(snap.data().name, true);
      return true;
    } catch { this.set({ status: 'offline' }); return true; }
  }
  async refreshLogin() {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return null;
    const res = await fetch(LOGIN_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ refresh: true }) });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.firebaseToken || !data?.user?.name) return null;
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    await signInWithCustomToken(auth, data.firebaseToken);
    return data;
  }

  async login(name, password) {
    if (!FIREBASE_READY) throw new Error('Firebase is not set up yet: fill in app/src/firebaseConfig.js.');
    name = String(name || '').trim();
    if (TEST_MODE) {
      // Test version: pick a name. Staff type the staff code (Firestore: config/staff) as password.
      if (!name || name.length > 30) throw new Error('Pick a name (max 30 characters).');
      if (hasBad(name)) throw new Error('Pick another name.');
      try { await signInAnonymously(auth); }
      catch (e) { throw new Error(e?.code === 'auth/operation-not-allowed' ? 'Turn on "Anonymous" sign-in in Firebase (Authentication > Sign-in method).' : 'Could not log in. Check your internet.'); }
      let staff = null;
      if (password) {
        const ref = doc(db, 'staff', auth.currentUser.uid);
        try { staff = (await getDoc(ref)).exists(); } catch {}
        if (!staff) { try { await setDoc(ref, { code: String(password) }); staff = true; } catch { staff = false; } }
      }
      await this.start(name);
      if (staff === true) toast('Staff code accepted. You are logged in as DDL staff.');
      if (staff === false) toast('Staff code not accepted: you are logged in as a player. Check config/staff in Firebase.', true);
      return;
    }
    // Live: log in with the ddl-online.com account (php/chat-login.php gives a Firebase token).
    let res, data;
    try {
      res = await fetch(LOGIN_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: name, password }) });
      data = await res.json();
    } catch { throw new Error('No connection to DDL. Check your internet and try again.'); }
    if (!res.ok) throw new Error(data?.error || 'Login failed.');
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    await signInWithCustomToken(auth, data.firebaseToken);
    await this.start(data.user.name);
  }

  async logout() {
    this.stopAll();
    try { await signOut(auth); } catch {}
    await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
    this.older = {}; this.cursor = {}; this.live = {}; this.msgCache = {}; this.noticesAt = 0; this.players = null; this.dmsSeen = null; this.noticeTop = undefined; this.premierWas = undefined;
    this.set({ ...initial, status: 'idle', platform: this.state.platform, read: this.state.read });
  }

  /* ---------- start: profile + live data ---------- */
  async start(name, known = false) {
    this.set({ status: 'connecting' });
    this.name = name;
    this.uid = auth.currentUser.uid;
    if (!this.appSub) this.appSub = AppState.addEventListener('change', s => { if (s === 'active' && this.uid && this.state.status !== 'idle') this.heartbeat(); });
    try {
      const [claims, staffDoc] = await Promise.all([
        auth.currentUser.getIdTokenResult().then(r => r.claims),
        getDoc(doc(db, 'staff', this.uid)).then(s => s.exists()).catch(() => false),
      ]);
      this.ddlAdmin = claims.ddlRole === 'admin';   // admin on ddl-online.com: can also make chat staff
      this.role = this.ddlAdmin || staffDoc ? 'admin' : 'player';
      this.avatar = claims.ddlPhoto || null;   // profile photo from the DDL website (DDL login only)
      // A returning player already has a profile: update it in the background instead of waiting for it.
      if (known) this.saveProfile().catch(() => {}); else await this.saveProfile();
      this.set({ me: { id: this.uid, name: this.name, role: this.role, ddlAdmin: this.ddlAdmin, avatar: this.avatar, sanction: sanctionFrom(null) } });
      this.connect();
    } catch (e) {
      this.set({ status: 'offline' });
      throw friendly(e);
    }
  }
  saveProfile() {
    // device / installed / push: only for the staff usage numbers (Moderation → Stats).
    return setDoc(doc(db, 'users', this.uid), {
      name: this.name, nameLower: this.name.toLowerCase(), role: this.role, avatar: this.avatar || null, lastSeen: serverTimestamp(),
      device: deviceKind(), installed: !!isInstalled(), push: !!this.pushOn,
    });
  }
  heartbeat() {
    this.saveProfile().catch(() => {});
    if (Date.now() - (this.noticesAt || 0) > 4 * MIN) this.loadNotices();
    const since = Timestamp.fromMillis(Date.now() - 5 * MIN);
    getCountFromServer(query(collection(db, 'users'), where('lastSeen', '>', since)))
      .then(c => this.set({ online: c.data().count })).catch(() => {});
  }

  /* ---------- the DDL website (php/chat-*.php next to chat-login.php) ---------- */
  async site(file, { method = 'GET', body } = {}) {
    if (TEST_MODE) fail('test_mode', 'Only with a DDL account.');
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) fail('login', 'Log out and log in again to use this.');
    let res, data;
    try {
      res = await fetch(LOGIN_URL.replace('chat-login.php', file), {
        method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      data = await res.json();
    } catch { fail('offline', 'No connection to the DDL website. Try again.'); }
    if (res.status === 401) fail('login', 'Log out and log in again to use this.');
    if (!res.ok) fail('site', data?.error || 'Something went wrong. Try again.');
    return data;
  }
  // Like site(), with a file upload (multipart form): used for the average screenshot.
  async siteForm(file, form) {
    if (TEST_MODE) fail('test_mode', 'Only with a DDL account.');
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) fail('login', 'Log out and log in again to use this.');
    let res, data;
    try {
      res = await fetch(LOGIN_URL.replace('chat-login.php', file), { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form });
      data = await res.json();
    } catch { fail('offline', 'No connection to the DDL website. Try again.'); }
    if (res.status === 401) fail('login', 'Log out and log in again to use this.');
    if (!res.ok) fail('site', data?.error || data?.message || 'Something went wrong. Try again.');
    return data;
  }
  async loadNotices() {
    if (TEST_MODE) return;
    this.noticesAt = Date.now();
    try {
      const r = await this.site('chat-notifications.php');
      const newest = r.list?.[0]?.id || 0;
      if (this.noticeTop !== undefined && newest > this.noticeTop && r.unread) ping();   // a new notification from the website
      this.noticeTop = newest;
      this.set({ notices: r.list || [], noticesUnread: r.unread || 0 });
    } catch {}
  }
  // A player from the website, also when they never opened the chat: name, photo and Dartsmind name.
  async player(id) {
    this.players ||= new Map();
    if (!this.players.has(id)) this.players.set(id, this.site('chat-player.php?id=' + encodeURIComponent(String(id).replace(/^ddl-/, ''))).then(r => r.user)
      .catch(e => { this.players.delete(id); throw e; }));
    return this.players.get(id);
  }

  // (Re)start all live listeners. Called after login and by "Try again".
  connect() {
    if (!this.uid) { this.restore().then(ok => { if (!ok) this.set({ status: 'idle' }); }); return; }
    this.stopAll();
    this.set({ status: 'connecting', blocked: null });
    const onErr = e => { if (e?.code !== 'permission-denied') this.set({ status: 'offline' }); };

    // My own sanction: mute notice, or kicked / banned screen.
    this.sub('sanction', onSnapshot(doc(db, 'sanctions', this.uid), s => {
      const sanction = sanctionFrom(s.data());
      this.set(st => ({ me: st.me && { ...st.me, sanction } }));
      if (sanction.banned || sanction.kicked_until) {
        this.stopAll(['sanction']);
        this.set({ blocked: { reason: sanction.banned ? 'banned' : 'kicked', until: sanction.kicked_until } });
      } else if (this.state.blocked) this.connect();
    }, onErr));

    // Only the chats of the platform I am looking at start now; the other platform's chats start when I switch.
    // (Every room is 40 messages: starting all of them at once made opening the app slow.)
    this.watchPlatformRooms(this.state.platform, () => this.set({ status: 'online' }));
    for (const p of P_KEYS) {
      this.sub('friendlies:' + p, onSnapshot(query(collection(db, 'platforms', p, 'friendlies'), orderBy('ts', 'desc'), limit(60)), s => {
        const now = Date.now();
        const all = s.docs.map(d => this.outFriendly(d, p)).filter(f => f.status === 'open' || f.status === 'matched');
        // Tidy up: my own cards that are past their 15 minutes are deleted for real.
        for (const f of all) if (f.user.id === this.uid && f.expiresAt <= now && !this.cleaned?.has(f.id)) {
          (this.cleaned ||= new Set()).add(f.id);
          deleteDoc(doc(db, 'platforms', p, 'friendlies', f.id)).catch(() => {});
        }
        this.set(st => ({ friendlies: { ...st.friendlies, [p]: all.filter(f => f.expiresAt > now) } }));
      }, onErr));
      this.watchHelp(p, onErr);
    }

    // Made chat staff (or no longer) by a DDL admin: switch right away, without logging in again.
    if (!this.ddlAdmin) this.sub('staffMe', onSnapshot(doc(db, 'staff', this.uid), s => {
      const role = s.exists() ? 'admin' : 'player';
      if (role === this.role) return;
      this.role = role;
      this.set(st => ({ me: st.me && { ...st.me, role } }));
      toast(role === 'admin' ? 'You are now DDL chat staff.' : 'You are no longer chat staff.');
      this.saveProfile().catch(() => {});
      this.connect();
    }, () => {}));

    // Players I blocked (only I can read or change this list).
    this.sub('blocksMine', onSnapshot(doc(db, 'blocks', this.uid), s => {
      const users = s.exists() ? s.data().users || {} : {};
      this.set({ blockedUsers: Object.entries(users).map(([id, name]) => ({ id, name: String(name || 'Player') })) });
    }, () => {}));
    // Private chats I deleted (only I can read or change this).
    this.sub('prefsMine', onSnapshot(doc(db, 'prefs', this.uid), s => {
      this.set({ hiddenDms: (s.exists() && s.data().hiddenDms) || {} });
    }, () => getDoc(doc(db, 'prefs', this.uid)).then(s => s.exists() && this.set({ hiddenDms: s.data().hiddenDms || {} })).catch(() => {})));
    // Staff: open reports from players.
    if (this.role === 'admin') {
      this.sub('reports', onSnapshot(query(collection(db, 'reports'), where('status', '==', 'open'), limit(50)), s => {
        const reports = s.docs.map(d => { const x = d.data({ serverTimestamps: 'estimate' }); return { id: d.id, ...x, ts: ms(x.ts) }; })
          .sort((a, b) => b.ts - a.ts);
        this.set({ reports });
      }, onErr));
    }

    // The Premier League and Raffles chats are no longer in the app (staff use chat rooms for them):
    // their access lists and messages are not followed any more, which also saves database reads.

    // Fixed chats staff hid (hidden/{room}): a handful of small documents.
    this.sub('hidden', onSnapshot(query(collection(db, 'hidden'), limit(20)), s => {
      this.set({ hidden: Object.fromEntries(s.docs.map(d => [d.id, true])) });
    }, () => {}));

    // Chat rooms staff made (open, on request, or invite only). I follow the ones I am a member of.
    this.sub('channels', onSnapshot(query(collection(db, 'channels'), limit(60)), s => {
      const channels = s.docs.map(d => this.outChannel(d)).sort((a, b) => a.name.localeCompare(b.name));
      const before = Object.fromEntries((this.state.channels || []).map(c => [c.id, c.my]));
      if (this.channelsLoaded) for (const c of channels) {
        if (c.my === 'invited' && before[c.id] !== 'invited') toast(`You are invited to the chat room ${c.name}. 💬`);
        if (c.my === 'member' && before[c.id] === 'pending') toast(`You are in: ${c.name}. 💬`);
      }
      this.channelsLoaded = true;
      this.set({ channels });
      this.followChannels(channels);
    }, onErr));

    this.sub('dms', onSnapshot(query(collection(db, 'dms'), where('members', 'array-contains', this.uid)), s => {
      const dms = s.docs.map(d => {
        const x = d.data(), otherId = x.members.find(m => m !== this.uid) || this.uid;
        return { room: d.id, platform: x.platform, other: { id: otherId, ...(x.users?.[otherId] || { name: 'Player', role: 'player' }) }, lastAt: ms(x.lastAt), lastBy: x.lastBy };
      }).sort((a, b) => b.lastAt - a.lastAt);
      // Ping for a new private message, unless that chat is open in front of me.
      if (this.dmsSeen) for (const d of dms) {
        if (d.lastBy !== this.uid && d.lastAt > (this.dmsSeen[d.room] || 0) && !(d.room === this.activeRoom && visible())
          && !blockedSet(this.state).has(d.other.id)) { ping(); break; }
      }
      this.dmsSeen = Object.fromEntries(dms.map(d => [d.room, d.lastAt]));
      this.set({ dms });
    }, onErr));

    this.heartbeat();
    clearInterval(this.beat);
    this.beat = setInterval(() => this.heartbeat(), 2 * MIN);
    // My matches (brackets on ddl-online.com): checked now and every 3 minutes. Asking also lets the website
    // send "Your match is ready" notifications (php/chat-match-alerts.php).
    clearInterval(this.matchTimer);
    this.pollMatches();
    this.loadCareer();
    this.matchTimer = setInterval(() => this.pollMatches(), 3 * MIN);
    // Don't spin forever: if nothing arrives within 10 s, show the "Can't reach the chat" screen.
    clearTimeout(this.connectTimer);
    this.connectTimer = setTimeout(() => { if (this.state.status === 'connecting') this.set({ status: 'offline' }); }, 10000);
  }
  // General + Tournament chat of one platform.
  watchPlatformRooms(p, onFirst) {
    this.watchRoom('general:' + p, onFirst);
    this.watchRoom('tournament:' + p);
  }
  // Rooms staff made: I follow the ones I am a member of, on the platform I am looking at (max 15).
  followChannels(channels = this.state.channels || []) {
    let n = 0;
    for (const c of channels) {
      const room = 'ch:' + c.id;
      const here = c.platform === 'all' || c.platform === this.state.platform;
      if (c.my === 'member' && here && n < 15) { n++; this.watchRoom(room); }
      else if (c.my !== 'member' && this.subs.has('room:' + room) && this.role !== 'admin') {
        this.subs.get('room:' + room)(); this.subs.delete('room:' + room);
        this.set(st => { const rooms = { ...st.rooms }; delete rooms[room]; return { rooms }; });
      }
    }
  }
  sub(name, off) { this.subs.get(name)?.(); this.subs.set(name, off); }
  stopAll(keep = []) {
    for (const [k, off] of this.subs) if (!keep.includes(k)) { off(); this.subs.delete(k); }
    if (!keep.length) { clearInterval(this.beat); clearInterval(this.matchTimer); clearTimeout(this.connectTimer); }
  }

  // Career Mode (beta): is this player a tester? Then the Career tab shows (with its badge for new messages and offers).
  loadCareer() {
    if (TEST_MODE || !this.uid?.startsWith('ddl-')) return;
    this.actions['career.get'].call(this).catch(() => {});
  }
  pollMatches() {
    if (TEST_MODE || !this.uid?.startsWith('ddl-')) return;
    this.site('chat-matches.php').then(r => this.set({ myMatches: r.list || [], checkinDue: r.checkin || [] })).catch(() => {});
  }
  // Seen in the Tournament chat: no more red dot for these matches.
  seeMatches(ids) {
    const seen = { ...this.state.seenMatches };
    let changed = false;
    for (const id of ids) if (!seen[id]) { seen[id] = true; changed = true; }
    if (!changed) return;
    const keep = Object.fromEntries(Object.keys(seen).slice(-200).map(k => [k, true]));
    this.set({ seenMatches: keep });
    AsyncStorage.setItem(SEEN_MATCHES_KEY, JSON.stringify(keep)).catch(() => {});
  }

  watchHelp(p, onErr) {
    const col = collection(db, 'platforms', p, 'help');
    const parts = {};
    const update = () => {
      const seen = new Map();
      for (const list of Object.values(parts)) for (const h of list) seen.set(h.id, h);
      const list = [...seen.values()].filter(h => h.status !== 'deleted').sort((a, b) => b.ts - a.ts);
      this.set(st => ({ help: { ...st.help, [p]: list } }));
    };
    const watch = (key, q) => this.sub(`help:${p}:${key}`, onSnapshot(q, s => { parts[key] = s.docs.map(d => this.outHelp(d, p)); update(); }, onErr));
    // Staff see every question; players their own plus the solved ones (that is what the rules allow).
    if (this.role === 'admin') watch('all', query(col, orderBy('ts', 'desc'), limit(100)));
    else { watch('mine', query(col, where('uid', '==', this.uid), limit(50))); watch('solved', query(col, where('status', '==', 'solved'), limit(50))); }
  }

  // Dartswap listings (with up to 3 pictures each) only load when someone opens Dartswap, for that platform.
  watchSwap(p) {
    if (!this.uid || this.subs.has('swap:' + p)) return;
    this.sub('swap:' + p, onSnapshot(query(collection(db, 'platforms', p, 'swap'), orderBy('ts', 'desc'), limit(40)), s => {
      const list = s.docs.map(d => this.outSwap(d, p)).filter(x => x.status !== 'deleted')
        .sort((a, b) => (a.status === 'done') - (b.status === 'done') || b.ts - a.ts);
      this.set(st => ({ swap: { ...st.swap, [p]: list } }));
    }, () => {}));
  }

  /* ---------- messages ---------- */
  watchRoom(room, onFirst) {
    if (this.subs.has('room:' + room)) { onFirst?.(); return Promise.resolve(); }
    return new Promise(resolve => {
      let first = true;
      const q = query(collection(db, 'rooms', room, 'messages'), orderBy('ts', 'desc'), limit(PAGE));
      this.sub('room:' + room, onSnapshot(q, s => {
        // A message that drops out of the live window because a new one arrived is kept as "older".
        const added = s.docChanges().some(c => c.type === 'added');
        // Ping when someone tags me in a chat I am not looking at.
        if (!first && !(room === this.activeRoom && visible())) for (const c of s.docChanges()) {
          const x = c.type === 'added' && !c.doc.metadata.hasPendingWrites && c.doc.data();
          if (x && x.uid !== this.uid && (x.mentions || []).some(t => t.id === this.uid)) { ping(); break; }
        }
        for (const c of s.docChanges()) {
          if (c.type === 'removed' && added && !first) {
            this.older[room] = [...(this.older[room] || []), this.outMsg(c.doc, room)].sort((a, b) => a.ts - b.ts);
          }
        }
        // Only messages that changed are rebuilt; the others stay the same objects, so their rows do not re-draw.
        const cache = (this.msgCache ||= {})[room] ||= new Map();
        for (const c of s.docChanges()) if (c.type === 'removed') cache.delete(c.doc.id); else cache.set(c.doc.id, this.outMsg(c.doc, room));
        this.live[room] = s.docs.map(d => cache.get(d.id) || this.outMsg(d, room)).reverse();
        if (first) { this.cursor[room] = s.docs[s.docs.length - 1]; }
        this.set(st => ({ rooms: { ...st.rooms, [room]: [...(this.older[room] || []), ...this.live[room]] },
          more: { ...st.more, [room]: first ? s.docs.length === PAGE : st.more[room] } }));
        const last = this.live[room][this.live[room].length - 1];
        if (last && (room === this.activeRoom || last.user.id === this.uid)) this.markRead(room, last.ts);
        if (first) { first = false; onFirst?.(); resolve(); }
      }, e => { if (e?.code !== 'permission-denied') this.set({ status: 'offline' }); resolve(); }));
    });
  }
  // The pinned message of a channel (pins/{room}): live while the app is open.
  watchPin(room) {
    if (room.startsWith('dm:') || this.subs.has('pin:' + room)) return;
    this.sub('pin:' + room, onSnapshot(doc(db, 'pins', room), s => {
      const x = s.exists() ? s.data({ serverTimestamps: 'estimate' }) : null;
      this.set(st => ({ pins: { ...st.pins, [room]: x && { text: x.text, name: x.name, messageId: x.messageId || '', ts: ms(x.ts) } } }));
    }, () => {}));
    // Closed by staff? (closed/{room}): one small document, live while the app is open.
    this.sub('closed:' + room, onSnapshot(doc(db, 'closed', room), s => {
      const x = s.exists() ? s.data({ serverTimestamps: 'estimate' }) : null;
      this.set(st => ({ closed: { ...st.closed, [room]: x && { name: x.name || '', ts: ms(x.ts) } } }));
    }, () => {}));
  }
  // Who is online (lastSeen in the last 5 minutes). Cached 3 minutes; reads at most 30 players at a time.
  async presence(ids) {
    this.seen ||= new Map();
    const now = Date.now();
    const need = [...new Set(ids)].filter(id => id && !(this.seen.get(id)?.at > now - 3 * MIN)).slice(0, 30);
    for (let i = 0; i < need.length; i += 10) {
      const part = need.slice(i, i + 10);
      try {
        const s = await getDocs(query(collection(db, 'users'), where(documentId(), 'in', part)));
        const got = new Map(s.docs.map(d => [d.id, ms(d.data().lastSeen)]));
        for (const id of part) this.seen.set(id, { at: now, lastSeen: got.get(id) || 0 });
      } catch { for (const id of part) this.seen.set(id, { at: now, lastSeen: 0 }); }
    }
    return Object.fromEntries(ids.map(id => [id, now - (this.seen.get(id)?.lastSeen || 0) < 5 * MIN]));
  }
  async loadRoom(room) {
    await this.watchRoom(room);
    const list = this.state.rooms[room] || [];
    if (list.length) this.markRead(room, list[list.length - 1].ts);
  }
  async loadOlder(room) {
    if (!this.state.more[room] || !this.cursor[room] || this.loadingOlder) return;
    this.loadingOlder = true;
    try {
      const s = await getDocs(query(collection(db, 'rooms', room, 'messages'), orderBy('ts', 'desc'), startAfter(this.cursor[room]), limit(PAGE)));
      if (s.docs.length) this.cursor[room] = s.docs[s.docs.length - 1];
      const page = s.docs.map(d => this.outMsg(d, room)).reverse();
      this.older[room] = [...page, ...(this.older[room] || [])];
      this.set(st => ({ rooms: { ...st.rooms, [room]: [...this.older[room], ...(this.live[room] || [])] }, more: { ...st.more, [room]: s.docs.length === PAGE } }));
    } finally { this.loadingOlder = false; }
  }
  markRead(room, t) {
    if (!t || (this.state.read[room] || 0) >= t) return;
    this.set(s => ({ read: { ...s.read, [room]: t } }));
    AsyncStorage.setItem(READ_KEY, JSON.stringify(this.state.read)).catch(() => {});
  }
  unread(dm) { return dm.lastBy !== this.uid && dm.lastAt > (this.state.read[dm.room] || 0) ? 1 : 0; }

  setPlatform(p) {
    if (p === this.state.platform) return;
    this.set({ platform: p });
    AsyncStorage.setItem(PLATFORM_KEY, p).catch(() => {});
    if (this.uid && this.state.status === 'online') { this.watchPlatformRooms(p); this.followChannels(); }
  }

  /* ---------- shapes the screens use ---------- */
  outMsg(d, room) {
    const x = d.data({ serverTimestamps: 'estimate' });
    this.roomOf.set(d.id, room);
    return { id: d.id, room, user: userOf(x), text: x.text || '', imageUrl: x.imageUrl || null, mentions: x.mentions || [], tournament: x.tournament || null, plan: x.plan || null,
      reactions: x.reactions || {}, reply: x.reply || null, poll: x.poll || null, votes: x.votes || {}, ts: ms(x.ts) };
  }
  outFriendly(d, p) {
    const x = d.data({ serverTimestamps: 'estimate' });
    return { id: d.id, platform: p, user: userOf(x), format: x.format, custom: x.custom || '', game: x.game, note: x.note || '',
      status: x.status, matchedWith: x.matchedWith ? { id: x.matchedWith, name: x.matchedName || 'Player', role: 'player' } : null, ts: ms(x.ts),
      expiresAt: x.expiresAt ? ms(x.expiresAt) : ms(x.ts) + FRIENDLY_MINUTES * MIN };
  }
  outSwap(d, p) {
    const x = d.data({ serverTimestamps: 'estimate' });
    return { id: d.id, platform: p, user: userOf(x), kind: x.kind, title: x.title, price: x.price || '', cond: x.cond,
      desc: x.desc || '', images: x.images || (x.imageUrl ? [x.imageUrl] : []), status: x.status, ts: ms(x.ts) };
  }
  outHelp(d, p) {
    const x = d.data({ serverTimestamps: 'estimate' });
    return { id: d.id, platform: p, user: userOf(x), text: x.text, status: x.status, ts: ms(x.ts),
      answers: (x.answers || []).map(a => ({ user: userOf(a), text: a.text, ts: a.ts })) };
  }

  /* ---------- actions (same names the screens already use) ---------- */
  requestHere(type, data = {}) { return this.request(type, { platform: this.state.platform, ...data }); }
  async request(type, data = {}) {
    const h = this.actions[type];
    if (!h) throw new Fail('unknown', 'Unknown action.');
    if (!this.uid) throw new Fail('offline', 'Log in first.');
    try { return (await h.call(this, data)) || {}; } catch (e) {
      // Sending in a private chat to someone who blocked me is refused by the rules.
      if (e?.code === 'permission-denied' && type === 'send' && String(data.room || '').startsWith('dm:'))
        throw new Fail('blocked', 'This player does not accept your messages.');
      throw friendly(e);
    }
  }
  canPost(text = '', what = 'Your message') {
    if (this.state.me?.sanction?.muted_until > Date.now()) fail('muted', 'You are muted. You can still read the chat.');
    if (hasBad(text)) fail('blocked_word', `${what} contains a word that is not allowed in the DDL community.`);
    const now = Date.now();
    this.posts = this.posts.filter(t => now - t < 6000);
    if (this.posts.length >= 6) fail('slow_down', 'You are sending too fast. Wait a few seconds.');
    this.posts.push(now);
  }
  mine() { return { uid: this.uid, name: this.name, role: this.role, ...(this.avatar ? { avatar: this.avatar } : {}) }; }
  platformOf(kind, id) { return P_KEYS.find(p => (this.state[kind][p] || []).some(x => x.id === id)) || this.state.platform; }
  async openDM(platform, other) {
    const room = dmRoom(platform, this.uid, other.id);
    await this.watchRoom(room);
    return { room, other };
  }
  // Phone notification for the other player of a private chat, and for players I @tagged (php/chat-push-send.php).
  // Fire and forget: the message is already sent; a missing notification must never block the chat.
  outChannel(d) {
    const x = d.data({ serverTimestamps: 'estimate' });
    const members = Object.entries(x.members || {}).map(([id, m]) => ({ id, name: String(m?.name || 'Player'), s: m?.s || 'member' }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { id: d.id, name: String(x.name || 'Chat room'), desc: String(x.desc || ''), emoji: x.emoji || '💬', platform: x.platform || 'all',
      access: x.access || 'open', by: x.by, ts: ms(x.ts), members, my: x.members?.[this.uid]?.s || null };
  }
  channel(id) {
    const c = this.state.channels.find(x => x.id === id);
    if (!c) fail('not_found', 'That chat room is gone.');
    return c;
  }
  notify(room, text, tags) {
    if (TEST_MODE || !this.uid?.startsWith('ddl-')) return;
    const dm = room.startsWith('dm:');
    const tagged = (tags || []).map(t => t.id).filter(id => id.startsWith('ddl-'));
    if (dm) this.site('chat-push-send.php', { method: 'POST', body: { kind: 'dm', room, text } }).catch(() => {});
    else if (tagged.length) {
      const where = room.startsWith('ch:') ? this.state.channels.find(c => 'ch:' + c.id === room)?.name || '' : undefined;
      this.site('chat-push-send.php', { method: 'POST', body: { kind: 'tag', room, to: tagged, text, where } }).catch(() => {});
    }
  }
  async postMessage(room, text, imageUrl, otherHint, mentions, reply, extra) {
    const batch = writeBatch(db);
    const msg = { ...this.mine(), text: text || '', imageUrl: imageUrl || null, ...(extra || {}), ts: serverTimestamp() };
    if (mentions?.length) msg.mentions = mentions;
    if (reply?.id) msg.reply = { id: String(reply.id), name: String(reply.name || '').slice(0, 30), text: String(reply.text || '📷 Picture').slice(0, 120) };
    batch.set(doc(collection(db, 'rooms', room, 'messages')), msg);
    if (room.startsWith('dm:')) {
      const [, p, a, b] = room.split(':');
      const otherId = a === this.uid ? b : a;
      const known = this.state.dms.find(d => d.room === room)?.other || otherHint;
      const other = known || userOf({ uid: otherId, ...(await getDoc(doc(db, 'users', otherId))).data() });
      batch.set(doc(db, 'dms', room), {
        room, platform: p, members: [a, b], lastBy: this.uid, lastAt: serverTimestamp(),
        users: { [this.uid]: { name: this.name, role: this.role, avatar: this.avatar || null }, [otherId]: { name: other.name, role: other.role || 'player', avatar: other.avatar || null } },
      });
    }
    await batch.commit();
  }

  actions = {
    async 'raffle.request'() {
      this.canPost();
      const ref = doc(db, 'raffleAccess', this.uid);
      const cur = await getDoc(ref);
      if (cur.exists()) await updateDoc(ref, { status: 'pending', ts: serverTimestamp() });
      else await setDoc(ref, { name: this.name, status: 'pending', ts: serverTimestamp() });
    },
    async 'premier.add'({ user }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      await setDoc(doc(db, 'premierMembers', user.id), { name: String(user.name).slice(0, 30), by: this.uid, ts: serverTimestamp() });
      await this.log('premier_add', user, '');
    },
    async 'premier.remove'({ user }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      await deleteDoc(doc(db, 'premierMembers', user.id));
      await this.log('premier_remove', user, '');
    },
    // Staff give a player raffle access straight away (no request needed).
    async 'raffle.grant'({ user }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      const ref = doc(db, 'raffleAccess', user.id);
      const cur = this.state.raffle.requests.find(x => x.id === user.id) || (await getDoc(ref)).exists();
      if (cur) await updateDoc(ref, { status: 'approved', by: this.uid, decidedAt: serverTimestamp() });
      else await setDoc(ref, { name: String(user.name).slice(0, 30), status: 'approved', ts: serverTimestamp(), by: this.uid, decidedAt: serverTimestamp() });
      await this.log('raffle_approved', user, '');
    },
    async 'raffle.decide'({ uid, status }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      if (!['approved', 'declined', 'removed'].includes(status)) fail('bad_input', 'Unknown choice.');
      await updateDoc(doc(db, 'raffleAccess', uid), { status, by: this.uid, decidedAt: serverTimestamp() });
      const r = this.state.raffle.requests.find(x => x.id === uid);
      await this.log('raffle_' + status, { id: uid, name: r?.name || '' }, '');
    },
    // ---- Chat rooms (staff make them; open to all, on request, or invite only) ----
    async 'channel.create'({ name, desc, emoji, platform, access }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      name = String(name || '').trim().slice(0, 40); desc = String(desc || '').trim().slice(0, 200);
      if (!name) fail('bad_input', 'Give the chat room a name.');
      if (hasBad(name + ' ' + desc)) fail('bad_word', 'Blocked: that contains a word that is not allowed.');
      if (!['open', 'request', 'invite'].includes(access)) access = 'open';
      if (!['all', ...P_KEYS].includes(platform)) platform = 'all';
      const ref = await addDoc(collection(db, 'channels'), {
        name, desc, emoji: String(emoji || '💬').slice(0, 8), platform, access, by: this.uid, ts: serverTimestamp(),
        members: { [this.uid]: { name: this.name, s: 'member' } },
      });
      await this.log('room_create', { id: ref.id, name }, access);
      return { id: ref.id };
    },
    async 'channel.edit'({ id, name, desc, emoji, platform, access }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      const c = this.channel(id);
      name = String(name ?? c.name).trim().slice(0, 40); desc = String(desc ?? c.desc).trim().slice(0, 200);
      if (!name) fail('bad_input', 'Give the chat room a name.');
      if (hasBad(name + ' ' + desc)) fail('bad_word', 'Blocked: that contains a word that is not allowed.');
      await updateDoc(doc(db, 'channels', id), {
        name, desc, emoji: String(emoji ?? c.emoji).slice(0, 8),
        platform: ['all', ...P_KEYS].includes(platform) ? platform : c.platform,
        access: ['open', 'request', 'invite'].includes(access) ? access : c.access,
      });
    },
    async 'channel.delete'({ id }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      const c = this.channel(id);
      await deleteDoc(doc(db, 'channels', id));
      await this.log('room_delete', { id, name: c.name }, '');
    },
    // A player: join an open room, ask to join a room "on request", or accept an invitation.
    async 'channel.join'({ id }) {
      if (this.state.blocked) fail('blocked', 'You cannot do this right now.');
      const c = this.channel(id);
      const ref = doc(db, 'channels', id), path = new FieldPath('members', this.uid);
      const mine = c.members.find(m => m.id === this.uid);
      if (mine?.s === 'invited') await updateDoc(ref, path, { name: mine.name, s: 'member' });
      else if (mine) fail('exists', mine.s === 'pending' ? 'Your request is waiting for staff.' : mine.s === 'removed' ? 'Staff removed you from this chat room.' : 'You are already in.');
      else if (c.access === 'open') await updateDoc(ref, path, { name: this.name, s: 'member' });
      else if (c.access === 'request') await updateDoc(ref, path, { name: this.name, s: 'pending' });
      else fail('forbidden', 'This chat room is by invitation only.');
      return { status: mine?.s === 'invited' || c.access === 'open' ? 'member' : 'pending' };
    },
    // Leave a room, decline an invitation or take back a request.
    async 'channel.leave'({ id }) {
      await updateDoc(doc(db, 'channels', id), new FieldPath('members', this.uid), deleteField());
    },
    // Staff: let in / invite / remove a player (s: member | invited | removed), or forget them (s: null).
    async 'channel.member'({ id, user, s }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      const c = this.channel(id);
      const ref = doc(db, 'channels', id), path = new FieldPath('members', user.id);
      if (s === null) await updateDoc(ref, path, deleteField());
      else if (['member', 'invited', 'removed'].includes(s)) await updateDoc(ref, path, { name: String(user.name || 'Player').slice(0, 30), s });
      else fail('bad_input', 'Unknown choice.');
      if (s === 'removed' || s === 'member') await this.log('room_' + (s === 'member' ? 'add' : 'remove'), user, c.name);
    },
    async history({ room }) { await this.watchRoom(room); return { room, messages: this.state.rooms[room] || [] }; },

    async send({ room, text, imageUrl, mentions, reply }) {
      text = String(text || '').trim().slice(0, 1000);
      if (!text && !imageUrl) fail('empty', 'Write a message or add a picture.');
      this.canPost(text);
      if (this.state.closed?.[room] && this.role !== 'admin') fail('closed', 'This chat is closed by staff. You can still read it.');
      // @tags: only people whose @name is still in the text, max 10.
      const tags = [];
      for (const m of mentions || []) {
        if (m?.id && m.id !== this.uid && text.includes('@' + m.name) && !tags.some(t => t.id === m.id)) tags.push({ id: String(m.id), name: String(m.name).slice(0, 30) });
      }
      await this.postMessage(room, text, imageUrl, null, tags.slice(0, 10), reply);
      this.notify(room, text, tags.slice(0, 10));
    },
    // League Match Planner (php/chat-league.php): plan a league match with the opponent in a private chat.
    // The website keeps the plan (admins see it); the chat message only carries its id: {plan: {id}}.
    async 'league.fixtures'({ withId }) {
      const r = await this.site('chat-league.php?with=' + encodeURIComponent(withId || ''));
      return { list: r.list || [] };
    },
    async 'league.plan'({ id, fresh }) {
      this.plans ||= new Map();
      const hit = this.plans.get(id);
      if (!fresh && hit && Date.now() - hit.at < 60 * 1000) return { plan: hit.plan };
      const r = await this.site('chat-league.php?id=' + encodeURIComponent(id));
      this.plans.set(id, { plan: r.plan, at: Date.now() });
      return { plan: r.plan };
    },
    async 'league.propose'({ room, fixture, at, note }) {
      this.canPost(note || '');
      const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/London'; } catch { return 'Europe/London'; } })();
      const r = await this.site('chat-league.php', { method: 'POST', body: { action: 'propose', fixture, at, tz } });
      this.plans?.delete(r.plan.id);
      const text = String(note || '').trim().slice(0, 300) || '📅 League match: when can you play?';
      await this.postMessage(room, text, null, null, null, null, { plan: { id: r.plan.id } });
      this.notify(room, text, []);
      return r;
    },
    async 'league.accept'({ room, id }) {
      const r = await this.site('chat-league.php', { method: 'POST', body: { action: 'accept', id } });
      this.plans?.set(id, { plan: r.plan, at: Date.now() });
      await this.postMessage(room, '✅ Accepted, see you on the board!', null, null, null, null, { plan: { id } });
      this.notify(room, '✅ Accepted the league match time', []);
      return r;
    },
    async 'league.cancel'({ room, id, reason }) {
      const text = '❌ Called off' + (reason ? ': ' + String(reason).trim().slice(0, 200) : '');
      this.canPost(text);
      const r = await this.site('chat-league.php', { method: 'POST', body: { action: 'cancel', id, reason } });
      this.plans?.set(id, { plan: r.plan, at: Date.now() });
      await this.postMessage(room, text, null, null, null, null, { plan: { id } });
      this.notify(room, text, []);
      return r;
    },
    // One reaction per player per message; the same emoji again takes it away.
    async react({ id, emoji }) {
      const room = this.roomOf.get(id); if (!room) return;
      if (isMuted(this.state.me)) fail('muted', 'You are muted.');
      const msg = (this.state.rooms[room] || []).find(m => m.id === id);
      const same = msg?.reactions?.[this.uid] === emoji;
      if (emoji && !REACTIONS.includes(emoji)) fail('bad_input', 'Unknown reaction.');
      await updateDoc(doc(db, 'rooms', room, 'messages', id), new FieldPath('reactions', this.uid), emoji && !same ? emoji : deleteField());
    },
    async delete({ id }) {
      const room = this.roomOf.get(id); if (!room) return;
      const msg = (this.state.rooms[room] || []).find(m => m.id === id);
      await deleteDoc(doc(db, 'rooms', room, 'messages', id));
      this.older[room] = (this.older[room] || []).filter(m => m.id !== id);
      if (msg && msg.user.id !== this.uid) await this.log('delete', msg.user, `[${roomPlatform(room)}] ` + (msg.text || '[picture]').slice(0, 110));
    },

    async 'dm.open'({ userId, platform }) {
      if (!userId || userId === this.uid) fail('not_found', 'Player not found.');
      const snap = await getDoc(doc(db, 'users', userId));
      if (!snap.exists() && !TEST_MODE && userId.startsWith('ddl-')) return this.openDM(platform || this.state.platform, await this.player(userId));
      if (!snap.exists()) fail('not_found', 'Player not found.');
      return this.openDM(platform || this.state.platform, userOf({ uid: userId, ...snap.data() }));
    },
    // From the brackets on the website: ?dm=<player id> opens a private chat with that player.
    async 'dm.player'({ id, dartsmind, platform }) {
      const u = dartsmind ? (await this.site('chat-player.php?dm=' + encodeURIComponent(dartsmind))).user : await this.player(id);
      if (u.id === this.uid) fail('not_found', 'That is you.');
      return this.openDM(platform || this.state.platform, u);
    },
    // Tournaments from ddl-online.com (each with its platform: dartsmind or scolia). Staff post one as a card in the Tournament chat;
    // players sign up on the website's tournament page, where all its checks happen.
    async 'tournaments.list'({ id } = {}) {
      const r = await this.site('chat-tournaments.php' + (id ? '?id=' + encodeURIComponent(id) : ''));
      return { list: r.list || [] };
    },
    async 'tournament.post'({ id, name, platform }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      this.canPost();
      const t = { id: Number(id), name: String(name).slice(0, 100) };
      const batch = writeBatch(db);
      const p = PLATFORMS.some(x => x.key === platform) ? platform : 'dartsmind';   // Scolia tournaments go to the Scolia chat
      batch.set(doc(collection(db, 'rooms', 'tournament:' + p, 'messages')),
        { ...this.mine(), text: '📢 Sign up now: ' + t.name, imageUrl: null, tournament: t, ts: serverTimestamp() });
      await batch.commit();
    },
    // Messages → + New: DDL players by name or Dartsmind name (also players who never opened the chat).
    async 'players.search'({ q }) {
      q = String(q || '').trim();
      if (TEST_MODE || !this.uid.startsWith('ddl-')) return this.actions['users.search'].call(this, { q });
      if (q.length < 2) return { list: [] };
      const r = await this.site('chat-search.php?q=' + encodeURIComponent(q));
      return { list: r.list || [] };
    },
    // My DDL tab: my tournaments and leagues on ddl-online.com (php/chat-myddl.php). Signing up and checking in
    // run the website's own scripts there, with every check of the website.
    async 'myddl.get'() {
      const r = await this.site('chat-myddl.php');
      const data = { tournaments: r.tournaments || { mine: [], open: [] }, leagues: r.leagues || [], avg: r.avg ?? null, scolia: r.scolia ?? null, at: Date.now() };
      const due = data.tournaments.mine.filter(t => t.checkInOpen && !t.checkedIn).map(t => ({ id: t.id, name: t.name }));
      this.set({ myddl: data, checkinDue: due });
      return data;
    },
    // Career tab (beta testers): the Career hub of ddl-online.com (php/chat-career.php runs the website's own Career code).
    async 'career.get'() {
      const r = await this.site('chat-career.php');
      const data = { ...r, got: Date.now() };
      this.set({ career: data });
      return data;
    },
    // one club's profile: background, squad, recent seasons
    async 'career.club'({ key }) {
      const r = await this.site('chat-career.php?club=' + encodeURIComponent(key));
      return r.club;
    },
    // sign, negotiate, reply, club, clubleave, agent, agentleave, read: then the hub is loaded again
    async 'career.do'(body) {
      const r = await this.site('chat-career.php', { method: 'POST', body });
      if (body.action === 'read') this.set(st => ({ career: st.career && { ...st.career, unread: 0, inbox: (st.career.inbox || []).map(m => ({ ...m, new: false })) } }));
      else await this.actions['career.get'].call(this).catch(() => {});
      return r;
    },
    // Start my career (a player without a career, Career Mode open for everyone)
    async 'career.begin'() {
      const r = await this.site('chat-career.php', { method: 'POST', body: { action: 'begin', agree: true } });
      await this.actions['career.get'].call(this).catch(() => {});
      this.actions['tour.get'].call(this).catch(() => {});
      return r;
    },
    // Career Tour (career-bot.php on the website): php/chat-career-tour.php runs the website's own Career Tour code.
    async 'tour.get'() {
      const r = await this.site('chat-career-tour.php');
      const data = { ...r, got: Date.now() };
      this.set({ tour: data });
      return data;
    },
    // the profile of a virtual player in this career's world
    async 'tour.vp'({ vp }) { return (await this.site('chat-career-tour.php?vp=' + encodeURIComponent(vp))).vp; },
    // challenge, cancel, interview: then the Career Tour is loaded again
    async 'tour.do'(body) {
      const r = await this.site('chat-career-tour.php', { method: 'POST', body });
      await this.actions['tour.get'].call(this).catch(() => {});
      return r;
    },
    // The Dartsmind end screen of a Career Tour match ({match}) or a Bot Challenge ({challenge}), read by the website.
    async 'tour.shot'({ match, challenge, uri, name = 'screenshot.jpg', type = 'image/jpeg' }) {
      const form = new FormData();
      form.append('action', 'shot');
      if (match) form.append('match', String(match)); else form.append('challenge', String(challenge));
      if (Platform.OS === 'web') form.append('screenshot', await (await fetch(uri)).blob(), name);
      else form.append('screenshot', { uri, name, type });
      const r = await this.siteForm('chat-career-tour.php', form);
      await this.actions['tour.get'].call(this).catch(() => {});
      this.actions['career.get'].call(this).catch(() => {});
      if (!r.ok) fail('shot', r.message || "Couldn't read that screenshot. Try again.");
      return r;
    },
    async 'myddl.join'({ id }) {
      const r = await this.site('chat-myddl.php', { method: 'POST', body: { action: 'join', id } });
      if (!r.needAvg) this.actions['myddl.get'].call(this).catch(() => {});
      return r;
    },
    // My Scolia board: save (or with '' remove) its serial number, or check whether it is ready.
    async 'scolia.board'({ serial }) {
      const r = await this.site('chat-myddl.php', { method: 'POST', body: { action: 'scolia_board', serial: String(serial || '') } });
      this.set(st => ({ myddl: st.myddl && { ...st.myddl, scolia: { serial: r.serial } } }));
      return r;
    },
    async 'scolia.check'() {
      return this.site('chat-myddl.php', { method: 'POST', body: { action: 'scolia_check' } });
    },
    async 'myddl.checkin'({ id }) {
      const r = await this.site('chat-myddl.php', { method: 'POST', body: { action: 'checkin', id } });
      await this.actions['myddl.get'].call(this).catch(() => {});
      return r;
    },
    // Result of my tournament match. The screenshot is read by the website (parse-match-screenshot.php);
    // saving goes through its update-score-b.php, so ranked tournaments save exactly the screenshot's values.
    async 'result.shot'({ match, uri, name = 'screenshot.jpg', type = 'image/jpeg' }) {
      const form = new FormData();
      form.append('action', 'shot');
      form.append('match', String(match));
      if (Platform.OS === 'web') form.append('screenshot', await (await fetch(uri)).blob(), name);
      else form.append('screenshot', { uri, name, type });
      const r = await this.siteForm('chat-myddl.php', form);
      if (!r.ok) fail('shot', r.message || "Couldn't read that screenshot. Try again.");
      return r;
    },
    async 'result.save'({ match, score1, score2, forfeit, stats }) {
      const r = await this.site('chat-myddl.php', { method: 'POST', body: { action: 'result', match, score1, score2, forfeit: !!forfeit, stats: stats || {} } });
      this.pollMatches();
      this.actions['myddl.get'].call(this).catch(() => {});
      return r;
    },
    // Average screenshot (Dartsmind, RECENT 100 tab): checked by the website like on its tournament page.
    async 'myddl.avg'({ uri, name = 'screenshot.jpg', type = 'image/jpeg' }) {
      const form = new FormData();
      form.append('action', 'avg');
      if (Platform.OS === 'web') form.append('screenshot', await (await fetch(uri)).blob(), name);
      else form.append('screenshot', { uri, name, type });
      const r = await this.siteForm('chat-myddl.php', form);
      if (!r.ok) fail('avg', r.message || "Couldn't verify that screenshot. Try again.");
      return r;
    },
    async 'matches.mine'() { const r = await this.site('chat-matches.php'); this.set({ myMatches: r.list || [] }); return { list: r.list || [] }; },
    async 'player.get'({ id }) { return { user: await this.player(id) }; },
    // Block / unblock a player for myself: their messages and private chats disappear for me,
    // and they can no longer send me private messages (firestore.rules).
    async block({ user, on }) {
      if (!user?.id || user.id === this.uid) fail('bad_input', 'You cannot block yourself.');
      const users = Object.fromEntries((this.state.blockedUsers || []).map(u => [u.id, u.name]));
      if (on) {
        if (Object.keys(users).length >= 200) fail('too_many', 'You blocked 200 players already. Unblock someone first.');
        users[user.id] = String(user.name || 'Player').slice(0, 30);
      } else delete users[user.id];
      await setDoc(doc(db, 'blocks', this.uid), { users });
    },
    // Polls: a message with a question and 2–6 answers; everyone taps one (tap again to change).
    async 'poll.post'({ room, q, options }) {
      q = String(q || '').trim().slice(0, 120);
      options = (options || []).map(o => String(o || '').trim().slice(0, 50)).filter(Boolean);
      if (!q) fail('bad_input', 'Write a question.');
      if (options.length < 2 || options.length > 6) fail('bad_input', 'Give 2 to 6 answers.');
      if (room.startsWith('dm:')) fail('bad_input', 'Polls are for the group chats.');
      if (this.role !== 'admin') fail('forbidden', 'Only DDL staff can start a poll.');
      this.canPost(q + ' ' + options.join(' '));
      const msg = { ...this.mine(), text: '📊 ' + q, imageUrl: null, poll: { q, options }, ts: serverTimestamp() };
      await setDoc(doc(collection(db, 'rooms', room, 'messages')), msg);
    },
    async 'poll.vote'({ id, choice }) {
      const room = this.roomOf.get(id); if (!room) return;
      if (isMuted(this.state.me)) fail('muted', 'You are muted.');
      const msg = (this.state.rooms[room] || []).find(m => m.id === id);
      const same = msg?.votes?.[this.uid] === choice;
      await updateDoc(doc(db, 'rooms', room, 'messages', id), new FieldPath('votes', this.uid), same ? deleteField() : choice);
    },
    // Staff: pin one message at the top of a channel, or take it away.
    async 'pin.set'({ room, message }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      if (room.startsWith('dm:')) fail('bad_input', 'Pins are for the group chats.');
      const text = String(message.poll ? '📊 ' + message.poll.q : message.text || '📷 Picture').slice(0, 300);
      await setDoc(doc(db, 'pins', room), { text, name: String(message.user?.name || '').slice(0, 30), messageId: String(message.id || '').slice(0, 60), by: this.uid, ts: serverTimestamp() });
      await this.log('pin', message.user, `[${roomPlatform(room)}] ` + text.slice(0, 110));
    },
    async 'pin.clear'({ room }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      await deleteDoc(doc(db, 'pins', room));
    },
    // Staff: close a group chat (everyone can still read it, only staff can write) or open it again.
    async 'room.close'({ room, close, title }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      if (String(room).startsWith('dm:')) fail('bad_input', 'Only group chats can be closed.');
      if (close) await setDoc(doc(db, 'closed', room), { by: this.uid, name: String(this.state.me?.name || '').slice(0, 30), ts: serverTimestamp() });
      else await deleteDoc(doc(db, 'closed', room));
      await this.log(close ? 'room_close' : 'room_open', null, `[${roomPlatform(room)}] ` + String(title || room).slice(0, 60));
    },
    // Staff: hide a fixed chat (tournament, premier, raffle) for players, or show it again.
    async 'room.hide'({ room, hide, title }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      if (!['tournament', 'premier', 'raffle'].includes(String(room).split(':')[0])) fail('bad_input', 'This chat cannot be hidden.');
      if (hide) await setDoc(doc(db, 'hidden', room), { by: this.uid, name: String(this.state.me?.name || '').slice(0, 30), ts: serverTimestamp() });
      else await deleteDoc(doc(db, 'hidden', room));
      await this.log(hide ? 'room_hide' : 'room_show', null, `[${roomPlatform(room)}] ` + String(title || room).slice(0, 60));
    },
    // Delete a private chat for me: it disappears from my list and its messages are hidden for me.
    // The other player keeps it. A new message brings the chat back, with only the new messages.
    async 'dm.hide'({ room }) {
      if (!String(room).startsWith('dm:')) fail('bad_input', 'Only private chats can be deleted.');
      // (permission denied here means the Firebase rules with prefs/{uid} are not published yet)
      const hidden = { ...(this.state.hiddenDms || {}), [room]: Date.now() };
      const keys = Object.keys(hidden);
      if (keys.length > 400) for (const k of keys.sort((a, b) => hidden[a] - hidden[b]).slice(0, keys.length - 400)) delete hidden[k];
      await setDoc(doc(db, 'prefs', this.uid), { hiddenDms: hidden });
      this.set({ hiddenDms: hidden });   // right away, also if the live listener is not running
    },
    // Report a player or a message to DDL staff.
    async report({ user, room, message, reason, note }) {
      if (!user?.id || user.id === this.uid) fail('bad_input', 'You cannot report yourself.');
      if (!REPORT_REASONS.includes(reason)) fail('bad_input', 'Choose a reason.');
      await addDoc(collection(db, 'reports'), {
        by: this.uid, byName: String(this.name || '').slice(0, 30),
        targetId: user.id, targetName: String(user.name || 'Player').slice(0, 30),
        room: String(room || '').slice(0, 80), messageId: message?.id ? String(message.id).slice(0, 60) : '',
        text: message ? String(message.text || (message.imageUrl ? '📷 Picture' : '')).slice(0, 300) : '',
        reason, note: String(note || '').trim().slice(0, 300), status: 'open', ts: serverTimestamp(),
      });
    },
    async 'report.close'({ id, status }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      await updateDoc(doc(db, 'reports', id), { status: status === 'dismissed' ? 'dismissed' : 'handled', handledBy: this.uid, handledAt: serverTimestamp() });
    },
    // The player card: numbers from ddl-online.com (php/chat-profile.php), kept 5 minutes.
    async 'player.profile'({ id }) {
      this.profiles ||= new Map();
      const hit = this.profiles.get(id);
      if (hit && Date.now() - hit.at < 5 * 60 * 1000) return { profile: hit.profile };
      const r = await this.site('chat-profile.php?id=' + encodeURIComponent(String(id).replace(/^ddl-/, '')));
      this.profiles.set(id, { at: Date.now(), profile: r.profile });
      return { profile: r.profile };
    },
    async 'notices.read'() {
      if (!this.state.noticesUnread) return;
      this.set(st => ({ noticesUnread: 0, notices: st.notices.map(n => ({ ...n, read: true })) }));
      await this.site('chat-notifications.php', { method: 'POST', body: { read: true } });
    },
    async 'dm.list'() { return { list: this.state.dms }; },
    async 'users.search'({ q }) {
      const s = String(q || '').trim().toLowerCase();
      const col = collection(db, 'users');
      const snap = await getDocs(s
        ? query(col, where('nameLower', '>=', s), where('nameLower', '<=', s + ''), limit(25))
        : query(col, orderBy('lastSeen', 'desc'), limit(25)));
      const now = Date.now();
      return { list: snap.docs.filter(d => d.id !== this.uid).map(d => ({ ...userOf({ uid: d.id, ...d.data() }), online: now - ms(d.data().lastSeen) < 5 * MIN })) };
    },

    async 'friendly.post'({ platform, format, custom, game, note }) {
      if (!['FT3', 'FT5', 'Other'].includes(format)) fail('bad_input', 'Pick FT3, FT5 or Other.');
      custom = format === 'Other' ? String(custom || '').trim().slice(0, 40) : '';
      if (format === 'Other' && !custom) fail('bad_input', 'Describe the format, for example "Best of 7 sets".');
      note = String(note || '').trim().slice(0, 120);
      this.canPost(custom + ' ' + note);
      const batch = writeBatch(db);
      // One open friendly per player per platform.
      for (const f of this.state.friendlies[platform] || []) if (f.user.id === this.uid && f.status === 'open') batch.delete(doc(db, 'platforms', platform, 'friendlies', f.id));
      const ref = doc(collection(db, 'platforms', platform, 'friendlies'));
      batch.set(ref, { ...this.mine(), format, custom, game: ['501', '301', '701', 'Cricket'].includes(game) ? game : '501', note, status: 'open',
        ts: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + FRIENDLY_MINUTES * MIN) });
      await batch.commit();
      return { id: ref.id };
    },
    async 'friendly.delete'({ id }) {
      const p = this.platformOf('friendlies', id);
      const f = (this.state.friendlies[p] || []).find(x => x.id === id);
      await deleteDoc(doc(db, 'platforms', p, 'friendlies', id));
      if (f && f.user.id !== this.uid) await this.log('friendly_delete', f.user, `[${p}] ${f.format === 'Other' ? f.custom : f.format}`);
    },
    async 'friendly.accept'({ id }) {
      const p = this.platformOf('friendlies', id);
      const f = (this.state.friendlies[p] || []).find(x => x.id === id);
      if (!f || f.status !== 'open' || f.expiresAt <= Date.now()) fail('gone', 'This friendly is no longer available.');
      this.canPost();
      try { await updateDoc(doc(db, 'platforms', p, 'friendlies', id), { status: 'matched', matchedWith: this.uid, matchedName: this.name }); }
      catch (e) { if (e?.code === 'permission-denied') fail('gone', 'This friendly is no longer available.'); throw e; }
      const r = await this.openDM(p, f.user);
      await this.postMessage(r.room, `🎯 I accepted your ${f.format === 'Other' ? f.custom : f.format} friendly (${f.game}). Ready when you are!`, null, f.user);
      return r;
    },

    async 'swap.post'({ platform, kind, title, price, cond, desc, images }) {
      if (!['Sell', 'Swap', 'Wanted'].includes(kind)) fail('bad_input', 'Pick Sell, Swap or Wanted.');
      title = String(title || '').trim().slice(0, 70); desc = String(desc || '').trim().slice(0, 400); cond = String(cond || 'Used').trim().slice(0, 20);
      price = kind === 'Sell' ? String(price || '').replace(/[^\d.,]/g, '').slice(0, 12) : '';
      if (!title) fail('bad_input', 'Add a title.');
      this.canPost(title + ' ' + desc + ' ' + cond, 'Your listing');
      images = (images || []).slice(0, 3);
      const ref = await addDoc(collection(db, 'platforms', platform, 'swap'), { ...this.mine(), kind, title, price, cond, desc, images, status: 'open', ts: serverTimestamp() });
      return { id: ref.id };
    },
    // Members Swaps from ddl-online.com (php/chat-swaps.php): the same listings as on the website.
    async 'swaps.site'({ force } = {}) {
      if (TEST_MODE || !this.uid?.startsWith('ddl-')) return { list: [] };
      if (!force && this.siteSwaps && Date.now() - this.siteSwaps.at < 60 * 1000) return { list: this.siteSwaps.list };
      const r = await this.site('chat-swaps.php');
      this.siteSwaps = { at: Date.now(), list: r.list || [] };
      return { list: this.siteSwaps.list };
    },
    async 'swaps.siteAdd'({ title, desc, swapFor, price, images }) {
      this.canPost(title + ' ' + desc + ' ' + (swapFor || ''));
      await this.site('chat-swaps.php', { method: 'POST', body: { action: 'add', title, desc, swapFor, price, images } });
      this.siteSwaps = null;
    },
    async 'swaps.siteRemove'({ id }) {
      await this.site('chat-swaps.php', { method: 'POST', body: { action: 'remove', id } });
      this.siteSwaps = null;
    },
    async 'swap.done'({ id }) { await updateDoc(doc(db, 'platforms', this.platformOf('swap', id), 'swap', id), { status: 'done' }); },
    async 'swap.delete'({ id }) {
      const p = this.platformOf('swap', id);
      const s = (this.state.swap[p] || []).find(x => x.id === id);
      await updateDoc(doc(db, 'platforms', p, 'swap', id), { status: 'deleted' });
      if (s && s.user.id !== this.uid) await this.log('swap_delete', s.user, `[${p}] ${s.title}`);
    },

    async 'help.ask'({ platform, text }) {
      text = String(text || '').trim().slice(0, 300);
      if (!isQuestion(text)) fail('not_question', 'The help desk is for questions only. Ask a question, or use General chat.');
      this.canPost(text, 'Your question');
      const ref = await addDoc(collection(db, 'platforms', platform, 'help'), { ...this.mine(), text, status: 'open', answers: [], ts: serverTimestamp() });
      return { id: ref.id };
    },
    async 'help.answer'({ id, text }) {
      if (this.role !== 'admin') fail('forbidden', 'Only staff can answer help questions.');
      text = String(text || '').trim().slice(0, 1000);
      if (!text) fail('empty', 'Write an answer.');
      if (hasBad(text)) fail('blocked_word', 'Your answer contains a word that is not allowed.');
      await updateDoc(doc(db, 'platforms', this.platformOf('help', id), 'help', id), { status: 'solved', answers: arrayUnion({ ...this.mine(), text, ts: Date.now() }) });
    },
    async 'help.status'({ id, status }) {
      await updateDoc(doc(db, 'platforms', this.platformOf('help', id), 'help', id), { status });
    },
    async 'help.private'({ id }) {
      if (this.role !== 'admin') fail('forbidden', 'Only staff can do this.');
      const p = this.platformOf('help', id);
      const h = (this.state.help[p] || []).find(x => x.id === id);
      if (!h) fail('not_found', 'Question not found.');
      const r = await this.openDM(p, h.user);
      await this.postMessage(r.room, `About your help desk question: “${h.text}”\nLet's sort it out here.`, null, h.user);
      await updateDoc(doc(db, 'platforms', p, 'help', id), { answers: arrayUnion({ ...this.mine(), text: 'Continued in a private chat.', ts: Date.now() }) });
      return r;
    },

    // Staff: how many people use the chat (count queries: cheap, no documents are read).
    async 'admin.stats'() {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      const users = collection(db, 'users');
      const count = q => getCountFromServer(q).then(c => c.data().count).catch(() => null);
      const since = h => Timestamp.fromMillis(Date.now() - h * 3600 * 1000);
      const [total, online, today, week, month, installed, push, ios, android, desktop] = await Promise.all([
        count(users),
        count(query(users, where('lastSeen', '>', Timestamp.fromMillis(Date.now() - 5 * MIN)))),
        count(query(users, where('lastSeen', '>', since(24)))),
        count(query(users, where('lastSeen', '>', since(24 * 7)))),
        count(query(users, where('lastSeen', '>', since(24 * 30)))),
        count(query(users, where('installed', '==', true))),
        count(query(users, where('push', '==', true))),
        count(query(users, where('device', '==', 'ios'))),
        count(query(users, where('device', '==', 'android'))),
        count(query(users, where('device', '==', 'desktop'))),
      ]);
      return { total, online, today, week, month, installed, push, devices: { ios, android, desktop } };
    },
    async 'admin.members'() {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      const [users, sanctions] = await Promise.all([
        getDocs(query(collection(db, 'users'), orderBy('lastSeen', 'desc'), limit(500))),
        getDocs(collection(db, 'sanctions')),
      ]);
      const sans = new Map(sanctions.docs.map(d => [d.id, sanctionFrom(d.data())]));
      const now = Date.now();
      const list = users.docs.map(d => {
        const x = d.data(), lastSeen = ms(x.lastSeen);
        return { ...userOf({ uid: d.id, ...x }), online: now - lastSeen < 5 * MIN, lastSeen, sanction: sans.get(d.id) || sanctionFrom(null) };
      });
      return { list, log: await this.loadLog() };
    },
    // DDL admins: make a player chat staff, or take it back. (Website admins are always staff.)
    async 'staff.get'({ userId }) { return { staff: (await getDoc(doc(db, 'staff', userId))).exists() }; },
    async 'staff.set'({ user, on }) {
      if (!this.ddlAdmin) fail('forbidden', 'Only DDL admins can do this.');
      if (on) await setDoc(doc(db, 'staff', user.id), { name: user.name, by: this.uid, ts: serverTimestamp() });
      else await deleteDoc(doc(db, 'staff', user.id));
      this.set(st => ({ members: st.members.map(m => m.id === user.id ? { ...m, role: on ? 'admin' : 'player' } : m) }));
      await this.log(on ? 'staff_add' : 'staff_remove', user, '');
    },
    async mod({ action, userId, minutes }) {
      if (this.role !== 'admin') fail('forbidden', 'Staff only.');
      const target = this.state.members.find(m => m.id === userId) || userOf({ uid: userId, ...(await getDoc(doc(db, 'users', userId))).data() });
      if (target.role === 'admin') fail('forbidden', 'Staff members cannot be moderated here.');
      const cur = await getDoc(doc(db, 'sanctions', userId));
      const s = { mutedUntil: cur.data()?.mutedUntil || ts0, kickedUntil: cur.data()?.kickedUntil || ts0, banned: !!cur.data()?.banned };
      const req = +minutes > 0 ? Math.min(60 * 24 * 30, Math.round(+minutes)) : 0;
      let detail = '';
      if (action === 'mute') { const m = req || 10; s.mutedUntil = Timestamp.fromMillis(Date.now() + m * MIN); detail = `${m} min`; }
      else if (action === 'unmute') s.mutedUntil = ts0;
      else if (action === 'kick') { const m = req || 30; s.kickedUntil = Timestamp.fromMillis(Date.now() + m * MIN); detail = `${m} min`; }
      else if (action === 'unkick') s.kickedUntil = ts0;
      else if (action === 'ban') s.banned = true;
      else if (action === 'unban') s.banned = false;
      else fail('bad_input', 'Unknown action.');
      await setDoc(doc(db, 'sanctions', userId), { ...s, by: this.uid, at: serverTimestamp() });
      await this.log(action, target, detail);
      const sanction = sanctionFrom(s);
      this.set(st => ({ members: st.members.map(m => m.id === userId ? { ...m, sanction } : m) }));
      return { sanction };
    },
  };

  async log(action, target, detail) {
    await addDoc(collection(db, 'modlog'), { adminUid: this.uid, adminName: this.name, action, targetUid: target?.id || null, targetName: target?.name || '', detail: detail || '', ts: serverTimestamp() }).catch(() => {});
    if (this.role === 'admin') this.loadLog().then(log => this.set({ log })).catch(() => {});
  }
  async loadLog() {
    const s = await getDocs(query(collection(db, 'modlog'), orderBy('ts', 'desc'), limit(50)));
    return s.docs.map(d => {
      const x = d.data({ serverTimestamps: 'estimate' });
      return { id: d.id, admin: { id: x.adminUid, name: x.adminName }, action: x.action, target: x.targetUid ? { id: x.targetUid, name: x.targetName } : null, detail: x.detail, ts: ms(x.ts) };
    });
  }

  /* ---------- pictures ----------
     Live: the phone shrinks the picture and sends it to the DDL website (php/chat-upload.php); the message only
     keeps its link. Then a chat full of photos stays light: a photo only loads when it scrolls into view.
     If the website can't take it (test version, no connection to the site), the old way is used: the shrunk picture
     is stored inside the message in Firestore (rules allow up to 400 KB). */
  async uploadImage(uri, maxChars = 380_000) {
    const { width, height } = await new Promise((res, rej) => Image.getSize(uri, (w, h) => res({ width: w, height: h }), rej))
      .catch(() => ({ width: 1000, height: 1000 }));
    if (!TEST_MODE && UPLOAD_URL) {
      try { return await this.uploadToSite(uri, width, height); } catch {}
    }
    let out = null;
    for (const [max, q] of [[1000, 0.6], [800, 0.45], [640, 0.35]]) {
      const resize = width >= height ? { width: Math.min(width, max) } : { height: Math.min(height, max) };
      const r = await manipulateAsync(uri, [{ resize }], { compress: q, format: SaveFormat.JPEG, base64: true });
      out = 'data:image/jpeg;base64,' + r.base64;
      if (out.length < maxChars) return out;
    }
    throw new Error('That picture is too large. Try another one.');
  }
  async uploadToSite(uri, width, height) {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) throw new Error('no token');
    const max = 1280;
    const resize = width >= height ? { width: Math.min(width, max) } : { height: Math.min(height, max) };
    const r = await manipulateAsync(uri, [{ resize }], { compress: 0.75, format: SaveFormat.JPEG });
    const form = new FormData();
    if (Platform.OS === 'web') form.append('image', await (await fetch(r.uri)).blob(), 'photo.jpg');
    else form.append('image', { uri: r.uri, name: 'photo.jpg', type: 'image/jpeg' });
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => ctl?.abort(), 30000);
    try {
      const res = await fetch(UPLOAD_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form, signal: ctl?.signal });
      const data = await res.json();
      if (!res.ok || !/^https:\/\/ddl-online\.com\/uploads\/chat\/[0-9A-Za-z-]+\.jpg$/.test(data?.url || '')) throw new Error('upload');
      return data.url;
    } finally { clearTimeout(timer); }
  }
}

export const chat = new ChatClient();

export function useChat() {
  const [s, setS] = useState(chat.state);
  useEffect(() => chat.subscribe(setS), []);
  return s;
}

export const isMuted = me => !!me?.sanction?.muted_until && me.sanction.muted_until > Date.now();
export const CAN_UPLOAD = true;

// Messages in a room that tag me and that I have not seen yet.
// Matches of mine on this platform that I have not seen in the Tournament chat yet.
export const newMatches = (st, platform) => (st.myMatches || []).filter(m => (m.platform || 'dartsmind') === platform && !st.seenMatches?.[m.match]).length;

export const mentionCount = (st, room) => (st.rooms[room] || []).filter(m =>
  m.user.id !== st.me?.id && m.ts > (st.read[room] || 0) && (m.mentions || []).some(x => x.id === st.me?.id)).length;

// The list of friendlies / swap / help for the platform the player is looking at.
export const listHere = (st, key) => {
  const list = st[key]?.[st.platform] || [];
  const hide = blockedSet(st);
  return hide.size ? list.filter(x => !x.user || !hide.has(x.user.id)) : list;
};
