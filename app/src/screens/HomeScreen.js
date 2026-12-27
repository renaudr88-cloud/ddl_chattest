// Main shell: bottom tabs + private chat overlay + member sheet. No navigation library needed.
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, Modal, Pressable, Linking, Platform, useWindowDimensions } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { chat, useChat, listHere, RAFFLE_PLATFORM, mentionCount, newMatches, visibleDms } from '../chat';
import { BlockedList } from './Report';
import { InstallBar, InstallGuide } from './Install';
import { PLATFORMS, platformInfo } from '../platforms';
import { Btn, Header, clock, showError, toast, PlatformLogo, RoomPicker, DartsmindName } from '../components';
import { OpenTournaments } from './Tournaments';
import { C, themed, useTheme, setTheme, THEMES, PALETTES, TEXT_SIZES, getTextSize, setTextSize } from '../theme';
import ChatScreen from './ChatScreen';
import MessagesScreen from './MessagesScreen';
import FriendliesScreen from './FriendliesScreen';
import HelpScreen from './HelpScreen';
import AdminScreen from './AdminScreen';
import MemberSheet from './MemberSheet';
import Welcome, { welcomeSeen } from './Welcome';
import MyDDLScreen from './MyDDLScreen';
import CareerScreen from './CareerScreen';
import ChannelsScreen, { ChannelBar, channelsHere } from './Channels';
import ChatList from './ChatList';
import { soundOn, setSound } from '../sound';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { pushStatus, pushOn, pushOff, pushBoot } from '../push';

const TABS = [
  ['chat', '#', 'Chat'],
  ['messages', '✉', 'Messages'],
  ['friendlies', '🎯', 'Friendlies'],
  ['myddl', '🏆', 'My DDL'],
  ['help', '?', 'Help'],
];

export default function HomeScreen() {
  const st = useChat();
  const [tab, setTab] = useState('chat');
  const [room, setRoom] = useState('list');     // chat tab: list (all chats) | general | tournament | ch:<id> (a chat room) | rooms (find rooms)
  const [dm, setDm] = useState(null);          // {room, other}
  const [admin, setAdmin] = useState(false);
  const [sheet, setSheet] = useState(null);    // user
  const [settings, setSettings] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [install, setInstall] = useState(false);
  const theme = useTheme();
  useEffect(() => { welcomeSeen().then(seen => { if (!seen) setWelcome(true); }); }, []);

  // Opened from the brackets on ddl-online.com: ...web.app/?dmn=<Dartsmind name> (or ?dm=<player id>)
  // → private chat with that player.
  useEffect(() => {
    const go = url => {
      // From a notification about an @tag: ?room=general:dartsmind → that chat.
      const r = /[?&]room=([^&#]+)/.exec(url || '');
      if (r) {
        let room = ''; try { room = decodeURIComponent(r[1]); } catch {}
        const [kind, plat] = room.split(':');
        if (Platform.OS === 'web') { try { window.history.replaceState(null, '', window.location.pathname); } catch {} }
        if (kind === 'ch' && plat) { setDm(null); setAdmin(false); setTab('chat'); setRoom(room); return; }
        if (PLATFORMS.some(x => x.key === plat) && ['general', 'tournament', 'premier', 'raffle'].includes(kind)) {
          chat.setPlatform(plat); setDm(null); setAdmin(false); setTab('chat'); setRoom(kind);
        }
        return;
      }
      const m = /[?&]dm=(\d+)/.exec(url || '');
      const n = /[?&]dmn=([^&#]+)/.exec(url || '');
      if (!m && !n) return;
      const p = /[?&]p=([a-z]+)/.exec(url)?.[1];
      if (Platform.OS === 'web') { try { window.history.replaceState(null, '', window.location.pathname); } catch {} }
      chat.setPlatform(p && PLATFORMS.some(x => x.key === p) ? p : 'dartsmind');   // tournaments are on Dartsmind
      let name = null;
      try { name = n && decodeURIComponent(n[1].replace(/\+/g, ' ')); } catch {}
      const plan = Number(/[?&]plan=(\d+)/.exec(url)?.[1] || 0);   // from the league page: plan this league match
      chat.requestHere('dm.player', { ...(m ? { id: m[1] } : { dartsmind: name }), platform: p || 'dartsmind' })
        .then(r => { setSheet(null); setAdmin(false); setDm({ ...r, plan: plan || null }); }).catch(showError);
    };
    Linking.getInitialURL().then(go).catch(() => {});
    const sub = Linking.addEventListener('url', e => go(e.url));
    return () => sub.remove();
  }, []);

  if (st.blocked) {
    const banned = st.blocked.reason === 'banned';
    return (
      <View style={styles.gate}>
        <Image source={require('../../assets/ddl-logo.png')} style={{ width: 88, height: 88, borderRadius: 14 }} />
        <Text style={styles.gateTitle}>{banned ? 'You are banned' : 'You were kicked'}</Text>
        <Text style={styles.gateTxt}>{banned ? 'An admin has banned this account from the DDL chat. Contact DDL staff if you think this is a mistake.'
          : `An admin removed you from the chat. You can come back at ${clock(st.blocked.until)}.`}</Text>
        {!banned && <Btn kind="pri" title="Try again" onPress={() => { chat.set({ blocked: null }); chat.connect(); }} />}
        <Btn title="Log out" onPress={() => chat.logout()} />
      </View>
    );
  }

  const openDM = (room, other, back = 'messages') => { setSheet(null); setAdmin(false); setDm({ room, other, back }); };
  const chatWith = async user => {
    try { const r = await chat.requestHere('dm.open', { userId: user.id }); openDM(r.room, r.other); } catch (e) { showError(e); }
  };
  // Challenge from the player card: a private message inviting them to a friendly, then open that chat.
  const challenge = async user => {
    const r = await chat.requestHere('dm.open', { userId: user.id });
    await chat.request('send', { room: r.room, text: `🎯 Friendly challenge! Fancy a game? Reply here and we'll set it up.` });
    openDM(r.room, r.other);
  };
  // onUser(user, true) jumps straight into a private chat; onUser(user) opens the player card
  const onUser = (user, direct) => (direct ? chatWith(user) : setSheet(user));
  const isAdmin = st.me?.role === 'admin';
  const here = platformInfo(st.platform);
  // Per platform: unread private chats, and open help questions for staff
  const unreadOn = p => visibleDms(st).filter(d => d.platform === p && chat.unread(d)).length;
  const openHelpOn = p => isAdmin ? (st.help[p] || []).filter(h => h.status === 'open').length : 0;
  const unreadDMs = unreadOn(st.platform);
  // Web: "(3) DDL Chat" in the browser tab when something is waiting for me.
  const waiting = PLATFORMS.reduce((n, p) => n + unreadOn(p.key), 0) + (st.noticesUnread || 0)
    + PLATFORMS.reduce((n, p) => n + ['general', 'tournament', 'premier', 'raffle'].reduce((k, r) => k + mentionCount(st, `${r}:${p.key}`), 0), 0);
  if (Platform.OS === 'web' && typeof document !== 'undefined') document.title = (waiting ? `(${waiting}) ` : '') + 'DDL Chat';
  const openHelp = openHelpOn(st.platform);
  const switchPlatform = p => { setDm(null); chat.setPlatform(p); };

  const headerRight = (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
      <Text style={{ color: C.barMuted, fontSize: 12 }}>{st.online} online</Text>
      {isAdmin && <TouchableOpacity onPress={() => setAdmin(true)} style={styles.staffBtn}><Text style={styles.staffTxt}>STAFF{st.reports?.length ? ` · 🚩${st.reports.length}` : ''}</Text></TouchableOpacity>}
      <TouchableOpacity onPress={() => setSettings(true)} hitSlop={8} accessibilityLabel="Settings"><Text style={{ color: C.white, fontSize: 20 }}>⚙</Text></TouchableOpacity>
    </View>
  );

  // A phone turned sideways (landscape): little height, so the install and notification bars stay away.
  const { width: winW, height: winH } = useWindowDimensions();
  const flat = winW > winH && winH < 600;
  // Career Mode beta testers get a Career tab (after My DDL).
  // Career tab: players with a career, and everyone who may start one (Career Mode open for everyone)
  const tabs = st.career?.tester || st.career?.canStart ? [...TABS.slice(0, 4), ['career', '💼', 'Career'], ...TABS.slice(4)] : TABS;
  let body;
  // An open chat fills the screen (like WhatsApp): no platform switch, install bar or bottom tabs; ‹ goes back.
  let fullChat = !!dm;
  if (dm) body = <ChatScreen room={dm.room} title={dm.other.name} subtitle={`Private chat · ${platformInfo(dm.room.split(':')[1]).name}${dm.other.role === 'admin' ? ' · DDL staff' : ''}`} onBack={() => { setTab(dm.back || 'messages'); setDm(null); }} onUser={onUser}
    other={dm.other} initialPlan={dm.plan} key={dm.room + (dm.plan || '')}
    below={dm.room.split(':')[1] === 'dartsmind' && <DartsmindBar other={dm.other} />} />;
  else if (admin) body = <AdminScreen onBack={() => setAdmin(false)} onUser={setSheet} startTab={admin === 'reports' || admin === 'members' ? admin : undefined} />;
  else if (tab === 'chat') {
    // The Chat tab opens on a list of every chat (like WhatsApp); tap one to open it, ‹ goes back to the list.
    // Premier League and Raffles chats are no longer shown (staff can make a chat room for them instead).
    const isHidden = k => !!st.hidden?.[`${k}:${st.platform}`];
    const hide = (k, label) => isHidden(k) ? '🙈 ' + label : label;
    const hasTournament = isAdmin || !isHidden('tournament');
    const chans = channelsHere(st);
    const myChans = chans.filter(c => c.my === 'member');
    const chan = room.startsWith('ch:') ? chans.find(c => 'ch:' + c.id === room && (c.my === 'member' || isAdmin)) : null;
    const known = room === 'list' || room === 'rooms' || room === 'general' || (room === 'tournament' && hasTournament) || !!chan;
    const r = known ? room : 'list';
    const roomsBadge = chans.filter(c => c.my === 'invited').length + (isAdmin ? chans.reduce((n, c) => n + c.members.filter(m => m.s === 'pending').length, 0) : 0);
    const back = () => setRoom('list');
    const fixed = [
      { key: 'general', room: `general:${st.platform}`, label: 'General', icon: '💬', sub: `${here.name} community` },
      ...(hasTournament ? [{ key: 'tournament', room: `tournament:${st.platform}`, label: hide('tournament', 'Tournament'), icon: '🏆',
        sub: 'Draws, results, who plays next', badge: newMatches(st, st.platform) }] : []),
    ];
    const roomList = [
      ...myChans.map(c => ({ key: 'ch:' + c.id, room: 'ch:' + c.id, label: c.name, icon: c.emoji || '💬', sub: c.desc || 'Chat room' })),
      ...(chan && chan.my !== 'member' ? [{ key: 'ch:' + chan.id, room: 'ch:' + chan.id, label: chan.name, icon: chan.emoji || '💬', sub: 'Staff view' }] : []),
    ];
    const info = {
      general: ['General chat', `${here.name} community. Keep it friendly.`],
      tournament: ['Tournament', `${here.name} tournaments: draws, results, who plays next.`],
      rooms: ['Chat rooms', 'Join a room, or open one of yours.'],
    }[r] || (chan ? [chan.name, chan.desc || 'Chat room'] : ['Chat', `${here.name} community`]);
    if (r === 'list') {
      body = <ChatList header={<Header title="Chat" subtitle={`${here.name} community`} right={headerRight} />}
        fixed={fixed} rooms={roomList} invites={roomsBadge} onOpen={setRoom} onDiscover={() => setRoom('rooms')} />;
    } else if (r === 'rooms') {
      body = <ChannelsScreen staff={isAdmin} onOpen={id => setRoom('ch:' + id)} header={<Header title={info[0]} subtitle={info[1]} onBack={back} right={headerRight} />} />;
    } else if (chan) {
      fullChat = true;
      body = <ChatScreen key={r} room={r} title={info[0]} subtitle={info[1]} onBack={back} onUser={onUser}
        channel={chan} onChannelDeleted={back}
        below={<ChannelBar c={chan} staff={isAdmin} onLeft={back} />} />;
    } else {
      fullChat = true;
      body = <ChatScreen key={r + st.platform} room={`${r}:${st.platform}`} title={info[0]} subtitle={info[1]} onBack={back} onUser={onUser}
        below={<>{r === 'tournament' && st.me?.id?.startsWith('ddl-') && <OpenTournaments staff={isAdmin} platform={st.platform} />}
          {r === 'tournament' && <MyMatches onOpen={openDM} platform={st.platform} />}</>} />;
    }
  }
  else if (tab === 'messages') body = <MessagesScreen onOpen={openDM} />;
  else if (tab === 'friendlies') body = <FriendliesScreen onOpenDM={openDM} onUser={onUser} />;
  else if (tab === 'myddl') body = <MyDDLScreen onOpenDM={(room, other) => openDM(room, other, 'myddl')} />;
  else if (tab === 'career') body = <CareerScreen />;
  else body = <HelpScreen onOpenDM={openDM} />;

  return (
    <View style={{ flex: 1, backgroundColor: C.navy }}>
      {!admin && !fullChat && (
        <View style={styles.platBar} accessibilityRole="tablist">
          {PLATFORMS.map(p => {
            const on = st.platform === p.key;
            const dot = !on && (unreadOn(p.key) + openHelpOn(p.key)) > 0;
            return (
              <TouchableOpacity key={p.key} onPress={() => switchPlatform(p.key)} style={[styles.plat, on && styles.platOn]}
                accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={p.name}>
                <PlatformLogo platform={p} size={24} />
                <Text style={[styles.platTxt, on && { color: C.white }]}>{p.name}</Text>
                {dot && <View style={styles.platDot} />}
              </TouchableOpacity>);
          })}
        </View>
      )}
      {!fullChat && !admin && !flat && <InstallBar onOpen={() => setInstall(true)} />}
      {!fullChat && !admin && !flat && <PushBar me={st.me} />}
      {!fullChat && !admin && isAdmin && st.reports?.length > 0 && (
        <TouchableOpacity style={styles.reportBar} onPress={() => setAdmin('reports')} accessibilityRole="button">
          <Text style={styles.reportTxt}>🚩 {st.reports.length} report{st.reports.length === 1 ? '' : 's'} from players waiting</Text>
          <Text style={styles.reportTxt}>Review ›</Text>
        </TouchableOpacity>)}
      <View style={{ flex: 1 }}>{body}</View>
      {!fullChat && !admin && (
        <View style={styles.tabs}>
          {tabs.map(([k, ic, label]) => {
            const badge = k === 'career' ? (st.career?.unread || 0) + (st.career?.offers?.length || 0) + (st.career?.club?.offers?.length || 0) + (st.tour?.tour?.my ? 1 : 0) : k === 'myddl' ? (st.checkinDue || []).length : k === 'messages' ? unreadDMs + (st.noticesUnread || 0) : k === 'help' && isAdmin ? openHelp
              : k === 'chat' ? (isAdmin ? (st.raffle?.requests || []).filter(x => x.status === 'pending').length : 0)
                + ['general', 'tournament', 'premier', 'raffle'].reduce((n, r) => n + mentionCount(st, `${r}:${st.platform}`), 0) + newMatches(st, st.platform)
                + channelsHere(st).reduce((n, c) => n + (c.my === 'member' ? mentionCount(st, 'ch:' + c.id) : 0) + (c.my === 'invited' ? 1 : 0)
                  + (isAdmin ? c.members.filter(m => m.s === 'pending').length : 0), 0) : 0;
            const on = tab === k;
            return (
              <TouchableOpacity key={k} style={styles.tab} onPress={() => { if (k === 'chat' && tab === 'chat' && !dm) setRoom('list'); setTab(k); }} accessibilityLabel={label}>
                <Text style={[styles.tabIc, on && { color: C.orange }]}>{ic}</Text>
                <Text style={[styles.tabTxt, on && { color: C.white }]}>{label}</Text>
                {badge > 0 && <View style={styles.badge}><Text style={styles.badgeTxt}>{badge}</Text></View>}
              </TouchableOpacity>);
          })}
        </View>
      )}
      {sheet && <MemberSheet user={sheet} onClose={() => setSheet(null)} onChat={chatWith} onChallenge={challenge} />}
      <Settings visible={settings} theme={theme} me={st.me} onClose={() => setSettings(false)} onModeration={() => { setSettings(false); setAdmin('members'); }}
        onHelp={() => { setSettings(false); setWelcome(true); }} onInstall={() => { setSettings(false); setInstall(true); }} />
      <InstallGuide visible={install} onClose={() => setInstall(false)} />
      <Welcome visible={welcome} onClose={() => setWelcome(false)} />
    </View>
  );
}

// Tournament chat: "Your match: vs ..." for every open match of mine in the brackets on ddl-online.com,
// with a button straight to a private chat (where the Dartsmind name is ready to copy).
function MyMatches({ onOpen, platform }) {
  const st = useChat();
  const list = (st.myMatches || []).filter(m => (m.platform || 'dartsmind') === platform);
  useEffect(() => { chat.pollMatches(); }, []);   // fresh when the Tournament chat opens (also every 3 minutes, chat.js)
  const ids = list.map(m => m.match).join(',');
  useEffect(() => { if (ids) chat.seeMatches(ids.split(',')); }, [ids]);   // seen here: no more red dot
  const open = async m => {
    try { const r = await chat.request('dm.player', { id: m.opponent.id, platform }); onOpen(r.room, { ...r.other, ...m.opponent }); }
    catch (e) { showError(e); }
  };
  return list.map(m => (
    <View key={m.match} style={styles.match}>
      <View style={{ flex: 1 }}>
        <Text style={styles.matchSub} numberOfLines={1}>🏆 {m.tournament}{m.round ? ` · Round ${m.round}` : ''}</Text>
        <Text style={styles.matchTxt} numberOfLines={1}>Your match: vs <Text style={{ fontWeight: '900' }}>{m.opponent.name}</Text></Text>
      </View>
      <TouchableOpacity onPress={() => open(m)} style={styles.copyBtn} accessibilityRole="button" accessibilityLabel={'Message ' + m.opponent.name}>
        <Text style={styles.copyTxt}>Message</Text>
      </TouchableOpacity>
    </View>));
}

// Private chat on Dartsmind: the other player's Dartsmind name, ready to copy (to invite them in Dartsmind).
export function DartsmindBar({ other }) {
  const [name, setName] = useState(other.dartsmind);
  useEffect(() => {
    if (name !== undefined || !String(other.id).startsWith('ddl-')) return;
    chat.request('player.get', { id: other.id }).then(r => setName(r.user.dartsmind || null)).catch(() => setName(null));
  }, [other.id]);
  if (!name) return null;
  const copy = async () => {
    try { await Clipboard.setStringAsync(name); toast(`Copied: ${name}`); } catch { toast('Could not copy. Name: ' + name, true); }
  };
  return (
    <View style={styles.dmBar}>
      <View style={{ flex: 1, minWidth: 0 }}><DartsmindName name={name} size={22} bold style={styles.dmName} /></View>
      <TouchableOpacity onPress={copy} style={styles.copyBtn} accessibilityRole="button" accessibilityLabel={'Copy Dartsmind name ' + name}>
        <Text style={styles.copyTxt}>Copy</Text>
      </TouchableOpacity>
    </View>
  );
}

// Settings: sound on or off (a ping for private messages, @tags and website notifications).
// Phone/computer notifications from the DDL website (tournament reminders, check-in, reserve spots…), via DDL Chat.
function usePush(me) {
  const [status, setStatus] = useState(null);   // on | off | blocked | homescreen | unsupported
  const ddl = !!me?.id?.startsWith('ddl-');
  useEffect(() => { if (ddl) { pushBoot(); pushStatus().then(setStatus); } }, [ddl]);
  useEffect(() => { if (status) chat.pushOn = status === 'on'; }, [status]);   // for the staff usage numbers
  return [ddl ? status : 'unsupported', setStatus];
}
const PUSH_TEXT = {
  on: 'On for this device: DDL notifications arrive even when the chat is closed.',
  off: 'Tournament reminders, check-in alerts and reserve spots on this device, even when the chat is closed.',
  blocked: 'Blocked in your browser. Allow notifications for this site in the browser settings.',
  homescreen: 'iPhone: tap Share → "Add to Home Screen", open DDL Chat from there, then turn this on.',
};
function PushSwitch({ me }) {
  const [status, setStatus] = usePush(me);
  const [busy, setBusy] = useState(false);
  if (!status || status === 'unsupported') return null;
  const on = status === 'on';
  const flip = async () => {
    if (status === 'blocked' || status === 'homescreen') return;
    setBusy(true);
    try {
      if (on) { await pushOff(); toast('Notifications off for this device.'); }
      else { await pushOn(); toast('Notifications on. 🔔'); }
      setStatus(await pushStatus());
    } catch (e) { showError(e); setStatus(await pushStatus()); }
    setBusy(false);
  };
  return (
    <TouchableOpacity onPress={flip} disabled={busy} style={[styles.switchRow, busy && { opacity: 0.5 }]} accessibilityRole="switch" accessibilityState={{ checked: on }}>
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>Notifications</Text>
        <Text style={{ color: C.muted, fontSize: 13 }}>{PUSH_TEXT[status]}</Text>
        {on && <Text style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>Also turned on at ddl-online.com? Then you get each one twice: switch one off.</Text>}
      </View>
      <View style={[styles.switch, on && styles.switchOn]}><View style={[styles.knob, on && { alignSelf: 'flex-end' }]} /></View>
    </TouchableOpacity>
  );
}
// A one-time bar inviting players to turn notifications on.
const PUSH_BAR_KEY = 'ddl-chat-pushbar';
function PushBar({ me }) {
  const [status, setStatus] = usePush(me);
  const [hide, setHide] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { AsyncStorage.getItem(PUSH_BAR_KEY).then(v => setHide(v === '1')).catch(() => setHide(false)); }, []);
  if (hide || status !== 'off') return null;   // iPhone not on the home screen yet: the install bar explains that first
  const close = () => { setHide(true); AsyncStorage.setItem(PUSH_BAR_KEY, '1').catch(() => {}); };
  const turnOn = async () => {
    setBusy(true);
    try { await pushOn(); toast('Notifications on. 🔔'); setStatus('on'); close(); }
    catch (e) { showError(e); setStatus(await pushStatus()); }
    setBusy(false);
  };
  return (
    <View style={styles.pushBar}>
      <Text style={styles.pushTxt}>🔔 {status === 'homescreen' ? PUSH_TEXT.homescreen : 'Get DDL reminders on this device: check-in, reserve spots, your matches.'}</Text>
      {status === 'off' && <Btn small kind="pri" title="Turn on" loading={busy} onPress={turnOn} />}
      <TouchableOpacity onPress={close} accessibilityLabel="Close" style={{ padding: 6 }}><Text style={{ color: C.muted, fontSize: 18 }}>✕</Text></TouchableOpacity>
    </View>
  );
}

function SoundSwitch() {
  const [on, setOn] = useState(soundOn());
  const flip = () => { setSound(!on); setOn(!on); };
  return (
    <TouchableOpacity onPress={flip} style={styles.switchRow} accessibilityRole="switch" accessibilityState={{ checked: on }}>
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>Sound</Text>
        <Text style={{ color: C.muted, fontSize: 13 }}>A ping for private messages, @tags and DDL notifications</Text>
      </View>
      <View style={[styles.switch, on && styles.switchOn]}><View style={[styles.knob, on && { alignSelf: 'flex-end' }]} /></View>
    </TouchableOpacity>
  );
}

// Settings: app background (DDL blue or white) + log out. The choice is saved on the phone.
function Settings({ visible, theme, me, onClose, onModeration, onHelp, onInstall }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.sheetTitle}>Settings</Text>
          <Text style={{ color: C.muted, fontSize: 14 }}>
            Logged in as <Text style={{ color: C.fg, fontWeight: '800' }}>{me?.name}</Text>
            {me?.role === 'admin' ? ' · DDL staff' : ' · player'}
          </Text>
          {me?.role === 'admin' && <Btn kind="pri" title="Moderation (mute, kick, ban)" onPress={onModeration} />}
          <Text style={styles.label}>App background</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {THEMES.map(([key, label]) => {
              const p = PALETTES[key], on = theme === key;
              return (
                <TouchableOpacity key={key} onPress={() => setTheme(key)} style={[styles.option, on && styles.optionOn]}
                  accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={label}>
                  <View style={[styles.swatch, { backgroundColor: p.bg, borderColor: p.line }]}>
                    <View style={{ height: 12, backgroundColor: p.navy, borderBottomWidth: 2, borderBottomColor: p.orange }} />
                    <View style={[styles.swBubble, { backgroundColor: p.bubble }]} />
                    <View style={[styles.swBubble, { backgroundColor: p.mine, alignSelf: 'flex-end', width: '45%' }]} />
                  </View>
                  <Text style={[styles.optionTxt, on && { color: C.orangeSoft }]}>{on ? '● ' : ''}{label}</Text>
                </TouchableOpacity>);
            })}
          </View>
          <Text style={styles.label}>Text size</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {TEXT_SIZES.map(([k, label]) => {
              const on = getTextSize() === k;
              return (
                <TouchableOpacity key={k} onPress={() => setTextSize(k)} style={[styles.option, { alignItems: 'center', paddingVertical: 10 }, on && styles.optionOn]}
                  accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={'Text size ' + label}>
                  <Text style={{ color: on ? C.orangeSoft : C.fg, fontWeight: '800', fontSize: Math.round(15 * Number(k)) }}>Aa</Text>
                  <Text style={[styles.optionTxt, on && { color: C.orangeSoft }]}>{label}</Text>
                </TouchableOpacity>);
            })}
          </View>
          <SoundSwitch />
          <PushSwitch me={me} />
          <BlockedList />
          <Btn title="📲 Install DDL Chat on this device" onPress={onInstall} />
          <Btn title="How the chat works" onPress={onHelp} />
          <Btn title="Log out" onPress={() => { onClose(); chat.logout(); }} />
          <Btn title="Close" kind="ghost" onPress={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = themed(C => ({
  match: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.orange + '22', borderBottomWidth: 1, borderBottomColor: C.orange },
  matchSub: { color: C.muted, fontSize: 12 },
  matchTxt: { color: C.fg, fontSize: 15 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pushBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: C.navy2, borderBottomWidth: 2, borderBottomColor: C.orange },
  pushTxt: { color: C.white, fontSize: 13, flex: 1 },
  reportBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 9, backgroundColor: C.bad },
  reportTxt: { color: C.white, fontWeight: '800', fontSize: 13 },
  switch: { width: 52, height: 30, borderRadius: 15, backgroundColor: C.line, padding: 3, justifyContent: 'center' },
  switchOn: { backgroundColor: C.orange },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#fff' },
  dmBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.navy2 },
  dmBarTxt: { color: C.white, fontSize: 14, flex: 1 },
  dmName: { color: C.white, fontSize: 15 },
  copyBtn: { backgroundColor: C.orange, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 6 },
  copyTxt: { color: C.white, fontWeight: '900', fontSize: 13 },
  platBar: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8, backgroundColor: C.navy },
  plat: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 8, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.12)' },
  platOn: { borderColor: C.orange, backgroundColor: C.navy2 },
  platTxt: { color: C.barMuted, fontWeight: '800', fontSize: 15, letterSpacing: 0.5 },
  platDot: { position: 'absolute', top: 6, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: C.orange },
  tabs: { flexDirection: 'row', backgroundColor: C.navy, borderTopWidth: 1, borderTopColor: C.line, paddingBottom: 6 },
  tab: { flex: 1, alignItems: 'center', paddingTop: 8, paddingBottom: 4 },
  tabIc: { color: C.barMuted, fontSize: 18, fontWeight: '900' },
  tabTxt: { color: C.barMuted, fontSize: 11, fontWeight: '700', marginTop: 2 },
  badge: { position: 'absolute', top: 2, right: '22%', backgroundColor: C.orange, borderRadius: 9, minWidth: 18, paddingHorizontal: 5, alignItems: 'center' },
  badgeTxt: { color: C.white, fontSize: 11, fontWeight: '800' },
  staffBtn: { backgroundColor: C.orange, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  staffTxt: { color: C.white, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  scrim: { flex: 1, backgroundColor: 'rgba(1,10,30,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.panel, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 34, gap: 14 },
  sheetTitle: { color: C.fg, fontSize: 22, fontWeight: '900', textTransform: 'uppercase' },
  label: { color: C.muted, fontSize: 12, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' },
  option: { flex: 1, borderWidth: 2, borderColor: C.line, borderRadius: 14, padding: 10, gap: 8, alignItems: 'center' },
  optionOn: { borderColor: C.orange },
  optionTxt: { color: C.fg, fontWeight: '700' },
  swatch: { width: '100%', height: 84, borderRadius: 8, borderWidth: 1, overflow: 'hidden', gap: 6 },
  swBubble: { height: 14, width: '60%', borderRadius: 7, marginHorizontal: 8 },
  gate: { flex: 1, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 },
  gateTitle: { color: C.white, fontSize: 28, fontWeight: '900', textTransform: 'uppercase' },
  gateTxt: { color: C.barMuted, textAlign: 'center', fontSize: 15, lineHeight: 22 },
}));
