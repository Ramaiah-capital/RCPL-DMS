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
  if (sessionStorage.getItem("dms-seeded") === "1") return false;
  let changed = false;
  const [existingCats, existingFolders] = await Promise.all([all("categories"), all("folders")]);
  const catIds = new Set(existingCats.map(c => c.id));
  const missingCats = categoryDefs.filter(c => !catIds.has(c.id));
  if (missingCats.length) {
    changed = true;
    await Promise.all(missingCats.map(c => put("categories", c)));
  }

  if (!existingFolders.length) {
    changed = true;
    await Promise.all(folderDefs.map(([categoryId, name]) =>
      put("folders", {
        id: crypto.randomUUID(), name, categoryId,
        parentFolderId: null, description: "Default folder",
        createdAt: new Date().toISOString()
      })
    ));
  } else {
    const seededCategories = new Set(existingFolders.map(f => f.categoryId));
    const missingDefs = folderDefs.filter(([categoryId]) => !seededCategories.has(categoryId));
    if (missingDefs.length) {
      changed = true;
      await Promise.all(missingDefs.map(([categoryId, name]) =>
        put("folders", {
          id: crypto.randomUUID(), name, categoryId,
          parentFolderId: null, description: "Default folder",
          createdAt: new Date().toISOString()
        })
      ));
    }
  }
  sessionStorage.setItem("dms-seeded", "1");
  return changed;
}
