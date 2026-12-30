// Career Tour in the app: the same as career-bot.php on ddl-online.com.
// Everything comes from php/chat-career-tour.php, which runs the website's own Career Tour code (same rules, same data).
// Parts: Tournament (your match, upload, interview, bracket, season), Order of Merit, Bank, Trophies, Hall of Fame,
// Bot Challenges, Players and How it works.
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Image } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { chat, useChat } from '../chat';
import { Btn, RoomPicker, toast, showError, s as ui } from '../components';
import { C, themed } from '../theme';
const CT = '#DB2777';   // Challenge Tour pink

const money = n => '£' + Number(n || 0).toLocaleString('en-GB');
const when = iso => { try { return new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };

export default function CareerTour() {
  const st = useChat();
  const t = st.tour?.tester ? st.tour : null;
  const [part, setPart] = useState('tour');
  const [vpId, setVpId] = useState(null);   // the virtual player whose profile is open
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = async () => {
    setLoading(true); setError(null);
    try { await chat.request('tour.get'); } catch (e) { setError(e.message); }
    setLoading(false);
  };
  useEffect(() => { if (!st.tour || Date.now() - (st.tour.got || 0) > 60_000) load(); }, []);

  const act = async (key, body) => {
    setBusy(key);
    try { const r = await chat.request('tour.do', body); if (r.message) toast(r.message); }
    catch (e) { showError(e); }
    setBusy(null);
  };
  // pick the Dartsmind end screen and let the website read it
  const shot = async (key, target) => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    setBusy(key);
    try { const res = await chat.request('tour.shot', { ...target, uri: a.uri, name: a.fileName || 'screenshot.jpg', type: a.mimeType || 'image/jpeg' }); toast(res.message || 'Saved!'); }
    catch (e) { showError(e); }
    setBusy(null);
  };

  if (!t) return error
    ? <View style={ui.card}><Text style={styles.p}>{error}</Text><Btn kind="pri" title="Try again" onPress={load} /></View>
    : <ActivityIndicator color={C.orange} size="large" style={{ marginTop: 30 }} />;

  const parts = [
    ['tour', 'Tournament', t.tour?.my ? 1 : 0],
    ['oom', 'Order of Merit'],
    ...(t.bankInfo ? [['bank', 'Bank'], ...(t.sponsors ? [['sponsors', 'Sponsors' + (t.sponsors.offers.length ? ' (' + t.sponsors.offers.length + ')' : '')]] : []), ...(t.home ? [['home', 'Home']] : []), ...(t.transport ? [['transport', 'Transport']] : []), ...(t.equipment ? [['equipment', 'Equipment']] : []), ['trophies', 'Trophies'], ['hof', 'Hall of Fame']] : []),
    ['play', 'Bot Challenges', t.bots.open.length],
    ['players', 'Players'],
    ['how', 'How it works'],
  ];
  return <View style={{ gap: 12 }}>
    <TourHero t={t} loading={loading} onRefresh={load} />
    <View style={{ marginHorizontal: -14 }}><RoomPicker rooms={parts} value={part} onChange={setPart} /></View>
    {part === 'tour' && <Tournament t={t} act={act} shot={shot} busy={busy} go={setPart} />}
    {part === 'oom' && <Oom t={t} />}
    {part === 'bank' && <Bank t={t} />}
    {part === 'sponsors' && t.sponsors && <Sponsors S={t.sponsors} act={act} busy={busy} />}
    {part === 'home' && t.home && <Home H={t.home} act={act} busy={busy} />}
    {part === 'transport' && t.transport && <Transport T={t.transport} act={act} busy={busy} />}
    {part === 'equipment' && t.equipment && <Equipment E={t.equipment} act={act} busy={busy} />}
    {part === 'trophies' && <Trophies t={t} />}
    {part === 'hof' && <Hof t={t} />}
    {part === 'play' && <Bots t={t} act={act} shot={shot} busy={busy} />}
    {part === 'players' && (vpId ? <Profile id={vpId} t={t} act={act} busy={busy} back={() => setVpId(null)} /> : <Players t={t} openVp={setVpId} />)}
    {part === 'how' && <How t={t} />}
  </View>;
}

/* ------------------------------------------------------------------ small pieces */
function Kicker({ text, color = C.orange, style }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>
    <View style={[styles.kLine, { backgroundColor: color }]} /><Text style={[styles.kicker, { color }]}>{text}</Text><View style={[styles.kLine, { backgroundColor: color }]} />
  </View>;
}
function Card({ title, color, right, children, style }) {
  return <View style={[ui.card, { gap: 8 }, color && { borderTopWidth: 3, borderTopColor: color }, style]}>
    {(title || right) && <View style={styles.cardHead}>{title ? <Kicker text={title} color={color || C.orange} /> : <View />}{right}</View>}
    {children}
  </View>;
}
const Flag = ({ uri, h = 12 }) => uri ? <Image source={{ uri }} style={{ width: h * 1.5, height: h, borderRadius: 2 }} accessibilityIgnoresInvertColors /> : null;
function Face({ v, size = 44 }) {
  if (v?.photo) return <Image source={{ uri: v.photo }} style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: v.color || C.orange }} />;
  return <View style={[styles.face, { width: size, height: size, borderRadius: size / 2, borderColor: v?.color || C.orange }]}>
    <Text style={{ color: C.white, fontWeight: '900', fontSize: size * 0.36 }}>{v?.initials || '?'}</Text>
  </View>;
}
const Stat = ({ big, small }) => <View style={styles.stat}><Text style={styles.statBig}>{big}</Text><Text style={styles.statSmall}>{small}</Text></View>;
const Pill = ({ text, color = C.orange }) => <Text style={[styles.pill, { borderColor: color, color }]}>{text}</Text>;

function TourHero({ t, loading, onRefresh }) {
  return <View style={styles.hero}>
    <View style={styles.cardHead}>
      <Kicker text={t.phase} />
      <TouchableOpacity onPress={onRefresh} accessibilityLabel="Refresh" style={{ padding: 4 }}>
        {loading ? <ActivityIndicator color={C.orange} /> : <Text style={{ color: C.white, fontSize: 18 }}>↻</Text>}</TouchableOpacity>
    </View>
    <Text style={styles.heroName}>Career Tour</Text>
    <Text style={styles.heroSmall}>A weekly tournament and Bot Challenges against {t.worldSize} virtual players. Play the Dartsmind bot at their level and upload the end screen.</Text>
    <View style={styles.stats}>
      <Stat big={t.me.level} small="Your level" />
      <Stat big={`${t.record[0]}–${t.record[1]}`} small="Won – lost" />
      <Stat big={`${t.today}/${t.daily}`} small="Played today" />
      {t.bank !== null && <Stat big={t.bank >= 100000 ? '£' + Math.round(t.bank / 1000) + 'k' : money(t.bank)} small="Bank" />}
    </View>
  </View>;
}

/* ------------------------------------------------------------------ Tournament */
function Tournament({ t, act, shot, busy, go }) {
  const T = t.tour;
  return <>
    {!T ? <Card title="This week"><Text style={styles.muted}>Your first tournament is being drawn. Pull down to refresh.</Text></Card> : <>
      <View style={[styles.tourHead, { borderLeftColor: T.color }]}>
        <Kicker text={T.stageName + ' · ' + T.size + ' players'} color={T.color === '#0A1F44' ? C.orange : T.color} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Flag uri={T.flag} h={16} /><Text style={[styles.tourName, { flexShrink: 1 }]}>{T.name}</Text></View>
        {T.status === 'open'
          ? <Text style={styles.heroSmall}>Your pace · no deadline{T.fee ? ' · entry fee ' + money(T.fee) : ''}</Text>
          : <Text style={styles.heroSmall}>{T.finishName}{T.prize ? ' · ' + money(T.prize) : ' · no prize money'}</Text>}
        {!!T.note && <Text style={styles.note}>{T.note}</Text>}
        <Text style={styles.heroSmall}>Winner {money(T.prizes[0])}{T.prizes[1] ? ' · runner-up ' + money(T.prizes[1]) : ''}</Text>
        {T.travel > 0 && <Text style={styles.heroSmall}>Travel & hotel {money(T.travel)}{T.trip ? ' · ' + T.trip : ''}{T.cover ? ' · your sponsor pays ' + money(T.cover) : ''} · you pay {money(T.fee + T.travel - T.cover)}</Text>}
      </View>
      {T.hotels && <Card title="Your hotel" right={null}>
        {T.hotels.list.map(h => <View key={h.tier} style={[styles.hotel, h.on && styles.hotelOn]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.hotelType}>{h.type}</Text>
            <Text style={[styles.p, { fontWeight: '800' }]}>{h.name}</Text>
            <Text style={styles.small}>{money(h.price)} · {h.nights} night{h.nights === 1 ? '' : 's'}{h.extra ? ' · ' + h.extra : ''}</Text>
          </View>
          {h.on ? <Text style={[styles.small, { color: C.orange, fontWeight: '800' }]}>✓ Booked</Text>
            : T.hotels.canChange ? <Btn small title="Book" loading={busy === 'h' + h.tier} onPress={() => act('h' + h.tier, { action: 'hotel', tid: T.id, tier: h.tier })} /> : null}
        </View>)}
        {!T.hotels.canChange && T.status === 'open' && <Text style={styles.small}>The hotel can be changed until your first match is uploaded.</Text>}
      </Card>}
      {T.key && <View style={[styles.keyBox, T.key.status === 'met' && styles.keyMet, (T.key.status === 'missed' || T.key.status === 'noshow') && styles.keyOff]}>
        <Text style={{ fontSize: 22 }}>{{ open: '⭐', met: '✅', missed: '➖', noshow: '😠' }[T.key.status] || '⭐'}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.p}><Text style={{ fontWeight: '900' }}>Key event for {T.key.sponsor}</Text> · target: {T.key.target}</Text>
          <Text style={styles.small}>{T.key.status === 'open' ? 'Reach it for a ' + money(T.key.reward) + ' bonus and +25 XP, and a happier sponsor.' : T.key.status === 'met' ? 'Target reached: ' + money(T.key.reward) + ' bonus paid into your bank.' : T.key.status === 'noshow' ? 'Not played: your sponsor is not happy.' : 'Target missed this time.'}</Text>
        </View>
      </View>}
      {T.my && <Card title={'Your next match · ' + T.my.round} color={C.orange}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Face v={T.my.opp} size={52} />
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Flag uri={T.my.opp?.flag} /><Text style={styles.h3}>{T.my.opp?.name}</Text></View>
            <Text style={styles.small}>“{T.my.opp?.nick}” · {T.my.opp?.persona}{T.my.opp?.age ? ' · ' + T.my.opp.age + ' yrs' : ''}</Text>
          </View>
        </View>
        <View style={styles.stats}>
          <Stat big={T.my.level} small="Bot level" /><Stat big={T.my.firstTo} small="First to legs" /><Stat big={T.my.round} small="Round" />
        </View>
        <Text style={styles.p}>In Dartsmind: play the <Text style={{ fontWeight: '900' }}>bot at level {T.my.level}</Text>, 501, <Text style={{ fontWeight: '900' }}>first to {T.my.firstTo} legs</Text>, and upload the match statistics screen. No deadline: play when you are ready.</Text>
        <Btn kind="pri" title="📷 Upload the end screen" loading={busy === 'm' + T.my.id} onPress={() => shot('m' + T.my.id, { match: T.my.id })} />
      </Card>}
      {!T.my && t.next && (t.next.can
        ? <Card title="Ready for more?" color={C.orange}>
            <Text style={styles.p}>{T.status === 'open' ? 'You are out of this tournament.' : 'This tournament is over.'} Go on at your own pace: your next tournament is drawn right away.</Text>
            <Btn kind="pri" title="Next week →" loading={busy === 'next'} onPress={() => act('next', { action: 'nextweek' })} />
          </Card>
        : !!t.next.why && <Text style={[styles.small, { marginVertical: 8 }]}>{t.next.why}</Text>)}
      {t.interview && <Interview iv={t.interview} act={act} busy={busy} />}
      <Bracket T={T} />
    </>}
    {!T && t.interview && <Interview iv={t.interview} act={act} busy={busy} />}
    {t.opens && <Opens O={t.opens} act={act} shot={shot} busy={busy} />}
    <Card title="Your road">
      <View style={styles.wrap}>{t.road.map(r => <Text key={r.key} style={[styles.road, { borderColor: r.color }, r.now && { backgroundColor: r.color, color: C.white }, !r.played && !r.now && { opacity: 0.45 }]}>{r.name}</Text>)}</View>
      <View style={styles.wrap}>
        {t.card && <Pill text={t.card.active ? `🎫 Tour Card · seasons ${t.card.from}–${t.card.until}` : `Tour Card seasons ${t.card.from}–${t.card.until}`} color="#7C3AED" />}
        {t.ticket && <Pill text="🎟️ Q-School ticket" color="#7C3AED" />}
        {t.quals.map(q => <Pill key={q} text={'✅ Qualified: ' + q} color={C.ok} />)}
      </View>
      {t.oom.rank > 0 && <TouchableOpacity onPress={() => go('oom')}><Text style={styles.link}>Order of Merit: #{t.oom.rank} →</Text></TouchableOpacity>}
      {t.ctoom && t.ctoom.rank > 0 && <TouchableOpacity onPress={() => go('oom')}><Text style={[styles.link, { color: CT }]}>Challenge Tour: #{t.ctoom.rank} (top 2 = Tour Card) →</Text></TouchableOpacity>}
    </Card>
    {t.season > 0 && <Card title={'Season ' + t.season}>
      {t.calendar.map(c => <View key={c.week} style={[styles.row, c.now && styles.rowOn]}>
        <Text style={[styles.small, { width: 64 }]}>Week {c.week}</Text>
        <Text style={[styles.p, { flex: 1 }, c.big && { fontWeight: '900' }, c.ct && { color: CT, fontWeight: '800' }]}>{c.big ? '🏆 ' : ''}{c.label}</Text>
        {c.now && <Text style={styles.nowTag}>NOW</Text>}
      </View>)}
    </Card>}
    {t.interviews.length > 0 && <Card title={'The Oche Times' + (t.image ? ' · ' + t.image.emoji + ' ' + t.image.label : '')}>
      {t.interviews.map((iv, i) => <View key={i} style={styles.row2}>
        <Text style={styles.h3}>{iv.title}{iv.about ? ' · ' + iv.about : ''} <Text style={styles.small}>{iv.date}</Text></Text>
        {iv.lines.map((l, j) => <Text key={j} style={styles.p}><Text style={styles.small}>{l.q}{'\n'}</Text>{l.emoji} “{l.a}”</Text>)}
      </View>)}
    </Card>}
    {t.history.length > 0 && <Card title="Your tournaments">
      {t.history.map((h, i) => <View key={i} style={styles.row}>
        <View style={[styles.dot, { backgroundColor: h.color }]} />
        <View style={{ flex: 1 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Flag uri={h.flag} h={10} /><Text style={[styles.p, { flexShrink: 1 }]} numberOfLines={1}>{h.won ? '🏆 ' : ''}{h.name}</Text></View><Text style={styles.small}>{h.stage}{h.open ? ' · Open' : ''} · {h.season ? 'season ' + h.season : 'pre-season'}</Text></View>
        <View style={{ alignItems: 'flex-end' }}><Text style={[styles.p, { fontWeight: '800' }]}>{h.finish}</Text><Text style={styles.small}>{h.prize ? money(h.prize) : '–'}</Text></View>
      </View>)}
    </Card>}
  </>;
}

/* Extra Open tournaments of this week: enter as many as you can pay for */
function Opens({ O, act, shot, busy }) {
  return <Card title="Extra tournaments · Opens">
    <Text style={styles.small}>Enter as many Opens as you can pay for, at any level, on your own risk. Prize money for your bank and a trophy for your cabinet; no XP, no promotion, no Order of Merit money. Entries stay open until you go to the next week.</Text>
    <View style={styles.wrap}>
      {O.list.map(o => <View key={o.oid} style={[styles.opCard, { borderTopColor: o.color }, o.entered && { borderColor: o.color }]}>
        <Text style={[styles.opLab, { color: o.color === '#0A1F44' ? C.orange : o.color }]}>{o.stage}{o.variant === 'high' ? ' · High stakes' : o.variant === 'budget' ? ' · Budget' : ' level'}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Flag uri={o.flag} h={10} /><Text style={[styles.opName, { flexShrink: 1 }]} numberOfLines={4}>{o.name}</Text></View>
        <Text style={styles.small}>{o.size} players · bot {o.bots}</Text>
        <Text style={styles.small}>Entry <Text style={styles.opNum}>{money(o.fee)}</Text> · Winner <Text style={styles.opNum}>{money(o.win)}</Text></Text>
        {o.travel > 0 ? <Text style={styles.small}>+ {money(o.travel)} travel & hotel</Text> : o.sponsorTravel ? <Text style={styles.small}>Travel paid by your sponsor</Text> : null}
        {o.entered ? <Text style={styles.opDone}>{o.result === 'Entered' ? '✓ Entered' : o.result}</Text>
          : !O.entriesOpen ? <Text style={styles.opOff}>Entries closed</Text>
          : !o.afford ? <Text style={styles.opOff}>Not enough in your bank</Text>
          : <Btn small kind="pri" title={'Enter · ' + money(o.fee + (o.travel || 0))} loading={busy === 'o' + o.oid} onPress={() => act('o' + o.oid, { action: 'open', oid: o.oid })} />}
      </View>)}
    </View>
    {O.running.map((r, i) => <View key={i} style={[styles.opRun, { borderLeftColor: r.color }]}>
      <Text style={[styles.opLab, { color: r.color === '#0A1F44' ? C.orange : r.color }]}>{r.stage} level · Open · {r.size} players · {r.left}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Flag uri={r.flag} /><Text style={[styles.h3, { flexShrink: 1 }]}>{r.name}</Text></View>
      {r.my ? <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Face v={r.my.opp} size={38} />
          <View style={{ flex: 1 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Flag uri={r.my.opp?.flag} /><Text style={styles.p}>{r.my.opp?.name}</Text></View>
            <Text style={styles.small}>{r.my.round} · bot level {r.my.level} · first to {r.my.firstTo}</Text></View>
        </View>
        <Btn kind="pri" title="📷 Upload the end screen" loading={busy === 'm' + r.my.id} onPress={() => shot('m' + r.my.id, { match: r.my.id })} />
      </> : r.done ? <Text style={[styles.p, { fontWeight: '800' }]}>{r.result}</Text> : <Text style={styles.muted}>You are out of this Open. The rest of the bracket is played on.</Text>}
      {!!r.rounds?.length && <Bracket T={r} />}
    </View>)}
  </Card>;
}

function Bracket({ T }) {
  const [all, setAll] = useState(false);
  return <Card title="Bracket" right={<TouchableOpacity onPress={() => setAll(!all)}><Text style={styles.link}>{all ? 'My matches' : 'All matches'}</Text></TouchableOpacity>}>
    {T.rounds.map((r, i) => {
      const list = all ? r.matches : r.matches.filter(m => m.mine);
      if (!list.length) return null;
      return <View key={i} style={{ gap: 4 }}>
        <Text style={styles.round}>{r.name} · first to {r.firstTo}</Text>
        {list.map((m, j) => <View key={j} style={[styles.match, m.mine && { borderColor: C.orange }]}>
          {['a', 'b'].map(k => { const e = m[k]; const win = m.winner === k; return <View key={k} style={styles.mRow}>
            <Flag uri={e?.flag} h={10} />
            <Text style={[styles.p, { flex: 1 }, e?.me && { color: C.orange, fontWeight: '900' }, win && { fontWeight: '900' }]} numberOfLines={1}>{e ? (e.me ? e.name : e.short || e.name) : 'TBD'}</Text>
            <Text style={[styles.p, win && { fontWeight: '900' }]}>{m[k === 'a' ? 'la' : 'lb'] ?? (m.wo && win ? 'W/O' : '')}</Text>
          </View>; })}
        </View>)}
      </View>;
    })}
  </Card>;
}

function Interview({ iv, act, busy }) {
  const [pick, setPick] = useState([-1, -1, -1]);
  const ready = pick.every(p => p >= 0);
  return <Card title={'The Oche Times · ' + iv.title} color={C.orange}>
    <Text style={styles.small}>Three questions{iv.about ? ' about ' + iv.about : ''}. Pick your answer: humble, confident, fiery or funny. Open until {when(iv.until)}. +10 XP.</Text>
    {iv.questions.map((q, i) => <View key={i} style={{ gap: 6 }}>
      <Text style={styles.h3}>{i + 1}. {q.q}</Text>
      {q.answers.map((a, j) => <TouchableOpacity key={j} onPress={() => setPick(p => p.map((x, k) => k === i ? j : x))} accessibilityRole="radio" accessibilityState={{ checked: pick[i] === j }}
        style={[styles.ans, pick[i] === j && { borderColor: C.orange, backgroundColor: 'rgba(251,88,1,0.12)' }]}>
        <Text style={styles.p}><Text style={{ fontWeight: '900' }}>{a.emoji} {a.tone}:</Text> {a.text}</Text>
      </TouchableOpacity>)}
    </View>)}
    <Btn kind="pri" title="Give the interview" disabled={!ready} loading={busy === 'iv'} onPress={() => act('iv', { action: 'interview', iv: iv.id, answers: pick })} />
  </Card>;
}

/* ------------------------------------------------------------------ Order of Merit */
function CtOom({ D }) {
  return <Card title={'Challenge Tour · event ' + D.events + ' of ' + D.of} color={CT} right={D.rank ? <Text style={styles.big}>#{D.rank}</Text> : null}>
    <Text style={styles.small}>For players without a Tour Card: prize money from the 5 Challenge Tour events of the season. The top 2 at the end of the season win a Tour Card; the #1 after the last event also plays the Worlds.</Text>
    {D.rows.map((r, i) => <View key={r.rank + '-' + i}>
      {i > 0 && D.rows[i - 1].rank < r.rank - 1 && <Text style={styles.gap}>…</Text>}
      <View style={[styles.row, r.me && styles.rowOn]}>
        <Text style={[styles.rk, r.me && { color: C.orange }]}>{r.rank}</Text>
        <Flag uri={r.flag} />
        <View style={{ flex: 1 }}><Text style={[styles.p, r.me && { fontWeight: '900' }]} numberOfLines={1}>{r.name}</Text>{!!r.nick && <Text style={styles.small} numberOfLines={1}>“{r.nick}” · level {r.level}</Text>}</View>
        <Text style={[styles.p, { fontWeight: '800' }]}>{money(r.money)}</Text>
      </View>
      {r.rank === 2 && <Text style={[styles.line, { color: CT }]}>— 🎫 Tour Card · top 2 —</Text>}
    </View>)}
  </Card>;
}
function Oom({ t }) {
  return <>
    {t.ctoom && t.ctoom.first && <CtOom D={t.ctoom} />}
    <MainOom t={t} />
    {t.ctoom && !t.ctoom.first && <CtOom D={t.ctoom} />}
  </>;
}
function MainOom({ t }) {
  const O = t.oom, lines = O.lines || {};
  return <Card title={(O.season ? 'Career season ' + O.season : 'Pre-season') + ' · week ' + O.weeks} right={O.rank ? <Text style={styles.big}>#{O.rank}</Text> : null}>
    <Text style={styles.small}>Prize money from the tour this season: the Euro Tour, the Majors and the Worlds. Top 16 are seeded in the Majors, top 32 play every Major and the Worlds, top 64 keep their Tour Card.{!O.cardNow ? ' You need a Tour Card to earn Order of Merit money.' : ''}</Text>
    {O.rows.map((r, i) => <View key={r.rank + '-' + i}>
      {i > 0 && O.rows[i - 1].rank < r.rank - 1 && <Text style={styles.gap}>…</Text>}
      <View style={[styles.row, r.me && styles.rowOn]}>
        <Text style={[styles.rk, r.me && { color: C.orange }]}>{r.rank}</Text>
        <Flag uri={r.flag} />
        <View style={{ flex: 1 }}><Text style={[styles.p, r.me && { fontWeight: '900' }]} numberOfLines={1}>{r.name}</Text>{!!r.nick && <Text style={styles.small} numberOfLines={1}>“{r.nick}” · level {r.level}</Text>}</View>
        <Text style={[styles.p, { fontWeight: '800' }]}>{money(r.money)}</Text>
      </View>
      {lines[r.rank] && <Text style={styles.line}>— {lines[r.rank]} · top {r.rank} —</Text>}
    </View>)}
  </Card>;
}

/* ------------------------------------------------------------------ Bank */
function Bank({ t }) {
  const B = t.bankInfo;
  return <>
    <Card title="Your career bank" color={C.ok} right={<Text style={styles.big}>{money(B.balance)}</Text>}>
      <Text style={styles.p}>Prize money won: <Text style={{ fontWeight: '900' }}>{money(B.won)}</Text> · entry fees paid: <Text style={{ fontWeight: '900' }}>{money(B.fees)}</Text>{B.travel ? <> · travel & hotel: <Text style={{ fontWeight: '900' }}>{money(B.travel)}</Text></> : null}{B.sponsor ? <> · from your sponsor: <Text style={{ fontWeight: '900', color: C.ok }}>{money(B.sponsor)}</Text></> : null}</Text>
      <Text style={styles.small}>Every tournament costs an entry fee, the Café too. From the International stage you also pay travel & hotel: cheap in your own country, more elsewhere in Europe, most from outside Europe. A happy sponsor pays part or all of it. The Order of Merit counts the prize money you won, so paying never costs you places. Can't pay entry + travel? You are not entered and play a cheaper tournament that week. Completely broke? The DDL Starter Fund pays your Café entry.</Text>
    </Card>
    <Card title="Entry fees">
      <View style={styles.wrap}>{B.feesTable.map(f => <View key={f.name} style={[styles.feeBox, { borderTopColor: f.color }]}>
        <Text style={styles.small}>{f.name}</Text><Text style={[styles.h3, { color: f.color === '#0A1F44' ? C.fg : f.color }]}>{f.fee ? money(f.fee) : 'Free'}</Text>
        {!!f.top && <Text style={styles.small}>Winner {money(f.top)}</Text>}
      </View>)}</View>
    </Card>
    <Card title="Statement">
      {B.list.map((l, i) => <View key={i} style={styles.row}>
        <View style={{ flex: 1 }}><Text style={styles.p} numberOfLines={2}>{l.label}</Text><Text style={styles.small}>{l.date}</Text></View>
        <Text style={[styles.p, { fontWeight: '900', color: l.amount >= 0 ? C.ok : C.bad }]}>{l.amount >= 0 ? '+' : '–'}{money(Math.abs(l.amount))}</Text>
      </View>)}
    </Card>
  </>;
}

/* ------------------------------------------------------------------ Sponsors (the sponsor ladder) */
const LADDER = ['Cafés, chip shops, garages from your town', 'Breweries, car dealers, building firms', 'Hotel chains, an airline, energy drinks', 'Darts, sportswear, cars, watches'];
const NEED = ['Everyone', 'From the International stage', 'With a Tour Card', 'Tour Card + top 16 or a big title'];
function SponsorCard({ c, offer, act, busy }) {
  return <View style={[styles.spCard, { borderTopColor: c.color }, offer && { backgroundColor: 'rgba(255,122,0,0.08)' }]}>
    <Kicker text={c.tierName + ' · ' + (c.slot === 'small' ? 'small' : 'main')} color={c.color} />
    <Text style={styles.h3}>{c.name}</Text>
    <Text style={styles.small}>{c.kind}{c.city ? ' · ' + c.city : ''} · contact: {c.who}</Text>
    <View style={[styles.wrap, { marginVertical: 8 }]}>
      <Stat big={money(c.week)} small="per tournament" />
      {!!c.sign && <Stat big={money(c.sign)} small={offer ? 'when you sign' : 'signing fee'} />}
      <Stat big={money(c.bonus)} small="season bonus" />
      {!offer && <Stat big={money(c.earned)} small={c.weeks + ' weeks'} />}
    </View>
    <Text style={styles.p}>Goal: {c.goal}{c.progress ? ' · ' + c.progress : ''}</Text>
    {!offer && <>
      <View style={styles.moodBar}><View style={{ width: c.mood + '%', height: '100%', backgroundColor: c.mood >= 60 ? C.ok : c.mood >= 40 ? '#CA8A04' : C.bad }} /></View>
      <Text style={styles.small}>{c.moodName} ({c.mood}/100) · until the end of career season {c.until}</Text>
    </>}
    {offer ? <View style={[styles.wrap, { marginTop: 10 }]}>
      <Btn kind="pri" title="Sign the contract" loading={busy === 'sp' + c.id} onPress={() => act('sp' + c.id, { action: 'sponsor', id: c.id, answer: 'yes' })} />
      <Btn title="No thanks" loading={busy === 'spn' + c.id} onPress={() => act('spn' + c.id, { action: 'sponsor', id: c.id, answer: 'no' })} />
      {!!c.validUntil && <Text style={styles.small}>Valid until {c.validUntil} (career date)</Text>}
    </View> : c.slot === 'small' && <Btn title="End contract" loading={busy === 'spe' + c.id} onPress={() => act('spe' + c.id, { action: 'sponsor', id: c.id, answer: 'end' })} />}
  </View>;
}
function Sponsors({ S, act, busy }) {
  return <>
    <Card title="Your sponsors">
      <Text style={styles.p}>Start with the chip shop around the corner, end with a big brand on your chest. One main sponsor and up to two small ones. They pay for every tournament you finish, a bonus for their season goal, and the bigger ones pay your travel. Unhappy sponsors leave.</Text>
      <View style={[styles.wrap, { marginTop: 10 }]}>{S.tiers.map((x, i) => <View key={x.name} style={[styles.feeBox, { borderTopColor: x.color, opacity: i < S.max ? 1 : 0.45 }]}>
        <Text style={[styles.small, { color: x.color, fontWeight: '900', letterSpacing: 1.5, textTransform: 'uppercase' }]}>{x.name}</Text>
        <Text style={styles.p}>{LADDER[i]}</Text><Text style={styles.small}>{NEED[i]}</Text>
      </View>)}</View>
    </Card>
    {S.offers.length > 0 && <Card title={'Offers (' + S.offers.length + ')'} color={C.orange}>{S.offers.map(c => <SponsorCard key={c.id} c={c} offer act={act} busy={busy} />)}</Card>}
    <Card title="Your contracts">
      {S.active.length ? S.active.map(c => <SponsorCard key={c.id} c={c} act={act} busy={busy} />) : <Text style={styles.muted}>No sponsor yet. Play your tournaments: the first offers come soon.</Text>}
    </Card>
  </>;
}

/* ------------------------------------------------------------------ Home (where you live) */
function Home({ H, act, busy }) {
  const c = H.current;
  return <>
    <Card title="Your home">
      <Image source={{ uri: c.img }} style={{ width: '100%', aspectRatio: 200 / 120, borderRadius: 12 }} resizeMode="contain" />
      <Text style={[styles.h3, { marginTop: 10 }]}>{c.name}</Text>
      <Text style={styles.small}>{c.line}</Text>
      <View style={[styles.wrap, { marginTop: 8 }]}>
        <Stat big={'+' + c.xp + '%'} small="XP per match" />
        <Stat big={'+' + c.sponsor + '%'} small="sponsor money" />
        <Stat big={money(c.bills)} small={(c.type === 'rent' ? 'rent' : 'bills') + ' per week'} />
        {c.type === 'buy' && <Stat big={money(c.sell)} small="if you sell" />}
      </View>
      <Text style={[styles.small, { marginTop: 8 }]}>A better home: more XP for every Career Tour match and sponsors who pay more. Rent: pay every career week, nothing back when you leave. Buy: pay the price and lower bills, 80% back when you sell.</Text>
    </Card>
    {H.list.filter(h => !h.here).map(h => <View key={h.key} style={styles.spCard}>
      <Image source={{ uri: h.img }} style={{ width: '100%', aspectRatio: 200 / 120, borderRadius: 10 }} resizeMode="contain" />
      <Kicker text={h.type === 'buy' ? 'To buy' : h.type === 'rent' ? 'To rent' : 'Free'} color={C.orange} style={{ marginTop: 8 }} />
      <Text style={styles.h3}>{h.name}</Text>
      <Text style={styles.small}>{h.line}</Text>
      <Text style={[styles.p, { marginTop: 6 }]}>{h.type === 'buy' ? money(h.price) + ' to buy · ' + money(h.bills) + ' bills a week · 80% back when you sell' : h.type === 'rent' ? money(h.bills) + ' rent a week' : 'No rent, no bills'}</Text>
      <Text style={styles.p}>{h.xp ? '+' + h.xp + '% XP' : 'No extra XP'} · {h.sponsor ? '+' + h.sponsor + '% sponsor money' : 'no extra sponsor money'}</Text>
      <View style={[styles.wrap, { marginTop: 8 }]}>
        <Btn kind="pri" title={h.type === 'buy' ? 'Buy' : h.type === 'rent' ? 'Rent' : 'Move here'} disabled={!h.can} loading={busy === 'home' + h.key} onPress={() => act('home' + h.key, { action: 'home', home: h.key })} />
        <Text style={styles.small}>{h.cost > 0 ? (h.can ? 'You pay ' + money(h.cost) + (h.type === 'rent' ? ' (first week)' : '') : 'You need ' + money(h.cost)) : h.cost < 0 ? 'You get ' + money(-h.cost) + ' back' : 'Free'}</Text>
      </View>
    </View>)}
  </>;
}

/* ------------------------------------------------------------------ Transport */
const ZONES = ['home country', 'Europe', 'rest of the world'];
const tripTxt = (p, hot) => { const o = p.map((v, i) => v ? '−' + v + '% ' + ZONES[i] : null).filter(Boolean); return (o.length ? 'Trips: ' + o.join(', ') : 'No cheaper trips') + (hot ? ' · hotels −' + hot + '%' : ''); };
function Transport({ T, act, busy }) {
  const c = T.current;
  return <>
    <Card title="Your transport">
      <Image source={{ uri: c.img }} style={{ width: '100%', aspectRatio: 200 / 120, borderRadius: 12 }} resizeMode="contain" />
      <Text style={[styles.h3, { marginTop: 10 }]}>{c.name}</Text>
      <Text style={styles.small}>{c.line}</Text>
      <View style={[styles.wrap, { marginTop: 8 }]}>
        <Stat big={'+' + c.xp + '%'} small="XP per match" />
        <Stat big={'+' + c.sponsor + '%'} small="sponsor money" />
        <Stat big={money(c.bills)} small={(c.type === 'rent' ? 'lease' : 'upkeep') + ' per week'} />
        {c.type === 'buy' && <Stat big={money(c.sell)} small="if you sell" />}
      </View>
      <Text style={styles.small}>{tripTxt(c.trip, c.hotel)}</Text>
    </Card>
    {T.list.filter(h => !h.here).map(h => <View key={h.key} style={styles.spCard}>
      <Image source={{ uri: h.img }} style={{ width: '100%', aspectRatio: 200 / 120, borderRadius: 10 }} resizeMode="contain" />
      <Kicker text={h.type === 'buy' ? 'To buy' : h.type === 'rent' ? 'To lease' : 'Free'} color={C.orange} style={{ marginTop: 8 }} />
      <Text style={styles.h3}>{h.name}</Text>
      <Text style={styles.small}>{h.line}</Text>
      <Text style={[styles.p, { marginTop: 6 }]}>{h.type === 'buy' ? money(h.price) + ' to buy · ' + h.back + '% back when sold' + (h.bills ? ' · ' + money(h.bills) + ' a week' : '') : h.type === 'rent' ? money(h.bills) + ' a week' : 'Free'}</Text>
      <Text style={styles.p}>{tripTxt(h.trip, h.hotel)}</Text>
      <Text style={styles.p}>{h.xp ? '+' + h.xp + '% XP' : 'No extra XP'} · {h.sponsor ? '+' + h.sponsor + '% sponsor money' : 'no extra sponsor money'}</Text>
      <View style={[styles.wrap, { marginTop: 8 }]}>
        <Btn kind="pri" title={h.type === 'buy' ? 'Buy' : h.type === 'rent' ? 'Lease' : 'Switch'} disabled={!h.can} loading={busy === 'ride' + h.key} onPress={() => act('ride' + h.key, { action: 'ride', ride: h.key })} />
        <Text style={styles.small}>{h.cost > 0 ? (h.can ? 'You pay ' + money(h.cost) + (h.type === 'rent' ? ' (first week)' : '') : 'You need ' + money(h.cost)) : h.cost < 0 ? 'You get ' + money(-h.cost) + ' back' : 'Free'}</Text>
      </View>
    </View>)}
  </>;
}

/* ------------------------------------------------------------------ Equipment */
function Equipment({ E, act, busy }) {
  return <>
    <Card title="Your equipment">
      <View style={styles.wrap}>
        <Stat big={'+' + E.xp + '%'} small="XP per match" />
        <Stat big={'+' + E.sponsor + '%'} small="sponsor money" />
      </View>
      <Text style={styles.small}>Build your own set: buy once, keep forever, switch whenever you like. Barrels, flights, points and cases are for your collection and your profile: no effect on XP or results. Only better practice lights at home give a little extra XP.</Text>
    </Card>
    {E.cats.map(c => <Card key={c.key} title={c.name}>
      {c.items.map(it => <View key={it.key} style={[styles.spCard, { flexDirection: 'row', gap: 10, alignItems: 'center' }, it.use && { borderColor: C.ok }]}>
        <Image source={{ uri: it.img }} style={{ width: 84, height: 56, borderRadius: 8 }} resizeMode="cover" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.p, { fontWeight: '900' }]}>{it.name}</Text>
          <Text style={styles.small}>{it.line}</Text>
          {!!it.xp && <Text style={styles.small}>+{it.xp}% XP{it.sponsor ? ' · +' + it.sponsor + '% sponsor money' : ''}</Text>}
        </View>
        {it.use ? <Text style={[styles.small, { color: C.ok, fontWeight: '900' }]}>In use</Text>
          : <Btn small kind={it.own ? 'default' : 'pri'} title={it.own ? 'Use' : money(it.price)} disabled={!it.can} loading={busy === 'g' + it.key} onPress={() => act('g' + it.key, { action: 'gear', item: it.key })} />}
      </View>)}
    </Card>)}
  </>;
}

/* ------------------------------------------------------------------ Trophies & Hall of Fame */
function Trophies({ t }) {
  const T = t.trophies;
  return <>
    <View style={styles.cabinet}>
      <Kicker text={`Trophy cabinet · ${T.count} title${T.count === 1 ? '' : 's'}`} />
      {!T.cups.length && <Text style={[styles.heroSmall, { textAlign: 'center', marginVertical: 20 }]}>Your cabinet is still empty. Win your first Café title to put a trophy on the shelf.</Text>}
      <View style={[styles.wrap, { justifyContent: 'center' }]}>
        {T.cups.map((c, i) => <View key={i} style={[styles.cup, c.big && { width: '47%' }]}>
          {c.n > 1 && <Text style={styles.cupX}>×{c.n}</Text>}
          <Text style={{ fontSize: c.big ? 44 : 32 }}>🏆</Text>
          <View style={[styles.cupBar, { backgroundColor: c.color }]} />
          <Text style={styles.cupName} numberOfLines={2}>{c.name}</Text>
          <Text style={styles.cupSmall}>{c.stage} · {c.seasons}</Text>
        </View>)}
      </View>
    </View>
    <Card title="Titles & best results">
      <View style={styles.wrap}>
        {T.titles.map(x => <View key={x.name} style={[styles.feeBox, { borderTopColor: x.color }]}><Text style={styles.small}>{x.name}</Text><Text style={styles.h3}>{x.n}×</Text><Text style={styles.small}>{x.best}</Text></View>)}
        <View style={[styles.feeBox, { borderTopColor: '#7C3AED' }]}><Text style={styles.small}>Q-School</Text><Text style={styles.h3}>{t.card ? '🎫' : '–'}</Text><Text style={styles.small}>{T.qschool}</Text></View>
      </View>
    </Card>
  </>;
}
function Hof({ t }) {
  const H = t.hof;
  const Top = ({ title, list, pre = '' }) => <Card title={title}>
    {!list.length ? <Text style={styles.muted}>Nobody yet.</Text> : list.map((r, i) => <View key={i} style={[styles.row, r.me && styles.rowOn]}>
      <Text style={styles.rk}>{i + 1}</Text><Text style={[styles.p, { flex: 1 }]}>{r.name}</Text><Text style={[styles.p, { fontWeight: '900' }]}>{pre}{Number(r.n).toLocaleString('en-GB')}</Text></View>)}
  </Card>;
  return <>
    <Card title="Hall of Fame · all careers"><Text style={styles.small}>The firsts and the records of every DDL career. Every player writes their own story, but the Hall of Fame is shared.</Text></Card>
    <View style={styles.wrap}>{H.firsts.map((f, i) => <View key={i} style={[styles.first, { backgroundColor: f.name ? f.color : C.panel, borderColor: f.color }]}>
      <Text style={[styles.firstLab, !f.name && { color: C.muted }]}>{f.label}</Text>
      <Text style={[styles.firstName, !f.name && { color: C.muted }]}>{f.name || 'Still open'}</Text>
      <Text style={[styles.firstSmall, !f.name && { color: C.muted }]}>{f.name ? f.tour + ' · ' + f.date : 'Who will be first?'}</Text>
    </View>)}</View>
    {H.champs.length > 0 && <Card title="Career World Champions">{H.champs.map((c, i) => <Text key={i} style={styles.p}>🏆 Season {c.season}: <Text style={{ fontWeight: '900' }}>{c.name}</Text></Text>)}</Card>}
    <Top title="Most titles" list={H.titles} />
    <Top title="Most Majors (incl. Worlds)" list={H.majors} />
    <Top title="Most career prize money" list={H.money} pre="£" />
  </>;
}

/* ------------------------------------------------------------------ Bot Challenges */
function Bots({ t, act, shot, busy }) {
  const B = t.bots, R = B.rules, full = B.open.length >= R.open;
  return <>
    <Card title="Bot Challenges">
      <Text style={styles.small}>Challenge a virtual player around your level (±{R.range}). Play the Dartsmind bot at their level and upload the end screen within {R.days} days. Max {R.daily} a day, {R.open} open at a time. A win gives {R.win} XP.</Text>
      <Text style={styles.p}>Played today: <Text style={{ fontWeight: '900' }}>{B.today}/{R.daily}</Text></Text>
    </Card>
    {B.open.map(c => <Card key={c.id} title={c.kind === 'invite' ? 'Invitation' : 'Open challenge'} color={C.orange}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Face v={c.opp} />
        <View style={{ flex: 1 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Flag uri={c.opp?.flag} /><Text style={styles.h3}>{c.opp?.name}</Text></View>
          <Text style={styles.small}>Bot level {c.level} · first to {c.firstTo} · {c.left}</Text></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn kind="pri" style={{ flex: 1 }} title="📷 Upload" loading={busy === 'c' + c.id} onPress={() => shot('c' + c.id, { challenge: c.id })} />
        <Btn kind="ghost" title="Withdraw" loading={busy === 'x' + c.id} onPress={() => act('x' + c.id, { action: 'cancel', id: c.id })} />
      </View>
    </Card>)}
    <Card title="Challenge a player">
      {full ? <Text style={styles.muted}>You have {R.open} open challenges. Play one first.</Text>
        : B.candidates.slice(0, 15).map(v => <View key={v.id} style={styles.row}>
          <Face v={v} size={34} />
          <View style={{ flex: 1 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Flag uri={v.flag} h={10} /><Text style={styles.p} numberOfLines={1}>{v.name}</Text></View>
            <Text style={styles.small}>Level {v.level} · {v.tier}{v.played ? ` · you ${v.won}–${v.lost}` : ''}</Text></View>
          <Btn small title="FT3" loading={busy === 'n3' + v.id} onPress={() => act('n3' + v.id, { action: 'challenge', vp: v.id, first_to: 3 })} />
          <Btn small title="FT5" loading={busy === 'n5' + v.id} onPress={() => act('n5' + v.id, { action: 'challenge', vp: v.id, first_to: 5 })} />
        </View>)}
    </Card>
    {B.done.length > 0 && <Card title="Played">
      {B.done.map((c, i) => <View key={i} style={styles.row}>
        <Text style={[styles.p, { flex: 1 }]} numberOfLines={1}>{c.opp}</Text>
        <Text style={[styles.p, { fontWeight: '900', color: c.status === 'won' ? C.ok : c.status === 'lost' ? C.bad : C.muted }]}>{c.status === 'won' ? 'Won ' : c.status === 'lost' ? 'Lost ' : c.status}{c.score}</Text>
        <Text style={[styles.small, { width: 70, textAlign: 'right' }]}>{c.xp ? '+' + c.xp + ' XP' : ''} {c.date}</Text>
      </View>)}
    </Card>}
  </>;
}

/* ------------------------------------------------------------------ Players & How it works */
function Players({ t, openVp }) {
  const [open, setOpen] = useState(null);
  const P = t.players;
  return <>
    {P.tiers.map(tr => <Card key={tr.name} title={`${tr.name} · level ${tr.range} · ${tr.list.length}`} color={tr.color}>
      {(open === tr.name ? tr.list : tr.list.slice(0, 6)).map(v => <TouchableOpacity key={v.id} style={styles.row} onPress={() => openVp(v.id)}>
        <Face v={v} size={34} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Flag uri={v.flag} h={10} /><Text style={styles.p} numberOfLines={1}>{v.name}</Text></View>
          <Text style={styles.small} numberOfLines={1}>“{v.nick}”{v.age ? ' · ' + v.age + ' yrs' : ''}{v.rookie ? ' · New talent S' + v.rookie : ''}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}><Text style={[styles.p, { fontWeight: '900' }]}>{v.level}</Text><Text style={styles.small}>{v.played ? `${v.won}–${v.lost}` : '–'}</Text></View>
      </TouchableOpacity>)}
      {tr.list.length > 6 && <TouchableOpacity onPress={() => setOpen(open === tr.name ? null : tr.name)}><Text style={styles.link}>{open === tr.name ? 'Show less' : `Show all ${tr.list.length}`}</Text></TouchableOpacity>}
    </Card>)}
    {P.retired.length > 0 && <Card title={`Retired · ${P.retired.length}`} color={C.muted}>
      {(open === 'ret' ? P.retired : P.retired.slice(0, 6)).map(v => <TouchableOpacity key={v.id} style={styles.row} onPress={() => openVp(v.id)}>
        <Flag uri={v.flag} h={10} /><Text style={[styles.p, { flex: 1 }]} numberOfLines={1}>{v.name}</Text><Text style={styles.small}>season {v.retired}</Text></TouchableOpacity>)}
      {P.retired.length > 6 && <TouchableOpacity onPress={() => setOpen(open === 'ret' ? null : 'ret')}><Text style={styles.link}>{open === 'ret' ? 'Show less' : `Show all ${P.retired.length}`}</Text></TouchableOpacity>}
    </Card>}
  </>;
}
const lite = c => (String(c).toUpperCase() === '#0A1F44' ? '#9DB2D8' : c);   // the navy of the Worlds is too dark on the dark app
function Profile({ id, t, act, busy, back }) {
  const [p, setP] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { setP(null); setErr(null); chat.request('tour.vp', { vp: id }).then(setP).catch(e => setErr(e.message)); }, [id]);
  const backLink = <TouchableOpacity onPress={back}><Text style={styles.link}>← All players</Text></TouchableOpacity>;
  if (err) return <Card title="Player">{backLink}<Text style={styles.p}>{err}</Text></Card>;
  if (!p) return <ActivityIndicator color={C.orange} style={{ marginTop: 20 }} />;
  const me = t.me, R = t.bots?.rules;
  const canChallenge = !p.retired && me && R && Math.abs(p.level - me.level) <= R.range;
  const stats = [[p.level + (p.form > 0 ? ' ▲' : p.form < 0 ? ' ▼' : ''), 'Level this month'], [String(p.avg), '≈ Average'], [p.oom ? '#' + p.oom : '–', 'Order of Merit'],
    ...(p.ct ? [['#' + p.ct, 'Challenge Tour']] : []), [String(p.titleCount), 'Titles in your world'], [p.h2h.w + '–' + p.h2h.l, 'You against him']];
  return <>
    <Card title={p.tier + ' · bot ' + p.tierRange} color={p.color}>
      {backLink}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Face v={p} size={64} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Flag uri={p.flag} /><Text style={styles.h3}>{p.name}</Text></View>
          <Text style={[styles.p, { color: p.color, fontStyle: 'italic', fontWeight: '800' }]}>“{p.nick}”</Text>
          <Text style={styles.small}>{p.country}{p.age ? ' · ' + p.age + ' years' : ''} · {p.type} · {p.arc}{p.retired ? ' · retired in season ' + p.retired : p.debut ? ' · new talent S' + p.debut : ''}</Text>
        </View>
      </View>
      <Text style={styles.p}>{p.bio}</Text>
      {!!p.shirt && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {p.shirtImg ? <Image source={{ uri: p.shirtImg }} style={{ width: 64, height: 64 }} /> : <View style={{ flexDirection: 'row', width: 30, height: 20, borderRadius: 4, overflow: 'hidden' }}><View style={{ flex: 3, backgroundColor: p.shirtA }} /><View style={{ flex: 2, backgroundColor: p.shirtB }} /></View>}
        <Text style={[styles.small, { flex: 1 }]}>Shirt: {p.shirt}</Text></View>}
      {!!p.facts && <View style={[styles.wrap, { borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12 }]}>
        {[['Born', p.facts.birthday], ['Hometown', p.facts.hometown], ['Throws', p.facts.hand], ['Darts', p.facts.darts], ['Height', p.facts.height], ['Playing since', p.facts.since], ['Favourite double', p.facts.double], ['Day job', p.facts.job]].map(([l, x]) =>
          <View key={l} style={{ width: '46%' }}><Text style={[styles.small, { letterSpacing: 1.2, textTransform: 'uppercase' }]}>{l}</Text><Text style={[styles.p, { fontWeight: '800' }]}>{x}</Text></View>)}
      </View>}
      <View style={styles.wrap}>{stats.map(([b, l]) => <View key={l} style={[styles.vpStat, { borderTopColor: p.color }]}><Text style={styles.big}>{b}</Text><Text style={styles.small}>{l}</Text></View>)}</View>
      {canChallenge && <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn small kind="pri" title="Challenge · FT3" loading={busy === 'n3' + p.id} onPress={() => act('n3' + p.id, { action: 'challenge', vp: p.id, first_to: 3 })} />
        <Btn small title="FT5" loading={busy === 'n5' + p.id} onPress={() => act('n5' + p.id, { action: 'challenge', vp: p.id, first_to: 5 })} />
      </View>}
    </Card>
    <Card title={'You against ' + p.first}>
      {p.h2h.list.length === 0 ? <Text style={styles.muted}>You have never played him.</Text> : p.h2h.list.map((m, i) => <View key={i} style={styles.row}>
        <Text style={[styles.p, { flex: 1 }]} numberOfLines={2}>{m.what}</Text>
        <Text style={[styles.small, { fontWeight: '900', color: m.won ? C.ok : C.bad }]}>{m.won ? 'WON' : 'LOST'} {m.score}</Text></View>)}
    </Card>
    <Card title="Trophies in your world">
      {p.titles.length === 0 ? <Text style={styles.muted}>No titles yet.</Text> : <>
        <View style={styles.wrap}>{p.titlesByStage.map(s => <Text key={s.name} style={[styles.small, { color: lite(s.color), fontWeight: '900' }]}>{s.n}× {s.name.toUpperCase()}</Text>)}</View>
        {p.titles.map((x, i) => <View key={i} style={styles.row}><Text style={{ fontSize: 16 }}>🏆</Text><Flag uri={x.flag} h={10} /><Text style={[styles.p, { flex: 1 }]} numberOfLines={1}>{x.name}</Text><Text style={styles.small}>S{x.season}</Text></View>)}
      </>}
    </Card>
    <Card title="Latest tournaments in your world">
      {p.recent.length === 0 ? <Text style={styles.muted}>Not in any of your tournaments yet.</Text> : p.recent.map((x, i) => <View key={i} style={styles.row}>
        <Flag uri={x.flag} h={10} />
        <View style={{ flex: 1 }}><Text style={styles.p} numberOfLines={1}>{x.name}</Text><Text style={[styles.small, { color: lite(x.color), fontWeight: '800' }]}>{x.stage.toUpperCase()} · S{x.season}</Text></View>
        <Text style={[styles.p, { fontWeight: '900' }]}>{x.won ? '🏆 ' : ''}{x.label}</Text></View>)}
    </Card>
  </>;
}
function How({ t }) {
  return <Card title="How it works">{t.how.map((h, i) => <Text key={i} style={styles.p}>• {h}</Text>)}</Card>;
}

const styles = themed(C => ({
  p: { color: C.fg, fontSize: 14, lineHeight: 20 },
  h3: { color: C.fg, fontSize: 16, fontWeight: '900' },
  small: { color: C.muted, fontSize: 12, lineHeight: 17 },
  muted: { color: C.muted, fontSize: 14 },
  big: { color: C.orange, fontSize: 22, fontWeight: '900' },
  link: { color: C.orange, fontWeight: '800', fontSize: 13 },
  kicker: { fontSize: 11, fontWeight: '800', letterSpacing: 2.2, textTransform: 'uppercase' },
  kLine: { width: 14, height: 2 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  hero: { backgroundColor: C.navy2, borderRadius: 18, padding: 16, gap: 8, borderBottomWidth: 3, borderBottomColor: C.orange },
  heroName: { color: C.white, fontSize: 26, fontWeight: '900', textTransform: 'uppercase' },
  heroSmall: { color: C.barMuted, fontSize: 13, lineHeight: 18 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { backgroundColor: 'rgba(0,0,0,0.28)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, minWidth: 80, flexGrow: 1 },
  statBig: { color: C.white, fontSize: 18, fontWeight: '900' },
  statSmall: { color: C.barMuted, fontSize: 11, fontWeight: '700' },
  tourHead: { backgroundColor: C.navy, borderRadius: 16, padding: 16, gap: 6, borderLeftWidth: 6 },
  tourName: { color: C.white, fontSize: 24, fontWeight: '900', textTransform: 'uppercase' },
  note: { color: '#FFC58F', fontSize: 13, lineHeight: 18 },
  face: { backgroundColor: C.navy2, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  pill: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, fontSize: 12, fontWeight: '800', overflow: 'hidden' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  road: { borderWidth: 2, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4, color: C.fg, fontSize: 12, fontWeight: '800', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderTopWidth: 1, borderTopColor: C.line },
  row2: { gap: 4, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line },
  rowOn: { backgroundColor: 'rgba(251,88,1,0.12)', borderRadius: 8, paddingHorizontal: 6 },
  nowTag: { color: C.white, backgroundColor: C.orange, fontSize: 10, fontWeight: '900', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  round: { color: C.muted, fontSize: 11, fontWeight: '900', letterSpacing: 1.6, textTransform: 'uppercase', marginTop: 6 },
  match: { borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  mRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  ans: { borderWidth: 1.5, borderColor: C.line, borderRadius: 12, padding: 10 },
  rk: { width: 30, color: C.muted, fontWeight: '900', fontSize: 14 },
  gap: { color: C.muted, textAlign: 'center' },
  line: { color: C.orange, fontSize: 10, fontWeight: '900', letterSpacing: 1.4, textAlign: 'center', textTransform: 'uppercase', paddingVertical: 4 },
  vpStat: { minWidth: 96, flexGrow: 1, borderTopWidth: 3, backgroundColor: C.panel, borderRadius: 10, padding: 10 },
  hotel: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, marginBottom: 8 },
  hotelOn: { borderColor: C.orange, backgroundColor: 'rgba(255,122,0,0.10)' },
  hotelType: { color: C.orange, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' },
  keyBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#C99A06', backgroundColor: 'rgba(255,176,32,0.12)', borderRadius: 12, padding: 12, marginBottom: 12 },
  keyMet: { borderColor: '#1F8A57', backgroundColor: 'rgba(31,138,87,0.16)' },
  keyOff: { borderColor: C.line, backgroundColor: C.panel },
  spCard: { borderWidth: 1, borderColor: C.line, borderTopWidth: 4, borderRadius: 12, padding: 12, marginBottom: 12 },
  moodBar: { height: 8, borderRadius: 5, backgroundColor: C.line, overflow: 'hidden', marginTop: 8, marginBottom: 4 },
  feeBox: { flexGrow: 1, minWidth: 96, borderWidth: 1, borderColor: C.line, borderTopWidth: 4, borderRadius: 10, padding: 8, gap: 2, backgroundColor: C.panel },
  cabinet: { backgroundColor: '#0E1D3D', borderRadius: 16, padding: 14, gap: 12, borderWidth: 3, borderColor: '#3A2414', borderBottomWidth: 12 },
  cup: { width: '30%', alignItems: 'center', paddingVertical: 6, position: 'relative' },
  cupX: { position: 'absolute', top: 0, right: 4, backgroundColor: C.orange, color: '#1A0D00', fontWeight: '900', fontSize: 11, paddingHorizontal: 6, borderRadius: 999, overflow: 'hidden', zIndex: 2 },
  cupBar: { width: 34, height: 4, borderRadius: 2, marginTop: 2 },
  cupName: { color: C.white, fontWeight: '800', fontSize: 11, textAlign: 'center', textTransform: 'uppercase', marginTop: 4 },
  cupSmall: { color: '#AAB6D3', fontSize: 10, textAlign: 'center' },
  first: { flexGrow: 1, minWidth: 150, borderRadius: 12, padding: 12, gap: 2, borderWidth: 1 },
  firstLab: { color: 'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase' },
  firstName: { color: C.white, fontSize: 18, fontWeight: '900', textTransform: 'uppercase' },
  firstSmall: { color: 'rgba(255,255,255,0.85)', fontSize: 11 },
  opCard: { flexGrow: 1, flexBasis: '46%', minWidth: 140, borderWidth: 1, borderColor: C.line, borderTopWidth: 4, borderRadius: 12, padding: 10, gap: 4, backgroundColor: C.panel },
  opLab: { fontSize: 9.5, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' },
  opName: { color: C.fg, fontSize: 14, fontWeight: '900', textTransform: 'uppercase' },
  opNum: { color: C.fg, fontWeight: '900' },
  opDone: { color: C.ok, fontWeight: '900', textAlign: 'center', paddingVertical: 6 },
  opOff: { color: C.muted, fontWeight: '700', textAlign: 'center', paddingVertical: 6, fontSize: 12 },
  opRun: { borderWidth: 1, borderColor: C.line, borderLeftWidth: 5, borderRadius: 12, padding: 10, gap: 6 },
}));
