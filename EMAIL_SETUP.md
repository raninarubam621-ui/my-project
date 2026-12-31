# ACHAPOT email verification

Customer, rider, and restaurant account creation each send a four-digit verification code to the email address entered in the signup form. The account is created only after that code is verified. For local development, merge this top-level `smtp` object into `%LOCALAPPDATA%\ACHAPOT\database.json`, preserving its existing Atlas and OTP settings. For Render, add the equivalent SMTP environment variables in the dashboard instead:

```json
{
  "smtp": {
    "host": "smtp-relay.brevo.com",
    "port": 587,
    "secure": false,
    "user": "your-brevo-smtp-login",
    "password": "your-brevo-smtp-key",
    "from": "ACHAPOT <verified-sender@example.com>"
  }
}
```

For Brevo, use the SMTP relay credentials, not the Brevo API key. The sender address must be verified in your Brevo account. Use port 465 with `"secure": true` if your provider requires it. Restart `start-local.cmd` after changing local settings.

The equivalent Render variables are `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` (or `SMTP_PASS`), and `SMTP_FROM`. SMTP credentials are secrets; do not commit them or paste them into chat.

## Daily manual payout report

Set `REPORT_EMAIL` and `UPI_MERCHANT_VPA` in your environment; do not commit real recipient or payment identifiers. The service sends one HTML email at `REPORT_HOUR`:`REPORT_MINUTE` in `REPORT_TIMEZONE` (defaults: `22:00`, `Asia/Kolkata`) for the **previous complete calendar day**. The email contains rider daily earnings and registered UPI IDs, plus restaurant food items, order counts, individual order prices, and order values. Customer checkout uses `UPI_MERCHANT_VPA`. Payouts are manual; the service does not transfer money.

The report is claimed in MongoDB before sending to prevent duplicate emails after restarts. Missed reports are backfilled in order after a restart or delayed timer (up to 31 days). Render free instances can sleep, so the 10 pm send may be delayed until the instance wakes.

Until SMTP is configured, signup returns an email-delivery configuration error instead of creating an unverified account. Other development OTP flows are printed to the local server console.
