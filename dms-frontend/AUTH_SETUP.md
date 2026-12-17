# Password reset setup (Supabase Auth)

The DMS now signs users in with Supabase Auth and can email password-reset links.
Two things must be configured in Supabase before this works on Vercel.

## 1. Allow the reset redirect URL

Supabase Dashboard → **Authentication** → **URL Configuration**:

- **Site URL:** `https://rcpl-dms.vercel.app`
- **Redirect URLs:** add
  - `https://rcpl-dms.vercel.app/reset-password`
  - `https://rcpl-dms.vercel.app/**`

Without this, Supabase rejects the link with "redirect URL not allowed".

## 2. Make sure the accounts exist in Supabase Auth

Create these users in Supabase → **Authentication** → **Add user** (turn email
confirmation off / tick auto-confirm) if they are not already there:

| Email | Password |
| --- | --- |
| `adminho@gmail.com` | `admin@123` |
| `ramaiah.ho@gmail.com` | `headoffice@123` |
| `reetheshho@gmail.com` | `reethesh@123` |

Then run `supabase/schema.sql` in the SQL Editor to create their `profiles`
rows (role + permissions). The app also has a built-in role fallback by email,
so sign-in still works if the profiles rows are missing.

## 3. Deploy

The Vercel project needs these environment variables at **build time**:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Create a **new deployment from the GitHub repo** (not a redeploy of an old
prebuilt deployment). `vercel.json` already contains the SPA rewrite so
`/forgot-password` and `/reset-password` survive a page refresh.

## How the flow works

1. Sign in page → **Forgot password?** → `/forgot-password`.
2. User enters email → `supabase.auth.resetPasswordForEmail()` sends the link.
3. Link opens `/reset-password`; supabase-js reads the recovery token from the
   URL (`detectSessionInUrl: true`).
4. User chooses a new password → `supabase.auth.updateUser({ password })`.
5. Session is restored and the user is taken to the dashboard.
