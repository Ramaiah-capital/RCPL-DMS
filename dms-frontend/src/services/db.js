import { openDB } from "idb";

const DB_NAME = "enterprise-dms";
const DB_VERSION = 2;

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

export async function all(store) { return (await db).getAll(store); }
export async function put(store, value) { return (await db).put(store, value); }
export async function remove(store, id) { return (await db).delete(store, id); }
export async function clearStore(store) { return (await db).clear(store); }
export async function get(store, id) { return (await db).get(store, id); }
