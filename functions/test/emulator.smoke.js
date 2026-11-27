const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

const waitFor = async (readValue, predicate, timeoutMs = 20_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await readValue();
    if (predicate(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for the Functions Emulator trigger`);
};

const run = async () => {
  assert.ok(process.env.FIREBASE_DATABASE_EMULATOR_HOST, 'Realtime Database emulator is required');

  const app = initializeApp({
    projectId: 'markkeneth-b741d',
    databaseURL: 'https://markkeneth-b741d-default-rtdb.asia-southeast1.firebasedatabase.app'
  }, 'phase-1b-smoke');
  const ref = getDatabase(app).ref('messages/functionsSmokeABC123');
  const inquiry = {
    name: 'Functions Emulator Client',
    email: 'functions@example.com',
    phone: '09999999999',
    subject: 'Create-only trigger smoke test',
    message: 'Verify actual emulator invocation.',
    sentAt: new Date().toISOString()
  };

  await ref.set(inquiry);
  const processed = await waitFor(
    async () => (await ref.get()).val(),
    value => value?.emailDelivery?.status === 'pending'
  );

  assert.equal(processed.inquiryStatus, 'NEW');
  assert.match(processed.referenceNumber, /^S40-\d{8}-ABC123$/);
  assert.equal(processed.emailDelivery.mode, 'dry-run');
  assert.equal(processed.emailDelivery.note, 'Dry run: no email was sent.');

  const firstUpdatedAt = processed.emailDelivery.updatedAt;
  await ref.child('emailDelivery/testMarker').set('status-update-must-not-retrigger');
  await new Promise(resolve => setTimeout(resolve, 1_000));
  const afterStatusUpdate = (await ref.get()).val();
  assert.equal(afterStatusUpdate.emailDelivery.updatedAt, firstUpdatedAt);

  console.log(JSON.stringify({
    result: 'PASS',
    messageId: ref.key,
    referenceNumber: processed.referenceNumber,
    deliveryStatus: processed.emailDelivery.status,
    statusUpdateRetriggered: false
  }));
  await ref.remove();
  await deleteApp(app);
};

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});