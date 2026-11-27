const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const cleanText = (value, fallback = '') => {
  const text = String(value ?? '').trim();
  return text || fallback;
};

const formatDateTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return cleanText(value, 'Not available');
  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Manila'
  }).format(date);
};

const shell = ({ logoUrl, preheader, title, children }) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background:#eef3f8;font-family:Arial,Helvetica,sans-serif;color:#112338;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#eef3f8;">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:640px;background:#ffffff;border:1px solid #dce5ee;border-radius:8px;overflow:hidden;">
            <tr>
              <td style="padding:24px;background:#071a2f;">
                <img src="${escapeHtml(logoUrl)}" width="96" alt="S40 Construction" style="display:block;width:96px;max-width:100%;height:auto;border:0;">
              </td>
            </tr>
            <tr>
              <td style="padding:28px 24px;line-height:1.65;font-size:16px;">
                ${children}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 24px;background:#f7f9fc;color:#607080;font-size:13px;line-height:1.5;">
                S40 Construction · Temporary works, scaffolding, formworks, and access systems
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

const detailRow = (label, value) => `
  <tr>
    <td style="padding:9px 10px;border-bottom:1px solid #e4eaf0;color:#607080;width:34%;vertical-align:top;">${escapeHtml(label)}</td>
    <td style="padding:9px 10px;border-bottom:1px solid #e4eaf0;color:#112338;vertical-align:top;word-break:break-word;">${escapeHtml(value)}</td>
  </tr>`;

const buildUserConfirmation = (inquiry, config) => {
  const referenceNumber = cleanText(inquiry.referenceNumber, 'Pending');
  const name = cleanText(inquiry.name, 'Client');
  const subject = `Inquiry received - ${referenceNumber}`;
  const html = shell({
    logoUrl: config.logoUrl,
    preheader: `We received inquiry ${referenceNumber}.`,
    title: subject,
    children: `
      <h1 style="margin:0 0 18px;font-size:25px;line-height:1.25;color:#071a2f;">Thank you for contacting S40 Construction</h1>
      <p style="margin:0 0 16px;">Hello ${escapeHtml(name)},</p>
      <p style="margin:0 0 18px;">We have received your inquiry and we will respond within our business hours.</p>
      <div style="padding:16px;border-left:4px solid #ff751f;background:#f7f9fc;margin:0 0 18px;">
        <strong>Reference Number</strong><br>
        <span style="font-size:20px;color:#071a2f;">${escapeHtml(referenceNumber)}</span>
      </div>
      <p style="margin:0 0 18px;">Please keep this reference number for follow-up inquiries.</p>
      <p style="margin:0;">Kind regards,<br><strong>S40 Construction Team</strong></p>`
  });
  const text = [
    `Hello ${name},`,
    '',
    'Thank you for contacting S40 Construction.',
    'We have received your inquiry and we will respond within our business hours.',
    '',
    `Reference Number: ${referenceNumber}`,
    '',
    'Please keep this reference number for follow-up inquiries.',
    '',
    'Kind regards,',
    'S40 Construction Team'
  ].join('\n');

  return { subject, html, text };
};

const buildAdminNotification = (inquiry, config) => {
  const referenceNumber = cleanText(inquiry.referenceNumber, 'Pending');
  const subject = `New inquiry - ${referenceNumber}`;
  const rows = [
    ['Reference Number', referenceNumber],
    ['Status', cleanText(inquiry.inquiryStatus, 'NEW')],
    ['Name', cleanText(inquiry.name, 'Client')],
    ['Email', cleanText(inquiry.email, 'Not provided')],
    ['Phone Number', cleanText(inquiry.phone, 'Not provided')],
    ['Subject', cleanText(inquiry.subject, 'New inquiry')],
    ['Message', cleanText(inquiry.message, 'No message provided')],
    ['Date and Time', formatDateTime(inquiry.sentAt)]
  ];
  const html = shell({
    logoUrl: config.logoUrl,
    preheader: `New inquiry ${referenceNumber}.`,
    title: subject,
    children: `
      <h1 style="margin:0 0 18px;font-size:25px;line-height:1.25;color:#071a2f;">New client inquiry</h1>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #e4eaf0;border-collapse:collapse;font-size:15px;">
        ${rows.map(([label, value]) => detailRow(label, value)).join('')}
      </table>`
  });
  const text = rows.map(([label, value]) => `${label}: ${value}`).join('\n');

  return { subject, html, text };
};

module.exports = {
  buildAdminNotification,
  buildUserConfirmation,
  cleanText,
  escapeHtml,
  formatDateTime
};