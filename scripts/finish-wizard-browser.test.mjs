import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild');
const browserPath = process.env.LAN_PARTY_TEST_BROWSER ??
  (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : 'chromium');

let server, browser, profile, tempRoot, socket, origin, sequence = 0;
const states = new Map();

async function until(read, label) {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    const value = await read();
    if (value) {return value;}
    await delay(50);
  }
  throw Error('Timed out waiting for ' + label);
}
async function cdp(method, params = {}) {
  const id = ++sequence;
  const listener = new AbortController();
  let timeout;
  try {
    const response = await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Browser did not respond to ' + method)), 5000);
      socket.addEventListener('message', event => {
        const reply = JSON.parse(event.data);
        if (reply?.id === id) {resolve(reply);}
      }, { signal: listener.signal });
      socket.send(JSON.stringify({ id, method, params }));
    });
    assert.ok(!response.error, response.error?.message);
    return response.result;
  } finally {
    clearTimeout(timeout);
    listener.abort();
  }
}
async function inPage(expression) {
  const response = await cdp('Runtime.evaluate', { expression, returnByValue: true });
  assert.ok(!response.exceptionDetails, response.exceptionDetails?.exception?.description);
  return response.result.value;
}
const button = name => 'Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === ' + JSON.stringify(name) + ')';
async function click(name) {
  await until(() => inPage('Boolean(' + button(name) + ' && !' + button(name) + '.matches(":disabled"))'), name);
  await inPage(button(name) + '.click()');
}
const ack = 'document.querySelector(".finance-final-confirm input[required]")';
const skipEmails = 'document.querySelector(".finance-final-confirm input[aria-describedby=skip-payment-emails-help]")';
const payment = 'document.querySelector(".finance-payment-control input")';
const finish = () => click('Finish event');
const instructionsField = 'document.querySelector(".review-payment-settings textarea")';
const reasonField = 'document.querySelector(".review-payment-settings input[required]")';

async function enterInstructions(text,reason) {
  await inPage(instructionsField + '.focus()');
  await cdp('Input.insertText', {text});
  await until(() => inPage('Boolean(' + reasonField + ')'), 'reason input');
  await inPage(reasonField + '.focus()');
  await cdp('Input.insertText', {text:reason});
}

async function open(scenario) {
  const paymentFixture = scenario === 'payment-refresh';
  states.set(scenario, { revision: 1, instructions: '', instructionPosts: 0, finalizeRevisions: [], finalized: paymentFixture, failedRead: false, paymentPosts: 0, paid: 0 });
  await cdp('Page.navigate', { url: origin + '/' + scenario });
  if (!paymentFixture) {await click('Next: bills');}
}

before(async () => {
  const output = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import FinishEventWizard from './src/components/FinishEventWizard';
      import EventFinance from './src/components/EventFinance';
      const id = location.pathname.slice(1);
      createRoot(document.querySelector('#root')).render(id === 'payment-refresh'
        ? <EventFinance id={id} title="Fictional LAN" onChange={()=>{}}/>
        : <FinishEventWizard id={id} title="Fictional LAN" revision={1} onChange={()=>{}} onClose={()=>{}} onFinished={()=>{}}/>);
    ` },
    bundle: true, write: false, loader: { '.css': 'empty' },
    define: { 'import.meta.env.DEV': 'false', 'import.meta.env.VITE_AUTH_MODE': 'undefined' },
    plugins: [{
      name: 'fictional-staff',
      setup(plugin) {
        plugin.onResolve({ filter: /\/lib\/auth$/ }, () => ({ path: 'auth', namespace: 'fictional' }));
        plugin.onLoad({ filter: /.*/, namespace: 'fictional' }, () => ({
          contents: 'export const useAuth = () => ({status:"ready",session:{csrfToken:"fictional",account:{userId:"fictional"}},administration:{status:"ready",revision:1}});',
        }));
      },
    }],
  });
  const bundle = output.outputFiles[0].text;
  async function serveFixture(req, res) {
    const path = req.url;
    if (path === '/fixture.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(bundle);
      return;
    }
    const route = /^\/api\/event-(review|finance)\/([^/]+)(?:\/manage)?$/.exec(path);
    if (!route && !path.startsWith('/api/')) {
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><meta charset="utf-8"><div id="root"></div><script src="/fixture.js"></script>');
      return;
    }
    const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    const state = states.get(route?.[2]);
    if (!state) {return json(404, { error: 'Unexpected fixture request' });}
    if (req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) {raw += chunk;}
      const body = JSON.parse(raw);
      if (body.action === 'instructions') {
        if (++state.instructionPosts === 1) {
          if (route[2] === 'review-retry' || route[2] === 'review-conflict') {
            state.revision++;
            if (route[2] === 'review-conflict') {state.instructions = 'New server instructions';}
            return json(409, {error:'The review changed. Reload before continuing.'});
          }
          return json(400, {error:'Fictional save rejected. Check the instructions and retry.'});
        }
        state.instructionRevision = body.revision;
        state.instructions = body.instructions;
        return json(200, { revision: ++state.revision });
      }
      if (body.action === 'payment' && route[2] === 'payment-refresh') {
        state.paymentPosts++;
        state.paid = body.paid ? 1 : 0;
        return json(200, {revision:++state.revision});
      }
      if (body.action !== 'finalize') {return json(400, { error: 'Unexpected fixture action' });}
      state.finalizeRevisions.push(body.revision);
      if ((route[2] === 'changed' || route[2] === 'draft-refresh') && state.finalizeRevisions.length === 1) {
        state.revision++;
        return json(409, { error: 'The bills changed. Reload before continuing.' });
      }
      state.finalized = true;
      state.skipPaymentEmails = body.skipPaymentEmails;
      return json(200, { revision: ++state.revision });
    }
    if (route[1] === 'review' && route[2] === 'review-retry' && state.instructionPosts === 1 && !state.failedRead) {
      state.failedRead = true;
      return json(503, {error:'Fictional attendance refresh unavailable.'});
    }
    if (route[1] === 'review') {return json(200, {
      revision: state.revision, ended: true, open: false, canFinance: true, rentalCents: 10_000,
      days: [], people: [], anonymousDays: [], anonymousPeople: 0, deletedAccounts: 0, activity: [],
      settings: { payment_url: '', instructions: state.instructions },
    });}
    if (route[2] === 'refresh' && state.finalized && !state.failedRead) {
      state.failedRead = true;
      return json(503, { error: 'Fictional bills refresh unavailable.' });
    }
    if ((route[2] === 'draft-refresh' && state.finalizeRevisions.length === 1 ||
         route[2] === 'payment-refresh' && state.paymentPosts === 1) && !state.failedRead) {
      state.failedRead = true;
      return json(503, {error:'Fictional bills refresh unavailable.'});
    }
    return json(200, {
      revision: state.revision, ended: true, finalized: state.finalized, closedAt: 1_760_000_000,
      rentalCents: 10_000, participantDays: state.revision, dailyRateCents: state.revision === 1 ? 10_000 : 5000,
      bills: route[2] === 'payment-refresh' ? [{
        id:'fictional-bill',owner:'fictional-member',paid:state.paid,totalCents:10_000,
        lines:[{name:'Fictional member',kind:'Member',days:['2030-11-01'],complimentary:false,totalCents:10_000}],
      }] : [],
      canManagePayments:route[2] === 'payment-refresh',canSkipPaymentEmails:true,skipPaymentEmails:state.skipPaymentEmails,
    });
  }
  server = createServer((req, res) => {
    void serveFixture(req, res).catch(() => res.destroy());
  });
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve); });
  origin = 'http://127.0.0.1:' + server.address().port;
  tempRoot = await realpath(tmpdir());
  profile = await mkdtemp(join(tempRoot, 'lan-party-finishing-'));
  browser = spawn(browserPath, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let launchError;
  browser.once('error', error => { launchError = error; });
  const portFile = join(profile, 'DevToolsActivePort');
  await until(() => { if (launchError) {throw launchError;} return existsSync(portFile); }, 'browser startup');
  const port = (await readFile(portFile, 'utf8')).split(/\r?\n/)[0];
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(5000) })).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await until(() => {
    if (socket.readyState === WebSocket.CLOSED) {throw new Error('Browser debugger connection closed');}
    return socket.readyState === WebSocket.OPEN;
  }, 'browser debugger connection');
}, { timeout: 25_000 });

after(async () => {
  socket?.close();
  if (browser?.pid && browser.exitCode === null) {
    const stopped = new Promise(resolve => { browser.once('exit', resolve); });
    browser.kill();
    await Promise.race([stopped, delay(1200)]);
  }
  if (server) {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
  if (profile) {
    const actual = await realpath(profile);
    assert.equal(dirname(actual), tempRoot);
    assert.match(relative(tempRoot, actual), /^lan-party-finishing-[a-zA-Z0-9]+$/);
    await rm(actual, { recursive: true, maxRetries: 5, retryDelay: 200 });
  }
});

void test('Q01: rejected payment instructions keep input and expose a retry on Bills', async () => {
  await open('instructions');
  await enterInstructions('Fictional payment instructions','Fictional update');
  await click('Save payment instructions');
  await until(() => states.get('instructions').instructionPosts === 1, 'rejected save');
  await until(() => inPage('Boolean(' + button('Save payment instructions') + ' && !' + button('Save payment instructions') + '.matches(":disabled"))'), 're-enabled save');
  assert.match(await inPage('document.querySelector(".review-payment-settings").innerText'), /Fictional save rejected/);
  assert.equal(await inPage('document.querySelector(".review-payment-settings textarea").value'), 'Fictional payment instructions');
  assert.equal(await inPage('document.querySelector(".review-payment-settings input[required]").value'), 'Fictional update');
  await click('Save payment instructions');
  await until(() => states.get('instructions').instructionPosts === 2, 'successful retry');
  await until(() => inPage('document.querySelector(".review-payment-settings").innerText.includes("Review saved.")'), 'save confirmation');
  assert.equal(states.get('instructions').instructions, 'Fictional payment instructions');
});

void test('attendance refresh failures keep instructions and reason until the latest revision is available', async () => {
  await open('review-retry');
  await enterInstructions('Keep this draft','Retain this reason');
  await click('Save payment instructions');
  await click('Check again');
  await until(() => inPage('document.querySelector(".event-attendance-review").textContent.includes("Fictional attendance refresh unavailable.")'), 'failed attendance refresh');
  assert.equal(await inPage(instructionsField + '.value'), 'Keep this draft');
  assert.equal(await inPage(reasonField + '.value'), 'Retain this reason');
  assert.equal(await inPage(button('Save payment instructions') + '.disabled'), true);
  assert.equal(await inPage(button('Next: confirm') + '.disabled'), true);
  assert.equal(states.get('review-retry').instructionPosts,1);
  await click('Check again');
  await click('Save payment instructions');
  await until(() => inPage('document.querySelector(".event-attendance-review").textContent.includes("Review saved.")'), 'confirmed write');
  assert.equal(states.get('review-retry').instructionRevision,2);
  assert.equal(states.get('review-retry').instructions,'Keep this draft');
});

void test('concurrent changes to saved instructions cannot be overwritten by an open draft', async () => {
  await open('review-conflict');
  await enterInstructions('Fictional unsaved draft','Fictional reason');
  await click('Save payment instructions');
  await click('Check again');
  await until(() => inPage('document.querySelector(".event-attendance-review").textContent.includes("The saved payment instructions changed")'), 'payment instructions conflict');
  assert.equal(await inPage(instructionsField + '.value'),'Fictional unsaved draft');
  assert.equal(await inPage(button('Save payment instructions') + '.disabled'),true);
  assert.equal(states.get('review-conflict').instructionPosts,1);
  await click('Discard draft and load saved instructions');
  assert.equal(await inPage(instructionsField + '.value'),'New server instructions');
  assert.equal(states.get('review-conflict').instructions,'New server instructions');
});

void test('Q02: reloading a changed bill requires acknowledgement again', async () => {
  await open('changed');
  await click('Next: confirm');
  await until(() => inPage(ack + ' && !' + ack + '.matches(":disabled")'), 'acknowledgement');
  await inPage(ack + '.click()');
  await finish();
  await click('Reload latest review');
  await until(() => inPage('document.querySelector(".finance-totals div:nth-child(2) dd")?.textContent === "2"'), 'new bill revision');
  assert.equal(await inPage(ack + '.checked'), false);
  assert.equal(await inPage(button('Finish event') + '.matches(":disabled")'), true);
  assert.deepEqual(states.get('changed').finalizeRevisions, [1]);
  await inPage(ack + '.click()');
  await finish();
  await click('Done');
  assert.deepEqual(states.get('changed').finalizeRevisions, [1, 2]);
});

void test('Finance retains the email choice through a failed reload while requiring acknowledgement of changed bills', async () => {
  await open('draft-refresh');
  await click('Next: confirm');
  await until(() => inPage(ack + ' && !' + ack + '.matches(":disabled")'), 'acknowledgement');
  await inPage(skipEmails + '.click()');
  await inPage(ack + '.click()');
  await click('Finish event without payment emails');
  await click('Reload latest review');
  await until(() => inPage('document.querySelector(".finance-final-confirm").textContent.includes("Fictional bills refresh unavailable.")'), 'failed bills reload');
  assert.equal(await inPage(skipEmails + '.checked'),true);
  assert.equal(await inPage(button('Finish event without payment emails') + '.disabled'),true);
  await click('Reload latest review');
  await until(() => inPage('document.querySelector(".finance-totals div:nth-child(2) dd")?.textContent === "2"'), 'new bills');
  assert.equal(await inPage(skipEmails + '.checked'),true);
  assert.equal(await inPage(ack + '.checked'),false);
  assert.deepEqual(states.get('draft-refresh').finalizeRevisions,[1]);
  await inPage(ack + '.click()');
  await click('Finish event without payment emails');
  await click('Done');
  assert.deepEqual(states.get('draft-refresh').finalizeRevisions,[1,2]);
  assert.equal(states.get('draft-refresh').skipPaymentEmails,true);
});

void test('a confirmed payment change with a failed bill reload only retries the read', async () => {
  await open('payment-refresh');
  await until(() => inPage('Boolean(document.querySelector(".finance-member-group summary"))'), 'final bill');
  await inPage('document.querySelector(".finance-member-group summary").click()');
  await until(() => inPage(payment + ' && !' + payment + '.disabled'), 'payment control');
  await inPage(payment + '.click()');
  await until(() => inPage('document.querySelector(".event-finance").textContent.includes("Fictional bills refresh unavailable.")'), 'failed payment read');
  assert.equal(await inPage(payment + '.disabled'),true);
  assert.equal(states.get('payment-refresh').paymentPosts,1);
  await click('Reload latest bills');
  await until(() => inPage(payment + '?.checked && !' + payment + '.disabled'), 'updated payment status');
  assert.equal(states.get('payment-refresh').paymentPosts,1);
});

void test('Q03: after a recorded closure, failed refresh can only retry the read', async () => {
  await open('refresh');
  await click('Next: confirm');
  await until(() => inPage(ack + ' && !' + ack + '.matches(":disabled")'), 'acknowledgement');
  await inPage(ack + '.click()');
  await finish();
  await until(() => states.get('refresh').failedRead, 'failed post-closure read');
  await until(() => inPage('document.querySelector(".finish-event-content").innerText.includes("Fictional bills refresh unavailable.")'), 'refresh error');
  const content = await inPage('document.querySelector(".finish-event-content").innerText');
  assert.match(content, /Event finished/);
  assert.doesNotMatch(content, /These are draft amounts/);
  assert.equal(await inPage('Boolean(' + button('Finish event') + ')'), false);
  assert.equal(await inPage('Boolean(' + button('Back') + ')'), false);
  await until(() => inPage('document.activeElement?.textContent === "Event finished"'), 'focus on closure confirmation');
  await click('Retry loading final bills');
  await click('Done');
  assert.deepEqual(states.get('refresh').finalizeRevisions, [1]);
});
