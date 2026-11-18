import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../src/utils/authSession.js', import.meta.url), 'utf8').replaceAll('export ', '');
function setup() {
  const data = new Map();
  const events = [];
  const context = vm.createContext({ atob, Event, localStorage: { getItem: key => data.get(key) ?? null, setItem: (key,value) => data.set(key,value), removeItem: key => data.delete(key) }, sessionStorage: { setItem: (key,value) => data.set(key,value) }, window: { dispatchEvent: event => events.push(event.type) } });
  vm.runInContext(source + ';globalThis.session = {tokenExpiry, expireSession};', context);
  return { data, events, ...context.session };
}
test('JWT expiry and malformed tokens', () => {
  const {tokenExpiry} = setup();
  assert.equal(tokenExpiry('a.' + btoa(JSON.stringify({exp:1234})) + '.c'),1234000);
  assert.equal(tokenExpiry('broken'),0);
  assert.equal(tokenExpiry('a.' + btoa('{}') + '.c'),0);
});
test('an older request cannot clear a newer login', () => {
  const { data, events, expireSession } = setup();
  data.set('auth_token','new');data.set('auth_user','cached');
  expireSession('old');
  assert.equal(data.get('auth_token'),'new');assert.equal(events.length,0);
  expireSession('new');
  assert.equal(data.has('auth_token'),false);assert.equal(data.has('auth_user'),false);assert.equal(events.length,1);
});
