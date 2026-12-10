import { all, put, clearStore } from "./db";

const STORE = "auditLog";
const AUTH_KEY = "dms-auth";

// The kinds of document activity that get recorded.
// Keeping them as constants avoids typos between the logger and the filters.
export const ACTIONS = {
  DOWNLOAD: "download",
  OPEN: "open",
  DELETE: "delete",
  SHARE: "share",
};

export const ACTION_META = {
  [ACTIONS.DOWNLOAD]: { label: "Downloaded", tone: "download" },
  [ACTIONS.OPEN]:     { label: "Opened Link", tone: "open" },
  [ACTIONS.DELETE]:   { label: "Deleted", tone: "delete" },
  [ACTIONS.SHARE]:    { label: "Shared", tone: "share" },
};

// The signed-in account is kept in localStorage by App.jsx. Reading it here
// means every call site (tables, detail page, preview) is logged without
// having to drill the current user through every component.
export function currentSession() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
  } catch {
    return null;
  }
}

// Write one access record. Failures are swallowed so that an audit problem
// can never stop a genuine download or delete from completing.
export async function logAccess(action, doc, extra = {}) {
  try {
    const user = currentSession() || {};
    const record = {
      id: crypto.randomUUID(),
      action,
      documentId: doc?.id || null,
      documentName: doc?.documentName || doc?.originalFilename || doc?.linkUrl || "Unknown document",
      originalFilename: doc?.originalFilename || "",
      categoryId: doc?.categoryId || null,
      folderId: doc?.folderId || null,
      isLink: !!doc?.isLink,
      // Snapshot the account identity so the record survives account deletion.
      userId: user.id || "unknown",
      email: user.email || "unknown",
      name: user.name || "Unknown user",
      initials: user.initials || "?",
      role: user.role || "unknown",
      timestamp: new Date().toISOString(),
      ...extra,
    };
    await put(STORE, record);
    return record;
  } catch (error) {
    console.warn("Could not write access record:", error);
    return null;
  }
}

// Newest first — that is the order an audit trail is useful in.
export async function getAccessLog() {
  const records = await all(STORE);
  return records.sort((a, b) => (b.timestamp || "").localeCompare(a.timestamp || ""));
}

export async function clearAccessLog() {
  await clearStore(STORE);
}
