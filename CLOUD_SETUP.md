# Cloud setup: Supabase + Vercel

## 1. Create the Supabase project

Create a project in Supabase, then open **SQL Editor** and run every file in `supabase/migrations/` in order (see `supabase/README.md`). The tables are protected by Row Level Security: signed-in users can only read and change rows whose `user_id` matches their account.

In **Project Settings → API**, copy the Project URL and the publishable key. Do not use a `service_role` or secret key in this app.

## 2. Configure local development

Copy `.env.example` to `.env.local` and replace both placeholder values. `.env.local` is ignored by Git. In Supabase **Authentication → URL Configuration**, set the Site URL to `http://localhost:3000` and allow both `http://localhost:3000` and `http://localhost:3000/**` as redirect URLs. Restart the Next.js dev server after changing environment variables.

The first account can be created from the app's sign-in screen. If email confirmation is enabled, confirm the message before signing in. On the first successful sign-in, local habit and tracker dates are copied into the account. For a date already in the cloud, cloud values take precedence; missing metric fields and device-only dates are added. Local edits that were waiting to sync are retried.

## 3. Deploy the app

Push the project to a GitHub repository and import that repository as a new project in Vercel. Add the same two Supabase environment variables in the Vercel project settings, then deploy. In Supabase, change the Site URL to your production URL and add both the exact Vercel app URL (for example `https://your-project.vercel.app`) and `https://your-project.vercel.app/**` to the allowed redirect URLs. Redeploy after changing environment variables.

After deployment, sign in with the same account on your phone and PC. Both devices then read and update the same daily entries. Keep the Supabase publishable key in the `NEXT_PUBLIC_` variable only with the SQL Row Level Security policy enabled. Never put a Supabase secret or `service_role` key in a `NEXT_PUBLIC_` variable.
