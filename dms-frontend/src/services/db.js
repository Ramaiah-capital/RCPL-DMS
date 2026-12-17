import { openDB } from "idb";
import { supabase, isSupabaseConfigured } from "./supabase";

const DB_NAME = "enterprise-dms";
const DB_VERSION = 2;

const TABLE_MAP = {
  documents: "documents",
  folders: "folders",
  categories: "categories",
  auditLog: "audit_log",
};

export const db = openDB(DB_NAME, DB_VERSION, {
  upgrade(database) {
    if (!database.objectStoreNames.contains("documents")) {
      const s = database.createObjectStore("documents", { keyPath: "id" });
      s.createIndex("categoryId", "categoryId");
      s.createIndex("folderId", "folderId");
      s.createIndex("uploadedAt", "uploadedAt");
    }
    if (!database.objectStoreNames.contains("folders")) database.createObjectStore("folders", { keyPath: "id" });
    if (!database.objectStoreNames.contains("categories")) database.createObjectStore("categories", { keyPath: "id" });
    if (!database.objectStoreNames.contains("tags")) database.createObjectStore("tags", { keyPath: "id" });
    if (!database.objectStoreNames.contains("settings")) database.createObjectStore("settings", { keyPath: "id" });
    if (!database.objectStoreNames.contains("auditLog")) {
      const log = database.createObjectStore("auditLog", { keyPath: "id" });
      log.createIndex("timestamp", "timestamp");
      log.createIndex("action", "action");
      log.createIndex("userId", "userId");
      log.createIndex("documentId", "documentId");
    }
  }
});

async function getSupabaseUserId() {
  if (!isSupabaseConfigured || !supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id || null;
}

export async function getLocalOnly(store, id) {
  return (await db).get(store, id);
}

export async function putLocalOnly(store, value) {
  return (await db).put(store, value);
}

export async function all(store) {
  const table = TABLE_MAP[store];
  if (table && isSupabaseConfigured && supabase) {
    const uid = await getSupabaseUserId();
    if (uid) {
      const { data, error } = await supabase.from(table).select("id, data");
      if (!error && Array.isArray(data)) {
        return data.map(row => ({ ...(row.data || {}), id: row.id }));
      }
      if (error) console.warn(`Supabase all(${table}) error:`, error.message);
    }
  }
  return (await db).getAll(store);
}

export async function put(store, value) {
  const table = TABLE_MAP[store];
  if (table && isSupabaseConfigured && supabase) {
    const uid = await getSupabaseUserId();
    if (uid) {
      const { fileBlob, ...jsonData } = value || {};
      const payload = {
        id: value.id,
        data: jsonData,
        owner_id: uid,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase.from(table).upsert(payload, { onConflict: "id" });
      if (error) throw new Error(`Supabase ${table} save failed: ${error.message}`);
    }
  }
  return (await db).put(store, value);
}

export async function remove(store, id) {
  const table = TABLE_MAP[store];
  if (table && isSupabaseConfigured && supabase) {
    const uid = await getSupabaseUserId();
    if (uid) {
      const { error } = await supabase.from(table).delete().eq("id", id);
      if (error) throw new Error(`Supabase ${table} delete failed: ${error.message}`);
    }
  }
  return (await db).delete(store, id);
}

export async function clearStore(store) {
  return (await db).clear(store);
}

export async function fetchRecentDocuments(limit = 8) {
  if (isSupabaseConfigured && supabase) {
    const uid = await getSupabaseUserId();
    if (uid) {
      const { data, error } = await supabase
        .from("documents")
        .select("id, data")
        .order("updated_at", { ascending: false })
        .limit(limit);
      if (!error && Array.isArray(data)) {
        return data.map(row => ({ ...(row.data || {}), id: row.id }));
      }
    }
  }
  const localRows = await (await db).getAll("documents");
  return [...localRows]
    .sort((a, b) => (b.uploadedAt || "").localeCompare(a.uploadedAt || ""))
    .slice(0, limit);
}

export async function fetchFolderDocuments(folderId) {
  if (isSupabaseConfigured && supabase) {
    const uid = await getSupabaseUserId();
    if (uid) {
      const { data, error } = await supabase
        .from("documents")
        .select("id, data")
        .or(`data->>folderId.eq.${folderId},data->>subfolderId.eq.${folderId}`);
      if (!error && Array.isArray(data)) {
        return data.map(row => ({ ...(row.data || {}), id: row.id }));
      }
    }
  }
  const localRows = await (await db).getAll("documents");
  return localRows.filter(d => (d.subfolderId || d.folderId) === folderId);
}

export async function fetchDocumentsForSearch({ categoryId = "" } = {}) {
  if (isSupabaseConfigured && supabase) {
    const uid = await getSupabaseUserId();
    if (uid) {
      let query = supabase.from("documents").select("id, data");
      if (categoryId) query = query.eq("data->>categoryId", categoryId);
      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        return data.map(row => ({ ...(row.data || {}), id: row.id }));
      }
    }
  }
  const localRows = await (await db).getAll("documents");
  return categoryId ? localRows.filter(d => d.categoryId === categoryId) : localRows;
}

export async function get(store, id) {
  const localItem = await (await db).get(store, id);
  const table = TABLE_MAP[store];
  if (table && isSupabaseConfigured && supabase) {
    const uid = await getSupabaseUserId();
    if (uid) {
      const { data, error } = await supabase.from(table).select("id, data").eq("id", id).maybeSingle();
      if (!error && data) {
        const item = { ...(data.data || {}), id: data.id };
        if (localItem?.fileBlob && !item.fileBlob) item.fileBlob = localItem.fileBlob;
        return item;
      }
    }
  }
  return localItem;
}
