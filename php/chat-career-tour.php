<?php
// chat-career-tour.php — the Career Tour (career-bot.php on ddl-online.com) for the DDL Chat app.
//
// GET                                                   -> the whole Career Tour for the logged-in player (or {tester:false, canStart})
// POST {"action":"challenge","vp":12,"first_to":3}       -> {ok, message}   (a Bot Challenge against a virtual player)
// POST {"action":"cancel","id":5}                        -> {ok, message}   (withdraw an open challenge)
// POST {"action":"open","oid":3}                         -> {ok, message}   (enter one of this week's Open tournaments)
// POST {"action":"sponsor","id":12,"answer":"yes|no|end"} -> {ok, message}  (sign / decline an offer, end a small contract)
// POST {"action":"gear","item":"b3"}                    -> {ok, message}  (buy and/or use equipment)
// POST {"action":"ride","ride":"newcar"}               -> {ok, message}  (other transport)
// POST {"action":"home","home":"apartment"}           -> {ok, message}  (move to another home)
// POST {"action":"nextweek"}                           -> {ok, message}   (own pace: move on to the next career week)
// POST {"action":"interview","iv":7,"answers":[0,2,1]}   -> {ok, message}   (0 humble, 1 confident, 2 fiery, 3 funny)
// POST multipart action=shot, match=ID or challenge=ID, screenshot=FILE -> {ok, message, ...}  (the Dartsmind end screen)
//
// Everything runs through the website's own Career Tour code (ddl-career-tour-lib.php and the libs it loads),
// exactly like career-bot.php and career-bot-upload.php: same rules, same tables, same checks.
require __DIR__ . '/chat-config.php';
chat_cors();
$me = chat_read_token(chat_bearer());
if (!$me) chat_json(401, ['error' => 'Log in again.']);
$uid = (int)$me['uid'];
$pdo = chat_db();
require_once __DIR__ . '/ddl-career-tour-lib.php';
ddl_career_tables($pdo); ddl_ctour_tables($pdo);

if (!ddl_career_is_beta($pdo, $uid)) chat_json(200, ['tester' => false, 'canStart' => ddl_career_is_tester($pdo, $uid)]);

/* ============================== POST ============================== */
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    // the end screen of a tournament match or a Bot Challenge (multipart form)
    if (($_POST['action'] ?? '') === 'shot') {
        $id = (int)($_POST['challenge'] ?? 0); $mid = (int)($_POST['match'] ?? 0);
        $out = fn(bool $ok, string $msg, array $x = []) => chat_json(200, ['ok' => $ok, 'message' => $msg] + $x);
        if ($id <= 0 && $mid <= 0) $out(false, 'Match not found.');
        if (empty($_FILES['screenshot']) || $_FILES['screenshot']['error'] !== UPLOAD_ERR_OK) $out(false, 'No screenshot uploaded, or the upload failed.');
        $f = $_FILES['screenshot'];
        $mime = mime_content_type($f['tmp_name']);
        if (!in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true)) $out(false, 'Please upload a JPG, PNG or WEBP screenshot.');
        if ($f['size'] > 8 * 1024 * 1024) $out(false, 'That image is too large (max 8 MB).');
        if ($mid > 0) {
            $s = $pdo->prepare('SELECT m.winner, t.status FROM ddl_career_tmatch m JOIN ddl_career_tour t ON t.id = m.tour_id WHERE m.id = ? AND t.player_id = ? AND (m.a = 0 OR m.b = 0)');
            $s->execute([$mid, $uid]); $row = $s->fetch(PDO::FETCH_ASSOC);
            if (!$row) $out(false, 'Match not found.');
            if ($row['winner'] !== null || $row['status'] !== 'open') $out(false, 'This match is already decided.');
        } else {
            $s = $pdo->prepare('SELECT status FROM ddl_career_botch WHERE id = ? AND player_id = ?'); $s->execute([$id, $uid]);
            $st = $s->fetchColumn();
            if ($st !== 'open') $out(false, $st ? 'This challenge is already closed.' : 'Challenge not found.');
        }
        $read = ddl_cbot_read($f['tmp_name'], $mime);
        @file_put_contents(__DIR__ . '/uploads/parse-match-log.txt', '[' . date('Y-m-d H:i:s') . '] CAREER-BOT (app) player=' . $uid . ($mid ? ' tourmatch=' . $mid : ' challenge=' . $id) . ' raw=' . ($read['raw'] ?? $read['msg']) . "\n---\n", FILE_APPEND);
        if (!$read['ok']) $out(false, $read['msg']);
        $dir = __DIR__ . '/uploads/career-bot';
        if (!is_dir($dir)) { @mkdir($dir, 0755, true); @file_put_contents($dir . '/index.html', ''); }
        $name = $uid . '-' . ($mid ? 't' . $mid : $id) . '-' . bin2hex(random_bytes(6)) . ['image/jpeg' => '.jpg', 'image/png' => '.png', 'image/webp' => '.webp'][$mime];
        $saved = @move_uploaded_file($f['tmp_name'], $dir . '/' . $name) ? $name : '';
        $res = $mid ? ddl_ctour_submit($pdo, $uid, $mid, $read['r'], $saved) : ddl_cbot_submit($pdo, $uid, $id, $read['r'], $saved);
        if (!$res['ok'] && $saved !== '') @unlink($dir . '/' . $saved);
        $out((bool)$res['ok'], (string)$res['msg']);
    }
    $in = json_decode(file_get_contents('php://input'), true) ?: [];
    $act = (string)($in['action'] ?? ''); $err = ''; $msg = '';
    if ($act === 'gear' && function_exists('ddl_cgear_use')) {
        $err = ddl_cgear_use($pdo, $uid, (string)($in['item'] ?? '')); $msg = 'New gear in use!';
    } elseif ($act === 'ride' && function_exists('ddl_ctrans_move')) {
        $err = ddl_ctrans_move($pdo, $uid, (string)($in['ride'] ?? '')); $msg = 'Enjoy your new ride!';
    } elseif ($act === 'home' && function_exists('ddl_chome_move')) {
        $err = ddl_chome_move($pdo, $uid, (string)($in['home'] ?? '')); $msg = 'Welcome to your new home!';
    } elseif ($act === 'sponsor' && function_exists('ddl_ctsp_answer')) {
        $ans = (string)($in['answer'] ?? ''); $sid = (int)($in['id'] ?? 0);
        $err = $ans === 'end' ? ddl_ctsp_end($pdo, $uid, $sid) : ddl_ctsp_answer($pdo, $uid, $sid, $ans === 'yes');
        $msg = $ans === 'yes' ? 'Contract signed! Their name is on your shirt now.' : ($ans === 'end' ? 'Contract ended.' : 'Offer declined.');
    } elseif ($act === 'nextweek' && function_exists('ddl_ctour_next_week')) {
        $err = ddl_ctour_next_week($pdo, $uid); $msg = 'On to the next week! Your new tournament is drawn.';
    } elseif ($act === 'challenge') {
        $err = ddl_cbot_create($pdo, $uid, (int)($in['vp'] ?? 0), (int)($in['first_to'] ?? 3));
        $msg = 'Challenge set! Play the bot in Dartsmind and upload the end screen.';
    } elseif ($act === 'open' && function_exists('ddl_copen_join')) {
        $err = ddl_copen_join($pdo, $uid, (int)($in['oid'] ?? 0));
        $msg = 'You are in! Your first match is waiting. Good luck.';
    } elseif ($act === 'hotel' && function_exists('ddl_clife_set_hotel')) {
        $err = ddl_clife_set_hotel($pdo, $uid, (int)($in['tid'] ?? 0), (string)($in['tier'] ?? ''));
        $msg = 'Hotel booked.';
    } elseif ($act === 'cancel') {
        ddl_cbot_cancel($pdo, $uid, (int)($in['id'] ?? 0)); $msg = 'Challenge withdrawn.';
    } elseif ($act === 'interview' && function_exists('ddl_civ_answer')) {
        $a = is_array($in['answers'] ?? null) ? array_map('intval', array_slice($in['answers'], 0, 3)) : [];
        $err = ddl_civ_answer($pdo, $uid, (int)($in['iv'] ?? 0), array_pad($a, 3, -1));
        $msg = 'Interview given! The Oche Times prints it. +10 XP';
    } else chat_json(400, ['error' => 'Unknown action.']);
    if ($err) chat_json(400, ['error' => $err]);
    chat_json(200, ['ok' => true, 'message' => $msg]);
}

/* ============================== GET ?vp=ID: the profile of a virtual player ============================== */
if (isset($_GET['vp']) && function_exists('ddl_cvp_profile')) {
    $VP = ddl_cvp_profile($pdo, $uid, (int)$_GET['vp']);
    if (!$VP) chat_json(404, ['error' => 'Player not found.']);
    $v = $VP['v']; $ST = ddl_ctour_stages();
    chat_json(200, ['vp' => [
        'id' => (int)$v['id'], 'name' => (string)$v['name'], 'first' => (string)$v['first_name'],
        'initials' => (function ($v) { $ln = preg_split('/\s+/', trim((string)$v['last_name'])); return mb_strtoupper(mb_substr((string)$v['first_name'], 0, 1) . mb_substr((string)end($ln), 0, 1)); })($v), 'nick' => (string)$v['nick'], 'flag' => ddl_cbot_flag((string)$v['country']),
        'country' => $VP['country'], 'age' => $VP['age'], 'type' => $VP['type'], 'arc' => $VP['arc'], 'tier' => $VP['tier'][0], 'tierRange' => $VP['tier'][1] . '–' . $VP['tier'][2], 'color' => $VP['tier'][3],
        'level' => (int)$v['now'], 'form' => $v['now'] <=> $v['level'], 'avg' => (float)$v['avg'], 'retired' => (int)($v['retired'] ?? 0), 'debut' => (int)($v['debut'] ?? 0),
        'bio' => $VP['bio'], 'facts' => $VP['facts'], 'shirt' => $VP['shirt']['text'], 'shirtImg' => 'data:image/svg+xml;base64,' . base64_encode(ddl_cvp_shirt_svg($VP['shirt'], array_column($VP['sponsors'] ?? [], 'name'))), 'sponsors' => array_map(fn($c) => ['name' => $c['name'], 'kind' => $c['kind'], 'level' => ddl_ctsp_tiers()[$c['tier']][0], 'main' => $c['slot'] === 'main', 'partner' => $c['partner']], $VP['sponsors'] ?? []), 'shirtA' => $VP['shirt']['main'][1], 'shirtB' => $VP['shirt']['second'][1], 'photo' => tv_photo((int)$v['id']), 'oom' => $VP['oom'], 'oomMoney' => $VP['oomMoney'], 'ct' => $VP['ct'], 'ctMoney' => $VP['ctMoney'],
        'titles' => array_map(fn($t) => ['name' => $t['name'], 'flag' => tv_tflag($t['name']), 'season' => $t['season']], array_slice($VP['titles'], 0, 8)), 'titleCount' => count($VP['titles']),
        'titlesByStage' => array_map(fn($k, $n) => ['name' => $k === 'major' ? 'Major' : ($ST[$k][0] ?? $k), 'n' => $n, 'color' => $ST[$k][5] ?? '#0a1f44'], array_keys($VP['titlesByStage']), $VP['titlesByStage']),
        'recent' => array_map(fn($t) => ['name' => $t['name'], 'flag' => tv_tflag($t['name']), 'season' => $t['season'], 'stage' => $ST[$t['stage']][0] ?? '', 'color' => $t['color'], 'label' => $t['label'], 'won' => $t['finish'] === 'W'], $VP['recent']),
        'h2h' => ['w' => $VP['h2h']['w'], 'l' => $VP['h2h']['l'], 'list' => $VP['h2h']['list']],
    ]]);
}

/* ============================== GET: the whole Career Tour ============================== */
ddl_cbot_tick($pdo, $uid); ddl_ctour_tick($pdo, $uid);
chat_json(200, tour_view($pdo, $uid));

/* ------------------------------------------------------------------ helpers */
function tv_iso(?string $dt): ?string { return $dt ? date('c', strtotime($dt)) : null; }
function tv_left(string $dt): string {
    $d = strtotime($dt) - ddl_career_now()->getTimestamp();
    if ($d <= 0) return 'ends now';
    if ($d >= 86400) { $n = (int)floor($d / 86400); return $n . ($n === 1 ? ' day' : ' days') . ' left'; }
    return max(1, (int)floor($d / 3600)) . ' h left';
}
function tv_vp(?array $v, int $year = 0): ?array {
    if (!$v) return null;
    $T = ddl_cbot_tiers()[$v['tier']] ?? ['', 0, 0, '#0a1f44'];
    $ln = preg_split('/\s+/', trim((string)$v['last_name']));
    return ['id' => (int)$v['id'], 'name' => (string)$v['name'], 'nick' => (string)$v['nick'], 'flag' => ddl_cbot_flag((string)$v['country']),
        'initials' => mb_strtoupper(mb_substr((string)$v['first_name'], 0, 1) . mb_substr((string)end($ln), 0, 1)), 'color' => $T[3], 'tier' => $T[0],
        'level' => (int)($v['now'] ?? $v['level'] ?? 0), 'persona' => ddl_cbot_personas()[$v['persona']] ?? '',
        'age' => $year && (int)$v['born'] ? $year - (int)$v['born'] : null, 'rookie' => (int)($v['debut'] ?? 0), 'retired' => (int)($v['retired'] ?? 0),
        'played' => (int)($v['played'] ?? 0), 'won' => (int)($v['won'] ?? 0), 'lost' => (int)($v['lost'] ?? 0), 'photo' => tv_photo((int)$v['id'])];
}
/* Full address of a profile photo in career-faces/, or null */
/* A home's picture: the uploaded image as a full web address, otherwise the drawing as a data image */
function tv_home_img(string $k): string {
    $p = ddl_chome_photo($k);
    if ($p === '') return 'data:image/svg+xml;base64,' . base64_encode(ddl_chome_svg($k));
    $host = preg_replace('/[^a-z0-9.\-:]/i', '', (string)($_SERVER['HTTP_HOST'] ?? 'ddl-online.com'));
    return 'https://' . ($host ?: 'ddl-online.com') . '/' . $p;
}
function tv_ride_img(string $k): string {
    $p = ddl_ctrans_photo($k);
    if ($p === '') return 'data:image/svg+xml;base64,' . base64_encode(ddl_ctrans_svg($k));
    return 'https://' . (preg_replace('/[^a-z0-9.\-:]/i', '', (string)($_SERVER['HTTP_HOST'] ?? 'ddl-online.com')) ?: 'ddl-online.com') . '/' . $p;
}
/* A tournament's bracket for the app: rounds with their matches */
function tv_rounds(array $T, array $W, array $P): array {
    $rounds = (int)$T['rounds']; $RD = [];
    foreach ($T['matches'] as $m) {
        $r = (int)$m['round']; $RD[$r] = $RD[$r] ?? ['name' => ddl_ctour_round_name($r, $rounds), 'firstTo' => (int)$m['first_to'], 'matches' => []];
        $known = (int)$m['a'] >= 0 && (int)$m['b'] >= 0;
        $RD[$r]['matches'][] = ['a' => $known ? tv_ent((int)$m['a'], $W, $P) : null, 'b' => $known ? tv_ent((int)$m['b'], $W, $P) : null,
            'la' => $m['la'] !== null ? (int)$m['la'] : null, 'lb' => $m['lb'] !== null ? (int)$m['lb'] : null,
            'winner' => $m['winner'] === null ? null : ((int)$m['winner'] === (int)$m['a'] ? 'a' : 'b'), 'wo' => (bool)$m['walkover'],
            'mine' => (int)$m['a'] === 0 || (int)$m['b'] === 0];
    }
    ksort($RD);
    return array_values($RD);
}
function tv_photo(int $id): ?string {
    $p = function_exists('ddl_cvp_photo') ? ddl_cvp_photo($id) : ''; if ($p === '') return null;
    return 'https://' . preg_replace('/[^a-z0-9.\-:]/i', '', (string)($_SERVER['HTTP_HOST'] ?? 'ddl-online.com')) . '/' . $p;
}
function tv_ent(int $e, array $W, array $P): array {
    if ($e === 0) return ['me' => true, 'name' => $P['display'] ?? 'You', 'flag' => ddl_cbot_flag(strtolower((string)($P['country'] ?? '')))];
    $v = $W[$e] ?? null;
    return $v ? ['me' => false, 'name' => (string)$v['name'], 'short' => mb_substr((string)$v['first_name'], 0, 1) . '. ' . $v['last_name'], 'flag' => ddl_cbot_flag((string)$v['country'])]
              : ['me' => false, 'name' => '?', 'flag' => ''];
}
function tv_tflag(string $name): string { return function_exists('ddl_ctour_name_cc') ? ddl_cbot_flag(ddl_ctour_name_cc($name)) : ''; }
function tv_names(PDO $pdo, array $ids): array { return function_exists('ddl_clife_names') ? ddl_clife_names($pdo, $ids) : []; }

function tour_view(PDO $pdo, int $uid): array {
    if (function_exists('ddl_ctour_use')) ddl_ctour_use($pdo, $uid);
    $now = function_exists('ddl_ctour_now') ? ddl_ctour_now() : ddl_career_now(); $today = $now->format('Y-m-d');
    $ST = ddl_ctour_stages(); $FN = ddl_ctour_finish_names(); $R = ddl_cbot_rules($pdo);
    $P = ddl_cbot_player($pdo, $uid) ?: ['display' => 'You', 'level' => 8, 'country' => ''];
    $W = ddl_cbot_world($pdo, $uid); $A = ddl_cbot_active($W);
    $SEASON = ddl_ctour_season($today); $SWEEK = ddl_ctour_week_of($today);
    $YEAR = (int)substr(ddl_ctour_season_start($pdo, $uid, max(1, $SEASON)), 0, 4);
    $LIFE = function_exists('ddl_clife_balance');
    $out = ['tester' => true, 'me' => ['name' => $P['display'], 'level' => (int)$P['level'], 'flag' => ddl_cbot_flag(strtolower((string)($P['country'] ?? '')))],
        'season' => $SEASON, 'week' => $SWEEK, 'phase' => $SEASON ? 'Career season ' . $SEASON . ' · week ' . $SWEEK . ' of 13' : 'Pre-season',
        'today' => ddl_cbot_today($pdo, $uid), 'daily' => (int)$R['daily'], 'worldSize' => count($A), 'bank' => $LIFE ? ddl_clife_balance($pdo, $uid) : null];
    $won = 0; $lost = 0; foreach ($W as $v) { $won += $v['won']; $lost += $v['lost']; }
    $out['record'] = [$won, $lost];
    $why = function_exists('ddl_ctour_next_block') ? ddl_ctour_next_block($pdo, $uid) : 'n/a';
    $out['next'] = ['can' => $why === '', 'why' => $why];
    if (function_exists('ddl_chome_list')) {   // homes
        $HC = ddl_chome_info($pdo, $uid); $bal = function_exists('ddl_clife_balance') ? ddl_clife_balance($pdo, $uid) : 0; $hl = [];
        foreach (ddl_chome_list() as $k => $H) { $cost = ddl_chome_cost($HC, $k);
            $hl[] = ['key' => $k, 'name' => $H[0], 'line' => $H[1], 'type' => $H[6], 'price' => $H[2], 'bills' => $H[3], 'xp' => $H[4], 'sponsor' => $H[5], 'here' => $k === $HC['key'],
                     'cost' => $cost, 'can' => $cost <= $bal, 'img' => tv_home_img($k)]; }
        $out['home'] = ['current' => $HC + ['img' => tv_home_img($HC['key'])], 'list' => $hl];
    }
    if (function_exists('ddl_cgear_list')) {   // equipment
        $GS = ddl_cgear_state($pdo, $uid); [$gx, $gsp] = ddl_cgear_bonus($pdo, $uid); $bal = function_exists('ddl_clife_balance') ? ddl_clife_balance($pdo, $uid) : 0; $cats = [];
        foreach (ddl_cgear_list() as $cat => $C) { $items = []; $i = 0;
            foreach ($C[2] as $k => $it) { $own = !empty($GS['own'][$k]);
                $items[] = ['key' => $k, 'name' => $it[0], 'line' => $it[1], 'price' => $it[2], 'xp' => $it[3], 'sponsor' => $it[4], 'own' => $own, 'use' => $GS['use'][$cat] === $k, 'can' => $own || $bal >= $it[2],
                            'img' => ($p = ddl_cgear_photo($k)) !== '' ? 'https://' . (preg_replace('/[^a-z0-9.\-:]/i', '', (string)($_SERVER['HTTP_HOST'] ?? 'ddl-online.com')) ?: 'ddl-online.com') . '/' . $p : 'data:image/svg+xml;base64,' . base64_encode(ddl_cgear_svg($cat, $i))]; $i++; }
            $cats[] = ['key' => $cat, 'name' => $C[0], 'line' => $C[1], 'items' => $items]; }
        $out['equipment'] = ['xp' => $gx, 'sponsor' => $gsp, 'cats' => $cats];
    }
    if (function_exists('ddl_ctrans_list')) {   // transport
        $TC = ddl_ctrans_info($pdo, $uid); $bal = function_exists('ddl_clife_balance') ? ddl_clife_balance($pdo, $uid) : 0; $tl = [];
        foreach (ddl_ctrans_list() as $k => $T) { $cost = ddl_ctrans_cost($TC, $k);
            $tl[] = ['key' => $k, 'name' => $T[0], 'line' => $T[1], 'type' => $T[4], 'price' => $T[2], 'bills' => $T[3], 'back' => $T[5], 'trip' => $T[6], 'hotel' => $T[7], 'xp' => $T[8], 'sponsor' => $T[9],
                     'here' => $k === $TC['key'], 'cost' => $cost, 'can' => $cost <= $bal, 'img' => tv_ride_img($k)]; }
        $out['transport'] = ['current' => $TC + ['img' => tv_ride_img($TC['key'])], 'list' => $tl];
    }
    if (function_exists('ddl_ctsp_list')) {   // sponsor ladder
        $TI = ddl_ctsp_tiers();
        $sp = function (array $c, bool $offer) use ($pdo, $TI) {
            $g = ddl_ctsp_goal_progress($pdo, $c);
            return ['id' => (int)$c['id'], 'name' => $c['name'], 'kind' => $c['kind'], 'city' => $c['city'], 'who' => $c['who'], 'tier' => (int)$c['tier'], 'tierName' => $TI[(int)$c['tier']][0],
                    'color' => $TI[(int)$c['tier']][1], 'slot' => $c['slot'], 'week' => (int)$c['pay_week'], 'sign' => (int)$c['pay_sign'], 'bonus' => (int)$c['bonus'], 'earned' => (int)$c['earned'],
                    'weeks' => (int)$c['weeks'], 'goal' => ddl_ctsp_goal_text($c), 'progress' => $offer ? null : ($c['goal'] === 'oom' ? (isset($g[2]) && $g[2] < 999 ? 'now #' . (int)$g[2] : 'not ranked yet') : min($g[0], $g[1]) . ' of ' . $g[1]),
                    'mood' => (int)$c['mood'], 'moodName' => ddl_ctsp_mood_label((int)$c['mood']), 'until' => (int)$c['season_to'], 'validUntil' => $offer && $c['offered'] ? date('j M', strtotime($c['offered'] . ' +14 days')) : null];
        };
        $out['sponsors'] = ['max' => ddl_ctsp_max_tier($pdo, $uid), 'tiers' => array_values(array_map(fn($t) => ['name' => $t[0], 'color' => $t[1]], $TI)),
            'active' => array_map(fn($c) => $sp($c, false), ddl_ctsp_list($pdo, $uid)), 'offers' => array_map(fn($c) => $sp($c, true), ddl_ctsp_list($pdo, $uid, 'offer'))];
    }

    // ---- this week's tournament
    $T = ddl_ctour_current($pdo, $uid);
    $out['tour'] = null;
    if ($T) {
        $S = $ST[$T['stage']] ?? $ST['cafe']; $rounds = (int)$T['rounds']; $my = $T['status'] === 'open' ? ddl_ctour_my_match($T) : null;
        $RD = [];
        foreach ($T['matches'] as $m) {
            $r = (int)$m['round']; $RD[$r] = $RD[$r] ?? ['name' => ddl_ctour_round_name($r, $rounds), 'firstTo' => (int)$m['first_to'], 'matches' => []];
            $known = (int)$m['a'] >= 0 && (int)$m['b'] >= 0;
            $RD[$r]['matches'][] = ['a' => $known ? tv_ent((int)$m['a'], $W, $P) : null, 'b' => $known ? tv_ent((int)$m['b'], $W, $P) : null,
                'la' => $m['la'] !== null ? (int)$m['la'] : null, 'lb' => $m['lb'] !== null ? (int)$m['lb'] : null,
                'winner' => $m['winner'] === null ? null : ((int)$m['winner'] === (int)$m['a'] ? 'a' : 'b'), 'wo' => (bool)$m['walkover'],
                'mine' => (int)$m['a'] === 0 || (int)$m['b'] === 0];
        }
        ksort($RD);
        $opp = $my ? (int)((int)$my['a'] === 0 ? $my['b'] : $my['a']) : 0;
        $out['tour'] = ['id' => (int)$T['id'], 'name' => (string)$T['name'], 'flag' => tv_tflag((string)$T['name']), 'stage' => (string)$T['stage'], 'stageName' => $T['stage'] === 'major' ? 'Major' : $S[0],
            'color' => $S[5], 'size' => (int)$T['size'], 'status' => (string)$T['status'], 'deadline' => null, 'left' => 'Your pace',
            'note' => (string)($T['note'] ?? ''), 'fee' => (int)($T['fee'] ?? 0), 'finish' => (string)($T['finish'] ?? ''), 'finishName' => $FN[$T['finish'] ?? ''] ?? '',
            'prize' => (int)$T['prize'], 'prizes' => array_values($S[4]),
            'travel' => (int)($T['travel'] ?? 0), 'cover' => (int)($T['tcover'] ?? 0), 'trip' => (int)($T['travel'] ?? 0) && function_exists('ddl_clife_travel') ? (function ($x) { return $x['city'] . ', ' . $x['nights'] . ' night' . ($x['nights'] === 1 ? '' : 's'); })(ddl_clife_travel($pdo, $uid, (string)$T['stage'], (string)$T['name'])) : '',
            'hotels' => (function () use ($pdo, $T, $uid) {
                if (!(int)($T['travel'] ?? 0) || !function_exists('ddl_clife_hotels')) return null;
                $cur = (string)($T['hotel'] ?? 'std') ?: 'std'; $o = [];
                $played = false; foreach ($T['matches'] as $m) if (((int)$m['a'] === 0 || (int)$m['b'] === 0) && !empty($m['played_at']) && empty($m['walkover'])) $played = true;
                foreach (ddl_clife_hotels() as $k => [$l, $f, $x]) { $h = ddl_clife_travel($pdo, $uid, (string)$T['stage'], (string)$T['name'], $k);
                    $o[] = ['tier' => $k, 'type' => $l, 'name' => $h['hotel_name'], 'price' => (int)$h['hotel'], 'nights' => (int)$h['nights'], 'extra' => $x, 'on' => $k === $cur]; }
                return ['list' => $o, 'canChange' => $T['status'] === 'open' && !$played];
            })(),
            'key' => (function () use ($pdo, $T) {
                if (!function_exists('ddl_ctsp_key') || !($k = ddl_ctsp_key($pdo, (int)$T['id']))) return null;
                return ['sponsor' => $k['name'] ?? 'Your sponsor', 'target' => ddl_ctsp_target_text($k['target']), 'reward' => (int)$k['reward'], 'status' => (string)$k['status']];
            })(),
            'my' => $my ? ['id' => (int)$my['id'], 'round' => ddl_ctour_round_name((int)$my['round'], $rounds), 'firstTo' => (int)$my['first_to'],
                'level' => (int)((int)$my['a'] === 0 ? $my['b_lvl'] : $my['a_lvl']), 'opp' => tv_vp($W[$opp] ?? null, $YEAR)] : null,
            'rounds' => array_values($RD)];
    }
    // ---- this week's Opens (extra regional tournaments)
    $out['opens'] = null;
    if (function_exists('ddl_copen_list')) {
        $OM = ddl_copen_mine($pdo, $uid);
        $out['opens'] = ['entriesOpen' => ddl_copen_open_now(),
            'list' => array_values(array_map(function ($o) use ($pdo, $ST, $FN, $OM, $out, $uid) {
                $S = $ST[$o['stage']]; $fee = ddl_copen_fee($pdo, $o); $t = $OM[$o['oid']] ?? null; if ($t) $o['name'] = (string)$t['name'];
                [$trv, $cov] = function_exists('ddl_clife_net_travel') ? ddl_clife_net_travel($pdo, $uid, $o['stage'], $o['name'], false) : [0, 0];
                return ['oid' => $o['oid'], 'name' => $o['name'], 'flag' => tv_tflag($o['name']), 'stage' => $S[0], 'variant' => $o['variant'], 'color' => $S[5], 'size' => (int)$S[1], 'bots' => $S[2] . '–' . $S[3],
                    'fee' => $fee, 'travel' => $trv, 'sponsorTravel' => $cov > 0, 'win' => ddl_copen_prizes($o)[0], 'entered' => (bool)$t, 'afford' => $out['bank'] === null || $out['bank'] >= $fee + $trv,
                    'result' => $t ? ($t['status'] === 'open' ? 'Entered' : ($t['finish'] === 'W' ? '🏆 Won' : ($FN[$t['finish']] ?? 'Played'))) : ''];
            }, ddl_copen_list($pdo, $uid))),
            'running' => array_map(function ($T) use ($W, $YEAR, $ST, $P, $FN) {
                $m = $T['status'] === 'open' ? ddl_ctour_my_match($T) : null; $opp = $m ? (int)((int)$m['a'] === 0 ? $m['b'] : $m['a']) : 0;
                return ['done' => $T['status'] === 'done', 'result' => $T['status'] === 'done' ? ($T['finish'] === 'W' ? '🏆 You won this Open!' : 'You finished: ' . ($FN[$T['finish']] ?? 'played')) . ((int)$T['prize'] ? ' · £' . number_format((int)$T['prize']) : '') : null,
                    'rounds' => tv_rounds($T, $W, $P), 'name' => (string)$T['name'], 'flag' => tv_tflag((string)$T['name']), 'stage' => $ST[$T['stage']][0], 'color' => $ST[$T['stage']][5], 'size' => (int)$T['size'], 'left' => $T['status'] === 'done' ? 'finished' : 'until you go to the next week',
                    'my' => $m ? ['id' => (int)$m['id'], 'round' => ddl_ctour_round_name((int)$m['round'], (int)$T['rounds']), 'firstTo' => (int)$m['first_to'],
                        'level' => (int)((int)$m['a'] === 0 ? $m['b_lvl'] : $m['a_lvl']), 'opp' => tv_vp($W[$opp] ?? null, $YEAR)] : null];
            }, function_exists('ddl_copen_week') ? ddl_copen_week($pdo, $uid) : ddl_copen_running($pdo, $uid))];
    }
    // ---- the road, Tour Card, tickets, calendar, history
    $STG = ddl_ctour_stage($pdo, $uid);
    $q = $pdo->prepare('SELECT DISTINCT stage FROM ddl_career_tour WHERE player_id = ?'); $q->execute([$uid]); $played = $q->fetchAll(PDO::FETCH_COLUMN);
    $out['road'] = array_map(fn($k) => ['key' => $k, 'name' => $k === 'major' ? 'Majors' : $ST[$k][0], 'color' => $ST[$k][5], 'played' => in_array($k, $played, true), 'now' => $STG['stage'] === $k], ddl_ctour_path());
    $card = ddl_ctour_card($pdo, $uid);
    $out['card'] = $card ? ['from' => (int)$card['got_season'], 'until' => (int)$card['until_season'], 'active' => ddl_ctour_has_card($pdo, $uid, $SEASON)] : null;
    $out['ticket'] = ddl_ctour_ticket($pdo, $uid);
    $q = $pdo->prepare("SELECT event FROM ddl_career_tqual WHERE player_id = ? AND season = ? AND used = 0 AND event <> 'qst'"); $q->execute([$uid, $SEASON]);
    $MJ = ddl_ctour_majors(); $out['quals'] = array_values(array_map(fn($e) => $MJ[$e] ?? $e, $q->fetchAll(PDO::FETCH_COLUMN)));
    $CTON = $SEASON >= 1 && !ddl_ctour_has_card($pdo, $uid, $SEASON) && $STG['stage'] === 'intl' && function_exists('ddl_ctour_ct_weeks');
    $out['calendar'] = []; foreach (ddl_ctour_calendar() as $w => [$k, $label]) { $ct = $CTON && in_array($w, ddl_ctour_ct_weeks(), true); $out['calendar'][] = ['week' => $w, 'label' => $ct ? 'Challenge Tour' : $label, 'big' => isset($MJ[$k]), 'ct' => $ct, 'now' => $SEASON && $w === $SWEEK]; }
    // ---- Challenge Tour Order of Merit (players without a Tour Card on the International stage, or who played it this season)
    $out['ctoom'] = null;
    if ($SEASON >= 1 && function_exists('ddl_ctour_ct_oom')) {
        $q = $pdo->prepare("SELECT COUNT(*) FROM ddl_career_tour WHERE player_id = ? AND season = ? AND stage = 'ct'"); $q->execute([$uid, $SEASON]);
        if ($CTON || (int)$q->fetchColumn()) {
            $C = ddl_ctour_ct_oom($pdo, $uid); $crow = []; $crank = 0;
            foreach ($C['rows'] as $o) {
                if ($o['e'] === 0) $crank = $o['rank'];
                if ($o['rank'] > 30 && $o['e'] !== 0) continue;
                $v = $o['e'] === 0 ? null : ($W[$o['e']] ?? null);
                $crow[] = ['rank' => $o['rank'], 'me' => $o['e'] === 0, 'name' => $o['e'] === 0 ? $P['display'] : (string)($v['name'] ?? '?'), 'nick' => (string)($v['nick'] ?? ''),
                    'flag' => $o['e'] === 0 ? ddl_cbot_flag(strtolower((string)($P['country'] ?? ''))) : ddl_cbot_flag((string)($v['country'] ?? '')),
                    'level' => $o['e'] === 0 ? (int)$P['level'] : (int)($v['level'] ?? 0), 'money' => (int)$o['money']];
            }
            $out['ctoom'] = ['season' => (int)$C['season'], 'events' => (int)$C['events'], 'of' => (int)$C['of'], 'rank' => $crank, 'rows' => $crow, 'first' => $CTON];
        }
    }
    $out['history'] = array_map(fn($h) => ['name' => (string)$h['name'], 'flag' => tv_tflag((string)$h['name']), 'stage' => $h['stage'] === 'major' ? 'Major' : ($ST[$h['stage']][0] ?? ''), 'color' => $ST[$h['stage']][5] ?? '#0a1f44',
        'season' => (int)$h['season'], 'open' => !empty($h['side']), 'finish' => $FN[$h['finish']] ?? (string)$h['finish'], 'won' => $h['finish'] === 'W', 'prize' => (int)$h['prize']], ddl_ctour_history($pdo, $uid, 15));

    // ---- interview
    $out['interview'] = null; $out['interviews'] = []; $out['image'] = null;
    if (function_exists('ddl_civ_open')) {
        $TN = ddl_civ_tones(); $TK = array_keys($TN); $TT = ddl_civ_titles();
        if ($iv = ddl_civ_open($pdo, $uid)) {
            $out['interview'] = ['id' => (int)$iv['id'], 'title' => $TT[$iv['kind']] ?? 'Interview', 'about' => (string)($iv['c']['tour'] ?? ''), 'until' => tv_iso($iv['expires_at']),
                'questions' => array_map(fn($x) => ['q' => $x[0], 'answers' => array_map(fn($i) => ['tone' => $TN[$TK[$i]][0], 'emoji' => $TN[$TK[$i]][1], 'text' => $x[1][$i]], [0, 1, 2, 3])], ddl_civ_questions($iv))];
        }
        foreach (ddl_civ_done($pdo, $uid, 6) as $d) {
            $qs = ddl_civ_questions($d); $ans = str_split((string)$d['answers']); $lines = [];
            foreach ($qs as $i => $x) { $k = array_search($ans[$i] ?? '', $TK, true); if ($k !== false) $lines[] = ['q' => $x[0], 'a' => $x[1][$k], 'emoji' => $TN[$TK[$k]][1]]; }
            $out['interviews'][] = ['title' => $TT[$d['kind']] ?? 'Interview', 'about' => (string)($d['c']['tour'] ?? ''), 'date' => date('j M', strtotime((string)($d['done_at'] ?: $d['created_at']))), 'lines' => $lines];
        }
        if ($im = ddl_civ_image($pdo, $uid)) $out['image'] = ['label' => $im['label'], 'count' => $im['count'], 'emoji' => $TN[$im['tone']][1]];
    }

    // ---- Order of Merit (top 100 + my place)
    $O = ddl_ctour_oom($pdo, $uid); $rows = []; $myRank = 0;
    foreach ($O['rows'] as $o) {
        if ($o['e'] === 0) $myRank = $o['rank'];
        if ($o['rank'] > 100 && $o['e'] !== 0) continue;
        $v = $o['e'] === 0 ? null : ($W[$o['e']] ?? null);
        $rows[] = ['rank' => $o['rank'], 'me' => $o['e'] === 0, 'name' => $o['e'] === 0 ? $P['display'] : (string)($v['name'] ?? '?'), 'nick' => (string)($v['nick'] ?? ''),
            'flag' => $o['e'] === 0 ? ddl_cbot_flag(strtolower((string)($P['country'] ?? ''))) : ddl_cbot_flag((string)($v['country'] ?? '')),
            'level' => $o['e'] === 0 ? (int)$P['level'] : (int)($v['now'] ?? 0), 'money' => (int)$o['money']];
    }
    $out['oom'] = ['season' => (int)$O['season'], 'weeks' => (int)$O['weeks'], 'rank' => $myRank, 'lines' => ddl_ctour_oom_lines(), 'rows' => $rows,
        'cardNow' => ddl_ctour_has_card($pdo, $uid, $SEASON)];

    // ---- bank, trophies, Hall of Fame
    $out['bank'] = null; $out['trophies'] = null; $out['hof'] = null;
    if ($LIFE) {
        $tot = ddl_clife_totals($pdo, $uid);
        $out['bankInfo'] = ['balance' => $out['bank'] = ddl_clife_balance($pdo, $uid), 'won' => (int)$tot['prize'], 'fees' => -(int)$tot['fee'],
            'travel' => -(int)($tot['travel'] ?? 0), 'sponsor' => (int)($tot['sponsor'] ?? 0),
            'feesTable' => array_values(array_filter(array_map(fn($k, $f) => isset($ST[$k]) ? ['name' => $k === 'major' ? 'Major' : $ST[$k][0], 'color' => $ST[$k][5], 'fee' => $f, 'top' => (int)($ST[$k][4][0] ?? 0)] : null, array_keys(ddl_clife_fees($pdo)), ddl_clife_fees($pdo)))),
            'list' => array_map(fn($l) => ['date' => date('j M Y', strtotime($l['at'])), 'label' => (string)$l['label'], 'amount' => (int)$l['amount']], ddl_clife_ledger($pdo, $uid, 30))];
        $TR = ddl_clife_trophies($pdo, $uid); $BEST = ddl_clife_best($pdo, $uid); $CNT = array_count_values(array_column($TR, 'stage'));
        $GR = []; $rk = ['worlds' => 0, 'major' => 1, 'qs' => 2, 'euro' => 3, 'pc' => 4, 'qual' => 5, 'ct' => 6, 'intl' => 7, 'nat' => 8, 'cafe' => 9];
        foreach ($TR as $t) { $k = $t['stage'] . '|' . $t['name']; $GR[$k] = $GR[$k] ?? ['t' => $t, 'n' => 0, 's' => []]; $GR[$k]['n']++; $GR[$k]['s'][] = (int)$t['season'] ? 'S' . (int)$t['season'] : 'Pre'; }
        uasort($GR, fn($a, $b) => [$rk[$a['t']['stage']] ?? 9, -$a['n']] <=> [$rk[$b['t']['stage']] ?? 9, -$b['n']]);
        $out['trophies'] = ['count' => count($TR), 'big' => (int)($CNT['major'] ?? 0) + (int)($CNT['worlds'] ?? 0),
            'cups' => array_values(array_map(fn($g) => ['name' => (string)$g['t']['name'], 'stage' => $g['t']['stage'] === 'major' ? 'Major' : ($ST[$g['t']['stage']][0] ?? ''),
                'color' => $g['t']['stage'] === 'worlds' ? '#f5c542' : (in_array($g['t']['stage'], ['major'], true) ? '#e9b949' : ($ST[$g['t']['stage']][5] ?? '#999')),
                'big' => in_array($g['t']['stage'], ['major', 'worlds'], true), 'n' => $g['n'], 'seasons' => implode(', ', array_unique(array_reverse($g['s'])))], $GR)),
            'titles' => array_map(fn($k) => ['name' => $k === 'major' ? 'Majors' : $ST[$k][0], 'color' => $ST[$k][5], 'n' => (int)($CNT[$k] ?? 0),
                'best' => isset($BEST[$k]) && $BEST[$k] !== 'W' ? 'Best: ' . ($FN[$BEST[$k]] ?? '') : ((int)($CNT[$k] ?? 0) ? 'Champion' : '–')], ['cafe', 'nat', 'intl', 'ct', 'euro', 'pc', 'qual', 'major', 'worlds']),
            'qschool' => $card ? 'Tour Card won' : (isset($BEST['qs']) ? 'Best: ' . ($FN[$BEST['qs']] ?? '') : 'Not played')];
        $H = ddl_clife_hof($pdo); $N = $H['names']; $nm = fn($id) => $N[(int)$id] ?? ('Player ' . (int)$id);
        $out['hof'] = ['firsts' => array_values(array_map(fn($k, $f) => ['label' => $f['label'], 'color' => $k === 'worlds' ? '#C99A06' : $ST[$k][5],
                'name' => $f['row'] ? $nm($f['row']['player_id']) : null, 'tour' => $f['row']['name'] ?? '', 'date' => $f['row'] ? date('j M Y', strtotime($f['row']['at'])) : ''], array_keys($H['firsts']), $H['firsts'])),
            'champs' => array_map(fn($c) => ['season' => (int)$c['season'], 'name' => $nm($c['player_id'])], $H['champs'])];
        foreach (['titles', 'majors', 'money'] as $k) $out['hof'][$k] = array_map(fn($r) => ['name' => $nm($r['player_id']), 'n' => (int)$r['n'], 'me' => (int)$r['player_id'] === $uid], $H[$k]);
    }

    // ---- Bot Challenges
    $open = ddl_cbot_challenges($pdo, $uid); $busy = array_map(fn($c) => (int)$c['vp_id'], $open);
    $out['bots'] = ['rules' => $R, 'today' => $out['today'],
        'open' => array_map(fn($c) => ['id' => (int)$c['id'], 'kind' => (string)$c['kind'], 'level' => (int)$c['bot_level'], 'firstTo' => (int)$c['first_to'],
            'left' => tv_left((string)$c['expires_at']), 'opp' => tv_vp($W[(int)$c['vp_id']] ?? null, $YEAR)], $open),
        'done' => array_map(fn($c) => ['opp' => (string)($W[(int)$c['vp_id']]['name'] ?? '?'), 'status' => (string)$c['status'], 'score' => $c['my_legs'] !== null ? $c['my_legs'] . '–' . $c['bot_legs'] : '',
            'xp' => (int)$c['xp'], 'date' => date('j M', strtotime((string)($c['played_at'] ?: $c['expires_at'])))], ddl_cbot_challenges($pdo, $uid, 'done', 15))];
    $cand = array_filter($A, fn($v) => abs($v['now'] - $P['level']) <= $R['range'] && !in_array((int)$v['id'], $busy, true));
    uasort($cand, fn($a, $b) => [abs($a['now'] - $P['level']), $a['now']] <=> [abs($b['now'] - $P['level']), $b['now']]);
    $out['bots']['candidates'] = array_values(array_map(fn($v) => tv_vp($v, $YEAR), array_slice($cand, 0, 40, true)));

    // ---- the virtual players
    $tiers = [];
    foreach (ddl_cbot_tiers() as $tk => $t) {
        $list = array_filter($A, fn($v) => $v['tier'] === $tk); if (!$list) continue;
        usort($list, fn($a, $b) => [$b['now'], $a['name']] <=> [$a['now'], $b['name']]);
        $tiers[] = ['name' => $t[0], 'range' => $t[1] . '–' . $t[2], 'color' => $t[3], 'list' => array_map(fn($v) => tv_vp($v, $YEAR), $list)];
    }
    $ret = array_values(array_filter($W, fn($v) => !empty($v['retired'])));
    usort($ret, fn($a, $b) => [$b['retired'], $b['level']] <=> [$a['retired'], $a['level']]);
    $out['players'] = ['tiers' => $tiers, 'retired' => array_map(fn($v) => tv_vp($v), $ret)];

    // ---- how it works (short)
    $F = $LIFE ? ddl_clife_fees($pdo) : [];
    $out['how'] = array_values(array_filter([
        'Your own pace: every career week a tournament for your stage: Café (8 players) → National (16) → International (32). Reach the final and you move up. No deadline: when your tournament is over, tap Next week. After week 13 a new season starts.',
        'Every match is played against the Dartsmind bot at your opponent\'s level. Play it, then upload the match statistics screen.',
        'Week 13: the Q-School (64 players, one attempt). The last 8 win a Tour Card for two seasons: the Euro Tour (32 players, £25,000 for the winner).',
        'Three Majors (£100,000) and the Career World Championship (£500,000), 64 players. The top 32 of the Order of Merit go straight in; everyone else plays the qualifier the week before.',
        'Order of Merit: prize money of the Euro Tour, the Players Championships, the Majors and the Worlds this season. Top 16 seeded, top 32 play every Major and the Worlds, top 64 keep their Tour Card.',
        'Challenge Tour: on the International stage without a Tour Card you play 5 Challenge Tour events a season (weeks 1, 2, 5, 8 and 11). Its own Order of Merit: the top 2 win a Tour Card at the end of the season, the #1 after the last event plays the Worlds.',
        $LIFE ? 'Travel & hotel: from the International stage tournaments also cost travel and hotel nights. Cheap in your own country, more elsewhere in Europe, most from outside Europe. Can\'t pay entry + travel? You are not entered and play a cheaper tournament.' : '',
        $LIFE ? 'Hotels: pick a budget hostel (half price), a standard hotel or the players\' hotel (more expensive, +10 XP for every match you win there). You can change it until your first match of that tournament is uploaded.' : '',
        'Players Championship: with a Tour Card you play a Players Championship in the weeks without a Euro Tour event, Major or qualifier for you. Its prize money counts for the Order of Merit.',
        'Your sponsor: a Delighted sponsor pays all your travel, a Happy one half (all of it for their key events). Bed & Board Hotels pays your hotel, Bullrun Airlines your trip. Key events (every Major, the Worlds, the Q-School and now and then another one) have a target: reach it for a cash bonus and a happier sponsor.',
        'Opens: every week extra regional tournaments (Café, National and International level, with budget and high-stakes versions). Enter as many as you can pay for, at any level. Prize money and trophies, no XP, no promotion, no Order of Merit money. Entries stay open until you go to the next week.',
        $LIFE ? 'Bank: prize money goes in, every tournament costs an entry fee (Café £' . $F['cafe'] . ', National £' . $F['nat'] . ', International £' . $F['intl'] . ', Challenge Tour £' . $F['ct'] . ', Q-School £' . number_format($F['qs']) . ', Euro Tour £' . $F['euro'] . ', Players Championship £' . $F['pc'] . ', Major £' . number_format($F['major']) . '). Can\'t pay? You play a cheaper tournament that week.' : '',
        'Bot Challenges: up to ' . $R['daily'] . ' a day against virtual players around your level. A win gives ' . $R['win'] . ' XP.',
        'After big moments The Oche Times asks for an interview: 3 questions, 4 answers each (humble, confident, fiery or funny). +10 XP.',
        $LIFE ? 'Every new season the virtual players get a year older: young players improve, veterans slow down, some retire and new talents join.' : '',
    ]));
    return $out;
}
