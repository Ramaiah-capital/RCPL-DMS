// Vercel Cron target: keeps the Supabase free-tier project active.
// Supabase pauses free projects after 7 days with no API requests.
// A daily GET to the public GoTrue /settings endpoint counts as activity.

const PROJECT_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";

export default async function handler(req, res) {
  if (!PROJECT_URL) {
    return res.status(500).json({
      ok: false,
      error: "Supabase URL is not configured (set VITE_SUPABASE_URL in Vercel)",
    });
  }

  try {
    const response = await fetch(
      `${PROJECT_URL.replace(/\/$/, "")}/auth/v1/settings`,
      {
        headers: {
          apikey: process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "",
        },
        cache: "no-store",
      }
    );

    // Any HTTP response means the Supabase project received activity.
    return res.status(200).json({
      ok: true,
      pingedAt: new Date().toISOString(),
      supabaseStatus: response.status,
    });
  } catch (error) {
    return res.status(502).json({ ok: false, error: String(error) });
  }
}
