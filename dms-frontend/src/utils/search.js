// Fast, cached, typo-tolerant & separator-agnostic search for DMS documents.

export function normalizeText(str) {
  return (str || "")
    .toLowerCase()
    .replace(/[-_./\\(),:[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function compactText(str) {
  return (str || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function tokenize(str) {
  const norm = normalizeText(str);
  return norm ? norm.split(" ") : [];
}

// Fast 1D-buffer Damerau-Levenshtein distance with length-diff early exit
export function editDistance(a, b, maxLimit = 3) {
  const la = a.length;
  const lb = b.length;
  if (a === b) return 0;
  if (Math.abs(la - lb) > maxLimit) return maxLimit + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev2 = new Array(lb + 1);
  let prev = new Array(lb + 1);
  let curr = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const bj = b.charCodeAt(j - 1);
      const cost = ai === bj ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === bj) {
        val = Math.min(val, prev2[j - 2] + 1);
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxLimit) return maxLimit + 1;
    const tmp = prev2;
    prev2 = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb];
}

function maxEditsFor(len) {
  if (len <= 2) return 0;
  if (len <= 4) return 1;
  if (len <= 8) return 2;
  return 3;
}

// Cache pre-tokenized document fields so typing is O(1) per doc for tokenization
const docIndexCache = new WeakMap();

function getDocIndex(doc, folderName = "") {
  let cached = docIndexCache.get(doc);
  if (cached && cached.folderName === folderName && cached.updatedAt === doc.updatedAt && cached.documentName === doc.documentName) {
    return cached;
  }

  const rawName = `${doc.documentName || ""} ${doc.originalFilename || ""}`;
  const rawMeta = [
    (doc.tags || []).join(" "),
    doc.agreementType,
    doc.partyToAgreement,
    doc.applicationStartDate,
    doc.applicationEndDate,
    doc.documentDate,
    doc.categoryId,
    folderName,
    doc.linkUrl,
    doc.linkType,
  ]
    .filter(Boolean)
    .join(" ");

  const rawBody = doc.extractedText || "";
  const normBody = normalizeText(rawBody);
  const bodyTokens = normBody ? normBody.split(" ") : [];

  cached = {
    folderName,
    updatedAt: doc.updatedAt,
    documentName: doc.documentName,
    normName: normalizeText(rawName),
    compName: compactText(rawName),
    nameTokens: tokenize(rawName),
    normMeta: normalizeText(rawMeta),
    compMeta: compactText(rawMeta),
    metaTokens: tokenize(rawMeta),
    normBody,
    bodyTokenSet: new Set(bodyTokens),
  };
  docIndexCache.set(doc, cached);
  return cached;
}

function scoreTokenAgainstShortField(qt, fieldNorm, fieldCompact, fieldTokens, weight) {
  if (!fieldNorm) return 0;

  if (fieldTokens.includes(qt)) return 30 * weight;

  for (const ft of fieldTokens) {
    if (ft.startsWith(qt)) return 24 * weight;
    if (ft.length >= 4 && qt.startsWith(ft)) return 18 * weight;
  }
  if (fieldNorm.includes(qt) || (qt.length >= 3 && fieldCompact.includes(qt))) {
    return 20 * weight;
  }

  const limit = maxEditsFor(qt.length);
  if (limit === 0) return 0;

  let best = 0;
  for (const ft of fieldTokens) {
    if (ft.length < 2) continue;
    const d = editDistance(qt, ft, limit);
    if (d <= limit) {
      const s = (18 - d * 4) * weight;
      if (s > best) best = s;
    }
    if (ft.length > qt.length + 1 && qt.length >= 4) {
      const prefix = ft.slice(0, qt.length);
      const pd = editDistance(qt, prefix, Math.min(limit, 2));
      if (pd <= Math.min(limit, 2)) {
        const s = (14 - pd * 4) * weight;
        if (s > best) best = s;
      }
    }
  }
  return best;
}

function scoreTokenAgainstBody(qt, idx) {
  if (!idx.normBody) return 0;
  if (idx.bodyTokenSet.has(qt)) return 22;
  if (qt.length >= 3 && idx.normBody.includes(qt)) return 14;
  return 0;
}

export function scoreDocument(doc, rawQuery, folderName = "") {
  const normQ = normalizeText(rawQuery);
  const compQ = compactText(rawQuery);
  const qTokens = tokenize(rawQuery);
  if (!qTokens.length) return 1;

  const idx = getDocIndex(doc, folderName);
  let total = 0;

  if (idx.normName === normQ || (compQ && idx.compName === compQ)) total += 120;
  else if (idx.normName.startsWith(normQ) || (compQ && idx.compName.startsWith(compQ))) total += 90;
  else if (idx.normName.includes(normQ) || (compQ.length >= 3 && idx.compName.includes(compQ))) total += 65;

  let matchedTokens = 0;
  let hasTitleOrMetaMatch = false;
  for (const qt of qTokens) {
    const sName = scoreTokenAgainstShortField(qt, idx.normName, idx.compName, idx.nameTokens, 3);
    const sMeta = scoreTokenAgainstShortField(qt, idx.normMeta, idx.compMeta, idx.metaTokens, 2);
    const sBody = scoreTokenAgainstBody(qt, idx);
    if (sName > 0 || sMeta > 0) hasTitleOrMetaMatch = true;
    const best = Math.max(sName, sMeta, sBody);
    if (best > 0) {
      matchedTokens++;
      total += best;
    }
  }

  if (matchedTokens === 0) return 0;

  // For multi-word queries, require either >= 50% token match or a direct title/meta match
  const minRequired = qTokens.length === 1 ? 1 : Math.ceil(qTokens.length * 0.5);
  if (matchedTokens < minRequired && !hasTitleOrMetaMatch) return 0;

  if (matchedTokens === qTokens.length) total += 50;
  return total;
}

export function searchDocuments(docs, rawQuery, folders = []) {
  const q = (rawQuery || "").trim();
  if (!q) return docs;

  const folderMap = new Map(folders.map(f => [f.id, f.name]));
  const scored = [];
  for (const d of docs) {
    const fname = folderMap.get(d.subfolderId || d.folderId) || "";
    const score = scoreDocument(d, q, fname);
    if (score > 0) scored.push({ doc: d, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map(x => x.doc);
}
