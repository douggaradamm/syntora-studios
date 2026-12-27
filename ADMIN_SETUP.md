# Admin access

The admin page is `admin.html`. It authenticates with the connected Supabase project. The project URL and publishable browser key are already set in `public/supabase-config.js`. The public key is expected in browser code; a service-role or secret key must never be added there.

The Supabase `leads` and `pricing` tables and their row-level security policies are installed. Visitors can submit contact leads and read pricing. Only an authenticated user whose private `app_metadata.role` is `admin` can read or manage leads or change pricing.

## Create the admin account

The authorized admin email is `douggaradamm@gmail.com`. Create the user from the Supabase Dashboard so the password is handled through Supabase Auth:

1. Open **Authentication → Users → Add user**.
2. Create `douggaradamm@gmail.com` with a password you choose and confirm the email if the dashboard offers that option.
3. In the SQL Editor, run:

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
where lower(email) = lower('douggaradamm@gmail.com');
```

Then open `admin.html` and sign in with that email and the password you set. The admin credential is not stored in the website source.

## Local development

```bash
npm install
npm run dev
```

The production build includes both `index.html` and `admin.html`:

```bash
npm run build
```
