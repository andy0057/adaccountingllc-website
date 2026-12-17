# AD Accounting client portal

Private sign-in site (planned address: portal.adaccountingllc.com) where each
client sees only their own books and can ask an assistant about them.

## How it fits together

- **Next.js app on Vercel.** Pages: sign in, two-step code, books, admin.
- **Supabase** handles accounts (email + password + authenticator-app code)
  and the database. Row-level security in `supabase/schema.sql` means a
  signed-in person can only read the businesses they were given access to,
  and only after entering their two-step code.
- **Claude API** answers questions in `app/api/chat/route.ts`. The API key
  lives only in Vercel's server settings; the browser never sees it. Each
  question is sent with that one client's books and nothing else.
- **Books** come from the Client Books apps as a `synced-clients.json`
  bundle (see `build_bundle.py`), uploaded on the Admin page.
- **Activity log** (`audit_log`) records book views, assistant questions,
  imports and access changes. Nobody can edit or delete entries.
- **Test mode** (`lib/guard.ts`): until `PORTAL_ALLOW_REAL_DATA=true`, only
  sample books (keys starting `sample-`) can be imported and only addresses in
  `PORTAL_TEST_EMAILS` can be invited.

## Sample data

`npm run sample` writes `samples/sample-books.json`: two made-up businesses
in the same format as the real bundle.

## Settings (Vercel environment variables)

See `.env.example`.
