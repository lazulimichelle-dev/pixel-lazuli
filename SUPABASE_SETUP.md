# Supabase setup — Pixel Lazúli

The app keeps drawing projects in IndexedDB by default. Supabase is an optional account and backup layer.

## Environment variables

Configure these in the Google AI Studio app environment:

- `VITE_SUPABASE_URL=https://zikxpptjcatuzpkldwsg.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY=<copy the Publishable key from Supabase Project Settings → API Keys>`

Use only the publishable key in the browser. Never use `service_role`, `sb_secret`, database passwords, or personal access tokens in frontend variables or Git.

## Authentication

The account panel supports email/password sign-up, sign-in, password recovery, and sign-out. If email confirmation is enabled in Supabase Auth, new users must confirm their address before signing in. Configure the allowed site URL and redirect URLs in Authentication → URL Configuration for the actual app URL.

## Cloud backup

After signing in, the user can explicitly send local projects to the private `user-project-files` bucket and restore them later. Existing local projects are not deleted during restore. Cloud files are stored under the authenticated user's UUID folder and protected by Storage RLS.

## Marketplace storage

`marketplace-assets` is private. Published metadata is readable by visitors, and corresponding objects are readable only when the asset metadata is marked `published`. The current app includes the database/storage foundation; Marketplace upload, review/moderation and publishing UI are not implemented in this change.

## Tables and security

- `profiles`: account display information.
- `cloud_projects`: private project backup metadata.
- `marketplace_assets`: asset ownership, license and publication metadata.

RLS is enabled and owner-scoped policies are installed. SQL migrations are tracked under `supabase/migrations`.

## Automated validation
The repository runs GitHub Actions on pull requests targeting `main` and pushes to `main`. The workflow checks TypeScript with `npm run lint` and creates a production bundle with `npm run build`. These checks do not deploy the application.
