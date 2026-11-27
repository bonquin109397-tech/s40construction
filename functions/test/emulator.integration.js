const test = require('node:test');
const assert = require('node:assert/strict');
const { getApps, deleteApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { _test } = require('../index');

const baseInquiry = {
  name: 'Phase 1B Client',
  email: 'client@example.com',
  phone: '09123456789',
  subject: 'Emulator inquiry',
  message: 'Please provide a quotation.',
  sentAt: '2026-07-25T04:45:00.000Z'
};

const dependencies = {
  mode: 'resend',
  adminEmail: 'admin@example.com',
  from: 'S40 Construction <test@example.com>',
  replyTo: 'reply@example.com',
  logoUrl: 'https://example.com/logo.png',
  sleepFn: async () => {}
};

const createMockResend = handler => {
  const calls = [];
  return {
    calls,
    emails: {
      send: async (message, options) => {
        const call = { message, options };
        calls.push(call);
        return handler(call, calls.length);
      }
    }
  };
};

const createEvent = async (messageId, inquiry = baseInquiry) => {
  const ref = getDatabase().ref(`messages/${messageId}`);
  await ref.set(inquiry);
  return {
    data: await ref.get(),
    params: { messageId },
    time: new Date().toISOString()
  };
};

const processInquiry = (event, resend) => _test.processNewInquiryEvent(event, {
  ...dependencies,
  resend
});

test.before(async () => {
  assert.ok(process.env.FIREBASE_DATABASE_EMULATOR_HOST, 'Realtime Database emulator is required');
  await getDatabase().ref().set(null);
});

test.after(async () => {
  await Promise.all(getApps().map(deleteApp));
});

test('mocked Resend sends both emails and preserves the inquiry record', async () => {
  const resend = createMockResend(async (_call, number) => ({
    data: { id: `mock-success-${number}` },
    error: null
  }));
  const event = await createEvent('successXYZ789');

  await processInquiry(event, resend);

  const stored = (await event.data.ref.get()).val();
  assert.equal(stored.name, baseInquiry.name);
  assert.equal(stored.email, baseInquiry.email);
  assert.equal(stored.phone, baseInquiry.phone);
  assert.equal(stored.subject, baseInquiry.subject);
  assert.equal(stored.message, baseInquiry.message);
  assert.equal(stored.sentAt, baseInquiry.sentAt);
  assert.equal(stored.referenceNumber, 'S40-20260725-XYZ789');
  assert.equal(stored.inquiryStatus, 'NEW');
  assert.equal(stored.emailDelivery.status, 'sent');
  assert.equal(stored.emailDelivery.admin.status, 'sent');
  assert.equal(stored.emailDelivery.user.status, 'sent');
  assert.equal(resend.calls.length, 2);
  assert.deepEqual(
    resend.calls.map(call => call.options.idempotencyKey).sort(),
    ['inquiry/successXYZ789/admin', 'inquiry/successXYZ789/user']
  );
});

test('duplicate event skips recipients already marked sent', async () => {
  const resend = createMockResend(async (_call, number) => ({
    data: { id: `mock-duplicate-${number}` },
    error: null
  }));
  const event = await createEvent('duplicate123456');

  await processInquiry(event, resend);
  await processInquiry(event, resend);

  const stored = (await event.data.ref.get()).val();
  assert.equal(stored.emailDelivery.status, 'sent');
  assert.equal(resend.calls.length, 2, 'The duplicate event must not send either email again');
});

test('records partial delivery when admin succeeds and user fails', async () => {
  const resend = createMockResend(async call => call.message.to[0] === dependencies.adminEmail
    ? { data: { id: 'mock-admin-success' }, error: null }
    : { data: null, error: { statusCode: 400, message: 'User rejected' } });
  const event = await createEvent('adminOKuserFAIL');

  await processInquiry(event, resend);

  const stored = (await event.data.ref.get()).val();
  assert.equal(stored.emailDelivery.status, 'partial');
  assert.equal(stored.emailDelivery.admin.status, 'sent');
  assert.equal(stored.emailDelivery.user.status, 'failed');
  assert.equal(stored.emailDelivery.user.attempts, 1);
});

test('records partial delivery when user succeeds and admin fails', async () => {
  const resend = createMockResend(async call => call.message.to[0] === dependencies.adminEmail
    ? { data: null, error: { statusCode: 400, message: 'Admin rejected' } }
    : { data: { id: 'mock-user-success' }, error: null });
  const event = await createEvent('adminFAILuserOK');

  await processInquiry(event, resend);

  const stored = (await event.data.ref.get()).val();
  assert.equal(stored.emailDelivery.status, 'partial');
  assert.equal(stored.emailDelivery.admin.status, 'failed');
  assert.equal(stored.emailDelivery.user.status, 'sent');
  assert.equal(stored.emailDelivery.admin.attempts, 1);
});

test('inquiry remains intact when both email deliveries fail', async () => {
  const resend = createMockResend(async () => ({
    data: null,
    error: { statusCode: 400, message: 'Mock provider failure' }
  }));
  const event = await createEvent('bothFAIL654321');

  await processInquiry(event, resend);

  const stored = (await event.data.ref.get()).val();
  assert.equal(stored.emailDelivery.status, 'failed');
  assert.equal(stored.emailDelivery.admin.status, 'failed');
  assert.equal(stored.emailDelivery.user.status, 'failed');
  for (const [field, value] of Object.entries(baseInquiry)) {
    assert.deepEqual(stored[field], value, `Original inquiry field ${field} must be preserved`);
  }
});

test('additive backend metadata remains compatible with the admin inbox mapping', async () => {
  const event = await createEvent('adminCOMPAT123');
  const resend = createMockResend(async () => ({ data: { id: 'mock-admin-compat' }, error: null }));
  await processInquiry(event, resend);

  const child = await event.data.ref.get();
  const adminMappedMessage = {
    ...child.val(),
    id: child.key,
    fbKey: child.key
  };

  assert.equal(adminMappedMessage.id, 'adminCOMPAT123');
  assert.equal(adminMappedMessage.fbKey, 'adminCOMPAT123');
  assert.equal(adminMappedMessage.name, baseInquiry.name);
  assert.equal(adminMappedMessage.email, baseInquiry.email);
  assert.equal(adminMappedMessage.phone, baseInquiry.phone);
  assert.equal(adminMappedMessage.subject, baseInquiry.subject);
  assert.equal(adminMappedMessage.message, baseInquiry.message);
  assert.equal(adminMappedMessage.sentAt, baseInquiry.sentAt);
  assert.equal(adminMappedMessage.inquiryStatus, 'NEW');
  assert.equal(adminMappedMessage.emailDelivery.status, 'sent');
});