# My Developer Hub

A personal developer dashboard for tracking coding activity, electronics savings, parts inventory, ongoing projects, and exercise time — in one clean, fast app.

**Live:** [devhub.seyam.me](https://devhub.seyam.me)

## Features

- **Dashboard** — GitHub contribution heatmap (full year, Jan–Dec in one view), Hackatime coding map (today / week / languages), and a fitness map with exercise-time and water logging. Maps auto-refresh every 2 minutes.
- **Savings for electronics** — balance, add savings / spend (balance can never go below zero), balance chart, history, and CSV export.
- **Parts** — electronics parts inventory with photo upload, quantity, price, stock +/−, totals, and CSV export.
- **Ongoing Projects** — project list with name and details; open a project to manage the parts it uses (pulling from Parts stock), progress, and status.
- **Settings** — profile, GitHub username, Hackatime username/link or API key, currency, coding goal, backup export/import, appearance, and account controls.
- **Two themes** — Glassy Green (blurry glass) and Black, with a toggle in the header and Settings. Fluid sizing for phone and PC, floating bottom navigation on phone.
- **Fast loading** — instant tab switching from memory, typed input is preserved across tabs, cached snapshot renders immediately and refreshes in the background.
- **Social-only sign-in** — Continue with Google, GitHub, or Facebook. No passwords, no confirmation emails.
- **Account safety** — per-user data isolation with Row Level Security, banned-account blocking, privacy policy and terms pages, consent popup on first visit.
- **Installable** — PWA manifest for install-to-home-screen, plus an Android APK build via Capacitor.

## Tech stack

- Plain HTML, CSS, and vanilla JavaScript — no build step, no framework.
- [Supabase](https://supabase.com) for authentication, Postgres database, and file storage (part photos), protected by Row Level Security.
- [GitHub Pages](https://pages.github.com) for hosting, with a custom domain.
- [Capacitor](https://capacitorjs.com) for the Android app, built by GitHub Actions.
- Public data: GitHub contributions API and Hackatime public stats.

## Project structure

```
index.html          App shell
styles.css          All styling (both themes)
app.js              All app logic
config.js           Supabase URL + publishable key (safe to publish)
privacy.html        Privacy policy
terms.html          Terms and conditions
confirm.html        Email confirmation landing page (legacy)
404.html            Not-found page
manifest.json       PWA manifest
icons/              App icons
supabase/schema.sql Database schema, RLS policies, storage bucket
.github/workflows/  GitHub Pages deploy + Android APK build
capacitor.config.json  Android app config
package.json        Capacitor dependencies
```

## Setup

### 1. Supabase project

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste the contents of `supabase/schema.sql`, and run it once. This creates the tables (`profiles`, `bank_transactions`, `parts`, `projects`, `project_parts`, `fitness_logs`), enables Row Level Security so each user only sees their own rows, and sets up the `part-images` storage bucket.
3. In **Authentication → URL Configuration**, set:
   - Site URL: `https://devhub.seyam.me/` (or your own domain)
   - Redirect URLs: `https://devhub.seyam.me/**` and `com.tanzil.developerhub://auth/callback` (for the Android app)

### 2. Auth providers (Google / GitHub / Facebook)

In Supabase **Authentication → Providers**, enable each provider and paste its client ID and secret. The callback URL for every provider is:

```
https://<your-project-ref>.supabase.co/auth/v1/callback
```

- **Google:** create an OAuth 2.0 Web client in Google Cloud Console, add the callback URL as an authorized redirect URI.
- **GitHub:** GitHub → Settings → Developer settings → OAuth Apps → New OAuth App. Homepage: your site URL. Authorization callback URL: the callback above.
- **Facebook:** create an app at developers.facebook.com, add Facebook Login (Web), set the Valid OAuth Redirect URI to the callback above, and switch the app to **Live** mode so other users can sign in.

Turn the **Email** provider off if you want social-only sign-in with no confirmation emails.

> Never commit provider client secrets or the Supabase `service_role` key. Secrets belong only in the Supabase dashboard.

### 3. Config

Edit `config.js` with your project's URL and **publishable (anon) key** from Supabase **Settings → API**:

```js
window.APP_CONFIG = {
  SUPABASE_URL: "https://<your-project-ref>.supabase.co",
  SUPABASE_ANON_KEY: "<your-publishable-key>"
};
```

The publishable key is safe to publish — Row Level Security protects the data.

### 4. Run locally

No build step. Serve the folder with any static server, for example:

```bash
npx serve .
```

Then open the printed local URL. Add that URL to Supabase redirect URLs if you test sign-in locally.

## Deploy (GitHub Pages)

1. Push this folder to a GitHub repository.
2. In **Settings → Pages**, deploy from the `main` branch (or use the included `.github/workflows/pages.yml`).
3. For a custom domain, add a `CNAME` file containing your domain and point a DNS `CNAME` record at `<username>.github.io`, then enable **Enforce HTTPS** in Pages settings.

Every push to `main` redeploys the site automatically.

## Android APK (Capacitor + GitHub Actions)

The included workflow `.github/workflows/build-apk.yml` builds a debug APK on every push (and can be run manually from the **Actions** tab):

1. Push to GitHub.
2. Open **Actions → Build Android APK → latest run**.
3. Download the `app-debug` artifact and install the APK on your phone.

The app uses the deep link `com.tanzil.developerhub://auth/callback` so social sign-in returns into the app. Make sure that redirect URL is added in Supabase (step 1 above).

> This produces a debug APK for testing/sharing. Publishing on Google Play requires a signed release build (AAB) and a Play Console listing.

## Privacy

- Each user's data is private to their account (Row Level Security).
- Sign-in is handled by Google/GitHub/Facebook through Supabase; the app never sees or stores passwords.
- Backups exported from Settings never include API keys.
- Full details: [Privacy Policy](https://devhub.seyam.me/privacy.html) · [Terms](https://devhub.seyam.me/terms.html)

## License

Personal project — all rights reserved. You're welcome to read the code for learning, but please don't redistribute it as your own app without permission.
