// Andrew's rule: no real clients or real books until he approves go-live.
// Until PORTAL_ALLOW_REAL_DATA is set to "true" in Vercel, the portal only
// accepts sample books (keys starting with "sample-") and only invites the
// test email addresses listed in PORTAL_TEST_EMAILS.
export const realDataAllowed = () => process.env.PORTAL_ALLOW_REAL_DATA === "true";
export const testEmails = () => (process.env.PORTAL_TEST_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
export const isSampleKey = (key: string) => key.startsWith("sample-");
