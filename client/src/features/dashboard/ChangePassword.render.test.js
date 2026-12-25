// ChangePassword: the "sign out other devices" control posts to the epoch endpoint and keeps this device
// signed in with the token the server hands back. Auth and router are stubbed so the component is tested alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

class FakeChannel { constructor() { const a = {}, b = {}; this.port1 = a; this.port2 = b; b.postMessage = () => { setTimeout(() => a.onmessage?.({ data: null }), 0); }; a.postMessage = () => { setTimeout(() => b.onmessage?.({ data: null }), 0); }; } }
const here = p => JSON.stringify(fileURLToPath(new URL(p, import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'changepw-'));
const authStub = join(dir, 'auth-stub.jsx');
const routerStub = join(dir, 'router-stub.jsx');
writeFileSync(authStub, `export const useAuth = () => ({ session: { token: 'old-token', user: { id: 7, role: 'owner' } }, save: v => { window.__saved = v; } });\n`);
writeFileSync(routerStub, `export const useNavigate = () => (to) => { window.__navigated = to; };\nexport const Link = () => null;\n`);

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import ChangePassword from ${here('./ChangePassword.jsx')};
let root;
window.__mount = async () => { root = createRoot(document.getElementById('root')); await act(async () => { root.render(<ChangePassword/>); }); };
window.__tick = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 20)); }); };
window.__click = async el => { await act(async () => { el.click(); }); };
window.__unmount = async () => { await act(async () => { root.unmount(); }); };
`;

async function boot() {
  const out = await build({
    stdin: { contents: entry, resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'jsx' },
    bundle: true, write: false, format: 'iife', platform: 'browser',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    loader: { '.js': 'jsx' },
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /app\/auth\.jsx$/ }, () => ({ path: authStub }));
      b.onResolve({ filter: /^react-router-dom$/ }, () => ({ path: routerStub }));
    } }],
    logLevel: 'silent'
  });
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { runScripts: 'outside-only', url: 'https://digitalshop.website/dashboard' });
  const w = dom.window, calls = [];
  w.fetch = async (url, o = {}) => {
    const method = o.method || 'GET';
    calls.push(`${method} ${url} ${JSON.stringify(o.headers || {})} ${o.body || ''}`);
    const body = { token: 'new-token', user: { id: 7, role: 'owner' } };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  w.IS_REACT_ACT_ENVIRONMENT = true; w.MessageChannel = FakeChannel; w.localStorage.setItem('x', '1');
  w.eval(out.outputFiles[0].text);
  await w.__mount(); await w.__tick();
  return { w, calls, btn: re => [...w.document.querySelectorAll('button')].find(b => re.test(b.textContent)), end: async () => { await w.__unmount(); w.close(); } };
}

test('the panel offers a sign-out-others control next to the password form', async () => {
  const t = await boot();
  try {
    assert.ok(t.btn(/^Sign out other devices$/), 'the control renders');
    assert.match(t.w.document.body.textContent, /This device stays signed in/);
  } finally { await t.end(); }
});

test('using it posts to the epoch endpoint and keeps this device signed in with the returned token', async () => {
  const t = await boot();
  try {
    await t.w.__click(t.btn(/^Sign out other devices$/));
    await t.w.__tick();
    const post = t.calls.find(c => c.startsWith('POST /api/auth/sign-out-others'));
    assert.ok(post, t.calls.join(' | '));
    assert.match(post, /Bearer old-token/);
    assert.equal(t.w.__saved?.token, 'new-token');
    assert.equal(t.w.__navigated, undefined, 'it does not bounce the user to the login page');
  } finally { await t.end(); }
});
