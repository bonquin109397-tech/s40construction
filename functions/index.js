const { initializeApp } = require('firebase-admin/app');
const { getDatabase, ServerValue } = require('firebase-admin/database');
const { logger } = require('firebase-functions');
const { onValueCreated } = require('firebase-functions/v2/database');
const { defineSecret, defineString } = require('firebase-functions/params');
const { Resend } = require('resend');
const {
  buildAdminNotification,
  buildUserConfirmation,
  cleanText
} = require('./emailTemplates');

initializeApp();

const resendApiKey = defineSecret('RESEND_API_KEY');
const adminEmail = defineString('ADMIN_EMAIL', { default: 'enquiry.s40@gmail.com' });
const emailFrom = defineString('EMAIL_FROM', { default: 'S40 Construction <onboarding@resend.dev>' });
const emailReplyTo = defineString('EMAIL_REPLY_TO', { default: 'enquiry.s40@gmail.com' });
const brandLogoUrl = defineString('BRAND_LOGO_URL', {
  default: 'https://s40-construction.github.io/s40-construction/assets/images/viber.png'
});
const emailMode = defineString('EMAIL_MODE', { default: 'dry-run' });

const DATABASE_INSTANCE = 'markkeneth-b741d-default-rtdb';
const FUNCTION_REGION = process.env.FUNCTIONS_EMULATOR === 'true' ? 'us-central1' : 'asia-southeast1';
const MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 1_000;
const MAX_EVENT_AGE_MS = 24 * 60 * 60 * 1_000;
const VALID_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sleep = (milliseconds) => new Promise(resolve => setTimeout(resolve, milliseconds));

const generateReferenceNumber = (messageId, timestamp) => {
  const date = new Date(timestamp);
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const datePart = safeDate.toISOString().slice(0, 10).replaceAll('-', '');
  const suffix = cleanText(messageId).replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase().padStart(6, '0');
  return `S40-${datePart}-${suffix}`;
};

const isTransientResendError = (error) => {
  const statusCode = Number(error?.statusCode || error?.status || 0);
  const code = cleanText(error?.code).toUpperCase();
  const message = cleanText(error?.message).toLowerCase();
  const transientCodes = new Set([
    'ECONNABORTED',
    'ECONNRESET',
    'ECONNREFUSED',
    'ENETUNREACH',
    'ETIMEDOUT',
    'UND_ERR_CONNECT_TIMEOUT'
  ]);

  return statusCode === 408 ||
    statusCode === 429 ||
    statusCode >= 500 ||
    transientCodes.has(code) ||
    message.includes('network') ||
    message.includes('timeout');
};

const sanitizeError = (error) => {
  const message = cleanText(error?.message || error?.name || 'Unknown email provider error');
  return message.slice(0, 500);
};

const sendWithRetry = async ({ resend, message, idempotencyKey, recipientType, sleepFn = sleep }) => {
  let lastError = null;
  let attempts = 0;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    attempts = attempt;
    try {
      const { data, error } = await resend.emails.send(
        message,
        { idempotencyKey }
      );

      if (!error) {
        return { id: data?.id || null, attempts: attempt };
      }

      lastError = error;
      if (!isTransientResendError(error) || attempt === MAX_ATTEMPTS) break;
    } catch (error) {
      lastError = error;
      if (!isTransientResendError(error) || attempt === MAX_ATTEMPTS) break;
    }

    const backoffMs = BASE_BACKOFF_MS * (2 ** (attempt - 1));
    logger.warn('Transient email failure; retrying', {
      recipientType,
      attempt,
      backoffMs,
      error: sanitizeError(lastError)
    });
    await sleepFn(backoffMs);
  }

  const error = new Error(sanitizeError(lastError));
  error.transient = isTransientResendError(lastError);
  error.attempts = attempts;
  throw error;
};

const updateRecipientStatus = async (deliveryRef, recipientType, values) => {
  await deliveryRef.child(recipientType).update({
    ...values,
    updatedAt: ServerValue.TIMESTAMP
  });
};

const sendRecipient = async ({
  resend,
  deliveryRef,
  recipientType,
  message,
  idempotencyKey,
  sleepFn
}) => {
  const statusSnapshot = await deliveryRef.child(`${recipientType}/status`).get();
  if (statusSnapshot.val() === 'sent') {
    logger.info('Skipping recipient already marked sent', { recipientType, idempotencyKey });
    return { status: 'sent', skipped: true };
  }

  await updateRecipientStatus(deliveryRef, recipientType, {
    status: 'processing',
    lastError: null
  });

  try {
    const result = await sendWithRetry({
      resend,
      message,
      idempotencyKey,
      recipientType,
      sleepFn
    });
    await updateRecipientStatus(deliveryRef, recipientType, {
      status: 'sent',
      attempts: result.attempts,
      providerMessageId: result.id,
      sentAt: ServerValue.TIMESTAMP,
      lastError: null
    });
    return { status: 'sent', attempts: result.attempts };
  } catch (error) {
    await updateRecipientStatus(deliveryRef, recipientType, {
      status: 'failed',
      attempts: error.attempts || 1,
      lastError: sanitizeError(error)
    });
    logger.error('Email delivery failed', {
      recipientType,
      idempotencyKey,
      transient: Boolean(error.transient),
      error: sanitizeError(error)
    });
    return { status: 'failed', error };
  }
};

const processNewInquiryEvent = async (event, dependencies = {}) => {
    const inquiry = event.data.val();
    const messageId = event.params.messageId;
    const eventAgeMs = Date.now() - Date.parse(event.time);

    if (!inquiry || eventAgeMs > MAX_EVENT_AGE_MS) {
      logger.warn('Skipping invalid or expired inquiry event', { messageId, eventAgeMs });
      return;
    }

    const referenceNumber = cleanText(
      inquiry.referenceNumber,
      generateReferenceNumber(messageId, inquiry.sentAt || event.time)
    );
    const inquiryRef = event.data.ref;
    const deliveryRef = inquiryRef.child('emailDelivery');
    const mode = dependencies.mode ?? emailMode.value();

    await inquiryRef.update({
      referenceNumber,
      inquiryStatus: cleanText(inquiry.inquiryStatus, 'NEW')
    });

    if (mode !== 'resend') {
      await deliveryRef.update({
        status: 'pending',
        mode,
        note: 'Dry run: no email was sent.',
        updatedAt: ServerValue.TIMESTAMP
      });
      logger.info('Inquiry validated in dry-run mode', { messageId, referenceNumber, mode });
      return;
    }

    if (!VALID_EMAIL.test(cleanText(inquiry.email))) {
      await deliveryRef.update({
        status: 'failed',
        lastError: 'Invalid user email address.',
        updatedAt: ServerValue.TIMESTAMP
      });
      logger.error('Inquiry has invalid user email', { messageId, referenceNumber });
      return;
    }

    const config = {
      logoUrl: dependencies.logoUrl ?? brandLogoUrl.value()
    };
    const normalizedInquiry = {
      ...inquiry,
      referenceNumber,
      inquiryStatus: cleanText(inquiry.inquiryStatus, 'NEW')
    };
    const userTemplate = buildUserConfirmation(normalizedInquiry, config);
    const adminTemplate = buildAdminNotification(normalizedInquiry, config);
    const resend = dependencies.resend ?? new Resend(resendApiKey.value());
    const from = dependencies.from ?? emailFrom.value();
    const replyTo = dependencies.replyTo ?? emailReplyTo.value();
    const recipientAdminEmail = dependencies.adminEmail ?? adminEmail.value();
    const sleepFn = dependencies.sleepFn ?? sleep;

    await deliveryRef.update({
      status: 'processing',
      mode,
      startedAt: ServerValue.TIMESTAMP,
      updatedAt: ServerValue.TIMESTAMP
    });

    const [adminResult, userResult] = await Promise.all([
      sendRecipient({
        resend,
        deliveryRef,
        recipientType: 'admin',
        idempotencyKey: `inquiry/${messageId}/admin`,
        sleepFn,
        message: {
          from,
          to: [recipientAdminEmail],
          replyTo: inquiry.email,
          subject: adminTemplate.subject,
          html: adminTemplate.html,
          text: adminTemplate.text
        }
      }),
      sendRecipient({
        resend,
        deliveryRef,
        recipientType: 'user',
        idempotencyKey: `inquiry/${messageId}/user`,
        sleepFn,
        message: {
          from,
          to: [inquiry.email],
          replyTo,
          subject: userTemplate.subject,
          html: userTemplate.html,
          text: userTemplate.text
        }
      })
    ]);

    const sentCount = [adminResult, userResult].filter(result => result.status === 'sent').length;
    const status = sentCount === 2 ? 'sent' : sentCount === 1 ? 'partial' : 'failed';
    await deliveryRef.update({
      status,
      completedAt: ServerValue.TIMESTAMP,
      updatedAt: ServerValue.TIMESTAMP
    });

    logger.info('Inquiry email processing completed', {
      messageId,
      referenceNumber,
      status,
      adminStatus: adminResult.status,
      userStatus: userResult.status
    });
};

exports.processNewInquiry = onValueCreated(
  {
    ref: '/messages/{messageId}',
    instance: DATABASE_INSTANCE,
    region: FUNCTION_REGION,
    secrets: [resendApiKey],
    retry: false,
    maxInstances: 5
  },
  processNewInquiryEvent
);

module.exports._test = {
  generateReferenceNumber,
  isTransientResendError,
  processNewInquiryEvent,
  sanitizeError,
  sendWithRetry
};