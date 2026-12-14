import React, { useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import * as XLSX from "xlsx";
import mammoth from "mammoth";
import JSZip from "jszip";
import {
  ChevronLeft, ChevronRight, ZoomIn, ZoomOut, RotateCcw,
  FileSpreadsheet, FileText, Image as ImageIcon, ExternalLink, Presentation
} from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.mjs",
  import.meta.url
).toString();

function colLabel(idx) {
  let s = "";
  let n = idx + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function CustomPdfViewer({ fileBlob }) {
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const containerRef = useRef(null);
  const canvasRefs = useRef([]);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc = null;
    setLoading(true);
    setError("");
    fileBlob
      .arrayBuffer()
      .then((data) => pdfjsLib.getDocument({ data }).promise)
      .then((doc) => {
        if (cancelled) {
          doc.destroy();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error("PDF preview error:", err);
          setError("Could not render this PDF file.");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
      if (loadedDoc) loadedDoc.destroy();
    };
  }, [fileBlob]);

  useEffect(() => {
    if (!pdfDoc || !numPages) return;
    let cancelled = false;

    const renderPages = async () => {
      const containerW = containerRef.current?.clientWidth || 820;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        if (cancelled) return;
        const page = await pdfDoc.getPage(pageNum);
        const canvas = canvasRefs.current[pageNum - 1];
        if (!canvas || cancelled) continue;

        const baseVp = page.getViewport({ scale: 1 });
        const fitScale = Math.max(0.5, (containerW - 48) / baseVp.width);
        const scale = Math.min(fitScale, 1.4) * zoom;
        const vp = page.getViewport({ scale });

        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        canvas.style.width = `${Math.floor(vp.width)}px`;
        canvas.style.height = `${Math.floor(vp.height)}px`;

        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
      }
    };

    renderPages();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, numPages, zoom]);

  const jumpToPage = (p) => {
    const target = Math.max(1, Math.min(numPages, p));
    setCurrentPage(target);
    const el = canvasRefs.current[target - 1]?.parentElement;
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleScroll = () => {
    const wrap = containerRef.current;
    if (!wrap || !numPages) return;
    const mid = wrap.scrollTop + wrap.clientHeight * 0.35;
    for (let i = 0; i < numPages; i++) {
      const card = canvasRefs.current[i]?.parentElement;
      if (!card) continue;
      if (card.offsetTop + card.offsetHeight >= mid) {
        setCurrentPage(i + 1);
        break;
      }
    }
  };

  if (loading) {
    return (
      <div className="preview-loading">
        <div className="loading-spinner" />
        <p>Rendering PDF pages…</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="preview-fallback">
        <FileText />
        <h3>PDF Preview Unavailable</h3>
        <p>{error}</p>
      </div>
    );
  }

  return (
    <div className="viewer-shell" onContextMenu={(e) => e.preventDefault()}>
      <div className="viewer-toolbar">
        <div className="viewer-tool-group">
          <span className="viewer-pill pdf-pill">PDF</span>
          <button
            type="button"
            className="viewer-btn"
            disabled={currentPage <= 1}
            onClick={() => jumpToPage(currentPage - 1)}
            title="Previous page"
          >
            <ChevronLeft />
          </button>
          <span className="viewer-page-info">
            Page <b>{currentPage}</b> of {numPages}
          </span>
          <button
            type="button"
            className="viewer-btn"
            disabled={currentPage >= numPages}
            onClick={() => jumpToPage(currentPage + 1)}
            title="Next page"
          >
            <ChevronRight />
          </button>
        </div>

        <div className="viewer-tool-group">
          <button
            type="button"
            className="viewer-btn"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            title="Zoom out"
          >
            <ZoomOut />
          </button>
          <span className="viewer-zoom-label">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="viewer-btn"
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            title="Zoom in"
          >
            <ZoomIn />
          </button>
          <button
            type="button"
            className="viewer-btn"
            onClick={() => setZoom(1.1)}
            title="Reset zoom"
          >
            <RotateCcw />
          </button>
        </div>
      </div>

      <div className="pdf-scroll-area" ref={containerRef} onScroll={handleScroll}>
        {Array.from({ length: numPages }, (_, idx) => (
          <div className="pdf-page-card" key={idx}>
            <canvas ref={(el) => (canvasRefs.current[idx] = el)} />
            <span className="pdf-page-num">Page {idx + 1}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const SHEET_ROW_H = 28;

function parseHexColor(rgb) {
  if (!rgb || typeof rgb !== "string") return "";
  const clean = rgb.replace(/^#/, "").trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean}`;
  if (/^[0-9a-fA-F]{8}$/.test(clean)) return `#${clean.slice(2)}`;
  return "";
}

function extractCellStyle(ws, r, c) {
  const addr = XLSX.utils.encode_cell({ r, c });
  const cell = ws?.[addr];
  const s = cell?.s;
  if (!s) return undefined;
  const style = {};
  const bg = parseHexColor(s.fill?.fgColor?.rgb || s.fgColor?.rgb);
  if (bg && bg.toLowerCase() !== "#ffffff" && bg.toLowerCase() !== "#000000") {
    style.backgroundColor = bg;
  }
  const fg = parseHexColor(s.font?.color?.rgb);
  if (fg) style.color = fg;
  if (s.font?.bold) style.fontWeight = 700;
  if (s.font?.italic) style.fontStyle = "italic";
  if (s.alignment?.horizontal) style.textAlign = s.alignment.horizontal;
  return Object.keys(style).length ? style : undefined;
}

export function ExcelSheetViewer({ fileBlob }) {
  const [sheets, setSheets] = useState(null);
  const [sheetStyles, setSheetStyles] = useState({});
  const [sheetNames, setSheetNames] = useState([]);
  const [activeSheet, setActiveSheet] = useState("");
  const [selectedCell, setSelectedCell] = useState({ r: 0, c: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(600);
  const wrapRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fileBlob
      .arrayBuffer()
      .then((buffer) => {
        if (cancelled) return;
        const wb = XLSX.read(buffer, { type: "array", cellStyles: true });
        const parsed = {};
        const stylesMap = {};
        wb.SheetNames.forEach((name) => {
          const ws = wb.Sheets[name];
          const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
          parsed[name] = rows;
          stylesMap[name] = ws;
        });
        setSheets(parsed);
        setSheetStyles(stylesMap);
        setSheetNames(wb.SheetNames);
        setActiveSheet(wb.SheetNames[0] || "");
        setSelectedCell({ r: 0, c: 0 });
        setScrollTop(0);
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error("Excel preview error:", err);
          setError("Failed to load spreadsheet.");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fileBlob]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const updateH = () => setViewH(el.clientHeight || 600);
    updateH();
    const ro = new ResizeObserver(updateH);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, activeSheet]);

  const grid = useMemo(() => {
    const raw = sheets?.[activeSheet] || [];
    const maxDataCols = raw.reduce((m, row) => Math.max(m, row.length), 0);
    const cols = Math.max(10, maxDataCols);
    const rows = Math.max(25, raw.length);
    return { raw, rows, cols };
  }, [sheets, activeSheet]);

  if (loading) {
    return (
      <div className="preview-loading">
        <div className="loading-spinner" />
        <p>Loading spreadsheet…</p>
      </div>
    );
  }
  if (error || !sheets) {
    return (
      <div className="preview-fallback">
        <FileSpreadsheet />
        <h3>Spreadsheet Preview Unavailable</h3>
        <p>{error || "Could not parse this workbook."}</p>
      </div>
    );
  }

  const activeVal = grid.raw[selectedCell.r]?.[selectedCell.c] ?? "";
  const cellRef = `${colLabel(selectedCell.c)}${selectedCell.r + 1}`;
  const overscan = 12;
  const startRow = Math.max(0, Math.floor(scrollTop / SHEET_ROW_H) - overscan);
  const endRow = Math.min(grid.rows, Math.ceil((scrollTop + viewH) / SHEET_ROW_H) + overscan);
  const topPad = startRow * SHEET_ROW_H;
  const bottomPad = Math.max(0, (grid.rows - endRow) * SHEET_ROW_H);

  return (
    <div className="viewer-shell sheets-shell" onContextMenu={(e) => e.preventDefault()}>
      {/* Google Sheets–style formula/cell bar */}
      <div className="sheets-fx-bar">
        <span className="viewer-pill sheets-pill">SHEETS</span>
        <span className="sheets-cell-ref">{cellRef}</span>
        <span className="sheets-fx-label">fx</span>
        <div className="sheets-fx-value" title={String(activeVal)}>
          {String(activeVal) || <span className="muted-cell">Empty cell</span>}
        </div>
      </div>

      {/* Virtualized smooth scrolling grid */}
      <div
        className="sheets-grid-wrap"
        ref={wrapRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <table className="sheets-table">
          <thead>
            <tr>
              <th className="sheets-corner" />
              {Array.from({ length: grid.cols }, (_, c) => (
                <th
                  key={c}
                  className={selectedCell.c === c ? "col-active" : ""}
                >
                  {colLabel(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {topPad > 0 && (
              <tr className="sheets-spacer" aria-hidden="true">
                <td colSpan={grid.cols + 1} style={{ height: topPad, padding: 0, border: 0 }} />
              </tr>
            )}
            {Array.from({ length: endRow - startRow }, (_, offset) => {
              const r = startRow + offset;
              const rowData = grid.raw[r] || [];
              return (
                <tr key={r} style={{ height: SHEET_ROW_H }}>
                  <th className={"sheets-row-num " + (selectedCell.r === r ? "row-active" : "")}>
                    {r + 1}
                  </th>
                  {Array.from({ length: grid.cols }, (_, c) => {
                    const val = rowData[c] ?? "";
                    const isSel = selectedCell.r === r && selectedCell.c === c;
                    const isHeaderRow = r === 0 && val !== "";
                    const cellStyle = extractCellStyle(sheetStyles[activeSheet], r, c);
                    return (
                      <td
                        key={c}
                        style={cellStyle}
                        className={
                          (isSel ? "cell-selected " : "") +
                          (isHeaderRow ? "cell-header-hint" : "")
                        }
                        onClick={() => setSelectedCell({ r, c })}
                      >
                        {val !== "" ? String(val) : ""}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {bottomPad > 0 && (
              <tr className="sheets-spacer" aria-hidden="true">
                <td colSpan={grid.cols + 1} style={{ height: bottomPad, padding: 0, border: 0 }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Bottom sheet tabs bar */}
      <div className="sheets-tabs-bar">
        {sheetNames.map((name) => (
          <button
            key={name}
            type="button"
            className={"sheet-tab " + (activeSheet === name ? "active" : "")}
            onClick={() => {
              setActiveSheet(name);
              setSelectedCell({ r: 0, c: 0 });
              setScrollTop(0);
              if (wrapRef.current) wrapRef.current.scrollTop = 0;
            }}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DocxPaperViewer({ fileBlob, fallbackText = "" }) {
  const [html, setHtml] = useState("");
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fileBlob
      .arrayBuffer()
      .then((arrayBuffer) => mammoth.convertToHtml({ arrayBuffer }))
      .then((res) => {
        if (!cancelled) {
          setHtml(res.value || (fallbackText ? `<pre>${fallbackText}</pre>` : "<p>Empty document.</p>"));
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHtml("<p>Failed to load document content. This may not be a valid DOCX file.</p>");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fileBlob, fallbackText]);

  if (loading) {
    return (
      <div className="preview-loading">
        <div className="loading-spinner" />
        <p>Loading document…</p>
      </div>
    );
  }

  return (
    <div className="viewer-shell" onContextMenu={(e) => e.preventDefault()}>
      <div className="viewer-toolbar">
        <div className="viewer-tool-group">
          <span className="viewer-pill docs-pill">DOCS</span>
          <span className="viewer-page-info">Read-only Document View</span>
        </div>
        <div className="viewer-tool-group">
          <button
            type="button"
            className="viewer-btn"
            onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.1).toFixed(2)))}
            title="Zoom out"
          >
            <ZoomOut />
          </button>
          <span className="viewer-zoom-label">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="viewer-btn"
            onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}
            title="Zoom in"
          >
            <ZoomIn />
          </button>
          <button type="button" className="viewer-btn" onClick={() => setZoom(1)} title="Reset zoom">
            <RotateCcw />
          </button>
        </div>
      </div>

      <div className="docs-scroll-area">
        <div
          className="docs-paper"
          style={{ fontSize: `${14 * zoom}px` }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
}

export function ImageViewer({ url, title }) {
  const [zoom, setZoom] = useState(1);
  return (
    <div className="viewer-shell" onContextMenu={(e) => e.preventDefault()}>
      <div className="viewer-toolbar">
        <div className="viewer-tool-group">
          <span className="viewer-pill img-pill">IMAGE</span>
          <span className="viewer-page-info">{title}</span>
        </div>
        <div className="viewer-tool-group">
          <button
            type="button"
            className="viewer-btn"
            onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.2).toFixed(2)))}
            title="Zoom out"
          >
            <ZoomOut />
          </button>
          <span className="viewer-zoom-label">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="viewer-btn"
            onClick={() => setZoom((z) => Math.min(3, +(z + 0.2).toFixed(2)))}
            title="Zoom in"
          >
            <ZoomIn />
          </button>
          <button type="button" className="viewer-btn" onClick={() => setZoom(1)} title="Reset zoom">
            <RotateCcw />
          </button>
        </div>
      </div>
      <div className="image-scroll-area">
        <img
          src={url}
          alt={title}
          draggable={false}
          style={{ transform: `scale(${zoom})`, transformOrigin: "center center" }}
        />
      </div>
    </div>
  );
}

export function TextPaperViewer({ text, fileBlob }) {
  const [content, setContent] = useState(text || "");
  useEffect(() => {
    if (text) { setContent(text); return; }
    if (!fileBlob) return;
    let cancelled = false;
    fileBlob.text().then(t => { if (!cancelled) setContent(t); }).catch(() => {});
    return () => { cancelled = true; };
  }, [text, fileBlob]);

  return (
    <div className="viewer-shell" onContextMenu={(e) => e.preventDefault()}>
      <div className="viewer-toolbar">
        <div className="viewer-tool-group">
          <span className="viewer-pill docs-pill">TEXT</span>
          <span className="viewer-page-info">Read-only View</span>
        </div>
      </div>
      <div className="docs-scroll-area">
        <pre className="docs-paper text-paper">{content || "Empty text file."}</pre>
      </div>
    </div>
  );
}

export function PptxSlideViewer({ fileBlob, fallbackText = "" }) {
  const [slides, setSlides] = useState([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const mediaUrlsRef = useRef([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    mediaUrlsRef.current.forEach(u => URL.revokeObjectURL(u));
    mediaUrlsRef.current = [];

    const parseSlides = async () => {
      const buf = await fileBlob.arrayBuffer();
      let zip;
      try {
        zip = await JSZip.loadAsync(buf);
      } catch {
        // Legacy binary .ppt fallback: extract readable text runs
        const bytes = new Uint8Array(buf);
        let ascii = "";
        for (let i = 0; i < bytes.length; i++) {
          const b = bytes[i];
          if ((b >= 32 && b <= 126) || b === 10 || b === 13) ascii += String.fromCharCode(b);
          else ascii += " ";
        }
        const lines = ascii
          .split(/[\r\n]+/)
          .map(s => s.replace(/\s+/g, " ").trim())
          .filter(s => s.length >= 4 && /[a-zA-Z]{2,}/.test(s))
          .slice(0, 120);
        if (!cancelled) {
          setSlides([{
            title: "Legacy PowerPoint (.ppt)",
            blocks: lines.length ? lines : [fallbackText || "Legacy binary .ppt preview. Convert to .pptx for full slide rendering."],
            tables: [],
            images: [],
            notes: ""
          }]);
          setActive(0);
          setLoading(false);
        }
        return;
      }

      const slidePaths = Object.keys(zip.files)
        .filter(p => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
        .sort((a, b) => {
          const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
          const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
          return na - nb;
        });

      const parser = new DOMParser();
      const parsedSlides = [];

      for (let i = 0; i < slidePaths.length; i++) {
        const spPath = slidePaths[i];
        const slideNum = spPath.match(/slide(\d+)\.xml/i)?.[1] || String(i + 1);
        const xml = await zip.files[spPath].async("string");
        const doc = parser.parseFromString(xml, "application/xml");

        // Extract images from slide relationships
        const images = [];
        const relsPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
        if (zip.files[relsPath]) {
          const relsXml = await zip.files[relsPath].async("string");
          const relDoc = parser.parseFromString(relsXml, "application/xml");
          const rels = Array.from(relDoc.getElementsByTagName("Relationship"));
          for (const rel of rels) {
            const target = rel.getAttribute("Target") || "";
            if (/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(target)) {
              const normPath = target.replace(/^\.\.\//, "ppt/");
              const mediaFile = zip.files[normPath];
              if (mediaFile) {
                const blob = await mediaFile.async("blob");
                const u = URL.createObjectURL(blob);
                mediaUrlsRef.current.push(u);
                images.push(u);
              }
            }
          }
        }

        // Extract tables
        const tables = [];
        const tblNodes = Array.from(doc.getElementsByTagNameNS("*", "tbl"));
        for (const tbl of tblNodes) {
          const rows = Array.from(tbl.getElementsByTagNameNS("*", "tr")).map(tr =>
            Array.from(tr.getElementsByTagNameNS("*", "tc")).map(tc =>
              Array.from(tc.getElementsByTagNameNS("*", "t")).map(t => t.textContent || "").join("")
            )
          );
          if (rows.length) tables.push(rows);
        }

        // Extract slide background color
        let bgColor = "";
        const bgEl = doc.getElementsByTagNameNS("*", "bg")[0];
        if (bgEl) {
          const clr = bgEl.getElementsByTagNameNS("*", "srgbClr")[0]?.getAttribute("val");
          if (clr) bgColor = parseHexColor(clr);
        }

        // Extract title & text blocks (with original text colors)
        let title = "";
        let titleColor = "";
        const blocks = [];
        const shapes = Array.from(doc.getElementsByTagNameNS("*", "sp"));
        for (const sp of shapes) {
          const ph = sp.getElementsByTagNameNS("*", "ph")[0];
          const phType = ph?.getAttribute("type") || "";
          const paras = Array.from(sp.getElementsByTagNameNS("*", "p"))
            .map(p => {
              const text = Array.from(p.getElementsByTagNameNS("*", "t")).map(t => t.textContent || "").join("").trim();
              const rPr = p.getElementsByTagNameNS("*", "rPr")[0];
              const clr = rPr?.getElementsByTagNameNS("*", "srgbClr")[0]?.getAttribute("val");
              return text ? { text, color: clr ? parseHexColor(clr) : "" } : null;
            })
            .filter(Boolean);
          if (!paras.length) continue;
          if (!title && (phType === "title" || phType === "ctrTitle")) {
            title = paras.map(x => x.text).join(" ");
            titleColor = paras[0]?.color || "";
          } else {
            blocks.push(...paras);
          }
        }
        if (!title && blocks.length) {
          const first = blocks.shift();
          title = first.text;
          titleColor = first.color;
        }

        // Speaker notes
        let notes = "";
        const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
        if (zip.files[notesPath]) {
          const nXml = await zip.files[notesPath].async("string");
          const nDoc = parser.parseFromString(nXml, "application/xml");
          notes = Array.from(nDoc.getElementsByTagNameNS("*", "t"))
            .map(t => t.textContent?.trim())
            .filter(Boolean)
            .join(" ");
        }

        parsedSlides.push({ title: title || `Slide ${i + 1}`, titleColor, bgColor, blocks, tables, images, notes });
      }

      if (!cancelled) {
        setSlides(parsedSlides.length ? parsedSlides : [{ title: "Empty Presentation", blocks: ["No slides found in this presentation."], tables: [], images: [], notes: "" }]);
        setActive(0);
        setLoading(false);
      }
    };

    parseSlides().catch(err => {
      if (!cancelled) {
        console.error("PPTX preview error:", err);
        setError("Could not render this presentation.");
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      mediaUrlsRef.current.forEach(u => URL.revokeObjectURL(u));
      mediaUrlsRef.current = [];
    };
  }, [fileBlob, fallbackText]);

  if (loading) {
    return (
      <div className="preview-loading">
        <div className="loading-spinner" />
        <p>Loading presentation slides…</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="preview-fallback">
        <Presentation />
        <h3>Presentation Preview Unavailable</h3>
        <p>{error}</p>
      </div>
    );
  }

  const current = slides[active] || slides[0];

  return (
    <div className="viewer-shell slides-shell" onContextMenu={(e) => e.preventDefault()}>
      <div className="viewer-toolbar">
        <div className="viewer-tool-group">
          <span className="viewer-pill slides-pill">SLIDES</span>
          <button
            type="button"
            className="viewer-btn"
            disabled={active <= 0}
            onClick={() => setActive(a => Math.max(0, a - 1))}
            title="Previous slide"
          >
            <ChevronLeft />
          </button>
          <span className="viewer-page-info">
            Slide <b>{active + 1}</b> of {slides.length}
          </span>
          <button
            type="button"
            className="viewer-btn"
            disabled={active >= slides.length - 1}
            onClick={() => setActive(a => Math.min(slides.length - 1, a + 1))}
            title="Next slide"
          >
            <ChevronRight />
          </button>
        </div>
        <span className="viewer-page-info">{current?.title}</span>
      </div>

      <div className="slides-workspace">
        <div className="slides-rail">
          {slides.map((s, idx) => (
            <button
              key={idx}
              type="button"
              className={"slide-thumb " + (idx === active ? "active" : "")}
              onClick={() => setActive(idx)}
            >
              <span className="slide-thumb-num">{idx + 1}</span>
              <span className="slide-thumb-title">{s.title}</span>
            </button>
          ))}
        </div>

        <div className="slides-stage-wrap">
          <div className="slide-canvas" style={current.bgColor ? { backgroundColor: current.bgColor } : undefined}>
            <h2 className="slide-title" style={current.titleColor ? { color: current.titleColor } : undefined}>{current.title}</h2>
            {current.blocks.length > 0 && (
              <ul className="slide-bullets">
                {current.blocks.map((b, i) => {
                  const text = typeof b === "string" ? b : b.text;
                  const color = typeof b === "string" ? undefined : (b.color || undefined);
                  return <li key={i} style={color ? { color } : undefined}>{text}</li>;
                })}
              </ul>
            )}
            {current.tables.map((tbl, ti) => (
              <div key={ti} className="slide-table-wrap">
                <table className="slide-table">
                  <tbody>
                    {tbl.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => ri === 0 ? <th key={ci}>{cell}</th> : <td key={ci}>{cell}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            {current.images.length > 0 && (
              <div className="slide-images">
                {current.images.map((src, ii) => <img key={ii} src={src} alt={`Slide ${active + 1} visual ${ii + 1}`} draggable={false} />)}
              </div>
            )}
          </div>

          {current.notes && (
            <div className="slide-notes">
              <b>Speaker Notes:</b> {current.notes}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function MediaViewer({ url, kind, title }) {
  return (
    <div className="viewer-shell" onContextMenu={(e) => e.preventDefault()}>
      <div className="viewer-toolbar">
        <div className="viewer-tool-group">
          <span className="viewer-pill img-pill">{kind.toUpperCase()}</span>
          <span className="viewer-page-info">{title}</span>
        </div>
      </div>
      <div className="image-scroll-area">
        {kind === "video" ? (
          <video
            src={url}
            controls
            controlsList="nodownload"
            disablePictureInPicture
            style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 8 }}
          />
        ) : (
          <audio src={url} controls controlsList="nodownload" style={{ width: "min(480px, 90%)" }} />
        )}
      </div>
    </div>
  );
}

export function UnsupportedViewer({ d }) {
  if (d.isLink) {
    return (
      <div className="preview-fallback">
        <ExternalLink />
        <h3>External link</h3>
        <p>This document is stored at an external link.</p>
        <a className="primary" href={d.linkUrl} target="_blank" rel="noreferrer">
          <ExternalLink /> Open Link
        </a>
      </div>
    );
  }
  return (
    <div className="preview-fallback">
      <ImageIcon />
      <h3>Preview not available</h3>
      <p>No in-browser viewer is available for this file format.</p>
    </div>
  );
}
