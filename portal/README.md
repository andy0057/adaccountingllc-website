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

## Tax return copies (website request page)

- Public page `request-return.html` on the main website posts to
  `app/api/return-request/route.ts`. It needs email + last name + ZIP + tax
  year to match a row in `return_clients`; the locked PDF is emailed only to
  the email on file. Every answer is the same, after the same wait.
- Limits: 5 tries per internet address per hour (an alert email on the 6th),
  1 email per client per year per day, 3 per client per week.
- Admin > Returns (`app/admin/returns`) adds clients, edits emails on file,
  uploads Drake-locked PDFs (unlocked PDFs are refused), shows the request log
  and has the on/off switch (off by default).
- Database: `supabase/005_tax_returns.sql` (tables + private `returns` bucket).
- Settings: `TURNSTILE_SECRET_KEY` (robot check; the site key goes in
  `request-return.html`), optional `RETURNS_FROM`, `RETURNS_REPLY_TO`.
- Test mode: until `RETURNS_ALLOW_REAL_DATA=true` (its own switch, separate from the books) only `PORTAL_TEST_EMAILS` can be added or emailed.
