import { all, put, remove } from "./db";
import { extractText } from "./extraction";

export async function saveDocument({ file, metadata, onStatus }) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const record = {
    id, ...metadata, originalFilename:file.name, fileType:file.type || file.name.split(".").pop().toUpperCase(),
    fileSize:file.size, fileBlob:file, extractedText:"", processingStatus:"Uploading", uploadedAt:now, updatedAt:now
  };
  await put("documents", record);
  try {
    onStatus?.("Extracting Text...");
    record.extractedText = await extractText(file, p => onStatus?.("Processing " + Math.round(p*100) + "%"));
    record.processingStatus = "Completed ✓";
  } catch (e) {
    record.processingStatus = "Text Extraction Failed";
    record.extractionError = e.message;
  }
  record.updatedAt = new Date().toISOString();
  await put("documents", record);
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

export async function reprocessDocument(doc, onStatus) {
  try {
    onStatus?.("Extracting Text...");
    doc.extractedText = await extractText(new File([doc.fileBlob], doc.originalFilename, {type:doc.fileType}), p => onStatus?.("Processing " + Math.round(p*100) + "%"));
    doc.processingStatus = "Completed ✓";
  } catch (e) {
    doc.processingStatus = "Text Extraction Failed"; doc.extractionError = e.message;
  }
  doc.updatedAt = new Date().toISOString();
  await put("documents", doc);
  return doc;
}
export async function deleteDocument(id) { await remove("documents", id); }
