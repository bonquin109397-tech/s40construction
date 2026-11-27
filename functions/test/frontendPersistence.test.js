const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const mainSource = fs.readFileSync(path.join(__dirname, '../../assets/js/main.js'), 'utf8');

const loadPersistenceFunction = (push) => {
  const values = new Map();
  let setCount = 0;
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => {
      setCount += 1;
      values.set(key, value);
    }
  };
  const window = {
    addEventListener: () => {},
    clearTimeout,
    dispatchEvent: () => {},
    firebase: push ? {
      apps: [],
      initializeApp: () => {},
      database: () => ({
        ref: () => ({ push })
      })
    } : null,
    setTimeout
  };
  const context = vm.createContext({
    clearTimeout,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    CustomEvent: class CustomEvent {},
    fetch: () => Promise.reject(new Error('Not available in persistence tests')),
    localStorage,
    sessionStorage: { getItem: () => null, removeItem: () => {}, setItem: () => {} },
    setTimeout,
    window
  });

  vm.runInContext(mainSource, context, { filename: 'assets/js/main.js' });
  return {
    getSetCount: () => setCount,
    getStoredMessages: () => JSON.parse(values.get('s40-client-messages') || '[]'),
    save: window.saveMessageToSharedInbox
  };
};

const payload = {
  id: 'frontend-boundary-test',
  name: 'Test Client',
  email: 'client@example.com',
  subject: 'Persistence test',
  message: 'Save me first.',
  sentAt: '2026-07-25T04:45:00.000Z'
};

test('rejects without reporting local success when Firebase is unavailable', async () => {
  const harness = loadPersistenceFunction(null);

  await assert.rejects(harness.save({ ...payload }), error => error.code === 'database-unavailable');
  assert.equal(harness.getSetCount(), 0);
});

test('rejects and does not cache when the RTDB write fails', async () => {
  const harness = loadPersistenceFunction(async () => {
    throw new Error('Mock permission denied');
  });

  await assert.rejects(harness.save({ ...payload }), error => error.code === 'database-write-failed');
  assert.equal(harness.getSetCount(), 0);
});

test('caches and returns the Firebase key only after a successful RTDB write', async () => {
  const harness = loadPersistenceFunction(async () => ({ key: 'firebase-message-key' }));

  const key = await harness.save({ ...payload });
  const stored = harness.getStoredMessages();

  assert.equal(key, 'firebase-message-key');
  assert.equal(harness.getSetCount(), 1);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].fbKey, 'firebase-message-key');
});

test('submit flow awaits Firebase persistence before EmailJS and success UI', () => {
  const submitStart = mainSource.indexOf("form.addEventListener('submit'");
  const saveIndex = mainSource.indexOf('await saveMessageToSharedInbox(payload)', submitStart);
  const emailIndex = mainSource.indexOf('await sendNotificationEmails(payload)', submitStart);
  const successIndex = mainSource.indexOf("button.textContent = 'Message Sent'", submitStart);

  assert.ok(submitStart >= 0);
  assert.ok(saveIndex > submitStart);
  assert.ok(emailIndex > saveIndex);
  assert.ok(successIndex > emailIndex);
});