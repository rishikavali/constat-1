# Subscription payment-method management

My Sites → Manage site → Manage subscription → Change payment method uses
Razorpay Checkout's `subscription_card_change` on the existing subscription.
No plan/subscription creation, replacement, capture, refund, resume or entitlement
settlement is called by this flow. Test and Live adapters retain their existing
independent deployment gates; Live stays disabled on staging.

## Supported scope

An authorized company Super Admin may start an update only for a currently paid,
active, non-completed site, without a hold, cancellation or scheduled change.
Pending/halted subscriptions have a separate **Review overdue payment** link,
since provider recovery can collect an outstanding invoice. Ended, cancelled,
completed or paused sites keep Complete/Renew lifecycle controls.

Razorpay documents card → card/UPI/eMandate, UPI → card, and eMandate → card.
Availability in hosted Checkout depends on the merchant, method and bank. The app
does not offer unsupported UPI → UPI or eMandate switches. A conservative three-day
pre-debit window and outstanding-invoice check block initiating updates near a
payment already being prepared. No claim is made about an actual future debit
until that debit occurs.

## Verification and persistence

The additive server-only `subscription_payment_method_updates` table stores an
actor/site/subscription-bound attempt and the original billing snapshot. It has
RLS, no browser-role grants, and one unresolved attempt per site/mode. It never
stores PAN, CVV, OTP, UPI PIN or provider response bodies. Masked method details
are displayed only after an authoritative binding is confirmed. Older payments'
card details are not assumed to be the current method.

A callback must have a valid subscription signature. Fresh provider subscription,
payment and recurring-token reads must confirm a replaced mandate and unchanged
subscription, plan, quantity, period, next billing date and paid-count. A small
authorization is not a monthly purchase and is never submitted for settlement.
Repeated callbacks are safe; pending callbacks can be rechecked without opening
another checkout. A changed cycle requires review, not a success message. Reload
reads the confirmed binding again. Uncertain dismissal leaves the update blocked
for review; no old method is deleted by ConStat.

## Official references (checked 17 October 2026)

- https://razorpay.com/docs/payments/subscriptions/payment-retries/
- https://raw.githubusercontent.com/razorpay/markdown-docs/master/api/payments/recurring-payments/cards/tokens.md
- https://razorpay.com/docs/payments/subscriptions/test/

The payment-retries documentation explicitly warns that changing the card on a
pending subscription automatically charges its last invoice. Small authorization
amounts and provider-managed reversals are disclosed by Checkout; ConStat offers
no customer refund workflow.
