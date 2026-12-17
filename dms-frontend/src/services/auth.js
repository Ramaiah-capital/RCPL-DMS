import { createClient } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured, SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase";

export { isSupabaseConfigured };

const PROFILE_COLUMNS = "id, email, name, initials, role, permissions";
const ALL_SECTIONS = ["finance", "bank", "rbi", "other", "suresh", "agreement"];
const FULL_ACCESS = { canUpload: true, canDownload: true, canPreview: true, canEdit: true, canDelete: true, sections: ALL_SECTIONS };
const LIMITED_ACCESS = { canUpload: true, canDownload: false, canPreview: false, canEdit: false, canDelete: false, sections: ["finance", "bank", "rbi", "other"] };

// Keeps the three built-in accounts usable even if Supabase `profiles` rows
// have not been created yet.
const KNOWN_ACCOUNTS = {
  "adminho@gmail.com": { name: "Admin", initials: "SA", role: "superadmin", permissions: FULL_ACCESS },
  "ramaiah.ho@gmail.com": { name: "Ramaiah HO", initials: "AD", role: "admin", permissions: FULL_ACCESS },
  "reetheshho@gmail.com": { name: "Reethesh HO", initials: "RE", role: "employee", permissions: LIMITED_ACCESS },
};

function mapProfile(p, user) {
  const email = (p?.email || user.email || "").toLowerCase();
  const known = KNOWN_ACCOUNTS[email] || {};
  return {
    id: p?.id || user.id,
    email,
    name: p?.name || known.name || user.user_metadata?.name || email.split("@")[0],
    initials: p?.initials || known.initials || user.user_metadata?.initials || email.slice(0, 2).toUpperCase(),
    role: p?.role || known.role || "employee",
    permissions:
      typeof p?.permissions === "string"
        ? JSON.parse(p.permissions)
        : p?.permissions || known.permissions || { canUpload: false, canDownload: false, canPreview: false, canEdit: false, canDelete: false, sections: [] },
  };
}

async function profileFor(user) {
  if (!user) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  return mapProfile(data, user);
}

/** Sign in with Supabase Auth, then load the matching DMS profile. */
export async function signIn(email, password) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  return profileFor(data.user);
}

/** Restore an existing Supabase session on page load. */
export async function restoreSession() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  if (!data?.session) return null;
  return profileFor(data.session.user);
}

export async function signOut() {
  if (supabase) await supabase.auth.signOut();
}

/** Send a Supabase Auth password-recovery email. */
export async function sendPasswordResetLink(email, redirectTo) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    { redirectTo }
  );
  if (error) throw error;
}

/** Set a new password after the user follows the recovery link. */
export async function updatePassword(password) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

/** List employee profiles from Supabase `profiles` table. */
export async function listEmployeeProfiles() {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("role", "employee");
  if (error) throw error;
  return (data || []).map(p => ({
    id: p.id,
    email: (p.email || "").toLowerCase(),
    name: p.name || "",
    initials: p.initials || "U",
    role: p.role || "employee",
    permissions: typeof p.permissions === "string" ? JSON.parse(p.permissions) : (p.permissions || {}),
  }));
}

/** Create an employee in Supabase Auth (without disturbing admin session) + `profiles` table. */
export async function createEmployeeAccount({ email, password, name, initials, permissions }) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const tempClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const cleanEmail = email.trim().toLowerCase();
  const { data, error } = await tempClient.auth.signUp({
    email: cleanEmail,
    password,
    options: { data: { name, initials } },
  });
  if (error) throw error;
  const userId = data?.user?.id;
  if (!userId) throw new Error("Supabase Auth did not return a user ID.");

  const profileRow = {
    id: userId,
    email: cleanEmail,
    name,
    initials,
    role: "employee",
    permissions,
  };
  const { error: profErr } = await supabase
    .from("profiles")
    .upsert(profileRow, { onConflict: "id" });
  if (profErr) throw profErr;
  return profileRow;
}

/** Update an employee's profile & permissions in Supabase `profiles` table. */
export async function updateEmployeeAccount(u) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase
    .from("profiles")
    .update({
      name: u.name,
      email: u.email,
      initials: u.initials,
      permissions: u.permissions,
    })
    .eq("id", u.id);
  if (error) throw error;
}

/** Delete an employee's profile row from Supabase `profiles` table. */
export async function deleteEmployeeAccount(id) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase
    .from("profiles")
    .delete()
    .eq("id", id);
  if (error) throw error;
}
