import { all, put } from "../services/db";

export const categoryDefs = [
  { id:"finance", name:"Finance", description:"Finance and board records" },
  { id:"bank", name:"Bank Details", description:"Internal bank documents" },
  { id:"rbi", name:"RBI Circulars", description:"Regulatory circulars" },
  { id:"other", name:"Other Documents", description:"Flexible internal documents" },
  { id:"suresh", name:"Suresh Folders", description:"Suresh's document folders" },
  { id:"agreement", name:"Agreement", description:"Agreements and contract documents" }
];

const folderDefs = [
  ["finance","Board Meetings"],["finance","Board Resolution"],["finance","Circulars"],["finance","Audited Finance Files"],
  ["bank","SBI"],["bank","IDFC"],["bank","BOB"],["bank","Karnataka Bank"],
  ["rbi","RBI Circulars"],["other","General Documents"],
  ["agreement","MOU"],["agreement","Lease Agreements"],["agreement","Service Agreements"],["agreement","Vendor Agreements"]
];

export async function initialize() {
  // Upsert all category definitions so new categories are always added
  for (const c of categoryDefs) await put("categories", c);

  const existingFolders = await all("folders");

  if (!existingFolders.length) {
    // Fresh install — seed all folders
    for (const [categoryId, name] of folderDefs) {
      await put("folders", {
        id: crypto.randomUUID(), name, categoryId,
        parentFolderId: null, description: "Default folder",
        createdAt: new Date().toISOString()
      });
    }
  } else {
    // Existing install — only seed folders for categories that have none yet
    // This ensures Agreement folders appear for users who already had data
    const seededCategories = new Set(existingFolders.map(f => f.categoryId));
    const missingDefs = folderDefs.filter(([categoryId]) => !seededCategories.has(categoryId));
    for (const [categoryId, name] of missingDefs) {
      await put("folders", {
        id: crypto.randomUUID(), name, categoryId,
        parentFolderId: null, description: "Default folder",
        createdAt: new Date().toISOString()
      });
    }
  }
}
