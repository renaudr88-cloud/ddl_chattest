<?php
// DDL Chat: Career Mode (beta) in the app. Only players on the Career beta list.
// Header: Authorization: Bearer <token from chat-login.php>
//
// GET  /chat-career.php                                -> {tester: false} or the whole Career hub (see career_view())
// GET  /chat-career.php?club=boars                     -> {club: {...}}   (a club's background, squad and seasons)
// POST {"action":"sign","offer":12,"strokes":[[x,y,x,y,...],...]}  -> {ok, message}   (signature drawn in the app, 0..1000 x 0..300)
// POST {"action":"negotiate","offer":12,"ask":"boost"} -> {ok, message}
// POST {"action":"reply","msg":99,"choice":"a"}       -> {ok, message}   (answers in the inbox, mission safe/bold, transfer bid)
// POST {"action":"club","offer":3,"choice":"yes"}     -> {ok, message}
// POST {"action":"clubleave"}                          -> {ok, message}
// POST {"action":"agent","agent":"kev"}                -> {ok, message}
// POST {"action":"agentleave"}                         -> {ok, message}
// POST {"action":"quote","q":5,"text":".."}         -> {ok, message}   (your own words for The Oche Times)
// POST {"action":"share","on":true}                  -> {ok, message, url}  (the public "My story so far" page)
// POST {"action":"story","story":"pub"}                -> {ok, message}   (the player's background)
// POST {"action":"bio","town":"..","first":"pub",...}  -> {ok, message}   (the bio questions)
// POST {"action":"goal","choice":1}                  -> {ok, message}   (monthly goal: 0 safe, 1 challenge, 2 dream)
// POST {"action":"read"}                               -> {ok}            (inbox opened: mark all as read)
// POST {"action":"begin","agree":true}                 -> {ok, message}   (Start my career, for a player without a career)
// The Career Tour (career-bot.php) has its own file: chat-career-tour.php
//
// Everything runs through the website's own Career code (ddl-career-lib.php), exactly like career.php:
// same rules, same tables, same messages. This file only turns it into JSON for the app.
require __DIR__ . '/chat-config.php';
chat_cors();
$me = chat_read_token(chat_bearer());
if (!$me) chat_json(401, ['error' => 'Log in again.']);
$uid = (int)$me['uid'];
$pdo = chat_db();
require_once __DIR__ . '/ddl-career-lib.php';
ddl_career_tables($pdo);

// Start my career (Career Mode is optional; the same as the button on career.php)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && !ddl_career_is_beta($pdo, $uid)) {
    $in = json_decode(file_get_contents('php://input'), true) ?: [];
    if (($in['action'] ?? '') === 'begin' && function_exists('ddl_career_begin')) {
        if (empty($in['agree'])) chat_json(400, ['error' => 'Tick the box to start your career.']);
        if (!ddl_career_begin($pdo, $uid)) chat_json(400, ['error' => 'Career Mode is not open for you yet.']);
        chat_json(200, ['ok' => true, 'message' => 'Your career has started. Good luck!']);
    }
}
if (!ddl_career_is_beta($pdo, $uid)) chat_json(200, ['tester' => false, 'canStart' => function_exists('ddl_career_is_tester') && ddl_career_is_tester($pdo, $uid)]);

/* ============================== POST: an action ============================== */
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $in = json_decode(file_get_contents('php://input'), true) ?: [];
    $act = (string)($in['action'] ?? '');
    $err = null; $msg = '';
    if ($act === 'sign') {
        $png = career_signature_png($in['strokes'] ?? null);
        $err = $png === '' ? 'Please sign the contract first.' : ddl_career_sign($pdo, $uid, (int)($in['offer'] ?? 0), $png);
        $msg = 'Contract signed! Your boost starts today.';
    } elseif ($act === 'negotiate') {
        $err = ddl_career_negotiate($pdo, $uid, (int)($in['offer'] ?? 0), (string)($in['ask'] ?? ''));
        $msg = 'The sponsor has answered – see the offer and your inbox.';
    } elseif ($act === 'reply') {
        $err = ddl_career_reply($pdo, $uid, (int)($in['msg'] ?? 0), (string)($in['choice'] ?? ''));
        $msg = 'Answer sent.';
    } elseif ($act === 'club') {
        $yes = ($in['choice'] ?? '') === 'yes';
        $err = ddl_club_answer($pdo, $uid, (int)($in['offer'] ?? 0), $yes ? 'yes' : 'no');
        $msg = $yes ? 'Welcome to your new club!' : 'Answer sent to the club.';
    } elseif ($act === 'clubleave') {
        $err = ddl_club_leave($pdo, $uid);
        $msg = 'You left the club.';
    } elseif ($act === 'agent') {
        $lv = $pdo->prepare('SELECT level FROM ddl_career_state WHERE player_id = ?'); $lv->execute([$uid]);
        $err = ddl_agent_sign($pdo, $uid, (string)($in['agent'] ?? ''), max(1, (int)$lv->fetchColumn()));
        $msg = 'Agent signed! He will write to you in your inbox.';
    } elseif ($act === 'goal') {
        $err = ddl_goal_pick($pdo, $uid, (int)($in['choice'] ?? -1));
        $msg = 'Goal set – go and get it!';
    } elseif ($act === 'agentleave') {
        $err = ddl_agent_leave($pdo, $uid);
        $msg = 'You go on without an agent.';
    } elseif ($act === 'quote') {
        $err = ddl_tale_quote_save($pdo, $uid, (int)($in['q'] ?? 0), (string)($in['text'] ?? ''));
        $msg = 'Quote sent to The Oche Times!';
    } elseif ($act === 'share') {
        $on = !empty($in['on']);
        $err = ddl_tale_share($pdo, $uid, $on);
        $msg = $on ? 'Your story page is live – share the link!' : 'Your story page is private again.';
    } elseif ($act === 'story') {
        $err = ddl_story_choose($pdo, $uid, (string)($in['story'] ?? ''));
        $msg = 'Your story is written – read it in your inbox.';
    } elseif ($act === 'bio') {
        $err = ddl_story_save_bio($pdo, $uid, is_array($in['answers'] ?? null) ? $in['answers'] : []);
        $msg = 'Your bio is saved.';
    } elseif ($act === 'read') {
        $pdo->prepare('UPDATE ddl_career_inbox SET read_at = ? WHERE player_id = ? AND read_at IS NULL')->execute([ddl_career_now()->format('Y-m-d H:i:s'), $uid]);
    } else {
        chat_json(400, ['error' => 'Unknown action.']);
    }
    if ($err) chat_json(400, ['error' => $err]);
    chat_json(200, ['ok' => true, 'message' => $msg]);
}

/* ============================== GET ?club=boars: one club's profile ============================== */
if (isset($_GET['club'])) {
    $P = ddl_club_profile($pdo, (string)$_GET['club'], $uid);
    if (!$P) chat_json(404, ['error' => 'Club not found.']);
    $L = ddl_career_levels(); $mine = ddl_club_of($pdo, $uid);
    chat_json(200, ['club' => career_club($P['key']) + ['founded' => $P['founded'], 'home' => $P['home'], 'motto' => $P['motto'], 'story' => $P['story'],
        'rival' => $P['rival'] ? career_club($P['rival']) : null, 'div' => $P['divName'], 'pos' => $P['pos'], 'pts' => $P['pts'], 'value' => $P['value'], 'cap' => $P['cap'],
        'xp' => $P['xp'], 'month' => $P['month'], 'size' => DDL_CLUB_SIZE, 'mine' => $mine && $mine['club'] === $P['key'], 'history' => $P['history'],
        'derby' => $P['derby'] ? ['opp' => career_club($P['derby']['opp']), 'me' => (int)$P['derby']['me'], 'them' => (int)$P['derby']['them']] : null,
        'squad' => array_map(fn($s) => ['name' => $s['name'], 'level' => $L[$s['level']][0] ?? '', 'cups' => (int)$s['cups'], 'pts' => (int)$s['pts'], 'me' => (bool)$s['me'],
            'since' => career_day($s['joined'])], $P['squad'])]]);
}

/* ============================== GET: the whole hub ============================== */
$C = ddl_career_sync($pdo, $uid);
if (!$C) chat_json(200, ['tester' => false]);
chat_json(200, career_view($pdo, $C));

/* ------------------------------------------------------------------ helpers */
function career_base(): string {
    $host = $_SERVER['HTTP_HOST'] ?? 'ddl-online.com';
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https' || !preg_match('/^(127\.|localhost)/', $host);
    return ($https ? 'https://' : 'http://') . $host . '/';
}
function career_img(string $path): string {
    if ($path === '' || !is_file(__DIR__ . '/' . $path)) return '';
    return career_base() . $path . '?v=' . filemtime(__DIR__ . '/' . $path);
}
function career_day($d): string { return $d ? date('j M', strtotime((string)$d)) : ''; }
function career_ago($dt): string { $t = strtotime((string)$dt); $d = time() - $t; return $d < 3600 ? max(1, (int)($d / 60)) . ' min' : ($d < 86400 ? (int)($d / 3600) . ' h' : date('j M', $t)); }
function career_sp(string $key): ?array {
    $s = ddl_career_sponsors()[$key] ?? null; if (!$s) return null;
    $b = ddl_career_boosts()[$s[3]] ?? ['', ''];
    return ['key' => $key, 'name' => $s[0], 'color' => $s[4], 'logo' => career_img(ddl_career_logo_path($s[5])), 'dark' => ddl_career_logo_dark($key),
            'real' => !empty($s[7]), 'tagline' => $s[6], 'boost' => $b[1], 'boostLong' => $b[0]];
}
function career_club(string $key): ?array {
    $c = ddl_club_list()[$key] ?? null; if (!$c) return null;
    return ['key' => $key, 'name' => $c[0], 'short' => $c[1], 'c1' => $c[2], 'c2' => $c[3], 'manager' => $c[5], 'logo' => career_img(ddl_club_logo($key))];
}
function career_answer(array $C, int $msgId): ?array {
    $a = $C['answers'][$msgId] ?? null; if (!$a) return null;
    $opts = []; foreach ($a['opts'] as $k => $t) $opts[] = [(string)$k, (string)$t];
    return ['msg' => $msgId, 'q' => (string)($a['q'] ?? ''), 'opts' => $opts, 'ans' => (string)$a['ans'], 'ansText' => $a['ans'] !== '' ? (string)($a['opts'][$a['ans']] ?? $a['ans']) : '',
            'closed' => !empty($a['closed'])];
}

function career_view(PDO $pdo, array $C): array {
    $L = ddl_career_levels(); $p = $C['p']; $lv = $L[$C['level']];
    $now = ddl_career_now(); $today = $now->format('Y-m-d');
    $photo = trim((string)$p['profile_picture']);
    $V = ['tester' => true, 'at' => time()];

    // header
    $V['me'] = [
        'id' => (int)$p['id'], 'name' => $p['display'], 'photo' => $photo !== '' ? (preg_match('#^https?://#', $photo) ? $photo : (string)chat_photo_url($photo)) : '',
        'level' => (int)$C['level'], 'levelName' => $lv[0], 'c1' => $lv[1], 'c2' => $lv[2],
        'peak' => $C['peak'] > $C['level'] ? $L[$C['peak']][0] : '', 'nextName' => $C['level'] < 8 ? $L[$C['level'] + 1][0] : '',
        'xp' => (int)$C['xp'], 'bar' => round((float)$C['bar'], 1),
        'next' => array_map(fn($n) => [(string)$n[0], (bool)$n[1]], $C['next'] ?: []),
        'badges' => array_map(fn($b) => ['key' => $b[0], 'label' => $b[1], 'icon' => $b[2]], ddl_career_badges($C)),
        'review' => $C['review'] ? career_day($C['review']) : '', 'fans' => (int)($C['fans'] ?? 0),
        'lane' => ddl_career_lanes()[$p['lane']][0] ?? '',
    ];
    $V['unread'] = (int)$C['unread'];
    $V['honour'] = $C['honour'] ? ['active' => !empty($C['honour_active']), 'until' => career_day($C['honour']['ends']), 'received' => date('M Y', strtotime($C['honour']['signed_at'])),
        'sponsor' => career_sp('raymaekers')] : null;

    // contract
    $V['contract'] = null;
    if ($C['contract']) {
        $c = $C['contract']; $gm = (int)($c['gmul'] ?? 100);
        $cup = null; foreach (ddl_career_sponsor_cup($pdo, $now->format('Y-m')) as $i => $r) if ($r['sponsor'] === $c['sponsor']) { $cup = ['pos' => $i + 1, 'xp' => (int)$r['xp'], 'players' => (int)$r['players']]; break; }
        $V['contract'] = ['sponsor' => career_sp($c['sponsor']), 'ends' => career_day($c['ends']), 'signed' => date('j M Y', strtotime($c['signed_at'])),
            'term' => (int)($c['term'] ?? 30), 'boostx' => (int)($c['boostx'] ?? 0), 'goalXp' => (int)round(40 * $gm / 100), 'allXp' => (int)round(120 * $gm / 100),
            'goals' => array_map(fn($g) => ['label' => (string)$g[0], 'have' => (int)min($g[1], $g[2]), 'need' => (int)$g[2], 'done' => $g[1] >= $g[2]], $C['goals']),
            'cup' => $cup];
    }
    $V['night'] = (!empty($C['night']) && $C['night']['date'] >= $today) ? ['sponsor' => career_sp($C['night']['sponsor']), 'name' => $C['night']['name'],
        'date' => date('l j M', strtotime($C['night']['date'])), 'mine' => $C['contract'] && $C['night']['sponsor'] === $C['contract']['sponsor']] : null;

    // offers + negotiation
    $asks = ddl_career_neg_asks(); $agk = $C['agent']['agent'] ?? '';
    $V['offers'] = [];
    foreach ($C['offers'] as $o) {
        $s = career_sp($o['sponsor']); if (!$s) continue;
        $gm = (int)($o['gmul'] ?? 100);
        $V['offers'][] = ['id' => (int)$o['id'], 'sponsor' => $s, 'loyal' => (bool)$o['loyal'], 'boostx' => (int)$o['boostx'], 'term' => (int)($o['term'] ?? 30) ?: 30,
            'gmul' => $gm, 'sbonus' => (int)$o['sbonus'], 'expires' => career_day($o['expires_at']), 'goalXp' => (int)round(40 * $gm / 100), 'allXp' => (int)round(120 * $gm / 100),
            'neg' => $o['neg'] !== '' ? ['res' => (string)$o['neg_res'], 'label' => $asks[$o['neg']][0] ?? ''] : null];
    }
    $V['asks'] = [];
    foreach ($asks as $k => $a) if (!($k === 'bonus' && $agk === 'yuki')) $V['asks'][] = ['key' => $k, 'label' => $a[0], 'desc' => $a[1]];
    $V['agentNeg'] = $agk ? ['name' => ddl_agent_list()[$agk][0], 'neg' => (int)$C['agent']['neg'], 'never' => $agk === 'vince'] : null;

    // transfer bid by a sponsor
    $V['bid'] = null;
    if (!empty($C['bid'])) { $bd = $C['bid'];
        $V['bid'] = ['sponsor' => career_sp($bd['sponsor']), 'until' => date('j M H:i', strtotime($bd['expires_at'])), 'answer' => career_answer($C, (int)$bd['inbox_id'])]; }

    // mood
    $V['mood'] = null;
    if (!empty($C['mood'])) { $m = $C['mood'];
        $V['mood'] = ['score' => (int)$m['score'], 'stage' => $m['stage'], 'label' => $m['label'], 'face' => $m['face'],
            'color' => ['delighted' => '#16a34a', 'happy' => '#4caf50', 'ok' => '#e0a100', 'worried' => '#f06a1d', 'angry' => '#dc2626'][$m['stage']] ?? '#53607a',
            'why' => array_map(fn($w) => [(string)$w[0], (int)$w[1]], $m['why'] ?: []), 'grace' => (bool)$m['grace'],
            'warned' => $m['warned'] !== '', 'last' => $m['last'] !== '' ? career_day($m['deadline']) : '']; }

    // mission
    $V['mission'] = null;
    if ($C['mission']) { $m = $C['mission'];
        $V['mission'] = ['a' => ['label' => $m['label_a'], 'xp' => (int)$m['xp_a']], 'b' => ['label' => $m['label_b'], 'xp' => (int)$m['xp_b']],
            'choice' => (string)$m['choice'], 'status' => $m['status'], 'progress' => (string)$m['progress'], 'ends' => career_day($m['ends']),
            'answer' => ($m['status'] === 'open' && $m['choice'] === '' && (int)$m['inbox_id']) ? (int)$m['inbox_id'] : 0]; }

    // monthly goal + what the fans do
    $V['goal'] = null;
    if (!empty($C['agoal'])) { $g = $C['agoal'];
        $V['goal'] = ['month' => $g['month'], 'status' => $g['status'], 'choice' => (int)$g['choice'], 'from' => $g['from'], 'initials' => $g['initials'], 'color' => $g['color'],
            'pickBy' => career_day($g['pick_by']), 'daysLeft' => max(0, (int)round((strtotime($g['ends']) - strtotime($today)) / 86400)),
            'opts' => array_map(fn($o) => ['name' => $o['name'], 'label' => $o['label'], 'xp' => (int)$o['xp']], $g['opts']),
            'progress' => (string)($g['progress'] ?? ''), 'pct' => (int)($g['pct'] ?? 0)]; }
    $V['fans'] = !empty($C['fanx']) ? ['fans' => (int)$C['fanx']['fans'], 'next' => (int)$C['fanx']['next'],
        'perks' => array_map(fn($k) => ['label' => (string)$k[0], 'value' => (string)$k[1], 'on' => (bool)$k[2]], $C['fanx']['perks'])] : null;

    // this week
    $V['week'] = array_map(fn($t) => ['label' => $t['label'], 'have' => (int)$t['have'], 'need' => (int)$t['need'], 'done' => $t['have'] >= $t['need']], $C['week']);

    // inbox
    $icons = ['welcome' => '👋', 'offer' => '📨', 'signed' => '✍️', 'levelup' => '⬆️', 'review' => '⚠️', 'leveldown' => '📉', 'comeback' => '🔥', 'safe' => '✅', 'goal' => '🎯',
              'extended' => '🏆', 'ended' => '📭', 'fired' => '✂️', 'rival' => '⚔️', 'week' => '💪', 'raym' => '👑', 'fans' => '👥', 'scup' => '🏁', 'staff' => '📣', 'story' => '📖'];
    $V['inbox'] = [];
    foreach ($C['inbox'] as $m) {
        $s = $m['sponsor'] !== '' ? career_sp($m['sponsor']) : null;
        $isSp = $s && strncmp($m['kind'], 'sp:', 3) === 0; $isAg = strncmp($m['kind'], 'ag:', 3) === 0; $isCl = strncmp($m['kind'], 'club:', 5) === 0; $isSt = $m['kind'] === 'staff'; $isMo = strncmp($m['kind'], 'mo:', 3) === 0; $isGo = strncmp($m['kind'], 'go:', 3) === 0; $caW = preg_match('/^cast:(\w+):/', $m['kind'], $cw) ? $cw[1] : ''; $isTa = strncmp($m['kind'], 'tale:', 5) === 0;
        $body = (string)$m['body']; $sig = '';
        if (($isSp || $isAg || $isGo || $caW !== '' || $isCl || $isSt) && ($cut = mb_strrpos($body, ' — ')) !== false) { $sig = mb_substr($body, $cut + 3); $body = mb_substr($body, 0, $cut); }
        $V['inbox'][] = ['id' => (int)$m['id'], 'title' => (string)$m['title'], 'body' => $body, 'sig' => $sig, 'ago' => career_ago($m['created_at']), 'new' => !$m['read_at'],
            'icon' => $icons[$m['kind']] ?? ($isMo ? '📖' : (strncmp($m['kind'], 'fan:', 4) === 0 ? '💌' : ($isCl ? '🛡️' : ($isAg ? '🕴️' : ($isGo ? '🎯' : ($isTa ? '📖' : ($caW !== '' ? (['mentor' => '❤️', 'coach' => '📋', 'reporter' => '📰'][$caW] ?? '💬') : '💼'))))))),
            'logo' => $s['logo'] ?? '', 'dark' => (bool)($s['dark'] ?? false), 'color' => $isSp ? $s['color'] : '',
            'from' => $isSp ? 'From ' . $s['name'] : ($isAg ? 'From your agent' : ($isGo ? 'From the Career Office' : ($caW !== '' ? (['mentor' => 'From home', 'coach' => 'From your coach', 'reporter' => 'From The Oche Times'][$caW] ?? '') : ($isTa ? 'Your story continues' : ($isSt ? 'From DDL' : ($isMo ? 'Story moment' : '')))))), 'answer' => career_answer($C, (int)$m['id'])];
    }

    // club
    $V['club'] = null;
    if (!empty($C['club'])) { $K = $C['club']; $DV = ddl_club_divs();
        $offers = [];
        foreach ($K['offers'] as $o) { $cl = career_club($o['club']); if (!$cl) continue; $bid = $o['kind'] === 'bid';
            $offers[] = ['id' => (int)$o['id'], 'club' => $cl, 'bid' => $bid, 'div' => $DV[$o['div']][0] ?? '', 'xp' => (int)$o['xp'], 'value' => (int)$o['value'],
                'after' => (int)$o['value'] + (int)$K['my_value'], 'cap' => (int)$o['cap'], 'players' => (int)$o['members'] + 1, 'bonus' => $bid ? 60 : 25,
                'until' => date('j M, H:i', strtotime($o['expires_at']))]; }
        $byD = []; foreach ($K['table'] as $r) $byD[$r['div']][] = $r; $lastD = max(array_keys($DV)); $divs = [];
        foreach ($DV as $dn => $dv) { $rows = $byD[$dn] ?? [];
            $nUp = $dn > 1 ? min(DDL_CLUB_UP, count(array_filter($rows, fn($r) => $r['pts'] > 0))) : 0;
            $nDown = $dn < $lastD ? min(DDL_CLUB_UP, count(array_filter($byD[$dn + 1] ?? [], fn($r) => $r['pts'] > 0))) : 0;
            $out = [];
            foreach ($rows as $i => $r) $out[] = ['pos' => (int)$r['pos'], 'club' => career_club($r['club']), 'pts' => (int)$r['pts'], 'members' => (int)$r['members'], 'value' => (int)$r['value'],
                'weeks' => array_map('intval', $r['weeks']), 'zone' => $i < $nUp ? 'up' : ($i >= count($rows) - $nDown ? 'down' : ''), 'mine' => $r['club'] === $K['club']];
            $divs[] = ['n' => $dn, 'name' => $dv[0], 'cap' => (int)$dv[1], 'xp' => (int)$dv[2], 'rows' => $out, 'mine' => (int)$K['div'] === $dn,
                'note' => ($dn === 1 ? 'The champion’s players get +100 XP on the 1st.' : 'The champion’s players get +100 XP; the top ' . DDL_CLUB_UP . ' go up to ' . $DV[$dn - 1][0] . ' (+150 XP).')
                    . ($dn < $lastD ? ' The bottom ' . DDL_CLUB_UP . ' go down.' : '') . ' Each week the top 2 clubs’ players get +30 XP.'];
        }
        $L2 = ddl_career_levels();
        $V['club'] = ['mine' => $K['club'] ? career_club($K['club']) : null, 'offers' => $offers, 'divs' => $divs, 'size' => DDL_CLUB_SIZE,
            'div' => $K['club'] ? ($DV[$K['div']][0] ?? '') : '', 'pos' => (int)($K['pos'] ?? 0), 'pts' => (int)($K['pts'] ?? 0), 'value' => (int)($K['value'] ?? 0),
            'cap' => (int)($K['cap'] ?? 0), 'xp' => (int)($K['xp'] ?? 0), 'idle' => (int)($K['idle'] ?? 0), 'month' => $now->format('F'),
            'since' => $K['club'] ? career_day($K['member']['joined'] ?? '') : '',
            'squad' => array_map(fn($s) => ['name' => $s['name'], 'level' => $L2[$s['level']][0] ?? '', 'value' => (int)$s['value'], 'cups' => (int)$s['cups'], 'best' => (string)$s['best'],
                'mult' => (float)$s['mult'], 'pts' => (int)$s['pts'], 'idle' => (int)$s['idle'], 'me' => (bool)$s['me']], $K['squad'] ?? []),
            'derby' => !empty($K['derby']) ? ['opp' => career_club($K['derby']['opp']), 'me' => (int)$K['derby']['me'], 'them' => (int)$K['derby']['them']] : null,
            'cups14' => (int)$K['cups14'], 'wait' => $K['wait'] > $now->format('Y-m-d H:i:s') ? date('j M, H:i', strtotime($K['wait'])) : ''];
    }

    // agent
    $AS = $C['agent'] ?? ['agent' => '', 'row' => null, 'cut' => 0, 'neg' => 0, 'early' => false]; $list = [];
    foreach (ddl_agent_list() as $k => $a) $list[] = ['key' => $k, 'name' => $a[0], 'nick' => $a[1], 'from' => $L[$a[2]][0], 'lock' => $C['level'] < $a[2], 'pct' => (int)$a[3],
        'color' => $a[4], 'ini' => $a[5], 'quote' => $a[6], 'pros' => $a[7], 'cons' => $a[8], 'first' => explode(' ', $a[0])[0] === 'Big' ? 'Dave' : explode(' ', $a[0])[0]];
    $V['agent'] = ['mine' => (string)$AS['agent'], 'since' => $AS['row'] ? career_day($AS['row']['signed']) : '', 'cut' => (int)$AS['cut'], 'neg' => (int)$AS['neg'],
        'early' => (bool)$AS['early'], 'open' => $C['level'] >= 3, 'list' => $list, 'month' => $now->format('F')];

    // background story
    $SS = $C['story'] ?? ['story' => '', 'chosen' => '', 'next' => '']; $sl = [];
    foreach (ddl_story_list() as $k => $s) $sl[] = ['key' => $k, 'name' => $s[0], 'icon' => $s[1], 'tagline' => $s[2], 'story' => str_replace('{name}', $p['display'], $s[3]),
        'perk' => $s[4], 'short' => $s[5], 'color' => $s[6]];
    $qs = []; foreach (ddl_story_questions() as $k => $q) { $o = []; foreach ($q[1] as $ok => $a) $o[] = [$ok, $a[0]]; $qs[] = ['key' => $k, 'q' => $q[0], 'opts' => $o]; }
    $V['moment'] = !empty($SS['moment']) ? ['title' => $SS['moment']['title']] : null;
    $V['story'] = ['mine' => (string)$SS['story'], 'chosen' => career_day($SS['chosen']), 'next' => career_day($SS['next']), 'days' => DDL_STORY_CHANGE_DAYS, 'list' => $sl,
        'bio' => (object)($SS['bio'] ?? []), 'bioText' => ddl_story_bio_text($SS['bio'] ?? [], $p['display']), 'questions' => $qs,
        'chapters' => ddl_story_chapters($pdo, (int)$p['id'], $C), 'tales' => $C['tales'] ?? null];
    if (!empty($V['story']['tales'])) { $T =& $V['story']['tales'];
        foreach ($T['quotes'] as &$q) $q['day'] = career_day($q['day']); unset($q);
        foreach ($T['cast'] as &$c) $c['when'] = career_day($c['when']); unset($c);
        if ($T['ask']) $T['ask']['until'] = career_day($T['ask']['until']); unset($T); }

    // rival
    $V['rival'] = null;
    if ($C['rival']) { $h = $C['rival']['h2h'];
        $V['rival'] = ['name' => $C['rival']['p']['display'], 'w' => (int)$h['w'], 'l' => (int)$h['l'], 'hist' => array_values($h['hist'] ?? []),
            'last' => !empty($h['last']) ? ($h['last']['won'] ? 'Won ' : 'Lost ') . $h['last']['score'] . ' · ' . $h['last']['tn'] : '']; }

    // XP list (newest first)
    $ev = array_reverse(array_values(array_filter($C['events'], fn($e) => $e['xp'] > 0)));
    $V['xpList'] = array_map(fn($e) => ['label' => (string)$e['label'], 'd' => career_day($e['d']), 'xp' => (int)$e['xp'], 'mult' => array_values($e['mult'] ?: [])], array_slice($ev, 0, 150));
    $V['since'] = date('j M Y', strtotime($C['start']));

    // Oche Times + Sponsor Cup
    $V['news'] = array_map(fn($n) => ['icon' => $n['ic'], 'text' => $n['txt'], 'ago' => career_ago($n['t'])], ddl_career_news($pdo, 25));
    $myK = $C['contract']['sponsor'] ?? ''; $cup = [];
    foreach (ddl_career_sponsor_cup($pdo, $now->format('Y-m')) as $i => $r) $cup[] = ['pos' => $i + 1, 'sponsor' => career_sp($r['sponsor']), 'xp' => (int)$r['xp'], 'players' => (int)$r['players'], 'mine' => $r['sponsor'] === $myK];
    $V['sponsorCup'] = ['month' => $now->format('F'), 'rows' => array_slice($cup, 0, 10)];
    return $V;
}

// The signature drawn in the app (lines in a 1000 × 300 box) as a PNG data URL, like the website's signature pad.
// Plain PHP (no GD needed): a 600 × 180 picture, dark blue ink on a transparent background.
function career_signature_png($strokes): string {
    if (!is_array($strokes)) return '';
    $W = 600; $H = 180; $sx = $W / 1000; $sy = $H / 300; $ink = 0; $px = [];
    $dot = function (float $x, float $y) use (&$px, $W, $H) {
        for ($dy = -1; $dy <= 1; $dy++) for ($dx = -1; $dx <= 1; $dx++) {
            $X = (int)round($x) + $dx; $Y = (int)round($y) + $dy;
            if ($X >= 0 && $Y >= 0 && $X < $W && $Y < $H) $px[$Y * $W + $X] = 1;
        }
    };
    foreach (array_slice($strokes, 0, 60) as $s) {
        if (!is_array($s)) continue;
        $pts = array_slice(array_values(array_filter($s, 'is_numeric')), 0, 2000);
        for ($i = 0; $i + 1 < count($pts); $i += 2) {
            $x = $pts[$i] * $sx; $y = $pts[$i + 1] * $sy;
            if ($i >= 2) {
                $x0 = $pts[$i - 2] * $sx; $y0 = $pts[$i - 1] * $sy; $len = hypot($x - $x0, $y - $y0); $ink += $len / $sx;
                $n = max(1, (int)ceil($len));
                for ($k = 0; $k <= $n; $k++) $dot($x0 + ($x - $x0) * $k / $n, $y0 + ($y - $y0) * $k / $n);
            } else $dot($x, $y);
        }
    }
    if ($ink < 100) return '';   // a real signature, not a tap (the website asks for the same)
    $raw = '';
    for ($y = 0; $y < $H; $y++) {
        $raw .= "\0";
        for ($x = 0; $x < $W; $x++) $raw .= isset($px[$y * $W + $x]) ? "\x1a\x3a\x8a\xff" : "\0\0\0\0";
    }
    $chunk = fn($t, $d) => pack('N', strlen($d)) . $t . $d . pack('N', crc32($t . $d));
    $idat = $chunk('IDAT', gzcompress($raw, 9));
    // the website's check wants at least 500 bytes: a very short signature gets a text note to reach that
    $note = strlen($idat) < 600 ? $chunk('tEXt', 'Comment' . "\0" . str_pad('Signed in the DDL Chat app', 600 - strlen($idat), ' ')) : '';
    $png = "\x89PNG\r\n\x1a\n" . $chunk('IHDR', pack('NNCCCCC', $W, $H, 8, 6, 0, 0, 0)) . $note . $idat . $chunk('IEND', '');
    return 'data:image/png;base64,' . base64_encode($png);
}
