# ACHAPOT email verification

Customer account creation sends a six-digit verification code to the email address entered in the signup form. For local development, merge this top-level `smtp` object into `%LOCALAPPDATA%\ACHAPOT\database.json`, preserving its existing Atlas and OTP settings. For Render, add the equivalent SMTP environment variables in the dashboard instead:

```json
{
  "smtp": {
    "host": "smtp.example.com",
    "port": 587,
    "secure": false,
    "user": "smtp-user",
    "password": "smtp-password",
    "from": "ACHAPOT <no-reply@example.com>"
  }
}
```

Use port 465 with `"secure": true` if required by your provider. Restart `start-local.cmd` after changing the settings. SMTP credentials are local secrets; do not commit them.

Until SMTP is configured, customer signup returns an email-delivery configuration error instead of creating an unverified account. OTPs for other development flows continue to be printed to the local server console.
