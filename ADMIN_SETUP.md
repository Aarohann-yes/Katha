# KATHA — Three Admin Setup

KATHA supports three separate administrator accounts. Each admin uses the same sign-in page (`https://YOUR-SERVICE.onrender.com/admin`) but has a unique email and password. All three have the same permissions to upload, edit, publish, feature and delete stories and manage categories.

## Add these six environment variables in Render

Open **Render Dashboard → your KATHA web service → Environment → Add Environment Variable**. Add: 

| Key | Value |
|---|---|
| `ADMIN_1_EMAIL` | First admin's email address |
| `ADMIN_1_PASSWORD` | First admin's unique password (16+ characters) |
| `ADMIN_2_EMAIL` | Second admin's email address |
| `ADMIN_2_PASSWORD` | Second admin's unique password (16+ characters) |
| `ADMIN_3_EMAIL` | Third admin's email address |
| `ADMIN_3_PASSWORD` | Third admin's unique password (16+ characters) |

Use three different email addresses and three different passwords. The server rejects duplicate email addresses, incomplete email/password pairs, or passwords shorter than 16 characters. Admin 1 is required; the other two seats can remain unused, but fill all six variables to enable all three people.

## Also set the session secret

The service must have `SESSION_SECRET`. If Render did not generate it automatically from `render.yaml`, create one locally with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Add the output as the `SESSION_SECRET` value in Render. Never commit it to GitHub or share it in chat.

## Save and deploy

1. Save the Environment changes in Render.
2. Render restarts the service.
3. Open `/admin`.
4. Each of the three admins signs in using their own email and password.

## Security notes

- There is no public sign-up or invitation flow.
- Admin credentials are configured only through private environment variables.
- Login attempts are rate-limited.
- Admin API requests use session authentication and CSRF protection.
- Keep `SESSION_SECRET` stable between deploys; changing it invalidates existing admin sessions.
