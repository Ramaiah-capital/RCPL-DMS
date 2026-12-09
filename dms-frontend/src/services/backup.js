import JSZip from "jszip";
import { all, clearStore, put } from "./db";

export async function exportBackup() {
  const zip = new JSZip();
  const docs = await all("documents");
  const folders = await all("folders");
  const categories = await all("categories");
  const tags = await all("tags");
  const settings = await all("settings");
  const auditLog = await all("auditLog");
  const manifest = { version: 2, exportedAt: new Date().toISOString(), documents: docs.map(d => ({...d, fileBlob: undefined})) };
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));
  zip.file("folders.json", JSON.stringify(folders, null, 2));
  zip.file("categories.json", JSON.stringify(categories, null, 2));
  zip.file("tags.json", JSON.stringify(tags, null, 2));
  zip.file("settings.json", JSON.stringify(settings, null, 2));
  zip.file("auditLog.json", JSON.stringify(auditLog, null, 2));
  const folder = zip.folder("files");
  for (const d of docs) if (d.fileBlob) folder.file(d.id + "_" + d.originalFilename, d.fileBlob);
  return zip.generateAsync({ type: "blob" });
}

export async function importBackup(file) {
  const zip = await JSZip.loadAsync(file);
  const manifest = JSON.parse(await zip.file("manifest.json").async("text"));
  const folders = JSON.parse(await zip.file("folders.json").async("text"));
  const categories = JSON.parse(await zip.file("categories.json").async("text"));
  const tags = JSON.parse(await zip.file("tags.json").async("text"));
  const settings = JSON.parse(await zip.file("settings.json").async("text"));
  for (const d of manifest.documents) {
    const entry = zip.file("files/" + d.id + "_" + d.originalFilename);
    if (entry) d.fileBlob = await entry.async("blob");
    await put("documents", d);
  }
  for (const x of folders) await put("folders", x);
  for (const x of categories) await put("categories", x);
  for (const x of tags) await put("tags", x);
  for (const x of settings) await put("settings", x);
  // Older backups do not contain the access log — restore those without failing.
  const auditEntry = zip.file("auditLog.json");
  if (auditEntry) for (const x of JSON.parse(await auditEntry.async("text"))) await put("auditLog", x);
}
