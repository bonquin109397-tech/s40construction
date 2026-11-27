# Phase 1B Handoff

## Frozen Status

This repository is intentionally paused after Phase 1B. Treat the current
branch as the production-ready staging baseline for the Firebase Functions and
Resend migration. Do not start Phase 1C, deploy the function, create secrets, or
disable EmailJS until the prerequisites and cutover controls below are ready.

- Migration branch: `feature/firebase-resend-email`
- Pre-migration rollback tag: `backup/pre-firebase-resend-20260725`
- Rollback commit: `d6c9357`
- Phase 1A scaffold commit: `e708caf`
- Phase 1B tests commit: `f01e6b8`
- Persistence-boundary commit: `60fcb6c`
- Firebase project: `markkeneth-b741d`
- Frontend host: GitHub Pages
- Active email provider: EmailJS
- Cloud Function deployment status: not deployed
- Resend production status: not configured or used
- Firebase billing plan: Spark

The unrelated working-tree modification in `admin/index.html` predates the
migration and is not part of these commits. Preserve it unless its owner asks
for a separate change.

## Current Runtime Behavior

1. The contact form validates the sender email.
2. The inquiry must be written successfully to Realtime Database under
   `/messages/{messageId}`.
3. A failed database initialization or write displays an error and stops the
   flow. It does not show success, cache the inquiry, send EmailJS, reset the
   form, or redirect.
4. After a successful database write, the browser caches the Firebase key and
   EmailJS sends the active admin/user notifications.
5. The Firebase/Resend backend exists only in source and local emulator tests.

EmailJS credentials, service IDs, template IDs, SDK includes, and partial user
confirmation behavior remain unchanged.

## Completed Work

- Firebase Functions project and Emulator Suite configuration
- Second-generation create-only RTDB trigger for `/messages/{messageId}`
- Admin and user HTML/plain-text email templates with HTML escaping
- Deterministic client reference numbers and initial `NEW` inquiry status
- Aggregate and per-recipient email delivery metadata
- Stable per-recipient Resend idempotency keys
- Maximum three transient retries with exponential backoff
- Permanent and partial-failure handling
- Dry-run mode that never calls Resend
- Secret Manager binding for `RESEND_API_KEY` without a committed secret
- Confirmed database persistence boundary before EmailJS or success UI
- Unit, mocked Resend, RTDB Emulator, and Functions Emulator coverage
- Rollback tag and migration checkpoint commits

Latest verified test totals:

- Unit/template/frontend persistence/retry tests: 12 passed
- Mocked Resend and RTDB Emulator integration tests: 6 passed
- Actual Functions Emulator smoke test: 1 passed
- Total: 19 passed, 0 failed

## Preserved Migration Assets

Keep these assets on the migration branch:

- `.firebaserc`, `firebase.json`, and `.gitignore`
- `EMAIL_MIGRATION.md` and this handoff
- `functions/package.json` and `functions/package-lock.json`
- `functions/index.js` and `functions/emailTemplates.js`
- `functions/.env.example`
- All files under `functions/test/`
- The persistence-boundary update in `assets/js/main.js`

Local-only `.tools/`, `functions/node_modules/`, `functions/.env.local`, secret
files, and emulator logs remain ignored and must not be committed.

## Remaining Prerequisites

Complete all of these before production deployment:

1. Purchase a domain and retain access to its DNS records.
2. Add the domain or a dedicated sending subdomain to Resend.
3. Publish and verify Resend's SPF and DKIM records; add an appropriate DMARC
   policy before broad sending.
4. Choose the production sender, for example
   `S40 Construction <inquiries@mail.s40construction.com>`.
5. Upgrade Firebase to Blaze and configure billing budget alerts.
6. Export and review the current production Realtime Database rules before
   checking a rules file into this repository.
7. Resolve or consciously accept current dependency advisories after checking
   for safe upstream Firebase/Google package updates.
8. Perform authenticated browser testing of the existing admin inbox.
9. Design and test the Phase 1C provider-ownership cutover described below.

A Resend sending domain does not require moving the frontend from GitHub Pages
or adopting Firebase Hosting. Frontend hosting remains a separate decision.

## Mandatory Phase 1C Cutover Control

Do not deploy the current function with `EMAIL_MODE=resend` while the current
frontend EmailJS call is active. Both providers would process the same new
inquiry and could send duplicate admin and user emails.

The first Phase 1C change must introduce explicit delivery ownership, such as a
versioned `notificationProvider` value stored with each inquiry:

- `emailjs`: browser EmailJS owns delivery; the function must not call Resend.
- `resend`: the browser must not call EmailJS; the function owns delivery.

The create-only function must enforce that value before sending. Add unit and
emulator tests proving that exactly one provider owns each inquiry. Do not rely
only on deployment timing or a global switch.

## Exact Resume Procedure

After purchasing and verifying the domain:

1. Return to the migration branch and confirm the checkpoints:

   ```powershell
   git switch feature/firebase-resend-email
   git status
   git log --oneline -4
   git show backup/pre-firebase-resend-20260725 --no-patch
   ```

2. Install a supported Node.js 22 environment and dependencies:

   ```powershell
   Set-Location functions
   npm ci
   npm test
   Set-Location ..
   ```

3. Run the RTDB integration and Functions smoke tests locally. Keep
   `EMAIL_MODE=dry-run` and use mocks; do not use the production Resend key.
4. Re-run syntax, secret, dependency, and `npm audit` checks.
5. Begin Phase 1C by implementing the per-inquiry provider-ownership contract.
6. Add tests for `emailjs`, `resend`, missing, and invalid provider values;
   verify duplicate events cannot cross providers.
7. Export/review production RTDB rules and test the intended inquiry write and
   admin read permissions in the Emulator Suite.
8. Upgrade Firebase to Blaze and create budget alerts.
9. Authenticate the Firebase CLI only when deployment is approved:

   ```powershell
   firebase login
   firebase use markkeneth-b741d
   ```

10. Set the production Resend key in Firebase Secret Manager:

    ```powershell
    firebase functions:secrets:set RESEND_API_KEY
    ```

11. Configure non-secret production parameters in the ignored Firebase
    environment/parameter file:

    ```text
    ADMIN_EMAIL=enquiry.s40@gmail.com
    EMAIL_FROM=S40 Construction <inquiries@mail.s40construction.com>
    EMAIL_REPLY_TO=enquiry@s40construction.com
    BRAND_LOGO_URL=https://s40-construction.github.io/s40-construction/assets/images/viber.png
    EMAIL_MODE=dry-run
    ```

12. Deploy only `processNewInquiry` in dry-run mode after explicit approval:

    ```powershell
    firebase deploy --only functions:processNewInquiry
    ```

13. Verify create-only trigger logs and RTDB metadata with no Resend sends.
14. Run a controlled Resend canary without browser EmailJS involvement, then
    inspect Resend events, Cloud Logging, and RTDB delivery metadata.
15. Release the tested frontend provider switch so new inquiries marked
    `resend` skip EmailJS. Enable backend Resend ownership only for those
    inquiries.
16. Monitor admin and user delivery, partial failures, duplicate counts, and
    provider IDs before removing any EmailJS assets.
17. Remove EmailJS only in a later approved cleanup after stable production
    evidence and a rollback window.

## Rollback

Before Resend cutover, rollback is simply to keep EmailJS active and leave the
function undeployed or in dry-run mode.

After a future cutover:

1. Restore the frontend provider setting to `emailjs`.
2. Set the backend to dry-run or otherwise reject `emailjs`-owned inquiries.
3. Confirm new inquiries use only EmailJS.
4. Preserve delivery metadata and logs for investigation.
5. Undeploy only `processNewInquiry` if necessary.
6. Use `backup/pre-firebase-resend-20260725` only for a full migration rollback;
   do not overwrite unrelated working-tree changes.

## Known Risks At Handoff

- Spark cannot deploy production Cloud Functions.
- No verified Resend domain or production sender exists.
- Production RTDB rules have not been exported or emulator-tested.
- Real Resend delivery, bounce, suppression, webhook, and reputation behavior
  has not been tested.
- Provider ownership is not implemented yet; deploying Resend mode now risks
  duplicate emails alongside EmailJS.
- Manual replay/dead-letter tooling for permanent partial failures is absent.
- Admin compatibility is structurally tested but not fully browser-tested with
  production authentication.
- `npm audit` reports nine moderate transitive `uuid` advisories through
  Firebase/Google dependencies; the current forced fix proposes a breaking
  downgrade and must not be applied without controlled compatibility testing.

## Resume Gate

Phase 1C may begin only after explicit approval. Production deployment requires
all domain, billing, rules, provider-ownership, secret, canary, and rollback
checks above. Until then, EmailJS remains the sole active email provider.