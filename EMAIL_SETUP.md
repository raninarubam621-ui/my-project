# ACHAPOT email verification

Customer, rider, and restaurant account creation each send a six-digit verification code to the email address entered in the signup form. For local development, merge this top-level `smtp` object into `%LOCALAPPDATA%\ACHAPOT\database.json`, preserving its existing Atlas and OTP settings. For Render, add the equivalent SMTP environment variables in the dashboard instead:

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

The equivalent Render variables are `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM`. SMTP credentials are secrets; do not commit them or paste them into chat.

Until SMTP is configured, signup returns an email-delivery configuration error instead of creating an unverified account. Other development OTP flows are printed to the local server console.
