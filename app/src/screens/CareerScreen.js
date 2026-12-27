// Career Mode in the app: the same Career hub as career.php on ddl-online.com, with the Career Tour (CareerTour.js).
// Everything comes from php/chat-career.php, which runs the website's own Career code (same rules, same data).
// Parts: Overview, Inbox, Contract (offers, sign, negotiate, mood, mission), Club, Agent, XP and The Oche Times.
import { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, Modal, Pressable, TouchableOpacity, ActivityIndicator, Image, PanResponder, Linking, TextInput, Share } from 'react-native';
import { chat, useChat } from '../chat';
import { Header, Btn, Empty, RoomPicker, toast, showError, s as ui } from '../components';
import { C, themed } from '../theme';
import { hasBad } from '../filter';
import CareerTour from './CareerTour';

const site = path => Linking.openURL('https://ddl-online.com/' + path);

export default function CareerScreen() {
  const st = useChat();
  const d = st.career?.tester ? st.career : null;
  const [part, setPart] = useState('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);       // key of the button that is working
  const [sign, setSign] = useState(null);       // offer being signed
  const [neg, setNeg] = useState(null);         // offer being negotiated
  const scroll = useRef(null);

  const load = async () => {
    setLoading(true); setError(null);
    try { await chat.request('career.get'); } catch (e) { setError(e.message); }
    setLoading(false);
  };
  useEffect(() => { if (!st.career || Date.now() - (st.career.got || 0) > 60_000) load(); }, []);
  // the Career Tour too (for the badge and the banner on the Overview)
  useEffect(() => { if (d && (!st.tour || Date.now() - (st.tour.got || 0) > 60_000)) chat.request('tour.get').catch(() => {}); }, [!!d]);
  const [agree, setAgree] = useState(false);
  const begin = async () => { setBusy('begin'); try { const r = await chat.request('career.begin'); toast(r.message || 'Your career has started!'); } catch (e) { showError(e); } setBusy(null); };
  // Inbox opened: everything in it is read now (like on the website).
  useEffect(() => { if (part === 'inbox' && d?.unread) chat.request('career.do', { action: 'read' }).catch(() => {}); }, [part, d?.unread]);

  const go = p => { setPart(p); scroll.current?.scrollTo?.({ y: 0, animated: false }); };
  const act = async (key, body, after) => {
    setBusy(key);
    try { const r = await chat.request('career.do', body); if (r.message) toast(r.message); after?.(); }
    catch (e) { showError(e); }
    setBusy(null);
  };

  const parts = d ? [
    ['overview', 'Overview'],
    ['tour', '🏆 Career Tour', st.tour?.tour?.my ? 1 : 0],
    ['story', 'Story', d.story?.mine ? 0 : 1],
    ['inbox', 'Inbox', part === 'inbox' ? 0 : d.unread],
    ['contract', 'Contract', d.offers.length],
    ['club', 'Club', d.club?.offers.length || 0],
    ['agent', 'Agent'],
    ['xp', 'XP'],
    ['news', 'Oche Times'],
  ] : [];

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Header title="Career" subtitle="Career Mode"
        right={<TouchableOpacity onPress={load} style={{ padding: 6 }} accessibilityLabel="Refresh">
          {loading ? <ActivityIndicator color={C.orange} /> : <Text style={{ color: C.white, fontSize: 20 }}>↻</Text>}</TouchableOpacity>} />
      {d && <RoomPicker rooms={parts} value={part} onChange={go} />}
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 40 }}>
        {!d && (error ? <View style={ui.card}><Text style={{ color: C.fg }}>{error}</Text><Btn kind="pri" title="Try again" onPress={load} /></View>
          : st.career && !st.career.tester ? (st.career.canStart
            ? <View style={[ui.card, { gap: 10 }]}>
                <Kicker text="Career Mode" />
                <Text style={styles.h2}>Start your career</Text>
                <Text style={styles.p}>Your darts career on the DDL: levels, sponsor contracts, a club, an agent, your own story, and the Career Tour: weekly tournaments against 250 virtual players, from the Café to the Worlds.</Text>
                <Text style={styles.small}>Career Mode is optional. Not starting changes nothing for your league or tournaments.</Text>
                <TouchableOpacity onPress={() => setAgree(!agree)} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }} accessibilityRole="checkbox" accessibilityState={{ checked: agree }}>
                  <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.orange, alignItems: 'center', justifyContent: 'center', backgroundColor: agree ? C.orange : 'transparent' }}>{agree && <Text style={{ color: C.white, fontWeight: '900' }}>✓</Text>}</View>
                  <Text style={[styles.p, { flex: 1 }]}>I want to start my career.</Text>
                </TouchableOpacity>
                <Btn kind="pri" title="Start my career" disabled={!agree} loading={busy === 'begin'} onPress={begin} />
              </View>
            : <View style={ui.card}><Text style={styles.h2}>Career Mode</Text>
            <Text style={styles.p}>Career Mode is not open for you yet.</Text></View>)
          : <ActivityIndicator color={C.orange} size="large" style={{ marginTop: 40 }} />)}
        {d && <>
          {part !== 'tour' && <Hero d={d} big={part === 'overview'} onSponsor={() => go('contract')} />}
          {part === 'tour' && <CareerTour />}
          {part === 'overview' && <TourBanner t={st.tour} onPress={() => go('tour')} />}
          {part === 'overview' && <Overview d={d} go={go} act={act} busy={busy} />}
          {part === 'story' && <Story d={d} act={act} busy={busy} />}
          {part === 'inbox' && <Inbox d={d} act={act} busy={busy} />}
          {part === 'contract' && <Contract d={d} act={act} busy={busy} onSign={setSign} onNeg={setNeg} />}
          {part === 'club' && <Club d={d} act={act} busy={busy} />}
          {part === 'agent' && <Agent d={d} act={act} busy={busy} />}
          {part === 'xp' && <XP d={d} />}
          {part === 'news' && <News d={d} />}
          <Text style={styles.foot}>In-game contracts and clubs – not real sponsorship deals. The full guide is on ddl-online.com.</Text>
          <Btn title="Open the Career guide on the website" onPress={() => site('career.php?tab=guide')} />
        </>}
      </ScrollView>
      {sign && <SignSheet o={sign} me={d?.me} onClose={() => setSign(null)}
        onSign={strokes => act('sign', { action: 'sign', offer: sign.id, strokes }, () => setSign(null))} busy={busy === 'sign'} />}
      {neg && <NegSheet o={neg} d={d} onClose={() => setNeg(null)}
        onAsk={ask => act('neg', { action: 'negotiate', offer: neg.id, ask }, () => setNeg(null))} busy={busy === 'neg'} />}
    </View>
  );
}

/* ------------------------------------------------------------------ Career Tour banner on the Overview */
function TourBanner({ t, onPress }) {
  const T = t?.tester ? t.tour : null, my = T?.my;
  return <TouchableOpacity onPress={onPress} style={styles.tourBan} accessibilityRole="button" accessibilityLabel="Open the Career Tour">
    <Kicker text={'Career Tour' + (T ? ' · ' + T.stageName : '')} color="#FF9A3C" />
    <Text style={styles.tourBanName}>{T ? T.name : 'Play the virtual tour'}</Text>
    <Text style={styles.tourBanSmall}>{my ? `Your next match: ${my.opp?.name || 'your opponent'} · bot level ${my.level} · first to ${my.firstTo} · ${T.left}`
      : T && T.status === 'open' ? 'Waiting for the other matches in your tournament' : T ? 'Tournament finished · the next one starts on Monday'
      : 'Weekly tournaments against 250 virtual players · from the Café to the Worlds'}</Text>
    <View style={styles.tourBanBtn}><Text style={styles.tourBanBtnTxt}>{my ? 'Play your match →' : 'Open the Career Tour →'}</Text></View>
  </TouchableOpacity>;
}

/* ------------------------------------------------------------------ small pieces */
// Section label: plain uppercase in the accent colour with a short line on each side.
function Kicker({ text, color = C.orange, style }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>
    <View style={[styles.kLine, { backgroundColor: color }]} />
    <Text style={[styles.kicker, { color }]}>{text}</Text>
    <View style={[styles.kLine, { backgroundColor: color }]} />
  </View>;
}
function Card({ title, right, children, style }) {
  return <View style={[ui.card, style]}>
    {(title || right) && <View style={styles.cardHead}>
      {!!title && <Text style={styles.h2}>{title}</Text>}
      {!!right && <Text style={styles.small}>{right}</Text>}
    </View>}
    {children}
  </View>;
}
// A sponsor logo on a white plate (logos are made for a light background; a few white ones get a dark plate).
function SponsorLogo({ sp, h = 40, w = 130 }) {
  if (!sp) return null;
  if (!sp.logo) return <View style={[styles.plate, { height: h + 8, backgroundColor: sp.color, paddingHorizontal: 10 }]}>
    <Text style={{ color: '#fff', fontWeight: '900', fontSize: 15 }}>{sp.name}</Text></View>;
  return <View style={[styles.plate, { height: h + 8, width: w + 12 }, sp.dark && { backgroundColor: C.navy }]}>
    <Image source={{ uri: sp.logo }} style={{ width: w, height: h }} resizeMode="contain" accessibilityLabel={sp.name} />
  </View>;
}
function ClubLogo({ club, size = 40 }) {
  if (!club) return null;
  if (club.logo) return <Image source={{ uri: club.logo }} style={{ width: size, height: size }} resizeMode="contain" accessibilityLabel={club.name} />;
  return <View style={{ width: size, height: size, borderRadius: size * 0.25, backgroundColor: club.c1, borderWidth: 2, borderColor: club.c2, alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ color: '#fff', fontWeight: '900', fontSize: size * 0.34 }}>{club.short}</Text></View>;
}
function AgentAvatar({ a, size = 44 }) {
  return <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: a.color, alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ color: '#fff', fontWeight: '900', fontSize: size * 0.36 }}>{a.ini}</Text></View>;
}
function Bar({ pct, color = C.orange, h = 8 }) {
  return <View style={{ height: h, borderRadius: h, backgroundColor: C.line, overflow: 'hidden' }}>
    <View style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', backgroundColor: color }} /></View>;
}
function Stat({ big, small }) {
  return <View style={styles.stat}><Text style={styles.statBig}>{big}</Text><Text style={styles.statSmall}>{small}</Text></View>;
}
function Cta({ icon, text, onPress, warn }) {
  return <TouchableOpacity onPress={onPress} style={[styles.cta, warn && { backgroundColor: 'rgba(224,82,82,0.14)', borderColor: C.bad }]} accessibilityRole="button">
    <Text style={styles.ctaTxt}>{icon} {text}</Text><Text style={[styles.ctaTxt, { color: C.orange }]}>›</Text></TouchableOpacity>;
}
// The answer buttons under an inbox message (or the answer already given).
function Answer({ a, act, busy }) {
  if (!a) return null;
  if (a.ans) return <Text style={styles.small}>Your answer: <Text style={{ fontWeight: '800', color: C.fg }}>{a.ansText}</Text></Text>;
  if (a.closed) return null;
  return <View style={{ gap: 6, marginTop: 4 }}>
    <Text style={[styles.p, { fontWeight: '800' }]}>{a.q}</Text>
    <View style={ui.row}>{a.opts.map(([k, t]) =>
      <Btn key={k} small kind={k === 'b' ? 'pri' : 'default'} title={t} loading={busy === 'r' + a.msg + k}
        onPress={() => act('r' + a.msg + k, { action: 'reply', msg: a.msg, choice: k })} />)}</View>
  </View>;
}
function Mood({ m, full, name }) {
  if (!m) return null;
  return <View style={{ gap: 6 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text style={{ fontSize: full ? 34 : 24 }}>{m.face}</Text>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: m.color, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 1 }}>{m.label}</Text>
          <Text style={{ color: C.fg, fontWeight: '900' }}>{m.score}<Text style={styles.small}>/100</Text></Text>
        </View>
        <View style={styles.moodBar}>
          {['#dc2626', '#f06a1d', '#e0a100', '#8bc34a', '#16a34a'].map((c, i) => <View key={i} style={{ flex: [25, 15, 20, 20, 20][i], backgroundColor: c }} />)}
          <View style={[styles.moodPin, { left: `${m.score}%` }]} /></View>
      </View>
    </View>
    {full && !!m.last && <Text style={styles.warnBox}>⚠️ Last chance: get the mood above 40 before {m.last} or {name} ends your contract (−60 XP).</Text>}
    {full && !m.last && m.warned && <Text style={[styles.warnBox, { backgroundColor: 'rgba(201,138,30,0.15)', color: C.warn }]}>😟 {name} has warned you. Get back above 50 to clear it.</Text>}
    {full && m.grace && <Text style={styles.small}>The first days you are getting to know each other – no warnings yet.</Text>}
    {full && m.why.map(([t, n], i) => <View key={i} style={styles.whyRow}>
      <Text style={[styles.p, { flex: 1 }]}>{t}</Text><Text style={{ fontWeight: '900', color: n > 0 ? C.ok : C.bad }}>{n > 0 ? '+' : '−'}{Math.abs(n)}</Text></View>)}
  </View>;
}

/* ------------------------------------------------------------------ hero */
function Hero({ d, big, onSponsor }) {
  const m = d.me, c = d.contract;
  return (
    <View style={styles.hero}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <View style={[styles.photo, { borderColor: m.c2 }]}>
          {m.photo ? <Image source={{ uri: m.photo }} style={{ width: '100%', height: '100%', borderRadius: 12 }} />
            : <Text style={{ color: C.white, fontWeight: '900', fontSize: 26 }}>{m.name.slice(0, 1).toUpperCase()}</Text>}
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.eye}>CAREER MODE · BETA</Text>
          <Text style={styles.heroName} numberOfLines={1}>{m.name}</Text>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <Text style={[styles.lvl, { backgroundColor: m.c1, color: m.c2 === '#141414' ? '#141414' : '#0a1f44' }]}>{m.levelName}</Text>
            {!!m.peak && <Text style={styles.heroSmall}>Peak: {m.peak}</Text>}
            {!!m.lane && <Text style={styles.heroSmall}>{m.lane}</Text>}
            {!!d.story?.mine && (st => st && <Text style={styles.heroSmall}>{st.icon} {st.name}</Text>)(d.story.list.find(x => x.key === d.story.mine))}
          </View>
        </View>
      </View>
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: C.white, fontWeight: '900' }}>{m.xp.toLocaleString('en-GB')} XP</Text>
          <Text style={styles.heroSmall}>{m.nextName ? 'Next: ' + m.nextName : 'Top level reached'}</Text>
        </View>
        <View style={{ height: 10, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' }}>
          <View style={{ width: `${m.bar}%`, height: '100%', backgroundColor: '#FFCC33' }} /></View>
      </View>
      {big && m.next.length > 0 && <View style={{ gap: 4 }}>{m.next.map(([t, ok], i) =>
        <Text key={i} style={[styles.need, ok && { color: '#2BD67B' }]}>{ok ? '✓ ' : '• '}{t}</Text>)}</View>}
      {big && m.badges.length > 0 && <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{m.badges.map(b =>
        <View key={b.key} style={styles.badge}><Text style={{ fontSize: 14, color: '#FFCC33', fontWeight: '900' }}>{b.icon}</Text><Text style={styles.badgeTxt}>{b.label}</Text></View>)}</View>}
      {!!m.review && <Text style={styles.warnBox}>⚠️ Under review since {m.review}: get back above the line within a month to keep {m.levelName}.</Text>}
      <TouchableOpacity onPress={onSponsor} style={styles.spBox} accessibilityRole="button">
        {c ? <>
          <View style={{ flex: 1 }}><Text style={styles.spSmall}>SPONSORED BY</Text>
            <Text style={styles.spLine}>{c.sponsor.boost} · until {c.ends}</Text>
            {d.honour?.active && <Text style={[styles.spLine, { color: '#B8860B' }]}>👑 Raymaekers</Text>}</View>
          <SponsorLogo sp={c.sponsor} h={34} w={110} />
        </> : <View style={{ flex: 1 }}><Text style={styles.spSmall}>FREE AGENT</Text>
          <Text style={[styles.spLine, { fontSize: 16 }]}>{d.offers.length ? `${d.offers.length} offers waiting – choose & sign ›` : 'No sponsor yet – new offers soon'}</Text></View>}
      </TouchableOpacity>
    </View>
  );
}

/* ------------------------------------------------------------------ overview */
function Overview({ d, go, act, busy }) {
  const c = d.contract, k = d.club, a = d.agent, mine = a.list.find(x => x.key === a.mine);
  const goalsDone = c ? c.goals.filter(g => g.done).length : 0;
  return <>
    {d.moment && <Cta icon="📖" text={`${d.moment.title} – a story moment is waiting for your choice`} onPress={() => go('inbox')} />}
    {d.story?.tales?.ask && <Cta icon="🗞️" text={`The Oche Times wants a quote from you – ${d.story.tales.ask.ctx}`} onPress={() => go('story')} />}
    {d.story && !d.story.mine && <Cta icon="📖" text="Every career has a story – choose where yours begins" onPress={() => go('story')} />}
    {d.bid && <Cta icon="💰" text={`${d.bid.sponsor?.name || 'A sponsor'} wants to buy you out of your contract – stay or move?`} onPress={() => go('contract')} />}
    {d.night?.mine && <Cta icon="🌙" text={`Sponsor Night: double XP in ${d.night.name} on ${d.night.date}`} onPress={() => go('contract')} />}
    {d.mood && (d.mood.warned || d.mood.last) && <Cta warn icon={d.mood.last ? '⚠️' : '😟'} text={d.mood.last ? `Last chance: your sponsor ends your contract on ${d.mood.last}` : 'Your sponsor is not happy – see why'} onPress={() => go('contract')} />}
    {k?.offers.length > 0 && <Cta icon="🛡️" text={k.offers[0].bid ? `Transfer bid: the ${k.offers[0].club.name} want you – move or stay?` : k.offers.length > 1 ? `${k.offers.length} clubs want you – pick your club` : `The ${k.offers[0].club.name} want you – join the club?`} onPress={() => go('club')} />}
    {d.offers.length > 0 && <Cta icon="📨" text={`${d.offers.length} sponsors want to sign you – compare and sign`} onPress={() => go('contract')} />}
    <Goal g={d.goal} act={act} busy={busy} />

    <Tile title="Contract" onPress={() => go('contract')}>
      {c ? <>
        <SponsorLogo sp={c.sponsor} h={30} w={100} />
        <Text style={styles.p}><Text style={{ fontWeight: '800' }}>{c.sponsor.boost}</Text> · until {c.ends} · {goalsDone} of {c.goals.length} goals</Text>
        <Mood m={d.mood} />
      </> : <Text style={styles.muted}>{d.offers.length ? 'No contract yet – offers are waiting.' : 'No contract right now.'}</Text>}
    </Tile>
    <Tile title="💼 Inbox" right={d.unread ? `${d.unread} new` : ''} onPress={() => go('inbox')}>
      {d.inbox.slice(0, 3).map(m => <Text key={m.id} style={[styles.p, m.new && { fontWeight: '800' }]} numberOfLines={1}>{m.title}</Text>)}
      {!d.inbox.length && <Text style={styles.muted}>No messages yet.</Text>}
    </Tile>
    {d.story && <Tile title="📖 Your story" onPress={() => go('story')}>
      {(st => <Text style={styles.h3}>{st ? st.icon + ' ' + st.name : 'Choose where your story begins'}</Text>)(d.story.list.find(x => x.key === d.story.mine))}
      {(d.story.chapters || []).slice(0, 2).map((c, i) => <Text key={i} style={styles.p} numberOfLines={1}>{c.icon} {c.title} · {c.day}</Text>)}
    </Tile>}
    {k && <Tile title="🛡️ Club" onPress={() => go('club')}>
      {k.mine ? <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><ClubLogo club={k.mine} size={40} /><Text style={styles.h3}>{k.mine.name}</Text></View>
        <Text style={styles.p}><Text style={{ fontWeight: '800' }}>#{k.pos}</Text> in {k.div} · {k.pts} pts</Text>
        {k.derby && <Text style={styles.p}>Derby: {k.derby.me} – {k.derby.them} vs {k.derby.opp?.name}</Text>}
      </> : <Text style={styles.muted}>{k.offers.length ? `${k.offers.length} club offer${k.offers.length > 1 ? 's' : ''} waiting.` : k.cups14 ? 'No club yet – the managers are scouting.' : 'Play a ranked cup and clubs will scout you.'}</Text>}
    </Tile>}
    {a.open && <Tile title="🕴️ Agent" onPress={() => go('agent')}>
      {mine ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><AgentAvatar a={mine} size={40} />
        <View style={{ flex: 1 }}><Text style={styles.h3}>{mine.name}</Text><Text style={styles.small}>“{mine.nick}” · {mine.pct}% commission · cut this month −{a.cut} XP</Text></View></View>
        : <Text style={styles.muted}>No agent yet – {a.list.filter(x => !x.lock).length} agents want to work with you.</Text>}
    </Tile>}
    {d.fans && <Tile title="👥 Fans" right={d.fans.next ? `next: ${d.fans.next.toLocaleString('en-GB')}` : 'max level'}>
      <Text style={[styles.h2, { fontSize: 30 }]}>{d.fans.fans.toLocaleString('en-GB')}</Text>
      {d.fans.perks.map((k, i) => <View key={i} style={styles.whyRow}>
        <Text style={[styles.p, { flex: 1 }, k.on && { color: C.ok, fontWeight: '800' }]}>{k.on ? '✓ ' : ''}{k.label}</Text>
        <Text style={[styles.small, { flex: 1, textAlign: 'right' }]}>{k.value}</Text></View>)}
    </Tile>}
    {d.rival && <Tile title="⚔️ Rival">
      <Text style={styles.h3}>{d.rival.name}</Text>
      <Text style={[styles.h2, { fontSize: 30 }]}>{d.rival.w} – {d.rival.l}</Text>
      {!!d.rival.last && <Text style={styles.small}>Last meeting: {d.rival.last}</Text>}
      <Text style={styles.small}>Beat your rival this month: +50 XP</Text>
    </Tile>}
    <Tile title="This week" right="+30 XP each">
      {d.week.map((t, i) => <View key={i} style={styles.whyRow}>
        <Text style={[styles.p, { flex: 1 }, t.done && { color: C.ok, fontWeight: '800' }]}>{t.done ? '✓ ' : ''}{t.label}</Text>
        <Text style={[styles.p, { fontWeight: '800' }]}>{t.have}/{t.need}</Text></View>)}
      <Text style={styles.small}>New tasks every Monday.</Text>
    </Tile>
    {c && <Tile title="🎯 Mission" onPress={() => go('contract')}>
      {d.mission ? <>
        <Text style={styles.h3}>{d.mission.choice ? d.mission[d.mission.choice].label : 'Choose: safe or bold'}</Text>
        <Text style={styles.p}>{d.mission.status === 'open' ? `Progress: ${d.mission.progress} · until ${d.mission.ends}` : d.mission.status === 'done' ? '✅ Complete' : 'Missed'}</Text>
      </> : <Text style={styles.muted}>Your sponsor will send you a mission soon.</Text>}
    </Tile>}
    <Tile title="🏁 Sponsor Cup" right={d.sponsorCup.month} onPress={() => go('news')}>
      {d.sponsorCup.rows.slice(0, 3).map(r => <Text key={r.pos} style={[styles.p, r.mine && { fontWeight: '800' }]}>{['🥇', '🥈', '🥉'][r.pos - 1]} {r.sponsor?.name} · {r.xp.toLocaleString('en-GB')} XP</Text>)}
      {!d.sponsorCup.rows.length && <Text style={styles.muted}>No XP yet this month.</Text>}
    </Tile>
    <Tile title="XP" onPress={() => go('xp')}>
      <Text style={[styles.h2, { fontSize: 30 }]}>{d.me.xp.toLocaleString('en-GB')}</Text>
      {d.xpList.slice(0, 3).map((e, i) => <Text key={i} style={styles.p} numberOfLines={1}>+{e.xp} · {e.label}</Text>)}
    </Tile>
  </>;
}
// The monthly goal: three goals from your agent (or the Career Office) – pick one, then follow the progress.
function Goal({ g, act, busy }) {
  if (!g) return null;
  const tone = [C.muted, C.orange, '#e0a100'];
  const head = <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
    <AgentAvatar a={{ color: g.initials === 'DDL' ? C.orange : g.color, ini: g.initials }} size={44} />
    <View style={{ flex: 1 }}>
      <Kicker text={`Monthly goal · ${g.month}`} />
      <Text style={[styles.h3, { marginTop: 4 }]}>{g.choice < 0 ? 'What do you go for this month?' : g.opts[g.choice].label}</Text>
      <Text style={styles.small}>From {g.from}{g.choice < 0 ? ` · choose by ${g.pickBy}, otherwise it’s the safe goal` : ''}</Text>
    </View></View>;
  if (g.choice < 0) return <View style={[ui.card, { gap: 10, borderTopWidth: 4, borderTopColor: C.orange }]}>
    {head}
    {g.opts.map((o, i) => <View key={i} style={[styles.goalOpt, i === 1 && { borderColor: C.orange, borderWidth: 2 }, i === 2 && { backgroundColor: C.navy, borderColor: '#e0a100', borderWidth: 2 }]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.kicker, { color: tone[i] }]}>{o.name}</Text>
        <Text style={[styles.p, { fontWeight: '800' }, i === 2 && { color: '#fff' }]}>{o.label}</Text>
        <Text style={[styles.h3, i === 2 && { color: '#fff' }]}>+{o.xp} XP</Text>
      </View>
      <Btn small kind={i === 1 ? 'pri' : 'default'} title="Go for it" loading={busy === 'goal' + i} onPress={() => act('goal' + i, { action: 'goal', choice: i })} />
    </View>)}
    <Text style={styles.small}>Progress counts from the day you choose until the end of {g.month}. Missing it costs nothing.</Text>
  </View>;
  return <View style={[ui.card, { gap: 10, borderTopWidth: 4, borderTopColor: C.orange }]}>
    {head}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1 }}><Bar pct={g.pct} h={10} /></View>
      <Text style={[styles.h3, { fontSize: 15 }]}>{g.progress}</Text></View>
    <Text style={styles.p}>{g.status === 'done' ? `✅ Reached – +${g.opts[g.choice].xp} XP is yours. New goals on the 1st.`
      : g.status === 'missed' ? 'Not reached this month.' : `${g.opts[g.choice].name} · +${g.opts[g.choice].xp} XP · ${g.daysLeft} day${g.daysLeft === 1 ? '' : 's'} left`}</Text>
  </View>;
}
function Tile({ title, right, onPress, children }) {
  const body = <View style={[ui.card, { gap: 8 }]}>
    <View style={styles.cardHead}><Text style={styles.h2}>{title}</Text><Text style={styles.small}>{right}{onPress ? '  ›' : ''}</Text></View>
    {children}
  </View>;
  return onPress ? <TouchableOpacity onPress={onPress} activeOpacity={0.8} accessibilityRole="button">{body}</TouchableOpacity> : body;
}

/* ------------------------------------------------------------------ inbox */
function Inbox({ d, act, busy }) {
  return <Card title="💼 Career inbox" right={d.unread ? `${d.unread} new` : ''}>
    {!d.inbox.length && <Empty text="No messages yet." />}
    {d.inbox.map(m => (
      <View key={m.id} style={[styles.msg, m.color && { borderLeftWidth: 4, borderLeftColor: m.color, paddingLeft: 10 }]}>
        <View style={[styles.msgIc, m.dark && { backgroundColor: C.navy }]}>
          {m.logo ? <Image source={{ uri: m.logo }} style={{ width: 34, height: 26 }} resizeMode="contain" /> : <Text style={{ fontSize: 18 }}>{m.icon}</Text>}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          {!!m.from && <Text style={styles.from}>{m.from.toUpperCase()}</Text>}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Text style={[styles.h3, { flex: 1, fontSize: 15 }, m.new && { color: C.orangeSoft }]}>{m.title}</Text>
            <Text style={styles.small}>{m.ago}</Text>
          </View>
          {!!m.body && <Text style={[styles.p, !!m.color && { fontStyle: 'italic' }]}>{m.body}</Text>}
          {!!m.sig && <Text style={styles.small}>— {m.sig}</Text>}
          <Answer a={m.answer} act={act} busy={busy} />
        </View>
      </View>))}
  </Card>;
}

/* ------------------------------------------------------------------ contract */
function Contract({ d, act, busy, onSign, onNeg }) {
  const c = d.contract;
  return <>
    {d.offers.length > 0 && <Card title="Choose your sponsor" right={`open until ${d.offers[0].expires}`}>
      {d.offers.map(o => (
        <View key={o.id} style={[styles.offer, o.loyal && { borderColor: '#FFCC33' }]}>
          {o.loyal && <Text style={styles.loyal}>YOUR SPONSOR · +20%</Text>}
          <SponsorLogo sp={o.sponsor} h={44} w={150} />
          <Text style={styles.small}>{o.sponsor.tagline}</Text>
          <Text style={styles.boost}>{o.sponsor.boost}{o.boostx ? `  +${o.boostx}%` : ''}</Text>
          <Text style={styles.p}>{o.sponsor.boostLong}{o.loyal ? ' · loyalty bonus +20%' : ''}</Text>
          <Text style={[styles.p, { fontWeight: '700' }]}>{o.term} days · goal rewards ×{o.gmul / 100}{o.sbonus ? ` · signing bonus +${o.sbonus} XP` : ''}</Text>
          {o.neg && <Text style={[styles.negRes, o.neg.res === 'yes' && { color: C.ok }, o.neg.res === 'no' && { color: C.bad }]}>
            {{ yes: '🤝 Negotiated: ', half: '🤝 Halfway: ', no: '✋ Refused: ' }[o.neg.res] || ''}{o.neg.label}</Text>}
          <Btn kind="pri" title="Choose & sign" onPress={() => onSign(o)} />
          {!o.neg && <Btn kind="ghost" title="Negotiate" onPress={() => onNeg(o)} />}
        </View>))}
    </Card>}

    {d.honour && <View style={[ui.card, { backgroundColor: '#14110A', borderColor: '#B8860B' }]}>
      <View style={styles.cardHead}><Text style={[styles.h2, { color: '#FFE08A' }]}>👑 The Raymaekers Contract</Text>
        <Text style={[styles.small, { color: '#E8D9A8' }]}>{d.honour.active ? 'until ' + d.honour.until : 'received ' + d.honour.received}</Text></View>
      <SponsorLogo sp={d.honour.sponsor} h={40} w={140} />
      <Text style={{ color: '#FFE08A', fontWeight: '800' }}>Signed: Renaud Raymaekers, Chairman</Text>
      <Text style={{ color: '#E8D9A8', fontSize: 13 }}>The hardest contract to earn – chosen by the system, never by hand.</Text>
    </View>}

    {d.bid && <Card title="💰 Transfer bid" right={`answer before ${d.bid.until}`}>
      <SponsorLogo sp={d.bid.sponsor} />
      <Text style={styles.boost}>{d.bid.sponsor?.boost} + 60 XP</Text>
      <Text style={styles.small}>Move: your contract and its goals end today, a new 30-day contract starts. Stay: +30 XP for your loyalty. No answer within 3 days: you stay.</Text>
      <Answer a={d.bid.answer} act={act} busy={busy} />
    </Card>}

    <Card title="Your contract" right={c ? 'until ' + c.ends : ''}>
      {c ? <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <SponsorLogo sp={c.sponsor} />
          <View style={{ flex: 1, minWidth: 140 }}><Text style={styles.boost}>{c.sponsor.boost}</Text><Text style={styles.small}>{c.sponsor.boostLong}</Text></View>
        </View>
        {c.goals.map((g, i) => <View key={i} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={styles.p}>{g.label}</Text>
            <Text style={[styles.p, { fontWeight: '800' }, g.done && { color: C.ok }]}>{g.have} / {g.need}{g.done ? ' ✓' : ''}</Text></View>
          <Bar pct={g.need ? g.have / g.need * 100 : 0} color={g.done ? C.ok : C.orange} />
        </View>)}
        {c.cup && <Text style={styles.p}>🏁 {c.sponsor.name} is <Text style={{ fontWeight: '800' }}>#{c.cup.pos}</Text> in the Sponsor Cup this month ({c.cup.xp.toLocaleString('en-GB')} XP).</Text>}
        {d.night?.mine && <Text style={styles.p}>🌙 <Text style={{ fontWeight: '800' }}>Sponsor Night</Text>: double XP in {d.night.name} on {d.night.date}.</Text>}
        <Text style={styles.small}>Signed {c.signed}{c.term < 30 ? ` – a ${c.term}-day sprint` : ''}{c.boostx ? `, boost +${c.boostx}% (negotiated)` : ''}. Each goal: +{c.goalXp} XP. All goals met: +{c.allXp} XP and a better offer from your sponsor.</Text>
      </> : <Text style={styles.muted}>{d.offers.length ? 'No contract yet – choose one of the offers above.' : 'No contract right now. New offers will arrive soon.'}</Text>}
    </Card>

    {d.mood && <Card title="Sponsor mood" right="updates every day">
      <Mood m={d.mood} full name={c?.sponsor.name || 'Your sponsor'} />
      <Text style={styles.small}>Under 40: a warning. Under 25: a last chance of 7 days. 80 or more when the contract ends: +40 XP.</Text>
    </Card>}

    {c && <Card title="🎯 Sponsor mission" right="a new one about every 3 days">
      {d.mission ? <>
        <View style={{ flexDirection: 'row', gap: 8 }}>{['a', 'b'].map(k =>
          <View key={k} style={[styles.misOp, d.mission.choice === k && { borderColor: C.ok, backgroundColor: 'rgba(30,142,90,0.12)' }, k === 'b' && { borderStyle: 'dashed' }]}>
            <Text style={styles.from}>{k === 'a' ? 'SAFE' : 'BOLD'}{d.mission.choice === k ? ' · YOUR CHOICE' : ''}</Text>
            <Text style={[styles.p, { fontWeight: '800' }]}>{d.mission[k].label}</Text>
            <Text style={{ color: C.orangeSoft, fontWeight: '800' }}>+{d.mission[k].xp} XP</Text></View>)}</View>
        <Text style={styles.p}>{d.mission.status === 'open' ? `Progress: ${d.mission.progress} · until ${d.mission.ends}` : d.mission.status === 'done' ? '✅ Mission complete' : 'Missed – a new mission is on its way.'}</Text>
        {!!d.mission.answer && <View style={ui.row}>
          <Btn title="Go safe" loading={busy === 'ma'} onPress={() => act('ma', { action: 'reply', msg: d.mission.answer, choice: 'a' })} style={{ flexGrow: 1 }} />
          <Btn kind="pri" title="Go bold" loading={busy === 'mb'} onPress={() => act('mb', { action: 'reply', msg: d.mission.answer, choice: 'b' })} style={{ flexGrow: 1 }} /></View>}
      </> : <Text style={styles.muted}>Your sponsor will send you a mission soon.</Text>}
    </Card>}
  </>;
}

/* ------------------------------------------------------------------ club */
function Club({ d, act, busy }) {
  const k = d.club;
  const [sure, setSure] = useState(null);
  const [open, setOpen] = useState(null);   // club key whose profile is open
  const Tap = ({ club, children, style }) => <TouchableOpacity onPress={() => setOpen(club.key)} style={style} accessibilityRole="button" accessibilityLabel={'About the ' + club.name}>{children}</TouchableOpacity>;
  if (!k) return <Card><Text style={styles.muted}>Clubs are not available right now.</Text></Card>;
  return <>
    {k.offers.length > 0 && <Card title={k.mine ? '🛡️ Transfer bid' : '🛡️ Clubs want you'} right={`${k.offers.length} open`}>
      {k.offers.map(o => (
        <View key={o.id} style={[styles.offer, { borderColor: o.club.c1 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <ClubLogo club={o.club} size={60} />
            <View style={{ flex: 1 }}><Kicker text={(o.bid ? 'Transfer bid' : 'Club offer') + ' · ' + o.div} style={{ alignSelf: 'flex-start' }} />
              <Text style={styles.h3}>{o.club.name}</Text><Text style={styles.small}>Manager: {o.club.manager}</Text></View>
          </View>
          <View style={styles.stats}>
            <Stat big={`+${o.xp}%`} small="XP on ranked cups" />
            <Stat big={`${o.value} → ${o.after}`} small={`squad value / ${o.cap}`} />
            <Stat big={`${o.players} / ${k.size}`} small="players with you" />
            <Stat big={`+${o.bonus}`} small={o.bid ? 'XP transfer bonus' : 'XP signing bonus'} />
          </View>
          <Btn kind="pri" title={o.bid ? (sure === o.id ? `Tap again: move to the ${o.club.name}` : `Move to the ${o.club.name}`) : `Join the ${o.club.name}`} loading={busy === 'cy' + o.id}
            onPress={() => o.bid && sure !== o.id ? setSure(o.id) : act('cy' + o.id, { action: 'club', offer: o.id, choice: 'yes' })} />
          <Btn title={o.bid ? 'Stay (+20 XP loyalty)' : 'Not now'} loading={busy === 'cn' + o.id} onPress={() => act('cn' + o.id, { action: 'club', offer: o.id, choice: 'no' })} />
          <Btn kind="ghost" title={`About the ${o.club.name} ›`} onPress={() => setOpen(o.club.key)} />
          <Text style={styles.small}>Open until {o.until}</Text>
        </View>))}
    </Card>}

    {k.mine ? <>
      <View style={[styles.clHero, { backgroundColor: k.mine.c1 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <ClubLogo club={k.mine} size={74} />
          <View style={{ flex: 1 }}>
            <Kicker text={'Your club · ' + k.div} color="#FFCC33" style={{ alignSelf: 'flex-start' }} />
            <Text style={styles.clName}>{k.mine.name}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>Manager: {k.mine.manager}{k.since ? ' · member since ' + k.since : ''}</Text>
            <TouchableOpacity onPress={() => setOpen(k.mine.key)} accessibilityRole="button"><Text style={{ color: '#FFCC33', fontWeight: '800', marginTop: 4 }}>About the club ›</Text></TouchableOpacity>
          </View>
        </View>
        <View style={styles.stats}>
          <Stat big={k.pos ? '#' + k.pos : '–'} small={'in ' + k.div} />
          <Stat big={k.pts} small={'points in ' + k.month} />
          <Stat big={`${k.value} / ${k.cap}`} small="squad value" />
          <Stat big={`+${k.xp}%`} small="XP on ranked cups" />
        </View>
      </View>
      {k.idle >= 7 && <Cta warn icon="⚠️" text={`No ranked cup for ${k.idle} days – after 14 days the club releases you`} />}
      <Card title="Squad" right={`${k.squad.length} / ${k.size} players`}>
        <View style={styles.table}>
          <View style={[styles.tr, styles.th]}><Text style={[styles.thTxt, { flex: 1 }]}>PLAYER</Text><Text style={[styles.thTxt, styles.num]}>VAL</Text><Text style={[styles.thTxt, styles.num]}>CUPS</Text><Text style={[styles.thTxt, styles.num]}>PTS</Text></View>
          {k.squad.map((s, i) => <View key={i} style={[styles.tr, s.me && styles.meRow]}>
            <View style={{ flex: 1 }}><Text style={[styles.td, { fontWeight: '800' }]}>{s.name}</Text>
              <Text style={styles.small}>{s.level}{s.me ? ' · you' : ''}{s.best && s.best !== '–' ? ' · best: ' + s.best : ''}{s.idle >= 10 ? ` · ⚠️ ${s.idle} days no cup` : ''}</Text></View>
            <Text style={[styles.td, styles.num]}>{s.value}</Text><Text style={[styles.td, styles.num]}>{s.cups}</Text><Text style={[styles.td, styles.num, { fontWeight: '900' }]}>{s.pts}</Text></View>)}
          {Array.from({ length: Math.max(0, k.size - k.squad.length) }).map((_, i) => <View key={'f' + i} style={styles.tr}><Text style={styles.small}>Open spot – the manager is scouting</Text></View>)}
        </View>
        <Text style={styles.small}>Points this month from ranked cups. All {k.size} players count.</Text>
      </Card>
      <Card title="⚔️ Derby of the week">
        {k.derby ? <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Tap club={k.mine} style={styles.dbSide}><ClubLogo club={k.mine} size={52} /><Text style={styles.dbName}>{k.mine.name}</Text></Tap>
          <Text style={styles.dbScore}>{k.derby.me} – {k.derby.them}</Text>
          {k.derby.opp ? <Tap club={k.derby.opp} style={styles.dbSide}><ClubLogo club={k.derby.opp} size={52} /><Text style={styles.dbName}>{k.derby.opp.name}</Text></Tap> : <View style={styles.dbSide} />}
        </View> : <Text style={styles.muted}>No derby this week – there is no other club with players yet.</Text>}
        <Text style={styles.small}>Club points from ranked cups this week (Monday–Sunday). The winner gets +10 league points and every member +20 XP.</Text>
        <Btn title={sure === 'leave' ? 'Tap again to leave the club' : 'Leave the club'} kind={sure === 'leave' ? 'pri' : 'danger'} loading={busy === 'leave'}
          style={sure === 'leave' && { backgroundColor: C.bad, borderColor: C.bad }}
          onPress={() => sure === 'leave' ? act('leave', { action: 'clubleave' }) : (setSure('leave'), setTimeout(() => setSure(null), 4000))} />
      </Card>
    </> : !k.offers.length && <Card title="🛡️ No club yet">
      <Text style={styles.p}>{k.cups14 < 1 ? 'Clubs only scout players who play ranked cups. Play a ranked Dartsmind cup and the managers will start to notice you.'
        : k.wait ? `New clubs can scout you again from ${k.wait}.` : `No club has a spot that fits you right now. Keep playing – new offers come when a spot opens.`}</Text>
    </Card>}

    {k.divs.map(dv => <Card key={dv.n} title={`${dv.name} · ${k.month}`} right={`cap ${dv.cap} · +${dv.xp}% XP`} style={dv.mine && { borderColor: C.orange, borderWidth: 2 }}>
      <View style={styles.table}>
        <View style={[styles.tr, styles.th]}><Text style={[styles.thTxt, { width: 22 }]}>#</Text><Text style={[styles.thTxt, { flex: 1 }]}>CLUB</Text><Text style={[styles.thTxt, styles.num]}>PL</Text><Text style={[styles.thTxt, styles.num]}>PTS</Text></View>
        {dv.rows.map(r => <View key={r.club.key} style={[styles.tr, r.mine && styles.meRow, !r.members && !r.pts && { opacity: 0.55 },
          r.zone === 'up' && { borderLeftWidth: 3, borderLeftColor: C.ok }, r.zone === 'down' && { borderLeftWidth: 3, borderLeftColor: C.bad }]}>
          <Text style={[styles.td, { width: 22, fontWeight: '800' }]}>{r.pos}</Text>
          <Tap club={r.club} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}><ClubLogo club={r.club} size={26} />
            <Text style={[styles.td, { flexShrink: 1 }, r.mine && { fontWeight: '900' }]} numberOfLines={1}>{r.club.name}</Text></Tap>
          <Text style={[styles.td, styles.num]}>{r.members}</Text><Text style={[styles.td, styles.num, { fontWeight: '900' }]}>{r.pts}</Text>
        </View>)}
      </View>
      <Text style={styles.small}>{dv.note}</Text>
    </Card>)}
    <Text style={[styles.small, { textAlign: 'center' }]}>Tap a club to see its story and its players.</Text>
    {open && <ClubSheet clubKey={open} onClose={() => setOpen(null)} onOpen={setOpen} />}
  </>;
}

// A club's profile: its background, who plays there and its recent seasons.
function ClubSheet({ clubKey, onClose, onOpen }) {
  const [c, setC] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { setC(null); setErr(null); chat.request('career.club', { key: clubKey }).then(setC).catch(e => setErr(e.message)); }, [clubKey]);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
            {!c && (err ? <Text style={styles.p}>{err}</Text> : <ActivityIndicator color={C.orange} style={{ margin: 30 }} />)}
            {c && <>
              <View style={[styles.clHero, { backgroundColor: c.c1 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <ClubLogo club={c} size={74} />
                  <View style={{ flex: 1 }}>
                    <Kicker text={(c.mine ? 'Your club · ' : '') + c.div} color="#FFCC33" style={{ alignSelf: 'flex-start' }} />
                    <Text style={styles.clName}>{c.name}</Text>
                    <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>Manager: {c.manager}</Text>
                  </View>
                </View>
                {!!c.motto && <Text style={{ color: C.white, fontStyle: 'italic' }}>“{c.motto}”</Text>}
                <View style={styles.stats}>
                  <Stat big={c.pos ? '#' + c.pos : '–'} small={'in ' + c.div} />
                  <Stat big={c.pts} small={'points in ' + c.month} />
                  <Stat big={`${c.squad.length} / ${c.size}`} small="players" />
                </View>
              </View>
              {!!c.story && <Text style={[styles.p, { fontSize: 15, lineHeight: 23 }]}>{c.story}</Text>}
              <View style={{ gap: 0 }}>
                {!!c.founded && <Line k="Founded" v={String(c.founded)} />}
                {!!c.home && <Line k="Home" v={c.home} />}
                {c.rival && <TouchableOpacity onPress={() => onOpen(c.rival.key)}><Line k="Arch-rival" v={c.rival.name + ' ›'} /></TouchableOpacity>}
                <Line k="For members" v={`+${c.xp}% XP on ranked cups`} />
              </View>
              <Text style={styles.h2}>Squad</Text>
              <View style={styles.table}>
                <View style={[styles.tr, styles.th]}><Text style={[styles.thTxt, { flex: 1 }]}>PLAYER</Text><Text style={[styles.thTxt, styles.num]}>CUPS</Text><Text style={[styles.thTxt, styles.num]}>PTS</Text></View>
                {c.squad.map((s, i) => <View key={i} style={[styles.tr, s.me && styles.meRow]}>
                  <View style={{ flex: 1 }}><Text style={[styles.td, { fontWeight: '800' }]}>{s.name}</Text><Text style={styles.small}>{s.level}{s.me ? ' · you' : ''} · since {s.since}</Text></View>
                  <Text style={[styles.td, styles.num]}>{s.cups}</Text><Text style={[styles.td, styles.num, { fontWeight: '900' }]}>{s.pts}</Text></View>)}
                {Array.from({ length: Math.max(0, c.size - c.squad.length) }).map((_, i) => <View key={'f' + i} style={styles.tr}><Text style={styles.small}>Open spot – the manager is scouting</Text></View>)}
              </View>
              {c.derby && <TouchableOpacity onPress={() => c.derby.opp && onOpen(c.derby.opp.key)}>
                <Text style={styles.p}>⚔️ Derby this week: <Text style={{ fontWeight: '900' }}>{c.derby.me} – {c.derby.them}</Text> vs {c.derby.opp?.name} ›</Text></TouchableOpacity>}
              {c.history.length > 0 && <>
                <Text style={styles.h2}>Recent seasons</Text>
                {c.history.map((h, i) => <Line key={i} k={h.month} v={`${h.div} · #${h.pos} · ${h.pts} pts`} />)}
              </>}
            </>}
            <Btn title="Close" onPress={onClose} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>);
}

/* ------------------------------------------------------------------ agent */
function Agent({ d, act, busy }) {
  const a = d.agent, mine = a.list.find(x => x.key === a.mine);
  const [sure, setSure] = useState(null);
  const ask = (key, body) => sure === key ? act(key, body) : (setSure(key), setTimeout(() => setSure(s => s === key ? null : s), 4000));
  return <>
    {mine && <View style={[styles.clHero, { backgroundColor: C.navy2 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <AgentAvatar a={mine} size={68} />
        <View style={{ flex: 1 }}>
          <Kicker text="Your agent" color="#FFCC33" style={{ alignSelf: 'flex-start' }} />
          <Text style={styles.clName}>{mine.name}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>“{mine.nick}” · since {a.since}</Text>
        </View>
      </View>
      <Text style={{ color: C.white, fontStyle: 'italic' }}>“{mine.quote}”</Text>
      <View style={styles.stats}>
        <Stat big={mine.pct + '%'} small="commission" />
        <Stat big={'−' + a.cut} small={'XP cut in ' + a.month} />
        <Stat big={(a.neg > 0 ? '+' : '') + a.neg + '%'} small="negotiation" />
      </View>
    </View>}
    <Card title={mine ? 'Change agent' : 'Choose your agent'} right={'Your level: ' + d.me.levelName}>
      <Text style={styles.small}>An agent helps you in one part of Career Mode – and has a catch. Most take a cut of your sponsor XP (the XP your contract boost gives you).{mine ? ' Changing or leaving within 30 days of signing costs 50 XP.' : ''}</Text>
      {!a.open && <Text style={styles.p}>🔒 Agents work with players from Club Player on.</Text>}
      {a.list.map(x => (
        <View key={x.key} style={[styles.agk, { borderTopColor: x.color }, x.key === a.mine && { borderColor: C.orange }, x.lock && { opacity: 0.6 }]}>
          {x.key === a.mine && <Text style={styles.loyal}>YOUR AGENT</Text>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <AgentAvatar a={x} />
            <View style={{ flex: 1 }}><Text style={styles.h3}>{x.name}</Text><Kicker text={x.nick} style={{ alignSelf: 'flex-start' }} /></View>
            <View style={{ alignItems: 'flex-end' }}><Text style={styles.h3}>{x.pct}%</Text><Text style={styles.small}>commission</Text></View>
          </View>
          <Text style={[styles.p, { fontStyle: 'italic' }]}>“{x.quote}”</Text>
          {x.pros.map((t, i) => <Text key={'p' + i} style={styles.p}><Text style={{ color: C.ok, fontWeight: '900' }}>✓ </Text>{t}</Text>)}
          {x.cons.map((t, i) => <Text key={'c' + i} style={styles.p}><Text style={{ color: C.bad, fontWeight: '900' }}>✕ </Text>{t}</Text>)}
          {x.lock ? <Text style={[styles.small, { fontWeight: '800' }]}>🔒 From {x.from}</Text>
            : x.key !== a.mine && <Btn kind="pri" loading={busy === 'ag' + x.key}
              title={sure === 'ag' + x.key ? `Tap again to sign ${x.first}${mine && a.early ? ' (−50 XP)' : ''}` : 'Sign ' + x.first}
              onPress={() => ask('ag' + x.key, { action: 'agent', agent: x.key })} />}
        </View>))}
      {mine && <Btn title={sure === 'agleave' ? `Tap again${a.early ? ' (−50 XP)' : ''}` : 'Go on without an agent'} loading={busy === 'agleave'}
        onPress={() => ask('agleave', { action: 'agentleave' })} />}
    </Card>
  </>;
}

/* ------------------------------------------------------------------ story */
function Story({ d, act, busy }) {
  const S = d.story, mine = S.list.find(x => x.key === S.mine);
  const [sure, setSure] = useState(null);
  return <>
    {mine && <View style={[styles.clHero, { backgroundColor: mine.color }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={styles.stIcon}><Text style={{ fontSize: 36 }}>{mine.icon}</Text></View>
        <View style={{ flex: 1 }}>
          <Kicker text="Your story" color="#FFCC33" style={{ alignSelf: 'flex-start' }} />
          <Text style={styles.clName}>{mine.name}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12 }}>{mine.tagline}</Text>
        </View>
      </View>
      <Text style={{ color: C.white, fontSize: 15, lineHeight: 23 }}>{mine.story}</Text>
      <View style={styles.stats}><Stat big={mine.short} small="your edge" /><Stat big={S.chosen} small="chapter one" /></View>
    </View>}
    {mine && <Bio S={S} act={act} busy={busy} />}
    {mine && S.tales && <Words T={S.tales} act={act} busy={busy} />}
    {mine && S.tales && <People T={S.tales} />}
    {mine && <Chapters S={S} />}
    {mine && S.tales && <ShareStory T={S.tales} act={act} busy={busy} />}
    <Card title={mine ? 'Change your story' : 'Where does your story begin?'} right={mine ? (S.next ? 'next change from ' + S.next : 'you can change it now') : 'choose one'}>
      <Text style={styles.small}>Every career has a story. Pick the one that fits you: it is told on your Career page and gives you one small edge. You can change it once every {S.days} days{mine ? '; the new edge counts from that day' : ''}.</Text>
      {S.list.map(x => (
        <View key={x.key} style={[styles.agk, { borderTopColor: x.color }, x.key === S.mine && { borderColor: C.orange }]}>
          {x.key === S.mine && <Text style={styles.loyal}>YOUR STORY</Text>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={[styles.stIconSm, { backgroundColor: x.color }]}><Text style={{ fontSize: 22 }}>{x.icon}</Text></View>
            <View style={{ flex: 1 }}><Text style={styles.h3}>{x.name}</Text><Text style={[styles.small, { fontStyle: 'italic' }]}>“{x.tagline}”</Text></View>
          </View>
          {sure === x.key && <Text style={[styles.p, { fontStyle: 'italic' }]}>{x.story}</Text>}
          <Text style={styles.p}><Text style={{ color: C.ok, fontWeight: '900' }}>✓ </Text>{x.perk}</Text>
          {x.key !== S.mine && !S.next && <Btn kind={sure === x.key ? 'pri' : 'default'} loading={busy === 'st' + x.key}
            title={sure === x.key ? 'Tap again: this is me' : 'Read & choose'}
            onPress={() => sure === x.key ? act('st' + x.key, { action: 'story', story: x.key }) : setSure(x.key)} />}
        </View>))}
    </Card>
    {!mine && <Chapters S={S} />}
  </>;
}
// In your own words: The Oche Times asks for one line after a cup or a huge finish.
function Words({ T, act, busy }) {
  const [txt, setTxt] = useState('');
  const send = () => {
    const t = txt.trim();
    if (t.length < 3) { toast('Write a few words first.', true); return; }
    if (hasBad(t)) { toast('Keep it clean – The Oche Times is a family paper.', true); return; }
    act('quote', { action: 'quote', q: T.ask.id, text: t }, () => setTxt(''));
  };
  if (!T.ask && !T.quotes.length) return null;
  return <Card title="💬 In your own words" right={`${T.quotes.length} quote${T.quotes.length === 1 ? '' : 's'}`}>
    {T.ask && <View style={[styles.goalOpt, { flexDirection: 'column', alignItems: 'stretch', borderColor: C.orange, borderWidth: 2 }]}>
      <Kicker text="The Oche Times asks" style={{ alignSelf: 'flex-start' }} />
      <Text style={[styles.p, { fontWeight: '800' }]}>Jess Carter wants one line from you, {T.ask.ctx}.</Text>
      <TextInput value={txt} onChangeText={setTxt} maxLength={140} multiline placeholder="e.g. Every dart tonight was for my dad." placeholderTextColor={C.muted} style={[ui.input, { minHeight: 64, textAlignVertical: 'top' }]} />
      <Text style={styles.small}>{txt.length}/140 · answer before {T.ask.until} · it goes in your story and maybe in The Oche Times</Text>
      <Btn kind="pri" title="Send my quote" loading={busy === 'quote'} onPress={send} />
    </View>}
    {T.quotes.map((q, i) => <View key={i} style={{ borderLeftWidth: 4, borderLeftColor: C.orange, paddingLeft: 12 }}>
      <Text style={[styles.h3, { fontSize: 17, lineHeight: 23 }]}>“{q.quote}”</Text>
      <Text style={styles.small}>{q.ctx.charAt(0).toUpperCase() + q.ctx.slice(1)} · {q.day}</Text></View>)}
  </Card>;
}
// Your people: the person who got you into darts, your coach and the reporter – with their last message.
function People({ T }) {
  return <Card title="👥 Your people" right="they write to you">
    {T.cast.map(c => <View key={c.key} style={[styles.goalOpt, { alignItems: 'flex-start', borderTopWidth: 4, borderTopColor: c.color }]}>
      <Text style={{ fontSize: 24 }}>{c.icon}</Text>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.h3}>{c.name}</Text><Text style={styles.small}>{c.role}{c.when ? ' · ' + c.when : ''}</Text>
        <Text style={[styles.p, { fontStyle: 'italic' }]}>{c.last ? `“${c.last}”` : 'No message yet.'}</Text>
      </View></View>)}
    {T.cast.length < 3 && <Text style={styles.small}>Tell us in your bio who got you into darts – they will start writing to you too.</Text>}
  </Card>;
}
// Share: the public "My story so far" page.
function ShareStory({ T, act, busy }) {
  const share = () => Share.share({ message: 'My DDL Career story so far: ' + T.url, url: T.url }).catch(() => {});
  return <Card title="🔗 Share your story" right={T.share ? 'public' : 'private'}>
    <Text style={styles.small}>“My story so far”: your background, bio, your own words and the latest chapters on one page that anyone with the link can open.</Text>
    {T.share ? <>
      <Text style={[styles.p, { fontWeight: '800' }]} selectable>{T.url}</Text>
      <Btn kind="pri" title="Share the link" onPress={share} />
      <Btn kind="ghost" title="Make it private again" loading={busy === 'share'} onPress={() => act('share', { action: 'share', on: false })} />
    </> : <Btn kind="pri" title="Share my story" loading={busy === 'share'} onPress={() => act('share', { action: 'share', on: true })} />}
  </Card>;
}
// The story so far: chapters written by the results (newest first).
function Chapters({ S }) {
  const ch = S.chapters || [];
  return <Card title="📖 The story so far" right={`${ch.length} chapter${ch.length === 1 ? '' : 's'}`}>
    <Text style={styles.small}>Written by your results: every first, every trophy, every level, sponsor and club adds a chapter.</Text>
    {!ch.length && <Text style={styles.muted}>Play your first cup and the first chapter is written.</Text>}
    {ch.map((c, i) => <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ alignItems: 'center' }}>
        <View style={[styles.chi, i === 0 && { borderColor: C.orange }]}><Text style={{ fontSize: 18 }}>{c.icon}</Text></View>
        {i < ch.length - 1 && <View style={{ width: 2, flex: 1, backgroundColor: C.line, marginTop: 2 }} />}
      </View>
      <View style={{ flex: 1, paddingBottom: 12 }}>
        <Text style={styles.chDay}>{c.day.toUpperCase()}</Text>
        <Text style={styles.h3}>{c.title}</Text>
        <Text style={styles.p}>{c.text}</Text>
      </View>
    </View>)}
  </Card>;
}

// The bio: a few questions with fixed answers and the home town; the website writes the text.
function Bio({ S, act, busy }) {
  const [open, setOpen] = useState(!S.bioText);
  const [a, setA] = useState({ ...S.bio });
  const [town, setTown] = useState(S.bio?.town || '');
  const save = () => {
    const t = town.trim();
    if (t && hasBad(t)) { toast('Your home town contains a word that is not allowed.', true); return; }
    act('bio', { action: 'bio', answers: { ...a, town: t } }, () => setOpen(false));
  };
  return <Card title="📝 Your bio" right={S.bioText ? 'make it yours' : '5 quick questions'}>
    {S.bioText ? <Text style={[styles.p, { fontSize: 15, lineHeight: 23 }]}>{S.bioText}</Text>
      : <Text style={styles.small}>Answer a few questions and your bio is written for you. It is just for the story – no XP.</Text>}
    {!open ? <Btn title="Change your answers" onPress={() => setOpen(true)} /> : <>
      <Text style={ui.label}>Your home town (optional)</Text>
      <TextInput value={town} onChangeText={setTown} maxLength={30} placeholder="e.g. Sint-Truiden" placeholderTextColor={C.muted} style={ui.input} />
      {S.questions.map(q => <View key={q.key} style={{ gap: 6 }}>
        <Text style={[styles.p, { fontWeight: '800' }]}>{q.q}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{q.opts.map(([k, l]) =>
          <TouchableOpacity key={k} onPress={() => setA(x => ({ ...x, [q.key]: x[q.key] === k ? '' : k }))}
            style={[styles.opt, a[q.key] === k && styles.optOn]} accessibilityRole="button" accessibilityState={{ selected: a[q.key] === k }}>
            <Text style={[styles.optTxt, a[q.key] === k && { color: C.white }]}>{l}</Text></TouchableOpacity>)}</View>
      </View>)}
      <Btn kind="pri" title="Save my bio" loading={busy === 'bio'} onPress={save} />
    </>}
  </Card>;
}

/* ------------------------------------------------------------------ XP + news */
function XP({ d }) {
  return <Card title={'Your XP · ' + d.me.xp.toLocaleString('en-GB')} right={'since ' + d.since}>
    {!d.xpList.length && <Empty text="No Dartsmind tournaments played yet this season." />}
    {d.xpList.map((e, i) => <View key={i} style={styles.whyRow}>
      <View style={{ flex: 1 }}><Text style={styles.p}>{e.label}</Text><Text style={styles.small}>{e.d}{e.mult.length ? ' · ' + e.mult.join(' · ') : ''}</Text></View>
      <Text style={{ color: C.ok, fontWeight: '900' }}>+{e.xp}</Text></View>)}
  </Card>;
}
function News({ d }) {
  return <>
    <Card title="🏁 Sponsor Cup" right={d.sponsorCup.month}>
      {d.sponsorCup.rows.map(r => <View key={r.pos} style={[styles.whyRow, r.mine && styles.meRow]}>
        <Text style={[styles.td, { width: 26, fontWeight: '800' }]}>{r.pos}</Text>
        <Text style={[styles.p, { flex: 1 }, r.mine && { fontWeight: '900' }]}>{r.sponsor?.name}</Text>
        <Text style={[styles.p, { fontWeight: '800' }]}>{r.xp.toLocaleString('en-GB')} XP</Text></View>)}
      {!d.sponsorCup.rows.length && <Text style={styles.muted}>No XP yet this month.</Text>}
    </Card>
    <Card title="📰 The Oche Times">
      {d.news.map((n, i) => <View key={i} style={styles.whyRow}>
        <Text style={{ fontSize: 18, width: 28 }}>{n.icon}</Text><Text style={[styles.p, { flex: 1 }]}>{n.text}</Text><Text style={styles.small}>{n.ago}</Text></View>)}
      {!d.news.length && <Text style={styles.muted}>No news yet.</Text>}
    </Card>
  </>;
}

/* ------------------------------------------------------------------ sign + negotiate */
// The contract with a signature pad: the lines are sent to the website, which turns them into the signature picture.
function SignSheet({ o, me, onClose, onSign, busy }) {
  const [strokes, setStrokes] = useState([]);
  const size = useRef({ w: 1, h: 1 });
  const cur = useRef(null);
  const [drawing, setDrawing] = useState(false);
  const ink = strokes.reduce((n, s) => { for (let i = 2; i < s.length; i += 2) n += Math.hypot(s[i] - s[i - 2], s[i + 1] - s[i - 1]); return n; }, 0);
  const pt = e => { const { locationX: x, locationY: y } = e.nativeEvent; return [Math.round(x / size.current.w * 1000), Math.round(y / size.current.h * 300)]; };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true, onMoveShouldSetPanResponderCapture: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: e => { cur.current = pt(e); setDrawing(true); setStrokes(s => [...s, cur.current]); },
    onPanResponderMove: e => { const p = pt(e); setStrokes(s => { const c = s.slice(); c[c.length - 1] = [...c[c.length - 1], ...p]; return c; }); },
    onPanResponderRelease: () => { cur.current = null; setDrawing(false); },
    onPanResponderTerminate: () => { cur.current = null; setDrawing(false); },
  })).current;
  const segs = [];
  strokes.forEach((s, si) => { for (let i = 2; i < s.length; i += 2) {
    const x1 = s[i - 2] / 1000 * size.current.w, y1 = s[i - 1] / 300 * size.current.h, x2 = s[i] / 1000 * size.current.w, y2 = s[i + 1] / 300 * size.current.h;
    const len = Math.hypot(x2 - x1, y2 - y1); if (len < 0.5) continue;
    segs.push(<View key={si + '-' + i} pointerEvents="none" style={{ position: 'absolute', left: (x1 + x2) / 2 - len / 2, top: (y1 + y2) / 2 - 1.5, width: len + 1, height: 3, borderRadius: 2,
      backgroundColor: '#1a3a8a', transform: [{ rotate: Math.atan2(y2 - y1, x2 - x1) + 'rad' }] }} />);
  } });
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <ScrollView contentContainerStyle={{ padding: 18, gap: 10 }} scrollEnabled={!drawing}>
            <SponsorLogo sp={o.sponsor} h={40} w={140} />
            <Text style={styles.sheetTitle}>Sponsorship agreement</Text>
            <Line k="Player" v={me?.name} /><Line k="Sponsor" v={o.sponsor.name} />
            <Line k="Boost" v={o.sponsor.boostLong + (o.loyal ? ' (+20% loyalty)' : '')} />
            {!!o.boostx && <Line k="Negotiated" v={`+${o.boostx}% on the boost`} />}
            {!!o.sbonus && <Line k="Signing bonus" v={`+${o.sbonus} XP`} />}
            <Line k="Term" v={`${o.term} days · 3 goals · +${o.goalXp} XP per goal, +${o.allXp} XP when all are met`} />
            <View style={styles.pad} onLayout={e => { size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height }; }} {...pan.panHandlers}>
              {segs}
              {!strokes.length && <View pointerEvents="none"><Text style={styles.padHint} selectable={false}>Sign here with your finger</Text></View>}
            </View>
            <Text style={styles.small}>In-game contract – not a real sponsorship deal.</Text>
            <View style={ui.row}>
              <Btn title="Clear" onPress={() => setStrokes([])} />
              <Btn title="Cancel" onPress={onClose} />
              <Btn kind="pri" title="Sign contract" disabled={ink < 120} loading={busy} onPress={() => onSign(strokes)} style={{ flexGrow: 1 }} />
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>);
}
const Line = ({ k, v }) => <View style={styles.whyRow}><Text style={[styles.small, { width: 100 }]}>{k}</Text><Text style={[styles.p, { flex: 1, fontWeight: '700' }]}>{v}</Text></View>;

function NegSheet({ o, d, onClose, onAsk, busy }) {
  const [sure, setSure] = useState(null);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <ScrollView contentContainerStyle={{ padding: 18, gap: 10 }}>
            <SponsorLogo sp={o.sponsor} h={40} w={140} />
            <Text style={styles.sheetTitle}>Negotiate</Text>
            <Text style={styles.p}>One try per offer. Your form, your level and your loyalty decide how strong you stand. The sponsor can say yes, meet you halfway, say no – or <Text style={{ fontWeight: '900' }}>walk away</Text>.</Text>
            {d.agentNeg && <Text style={styles.p}>🕴️ {d.agentNeg.name} negotiates for you: <Text style={{ fontWeight: '900' }}>{d.agentNeg.neg >= 0 ? '+' : ''}{d.agentNeg.neg}%</Text> chance{d.agentNeg.never ? ' · the sponsor never walks away' : ''}</Text>}
            {d.asks.map(a => <TouchableOpacity key={a.key} disabled={busy} onPress={() => sure === a.key ? onAsk(a.key) : setSure(a.key)}
              style={[styles.ask, sure === a.key && { borderColor: C.orange, backgroundColor: 'rgba(251,88,1,0.1)' }]}>
              <Text style={styles.h3}>{a.label}</Text><Text style={styles.small}>{sure === a.key ? 'Tap again to ask – the sponsor might walk away.' : a.desc}</Text>
            </TouchableOpacity>)}
            {busy && <ActivityIndicator color={C.orange} />}
            <Btn title="Cancel" onPress={onClose} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>);
}

const styles = themed(C => ({
  tourBan: { backgroundColor: C.navy, borderRadius: 16, padding: 16, gap: 6, borderLeftWidth: 6, borderLeftColor: C.orange },
  tourBanName: { color: C.white, fontSize: 22, fontWeight: '900', textTransform: 'uppercase' },
  tourBanSmall: { color: C.barMuted, fontSize: 13, lineHeight: 18 },
  tourBanBtn: { alignSelf: 'flex-start', backgroundColor: C.orange, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9, marginTop: 4 },
  tourBanBtnTxt: { color: C.white, fontWeight: '900', fontSize: 14, textTransform: 'uppercase' },
  h2: { color: C.fg, fontSize: 18, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.5, flexShrink: 1 },
  h3: { color: C.fg, fontSize: 16, fontWeight: '900' },
  p: { color: C.fg, fontSize: 14, lineHeight: 20 },
  small: { color: C.muted, fontSize: 12, lineHeight: 17 },
  muted: { color: C.muted, fontSize: 14 },
  foot: { color: C.muted, fontSize: 12, textAlign: 'center', marginTop: 6 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  goalOpt: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 12 },
  kicker: { fontSize: 11, fontWeight: '800', letterSpacing: 2.2, textTransform: 'uppercase' },
  kLine: { width: 14, height: 2 },
  plate: { backgroundColor: '#fff', borderRadius: 10, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 6 },
  hero: { backgroundColor: C.navy2, borderRadius: 18, padding: 16, gap: 12, borderBottomWidth: 3, borderBottomColor: C.orange },
  photo: { width: 66, height: 66, borderRadius: 16, borderWidth: 3, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  eye: { color: C.orange, fontSize: 11, fontWeight: '800', letterSpacing: 2.4 },
  heroName: { color: C.white, fontSize: 26, fontWeight: '900', textTransform: 'uppercase' },
  heroSmall: { color: C.barMuted, fontSize: 12, fontWeight: '700' },
  lvl: { fontWeight: '900', fontSize: 13, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  need: { color: C.barMuted, fontSize: 13, fontWeight: '700' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
  badgeTxt: { color: C.white, fontSize: 12, fontWeight: '700' },
  spBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 12, padding: 10, borderTopWidth: 3, borderTopColor: C.orange },
  spSmall: { color: '#5B6A85', fontSize: 10, fontWeight: '800', letterSpacing: 1.6 },
  spLine: { color: '#1a4fb0', fontSize: 13, fontWeight: '800' },
  warnBox: { backgroundColor: 'rgba(224,82,82,0.15)', color: C.bad, borderRadius: 10, padding: 10, fontSize: 13, fontWeight: '700', overflow: 'hidden' },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'space-between', backgroundColor: C.panel, borderWidth: 1, borderColor: C.orange, borderRadius: 14, padding: 12 },
  ctaTxt: { color: C.fg, fontSize: 14, fontWeight: '800', flexShrink: 1 },
  moodBar: { height: 10, borderRadius: 6, flexDirection: 'row', overflow: 'visible' },
  moodPin: { position: 'absolute', top: -4, width: 6, height: 18, marginLeft: -3, borderRadius: 3, backgroundColor: C.fg, borderWidth: 1, borderColor: C.panel },
  whyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.line },
  msg: { flexDirection: 'row', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line },
  msgIc: { width: 40, height: 40, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  from: { color: C.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  offer: { borderWidth: 2, borderColor: C.line, borderRadius: 14, padding: 12, gap: 6 },
  loyal: { alignSelf: 'flex-start', color: C.orange, fontSize: 11, fontWeight: '900', letterSpacing: 1.6 },
  boost: { color: C.orangeSoft, fontSize: 22, fontWeight: '900' },
  negRes: { color: C.warn, fontWeight: '800', fontSize: 13 },
  misOp: { flex: 1, borderWidth: 1.5, borderColor: C.line, borderRadius: 12, padding: 10, gap: 2 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { backgroundColor: 'rgba(0,0,0,0.28)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, minWidth: 92, flexGrow: 1 },
  statBig: { color: C.white, fontSize: 20, fontWeight: '900' },
  statSmall: { color: 'rgba(255,255,255,0.75)', fontSize: 11 },
  clHero: { borderRadius: 18, padding: 16, gap: 12 },
  clName: { color: C.white, fontSize: 24, fontWeight: '900', textTransform: 'uppercase' },
  table: { borderWidth: 1, borderColor: C.line, borderRadius: 12, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8, borderTopWidth: 1, borderTopColor: C.line },
  th: { backgroundColor: C.navy, borderTopWidth: 0 },
  thTxt: { color: C.barMuted, fontWeight: '800', fontSize: 11 },
  meRow: { backgroundColor: 'rgba(251,88,1,0.12)' },
  td: { color: C.fg, fontSize: 14 },
  num: { width: 38, textAlign: 'center' },
  dbSide: { alignItems: 'center', gap: 4, width: '34%' },
  dbName: { color: C.fg, fontWeight: '800', fontSize: 12, textAlign: 'center', textTransform: 'uppercase' },
  dbScore: { color: C.fg, fontSize: 30, fontWeight: '900' },
  chi: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: C.line, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  chDay: { color: C.orange, fontSize: 11, fontWeight: '800', letterSpacing: 1.8 },
  opt: { borderWidth: 1.5, borderColor: C.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: C.bg },
  optOn: { backgroundColor: C.orange, borderColor: C.orange },
  optTxt: { color: C.fg, fontSize: 13, fontWeight: '700' },
  stIcon: { width: 68, height: 68, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' },
  stIconSm: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  agk: { borderWidth: 1, borderColor: C.line, borderTopWidth: 4, borderRadius: 14, padding: 12, gap: 6 },
  scrim: { flex: 1, backgroundColor: 'rgba(1,10,30,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '92%' },
  sheetTitle: { color: C.fg, fontSize: 22, fontWeight: '900', textTransform: 'uppercase' },
  pad: { height: 170, userSelect: 'none', touchAction: 'none', cursor: 'crosshair', borderRadius: 12, borderWidth: 2, borderColor: C.line, borderStyle: 'dashed', backgroundColor: '#fff', overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  padHint: { color: '#93A4C7', fontSize: 14 },
  ask: { borderWidth: 1.5, borderColor: C.line, borderRadius: 12, padding: 12, gap: 2 },
}));
