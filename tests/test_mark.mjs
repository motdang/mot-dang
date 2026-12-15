// The link that marks a browser as ours (publish/mark.js).
import { markOurs } from '../publish/mark.js';
import { classify } from '../publish/classify.js';

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) pass++; else { fail++; console.log('FAIL', name); } };
const env = { OURS_KEY: 'k3y' };
const go = (u, e = env) => { const url = new URL(u); return markOurs(new Request(url), e, url); };

const on = go('https://motdang.net/ours?k=k3y');
ok('right key marks', on && /nb_ours=1;/.test(on.headers.get('set-cookie')));
ok('whole site, www too', /Domain=motdang\.net/.test(on.headers.get('set-cookie')));
ok('no beacon on it', /no-transform/.test(on.headers.get('cache-control')));
ok('page in Thai and English', /เบราว์เซอร์นี้เป็นของเราแล้ว/.test(await on.text()));
const off = go('https://www.motdang.net/ours/?k=k3y&off');
ok('off clears', off && /nb_ours=;.*Max-Age=0/.test(off.headers.get('set-cookie')));
ok('wrong key: ordinary 404', go('https://motdang.net/ours?k=nope') === null);
ok('no key: ordinary 404', go('https://motdang.net/ours') === null);
ok('no secret set: nothing', go('https://motdang.net/ours?k=', {}) === null);
ok('other paths untouched', go('https://motdang.net/ours/x?k=k3y') === null);
const cookie = on.headers.get('set-cookie').split(';')[0];
const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36';
ok('the cookie it sets is read as ours', classify(UA, { headers: new Headers({ cookie }) }).category === 'ours');

console.log(`mark: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
