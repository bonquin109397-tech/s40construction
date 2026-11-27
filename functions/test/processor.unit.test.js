const test = require('node:test');
const assert = require('node:assert/strict');
const { _test } = require('../index');

test('retries transient Resend failures with exponential backoff', async () => {
  const calls = [];
  const delays = [];
  const resend = {
    emails: {
      send: async (message, options) => {
        calls.push({ message, options });
        if (calls.length < 3) {
          return { data: null, error: { statusCode: 429, message: 'Rate limited' } };
        }
        return { data: { id: 'mock-retry-success' }, error: null };
      }
    }
  };

  const result = await _test.sendWithRetry({
    resend,
    message: { to: ['client@example.com'] },
    idempotencyKey: 'inquiry/retry/user',
    recipientType: 'user',
    sleepFn: async milliseconds => delays.push(milliseconds)
  });

  assert.deepEqual(result, { id: 'mock-retry-success', attempts: 3 });
  assert.deepEqual(delays, [1000, 2000]);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.options.idempotencyKey === 'inquiry/retry/user'));
});

test('does not retry a permanent Resend failure', async () => {
  let calls = 0;
  const resend = {
    emails: {
      send: async () => {
        calls += 1;
        return { data: null, error: { statusCode: 400, message: 'Invalid recipient' } };
      }
    }
  };

  await assert.rejects(
    _test.sendWithRetry({
      resend,
      message: { to: ['invalid@example.com'] },
      idempotencyKey: 'inquiry/permanent/user',
      recipientType: 'user',
      sleepFn: async () => assert.fail('Permanent errors must not back off')
    }),
    error => error.message === 'Invalid recipient' && error.attempts === 1
  );
  assert.equal(calls, 1);
});

test('generates a stable reference number from the Firebase message key', () => {
  assert.equal(
    _test.generateReferenceNumber('-Oabc123xyz789', '2026-07-25T04:45:00.000Z'),
    'S40-20260725-XYZ789'
  );
});