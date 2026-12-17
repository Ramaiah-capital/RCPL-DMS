import { all, get, getLocalOnly, put, putLocalOnly, remove } from "./db";
import { extractText } from "./extraction";
import { supabase, isSupabaseConfigured, STORAGE_BUCKET } from "./supabase";

function buildStoragePath(id, file, metadata) {
  const safeName = (file.name || "file").replace(/[^a-zA-Z0-9._-]+/g, "_");
  const cat = metadata?.categoryId || "general";
  const fld = metadata?.subfolderId || metadata?.folderId || "root";
  return `${cat}/${fld}/${id}-${safeName}`;
}

export async function saveDocument({ file, metadata, onStatus }) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const record = {
    id, ...metadata, originalFilename:file.name, fileType:file.type || file.name.split(".").pop().toUpperCase(),
    fileSize:file.size, fileBlob:file, extractedText:"", processingStatus:"Uploading", uploadedAt:now, updatedAt:now
  };

  onStatus?.("Uploading file…");
  if (isSupabaseConfigured && supabase) {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) {
      throw new Error("Supabase session is not active. Please log out and sign in again.");
    }
    const storagePath = buildStoragePath(id, file, metadata);
    const { error } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(storagePath, file, {
        upsert: false,
        contentType: file.type || undefined,
      });
    if (error) {
      throw new Error(`Supabase Storage (${STORAGE_BUCKET}): ${error.message}`);
    }
    record.storageBucket = STORAGE_BUCKET;
    record.storagePath = storagePath;
  }

  await put("documents", record);
  await new Promise(r => setTimeout(r, 300));
  try {
    onStatus?.("Extracting Text…");
    record.extractedText = await extractText(file, p => onStatus?.("Processing " + Math.round(p*100) + "%"));
    record.processingStatus = "Completed ✓";
  } catch (e) {
    record.processingStatus = "Text Extraction Failed";
    record.extractionError = e.message;
  }
  onStatus?.("Saving to workspace… 100%");
  record.updatedAt = new Date().toISOString();
  await put("documents", record);
  await new Promise(r => setTimeout(r, 200));
  return record;
}

// Save an external link (Drive, image URL, etc.) as a document record — no file blob, no OCR
export async function saveLinkDocument({ metadata }) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const record = {
    id, ...metadata, isLink:true, fileBlob:null, fileSize:0,
    extractedText:"", processingStatus:"Linked", uploadedAt:now, updatedAt:now
  };
  await put("documents", record);
  return record;
}

export async function loadDocumentBlob(doc) {
  if (doc?.fileBlob) return doc.fileBlob;
  if (doc?.id) {
    try {
      const local = await getLocalOnly("documents", doc.id);
      if (local?.fileBlob) return local.fileBlob;
    } catch {}
  }
  if (!doc?.storagePath || !isSupabaseConfigured || !supabase) return null;
  const { data, error } = await supabase.storage
    .from(doc.storageBucket || STORAGE_BUCKET)
    .download(doc.storagePath);
  if (error) throw new Error(`Could not load file from Supabase Storage: ${error.message}`);
  try {
    await putLocalOnly("documents", { ...doc, fileBlob: data });
  } catch {}
  return data;
}

export async function reprocessDocument(doc, onStatus) {
  try {
    onStatus?.("Extracting Text...");
    const blob = await loadDocumentBlob(doc);
    if (!blob) throw new Error("File binary is not available.");
    doc.extractedText = await extractText(new File([blob], doc.originalFilename, {type:doc.fileType}), p => onStatus?.("Processing " + Math.round(p*100) + "%"));
    doc.processingStatus = "Completed ✓";
  } catch (e) {
    doc.processingStatus = "Text Extraction Failed"; doc.extractionError = e.message;
  }
  doc.updatedAt = new Date().toISOString();
  await put("documents", doc);
  return doc;
}
export async function deleteDocument(id) {
  if (isSupabaseConfigured && supabase) {
    try {
      const doc = await get("documents", id);
      if (doc?.storagePath) {
        await supabase.storage
          .from(doc.storageBucket || STORAGE_BUCKET)
          .remove([doc.storagePath]);
      }
    } catch (e) {
      console.warn("Could not remove file from Supabase Storage:", e);
    }
  }
  await remove("documents", id);
}
