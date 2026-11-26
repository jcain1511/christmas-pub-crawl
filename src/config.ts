/**
 * Public Supabase settings for the app.
 *
 * Both values are PUBLIC by design: the publishable key only allows what the
 * database's row-level security rules allow. Never put the secret key or the
 * rail data key here — those live in Supabase (Edge Functions → Secrets).
 */
export const SUPABASE_URL = "https://lwoffbpdvbeousbhwokn.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_ZKEnAMwXkhOJo9Q2kVh8LQ_CsSObEyV";

/**
 * The project's public "anon" key in its older JWT form. Edge functions with
 * "Verify JWT" switched on accept it; the user's own sign-in is sent alongside
 * so the function knows who's asking. Public by design, like the key above.
 */
export const SUPABASE_ANON_JWT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imx3b2ZmYnBkdmJlb3VzYmh3b2tuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ1NDI4ODEsImV4cCI6MjExMDExODg4MX0.N9EBcPvyEz6MBx_jVhChL8jCBEBGlCDLgv_Jzk-WjS8";
