import * as XLSX from "xlsx";
import mammoth from "mammoth";
import * as pdfjsLib from "pdfjs-dist";
import Tesseract from "tesseract.js";
import JSZip from "jszip";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url).toString();

export async function extractPdfText(file, onProgress = () => {}) {
  const data = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  let text = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress(i / pdf.numPages);
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map(x => x.str).join(" ") + "\n";
  }
  return text.trim();
}

export async function ocrImage(file, onProgress = () => {}) {
  const result = await Tesseract.recognize(file, "eng", {
    logger: m => m.progress != null && onProgress(m.progress)
  });
  return result.data.text || "";
}

export async function extractDocxText(file) {
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return result.value || "";
}

export async function extractExcelText(file) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  return wb.SheetNames.map(name => {
    const ws = wb.Sheets[name];
    return `Sheet: ${name}\n${XLSX.utils.sheet_to_csv(ws)}`;
  }).join("\n\n");
}

export async function extractPptxText(file) {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slidePaths = Object.keys(zip.files)
    .filter(p => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
      return na - nb;
    });
  const parser = new DOMParser();
  const out = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const xml = await zip.files[slidePaths[i]].async("string");
    const doc = parser.parseFromString(xml, "application/xml");
    const texts = Array.from(doc.getElementsByTagNameNS("*", "t"))
      .map(el => el.textContent?.trim())
      .filter(Boolean);
    if (texts.length) out.push(`Slide ${i + 1}\n${texts.join(" ")}`);
  }
  return out.join("\n\n");
}

const TEXT_EXTS = new Set(["txt", "md", "json", "xml", "html", "htm", "css", "js", "ts", "jsx", "tsx", "log", "yaml", "yml", "ini", "svg", "rtf"]);

export async function extractText(file, onProgress) {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return extractPdfText(file, onProgress);
  if (["jpg", "jpeg", "png", "webp", "bmp"].includes(ext)) return ocrImage(file, onProgress);
  if (ext === "docx") return extractDocxText(file);
  if (["xls", "xlsx", "xlsm", "xlsb", "ods", "csv", "tsv"].includes(ext)) return extractExcelText(file);
  if (ext === "pptx") return extractPptxText(file);
  if (TEXT_EXTS.has(ext) || file.type?.startsWith("text/")) return (await file.text()).slice(0, 200000);
  return "";
}
