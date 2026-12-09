// Validates locale dictionaries: node tools/check_i18n.js [codes...]
// Checks every supported locale defines every English key with matching {placeholders} and line breaks.
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const ctx = { window: {}, navigator: { languages: ['en'] }, document: {}, console, URLSearchParams, Intl };
ctx.window.location = { search: '' };
vm.createContext(ctx);
const run = (f) => vm.runInContext(fs.readFileSync(f, 'utf8').replace(/\bI18N\./g, 'window.I18N.'), ctx, { filename: f });
run(path.join(root, 'js/i18n.js'));
const dir = path.join(root, 'js/i18n');
fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort().forEach(f => run(path.join(dir, f)));
const I = ctx.window.I18N;
const en = I.dict('en');
const keys = Object.keys(en);
const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
const only = process.argv.slice(2);
let errors = 0, done = 0;
for (const code of I.supported) {
  if (only.length && !only.includes(code)) continue;
  const d = I.dict(code);
  if (!d) { console.log('MISSING LOCALE', code); errors++; continue; }
  for (const k of keys) {
    const v = d[k];
    if (typeof v !== 'string' || !v.trim()) { console.log(code, 'missing key', k); errors++; continue; }
    if (ph(v) !== ph(en[k])) { console.log(code, 'placeholder mismatch', k, JSON.stringify(v)); errors++; }
    if (k === 'help_goal' && !v.includes('\n')) { console.log(code, 'help_goal needs a \\n line break'); errors++; }
  }
  for (const k of Object.keys(d)) if (!(k in en)) { console.log(code, 'unknown key', k); errors++; }
  done++;
}
console.log(errors ? 'FAIL: ' + errors + ' problem(s)' : 'PASS: ' + done + ' locale(s), ' + keys.length + ' keys each');
process.exit(errors ? 1 : 0);
