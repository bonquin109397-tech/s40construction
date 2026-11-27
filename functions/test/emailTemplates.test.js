const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildAdminNotification,
  buildUserConfirmation,
  escapeHtml,
  formatDateTime
} = require('../emailTemplates');

const inquiry = {
  referenceNumber: 'S40-20260725-000341',
  inquiryStatus: 'NEW',
  name: 'Juan Dela Cruz',
  email: 'juan@example.com',
  phone: '09123456789',
  subject: 'Quotation request',
  message: 'Need quotation.',
  sentAt: '2026-07-25T04:45:00.000Z'
};

const config = {
  logoUrl: 'https://example.com/logo.png'
};

test('escapes untrusted HTML values', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
});

test('user confirmation includes reference number and required message', () => {
  const result = buildUserConfirmation(inquiry, config);

  assert.match(result.subject, /S40-20260725-000341/);
  assert.match(result.html, /We have received your inquiry and we will respond within our business hours\./);
  assert.match(result.html, /S40-20260725-000341/);
  assert.match(result.text, /S40-20260725-000341/);
});

test('admin notification includes all submitted information and NEW status', () => {
  const result = buildAdminNotification(inquiry, config);

  for (const expected of [
    inquiry.referenceNumber,
    inquiry.inquiryStatus,
    inquiry.name,
    inquiry.email,
    inquiry.phone,
    inquiry.subject,
    inquiry.message
  ]) {
    assert.match(result.html, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('template output does not render injected markup', () => {
  const result = buildAdminNotification({
    ...inquiry,
    message: '<img src=x onerror=alert(1)>'
  }, config);

  assert.doesNotMatch(result.html, /<img src=x/);
  assert.match(result.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('formats inquiry time in the configured business timezone', () => {
  const formatted = formatDateTime(inquiry.sentAt);
  assert.ok(formatted.includes('2026'));
  assert.notEqual(formatted, 'Not available');
});