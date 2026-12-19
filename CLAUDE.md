# Notes for Claude sessions

## Commit author (required)

This repository is private and deploys to Vercel on the free Hobby plan. Hobby
only deploys commits whose author is the Vercel team owner, so every commit must
be authored as Andrew's GitHub account (he approved this on 2026-12-19):

    git config user.name "andy0057"
    git config user.email "22564310+andy0057@users.noreply.github.com"

Use the GitHub noreply address above, never a personal email.

## Deploying

- Website (repo root, `portal/` excluded by `.vercelignore`): `vercel deploy --prod --yes` from the repo root (Vercel project `adac3/adaccountingllc-website`).
- Portal: `vercel deploy --prod --yes` from `portal/` (Vercel project `adac3/adaccounting-portal`).
