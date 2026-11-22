// Watch one Scolia board live, to test the connection (no match needed, nothing is saved).
//   cd /opt/ddl-scolia && node watch.js SERIAL [seconds]
// Shows: connected or refused (and why), the board status, and every dart thrown and every takeout.
// Uses the access token in config.json (never printed). Stop with Ctrl+C.
// Note: Scolia allows one connection per board; if the bridge is following a match on this board at the
// same moment, one of the two gets closed with 4101/4104.
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const x01 = require('./x01');

const serial = String(process.argv[2] || '').trim();
const seconds = Math.max(10, Math.min(1800, Number(process.argv[3]) || 180));
if (!/^[A-Za-z0-9-]{3,40}$/.test(serial)) { console.log('Use: node watch.js SERIAL [seconds]'); process.exit(1); }
const cfg = JSON.parse(fs.readFileSync(process.env.SCOLIA_CONFIG || path.join(__dirname, 'config.json'), 'utf8'));
if (!cfg.accessToken) { console.log('No accessToken in config.json.'); process.exit(1); }

const CLOSE = {
  4000: 'no answer to ping', 4100: 'invalid serial number: Scolia does not know this board, or it is not in the DDL Service Account',
  4101: 'already connected: someone else (the bridge?) is connected to this board', 4102: 'invalid access token',
  4103: 'board suspended', 4104: 'replaced by another connection',
};
const t0 = Date.now();
const say = s => console.log(`[${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s] ${s}`);
let throws = 0;

say(`connecting to board ${serial} for ${seconds} s…`);
const ws = new WebSocket(`${cfg.scoliaUrl}?serialNumber=${encodeURIComponent(serial)}&accessToken=${encodeURIComponent(cfg.accessToken)}`);
ws.on('open', () => say('connection opened, waiting for the answer of Scolia…'));
ws.on('message', raw => {
  let m; try { m = JSON.parse(raw); } catch { return say('message: ' + String(raw).slice(0, 200)); }
  const p = m.payload || {};
  switch (m.type) {
    case 'HELLO_CLIENT': case 'SBC_STATUS': case 'SBC_STATUS_CHANGED':
      if (m.type === 'HELLO_CLIENT') say('ACCEPTED by Scolia ✔ (access token and serial OK)');
      say(`board status: ${p.boardStatus || '?'}${p.boardPhase ? ' / ' + p.boardPhase : ''}${p.errorType ? ' (' + p.errorType + ' error)' : ''}` +
        (p.boardStatus === 'Ready' ? '  ← the board is online and ready ✔' : ''));
      break;
    case 'THROW_DETECTED': {
      throws++;
      const s = x01.parseSector(p.bounceout ? 'None' : p.sector);
      say(`DART ${throws}: ${p.bounceout ? 'bounce-out' : p.sector} = ${s.points} points ✔`);
      break;
    }
    case 'TAKEOUT_STARTED': say('takeout started'); break;
    case 'TAKEOUT_FINISHED': say(`takeout finished${p.falseTakeout ? ' (false takeout)' : ''}`); break;
    case 'REFUSED': say(`refused: ${p.errorMessage || p.error || JSON.stringify(p)}`); break;
    default: say(`${m.type}: ${JSON.stringify(p).slice(0, 200)}`);
  }
});
ws.on('close', code => {
  say(`closed ${code}${CLOSE[code] ? ': ' + CLOSE[code] : ''}`);
  say(throws ? `RESULT: ${throws} dart(s) received. The board works with DDL ✔` : 'RESULT: no darts received.');
  process.exit(0);
});
ws.on('error', e => say('error: ' + e.message));
setTimeout(() => { say('time is up'); ws.close(1000); }, seconds * 1000);
