# Mind the Pub

Pub crawl planner for trains. Expo (React Native) + Supabase.

## Run it on your phone

```bash
cd ~/Desktop/Other/TrainApp
npm install
npx expo start
```

Scan the QR code with your iPhone camera (opens Expo Go). Edit `App.tsx` in
Sublime and the phone updates when you save.

```bash
npm test            # engine tests (22)
npm run typecheck   # TypeScript check
```

## What's where

| Path | What it is |
|---|---|
| `engine/schedule.ts` | **The schedule engine.** Pure TypeScript, no imports. Turns a plan (pubs, walks, trains, buffer) into the full timetable plus warnings. The phone app and the server both use this one file. |
| `engine/schedule.test.ts` | Tests for the engine, including the Canterbury 38/38 split from the web app. |
| `engine/decemberTour.test.ts` | Checks the 12 Dec tour: no clashes, every pub 40+ min, St Leonards change still works with a 10 min buffer. |
| `src/decemberTour.ts` | The 12 December tour (train times from Realtime Trains, walking times estimated). |
| `App.tsx` | Shows the December tour. "Settings (testing)" at the bottom changes the buffer, delays or cancels the 12:10 to watch it recalculate. |
| `supabase/migrations/` | Database schema: tables, admin/member access rules, join-by-code, realtime. |
| `.env.example` | Which keys go where. Copy to `.env`. |

## How the engine thinks

A crawl is a list of **places** joined by **connections**:

```
Ashford ──train──▶ Pub A ──walk──▶ Pub B ──train──▶ Pub C ──train──▶ Home
```

- Trains are fixed points. `leave pub = departure − buffer − walk to station`,
  `arrive = arrival + walk from station`.
- Pubs between two trains share the time between them, after walking is taken
  off (any number of pubs, any town — the old Canterbury case).
- Live data just fills in `expectedDep` / `expectedArr` / `cancelled` on a
  train and the whole thing is recomputed.
- Times are minutes from midnight on the crawl date and can go past 1440, so
  late trains after midnight work.
- The database stores **choices** (which pubs, which trains, the buffer),
  never computed times.

## Setting up Supabase (new project for the app)

1. Create a new project at supabase.com (keep the web version's project as it is).
2. Install the CLI: `brew install supabase/tap/supabase`
3. In this folder: `supabase login`, then `supabase link --project-ref <your-ref>`
4. Push the schema: `supabase db push`
   This also creates the admin/group code system.
5. In the dashboard: Authentication → Sign In / Providers → turn on
   **Anonymous sign-ins** (so friends can join with a code, no account needed).
6. Copy `.env.example` to `.env` and fill in the project URL and anon key.

## Loading the 12 December tour

In the Supabase SQL editor (after `supabase db push`), with your own user id from Authentication → Users:

```sql
select * from public.create_december_tour_for('YOUR-USER-ID');
```

It returns the crawl's **group code** (share with everyone) and **admin code** (keep to yourself).

Note for the app code: members can't read `crawls.admin_code`, so always select named
columns from `crawls`, never `select('*')`. Admins get their code via `rpc('crawl_admin_code')`.

## Still to come

- Code entry screen (admin code vs group code) and a proper settings screen
- Supabase client + loading the tour from the database
- Choose the St Leonards and Rye pubs; check walking times on a map
- Edge Function: Darwin proxy + background train checker using `engine/`
- Push notifications for delays and cancellations
