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


## 5. Suggestion emails (Resend + Supabase Edge Function)
The feedback form saves the complete suggestion to `anime_forum_posts`, then invokes `send-suggestion-email` to email the full title and message to `segarr1511@gmail.com`.

1. Run the updated `supabase/schema.sql` in Supabase SQL Editor (it adds `anime_similarity` and `email_sent_at`).
2. Verify a sender domain in Resend and create an API key. Resend requires a verified sender; do not use an unverified fake sender address.
3. Install the Supabase CLI, link this project, then set secrets:
   - `supabase secrets set RESEND_API_KEY=re_xxxxx`
   - `supabase secrets set SUGGESTION_TO_EMAIL=segarr1511@gmail.com`
   - `supabase secrets set SUGGESTION_FROM_EMAIL="Anime Finder <suggestions@YOUR-VERIFIED-DOMAIN>"`
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are supplied to Edge Functions by the Supabase project environment; if not, set them securely as project secrets.
4. Deploy: `supabase functions deploy send-suggestion-email`.
5. Keep the service-role key and Resend key in Supabase secrets only. Never place either in `app.js`, `supabase-config.js`, or GitHub.
6. Test the feedback form. The status text distinguishes successful email delivery from a saved suggestion whose email setup is incomplete.

## 6. Community-powered similarity data
The recommendation engine now compares genres, tags, and description terms against titles the visitor has marked Like. It can also use authorized, reviewed similarity evidence stored in `anime_similarity`. The table records the paired title IDs, similarity score, reasons, source name, source URL and confidence.

Anime-Planet, AnimeSuki, MangaUpdates and Anime Forums are listed as community research references. This build does not scrape or automatically ingest their content. Before importing community data, obtain API access or permission and confirm commercial-use, attribution, caching and deletion requirements. Populate `anime_similarity` only with evidence you are permitted to use. Until then, recommendations still work using AniList metadata and user preferences.

## Included in this update
- Cream `#FFFDF9`, plum `#2B2338`, sky `#BAE6FD`, and sakura `#F472B6` design palette.
- Discover now starts loading Anime immediately on first page load and applies media-specific format/country filters. A request token prevents slower earlier media requests from overwriting a newer selection.
- Discover collections are cached locally after successful loads for fallback use.
- Recommendation page has four discovery modes, a responsive 6-by-2 filter grid, tag/title preferences, match explanations, and a Find Similar action.
- Similarity uses the user's liked titles plus shared genres, tags and description terms. Approved community evidence can boost matches through `anime_similarity`.
- Feedback submissions are stored in Supabase and the complete suggestion is sent through the Resend Edge Function once its secrets are configured.

Some metadata cannot be supplied consistently by the current catalog: especially audio language/dub availability. The Audio filter is present as a preference control but will need a permitted provider or a maintained availability table before it can filter accurately. Community source links are provided; no unapproved scraping or bulk copying is performed.
