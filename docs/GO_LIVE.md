# Going live and selling ComplyDesk

How the paid service works, and the steps to switch it on. Technical set-up of Firebase itself is in [FIREBASE_SETUP.md](FIREBASE_SETUP.md).

## How it works

- A visitor signs up on the website, confirms their email and describes their organisation. The server creates a customer **account** (`accounts/{ownerUid}`), one company and one factory, and starts the free demo.
- The account holds the plan and its last paid day. Each of its companies carries a copy in `billing` (`accountId`, `plan`, `accessUntil`). Security rules and callables both check `accessUntil`, so access stops on time without a scheduled job. Billing stays open and records are kept.
- **Monthly** plans are Razorpay subscriptions that renew by themselves. **Yearly** plans are single payments, because automatic debits above ₹15,000 need the customer's approval each time.
- Every payment is applied once (`payments/{razorpayPaymentId}`), gets the next invoice number of the financial year, and extends the plan. Renewing the same plan continues from the last paid day; changing plan converts unused days by value.
- A charge that does not match (wrong amount, or from a renewal that was already stopped) is marked **Needs a check** and changes nothing.
- Companies a Super Admin creates have no account, no limits and no end date.
- Prices, limits, demo length, GST and business details are edited in the console under **Business → Prices and settings** (`platform/billing`); defaults are in `backend/functions/src/domain/billing.ts`.

## Steps

1. **Firebase project** on the Blaze plan, region Mumbai (FIREBASE_SETUP.md, steps 1 and 2). Set a budget alert.
2. In Authentication, leave client sign-up **enabled**: customers create their own logins. Turn on email enumeration protection. Set the action URL to `https://<website>/set-password`: that page handles both password links and email confirmation. Add the website's domain under Authorised domains.
3. **Razorpay secrets.** All three must exist before the first deployment. Until the Razorpay account is approved, enter `not-set`; the website and demo work, and checkout tells customers that online payment is not on yet.

   ```bash
   firebase functions:secrets:set RAZORPAY_KEY_ID          # rzp_test_… first, rzp_live_… later
   firebase functions:secrets:set RAZORPAY_KEY_SECRET
   firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET  # any long random text; the same text goes into Razorpay
   ```

   Deploy the functions again after changing a secret. Never commit these values or send them in chat.
4. Deploy rules, indexes, storage, functions and hosting, seed the configuration and law library, and create the Super Admin.
5. In the console, fill in **Prices and settings**. The website's contact page and the invoices use these details, and Razorpay reviews the website before approving an account.
6. In the Razorpay dashboard add a **webhook** to `https://<website>/api/razorpay-webhook` with the webhook secret and these events: `payment.captured`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`, `refund.processed`. Subscriptions must be enabled on the account.
7. With **test** keys: buy a monthly and a yearly plan, stop a renewal, issue a refund, and check **My business** after each. Then switch to live keys and repeat with one real payment.

## Before the first sale

- Have a labour law professional check the law library (items marked "verify").
- Have the website's terms, privacy and refund pages read by a professional; the text is in `admin_console/src/pages/Public.tsx`.
- Ask a CA about GST registration, the SAC code and the invoice format, then switch GST on in settings if needed.

## Trying it on the practice server

With the emulators running (project `demo-complydesk`), checkout opens a **Practice payment** box instead of Razorpay. Practice mode needs both the emulator and a `demo-` project, so it cannot be active on a deployed server. `npm run e2e:emulators` in `admin_console` walks through the whole journey.

## Known gaps

- Real Razorpay has not been exercised yet; its responses are simulated in the tests.
- Plan reminders reach the account owner inside the Android app and as a banner on the website, not by email. Razorpay emails subscribers about their renewals.
- Evidence files already opened by direct storage path stay readable to a member after a plan ends, because storage rules can only read two records; their listing is blocked.
