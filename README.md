# Anime Finder — GitHub Pages + Supabase

Static frontend: HTML, CSS and JavaScript. GitHub Pages hosts the website. Supabase provides authentication and PostgreSQL storage for user lists, profiles, votes and forum suggestions.

## 1. Configure Supabase
1. Open your Supabase project `ani_seach`.
2. Open SQL Editor, create a new query, paste `supabase/schema.sql`, and run it.
3. Open Project Settings → API (or API Keys). Copy the Project URL and the anon/public key.
4. Edit `supabase-config.js` and replace the two placeholder values. Only use the anon/public key in browser code. Never use a `service_role` or secret key here.
5. In Authentication → URL Configuration, add your GitHub Pages URL to Site URL and Redirect URLs (for example `https://YOUR-USERNAME.github.io/YOUR-REPOSITORY/`).
6. For easy first testing, configure Authentication → Providers → Email. Email confirmation may be enabled; if it is, users must confirm their email before signing in.

## 2. Upload to GitHub
Upload the CONTENTS of this folder to the root of your repository (not the outer folder). The root must contain `index.html`, `app.js`, `styles.css`, `supabase-config.js`, and the `supabase` folder. Commit the files.

## 3. Turn on GitHub Pages
In the repository, open Settings → Pages. Under Build and deployment choose Deploy from a branch, select `main` and `/ (root)`, then Save. Wait for GitHub Pages to publish the site. The URL appears in Settings → Pages.

## 4. Supabase tables and security
`supabase/schema.sql` creates `anime_user_data`, `anime_votes`, and `anime_forum_posts` with Row Level Security policies. Users can only read/write their own account data and votes. Forum posts are publicly readable and may be submitted by guests.

## Notes
- Existing AniList, Kitsu, Jikan and trace.moe browser integrations remain in the frontend. Review each provider's current terms, rate limits and commercial-use requirements before launch.
- This is a static site; do not put database secret/service-role keys in frontend files.
- Existing locally saved lists remain in that browser. Sign in and use Sync account data to upload them.
- Supabase database backups and email/auth settings are managed in Supabase.
