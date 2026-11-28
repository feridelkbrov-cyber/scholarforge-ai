"use client";
import React, { useState, useRef } from "react";
import mammoth from "mammoth";
import JSZip from "jszip";
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import {
  FileText,
  Sparkles,
  ShieldCheck,
  Copy,
  Download,
  Check,
  BookOpen,
  Code2,
  Upload,
  FileCheck2,
} from "lucide-react";

const JOURNAL_SPECS = {
  "Azərbaycan AAK Dissertasiya Standartı": {
    font: "Times New Roman",
    bodySizeHalfPt: "28", // 14pt
    headingSizeHalfPt: "30", // 15pt
    lineSpacing: "360", // 1.5 sətir aralığı
    firstLineIndent: "708", // 1.25 sm abzas başı
    margins: { top: "1134", bottom: "1134", left: "1701", right: "567" },
  },
  "Q1 IEEE Transactions": {
    font: "Times New Roman",
    bodySizeHalfPt: "20", // 10pt
    headingSizeHalfPt: "22", // 11pt
    lineSpacing: "240",
    firstLineIndent: "283",
    margins: { top: "1080", bottom: "1440", left: "936", right: "936" },
  },
  "Q1 Elsevier (ScienceDirect)": {
    font: "Times New Roman",
    bodySizeHalfPt: "24", // 12pt
    headingSizeHalfPt: "28", // 14pt
    lineSpacing: "360",
    firstLineIndent: "567",
    margins: { top: "1440", bottom: "1440", left: "1440", right: "1440" },
  },
  "Q2 Springer Nature": {
    font: "Times New Roman",
    bodySizeHalfPt: "22", // 11pt
    headingSizeHalfPt: "26", // 13pt
    lineSpacing: "276",
    firstLineIndent: "425",
    margins: { top: "1440", bottom: "1440", left: "1440", right: "1440" },
  },
};

export default function ScholarForgePage() {
  const [inputText, setInputText] = useState("");
  const [fileName, setFileName] = useState("");
  const [originalBuffer, setOriginalBuffer] = useState(null);
  const [paragraphList, setParagraphList] = useState([]);
  const [journal, setJournal] = useState("Q1 IEEE Transactions");
  const [citationStyle, setCitationStyle] = useState("IEEE [1]");
  const [humanizeLevel, setHumanizeLevel] = useState("Maksimum (Turnitin/GPTZero Keçidi)");
  const [language, setLanguage] = useState("Akademik İngilis dili");
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [readingDocx, setReadingDocx] = useState(false);
  const [result, setResult] = useState(null);
  const [activeTab, setActiveTab] = useState("article");
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef(null);

  const formatScore = (val) => {
    if (!val && val !== 0) return 95;
    return val <= 1 ? Math.round(val * 100) : Math.round(val);
  };

  const isInsideTextBox = (node) => {
    let parent = node.parentNode;
    while (parent) {
      if (parent.nodeName === "w:txbxContent") return true;
      parent = parent.parentNode;
    }
    return false;
  };

  const isInsideTable = (node) => {
    let parent = node.parentNode;
    while (parent) {
      if (parent.nodeName === "w:tbl") return true;
      parent = parent.parentNode;
    }
    return false;
  };

  const splitArrayIntoChunks = (arr, maxChars = 1500) => {
    const chunks = [];
    let current = [];
    let currentLen = 0;

    for (const item of arr) {
      if (currentLen + item.length > maxChars && current.length > 0) {
        chunks.push(current);
        current = [item];
        currentLen = item.length;
      } else {
        current.push(item);
        currentLen += item.length;
      }
    }
    if (current.length > 0) chunks.push(current);
    return chunks;
  };

  const handleDocxUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith(".docx")) {
      alert("Zəhmət olmasa yalnız .docx formatında Word faylı seçin.");
      return;
    }

    setReadingDocx(true);
    setFileName(file.name);

    try {
      const arrayBuffer = await file.arrayBuffer();
      setOriginalBuffer(arrayBuffer);

      const zip = await JSZip.loadAsync(arrayBuffer);
      const docXmlFile = zip.file("word/document.xml");

      if (docXmlFile) {
        const xmlText = await docXmlFile.async("string");
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlText, "application/xml");
        const paragraphs = Array.from(xmlDoc.getElementsByTagName("w:p"));

        const extracted = [];

        for (const p of paragraphs) {
          if (isInsideTable(p) || isInsideTextBox(p)) continue;

          const tNodes = Array.from(p.getElementsByTagName("w:t")).filter(
            (t) => !isInsideTextBox(t)
          );
          const text = tNodes.map((t) => t.textContent).join("").trim();
          if (text.length > 0) {
            extracted.push(text);
          }
        }

        if (extracted.length === 0) {
          alert("Faylın içində oxuna bilən mətn tapılmadı.");
        } else {
          setParagraphList(extracted);
          setInputText(extracted.join("\n\n"));
        }
      } else {
        const extracted = await mammoth.extractRawText({ arrayBuffer });
        const lines = extracted.value.split(/\n+/).filter((l) => l.trim());
        setParagraphList(lines);
        setInputText(lines.join("\n\n"));
      }
    } catch (err) {
      alert("Word faylı oxunarkən xəta baş verdi.");
    } finally {
      setReadingDocx(false);
      e.target.value = "";
    }
  };

  const handleTransform = async () => {
    if (!inputText.trim()) return;
    setLoading(true);
    setResult(null);

    const sourceArray =
      paragraphList.length > 0
        ? paragraphList
        : inputText.split(/\n+/).filter((l) => l.trim());

    const chunks = splitArrayIntoChunks(sourceArray, 1500);
    let allTranslatedParagraphs = [];
    let combinedRefs = [];
    let combinedLatex = [];
    let combinedBibtex = [];
    let lastAudit = null;

    const translateBatch = async (batch, label) => {
      for (let attempt = 1; attempt <= 3; attempt++) {
        setProgressText(
          attempt === 1 ? label : `${label} (Yenidən yoxlanılır ${attempt}/3)...`
        );

        const res = await fetch("/api/transform", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paragraphs: batch,
            journal,
            citationStyle,
            humanizeLevel,
            language,
          }),
        });

        const rawText = await res.text();
        let parsed;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = { error: `Server cavab vermədi (Status ${res.status})` };
        }

        if (res.ok && !parsed.error && Array.isArray(parsed.translatedParagraphs)) {
          return parsed;
        }

        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 2000));
        } else {
          throw new Error(parsed.error || `Server xətası: ${res.status}`);
        }
      }
    };

    try {
      for (let i = 0; i < chunks.length; i++) {
        const data = await translateBatch(
          chunks[i],
          `Hissə ${i + 1} / ${chunks.length} tərcümə və redaktə edilir...`
        );

        const chunkTranslated = data.translatedParagraphs;
        for (let idx = 0; idx < chunks[i].length; idx++) {
          let tr = chunkTranslated[idx] ? String(chunkTranslated[idx]).trim() : "";
          if (!tr || tr.toLowerCase() === chunks[i][idx].toLowerCase()) {
            const singleData = await translateBatch(
              [chunks[i][idx]],
              `Hissə ${i + 1} (${idx + 1}-ci abzas tamamlanır)...`
            );
            tr = singleData.translatedParagraphs?.[0]
              ? String(singleData.translatedParagraphs[0]).trim()
              : chunks[i][idx];
          }
          allTranslatedParagraphs.push(tr);
        }

        if (Array.isArray(data.references)) combinedRefs.push(...data.references);
        if (data.latexCode) combinedLatex.push(data.latexCode);
        if (data.bibtex) combinedBibtex.push(data.bibtex);
        if (data.audit) lastAudit = data.audit;
      }

      setResult({
        translatedParagraphs: allTranslatedParagraphs,
        transformedText: allTranslatedParagraphs.join("\n\n"),
        references: [...new Set(combinedRefs)],
        latexCode: combinedLatex.join("\n\n"),
        bibtex: combinedBibtex.join("\n\n"),
        audit: lastAudit,
      });
    } catch (err) {
      alert(err.message);
    } finally {
      setLoading(false);
      setProgressText("");
    }
  };

  const downloadAsDocx = async () => {
    if (!result) return;

    const spec = JOURNAL_SPECS[journal] || JOURNAL_SPECS["Q1 IEEE Transactions"];
    const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const WP_NS = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
    const translatedList = result.translatedParagraphs || [];

    let blob;

    if (originalBuffer) {
      try {
        const zip = await JSZip.loadAsync(originalBuffer);
        const docXmlFile = zip.file("word/document.xml");

        if (docXmlFile) {
          const xmlText = await docXmlFile.async("string");
          const parser = new DOMParser();
          const xmlDoc = parser.parseFromString(xmlText, "application/xml");

          const sectPr = xmlDoc.getElementsByTagName("w:sectPr")[0];
          if (sectPr) {
            let pgMar = sectPr.getElementsByTagName("w:pgMar")[0];
            if (!pgMar) {
              pgMar = xmlDoc.createElementNS(W_NS, "w:pgMar");
              sectPr.appendChild(pgMar);
            }
            pgMar.setAttribute("w:top", spec.margins.top);
            pgMar.setAttribute("w:bottom", spec.margins.bottom);
            pgMar.setAttribute("w:left", spec.margins.left);
            pgMar.setAttribute("w:right", spec.margins.right);
          }

          const anchors = Array.from(xmlDoc.getElementsByTagName("wp:anchor"));
          for (const anchor of anchors) {
            const inline = xmlDoc.createElementNS(WP_NS, "wp:inline");
            for (const attr of Array.from(anchor.attributes)) {
              if (["distT", "distB", "distL", "distR"].includes(attr.name)) {
                inline.setAttribute(attr.name, attr.value);
              }
            }
            const allowedTags = ["wp:extent", "wp:effectExtent", "wp:docPr", "wp:cNvGraphicFramePr", "a:graphic"];
            for (const child of Array.from(anchor.childNodes)) {
              if (allowedTags.includes(child.nodeName)) {
                inline.appendChild(child.cloneNode(true));
              }
            }
            anchor.parentNode.replaceChild(inline, anchor);
          }

          // Şəkil qutularının içindəki dublikat mətnləri təmizlə ki, yazı iki dəfə görünməsin
          const textBoxes = Array.from(xmlDoc.getElementsByTagName("w:txbxContent"));
          for (const tb of textBoxes) {
            if (tb.parentNode) tb.parentNode.removeChild(tb);
          }

          const paragraphs = Array.from(xmlDoc.getElementsByTagName("w:p"));
          let pIndex = 0;

          for (const p of paragraphs) {
            if (isInsideTable(p) || isInsideTextBox(p)) continue;

            const hasDrawing =
              p.getElementsByTagName("w:drawing").length > 0 ||
              p.getElementsByTagName("w:pict").length > 0;

            const tNodes = Array.from(p.getElementsByTagName("w:t")).filter(
              (t) => !isInsideTextBox(t)
            );
            const fullText = tNodes.map((t) => t.textContent).join("").trim();

            if (hasDrawing && fullText.length === 0) {
              let pPr = p.getElementsByTagName("w:pPr")[0];
              if (!pPr) {
                pPr = xmlDoc.createElementNS(W_NS, "w:pPr");
                p.insertBefore(pPr, p.firstChild);
              }
              let jc = pPr.getElementsByTagName("w:jc")[0];
              if (!jc) {
                jc = xmlDoc.createElementNS(W_NS, "w:jc");
                pPr.appendChild(jc);
              }
              jc.setAttribute("w:val", "center");

              let spacing = pPr.getElementsByTagName("w:spacing")[0];
              if (!spacing) {
                spacing = xmlDoc.createElementNS(W_NS, "w:spacing");
                pPr.appendChild(spacing);
              }
              spacing.setAttribute("w:before", "160");
              spacing.setAttribute("w:after", "160");
              spacing.setAttribute("w:line", "240");
              spacing.setAttribute("w:lineRule", "auto");
              continue;
            }

            if (fullText.length > 0) {
              const newText =
                translatedList[pIndex] !== undefined ? translatedList[pIndex] : fullText;

              const runs = Array.from(p.getElementsByTagName("w:r")).filter(
                (r) => !isInsideTextBox(r)
              );
              const isHeading =
                !hasDrawing &&
                (runs.some((r) => r.getElementsByTagName("w:b").length > 0) ||
                  (newText.length < 95 && !newText.endsWith(".")));

              let pPr = p.getElementsByTagName("w:pPr")[0];
              if (!pPr) {
                pPr = xmlDoc.createElementNS(W_NS, "w:pPr");
                p.insertBefore(pPr, p.firstChild);
              }

              let jc = pPr.getElementsByTagName("w:jc")[0];
              const oldAlign = jc ? jc.getAttribute("w:val") : null;
              if (!jc) {
                jc = xmlDoc.createElementNS(W_NS, "w:jc");
                pPr.appendChild(jc);
              }
              if (hasDrawing) {
                jc.setAttribute("w:val", "center");
              } else if (isHeading && oldAlign === "center") {
                jc.setAttribute("w:val", "center");
              } else if (isHeading) {
                jc.setAttribute("w:val", oldAlign || "left");
              } else {
                jc.setAttribute("w:val", "both");
              }

              let spacing = pPr.getElementsByTagName("w:spacing")[0];
              if (!spacing) {
                spacing = xmlDoc.createElementNS(W_NS, "w:spacing");
                pPr.appendChild(spacing);
              }
              spacing.setAttribute("w:line", hasDrawing ? "240" : spec.lineSpacing);
              spacing.setAttribute("w:lineRule", "auto");
              spacing.setAttribute("w:after", isHeading ? "160" : "120");
              if (isHeading) spacing.setAttribute("w:before", "240");

              if (!isHeading && !hasDrawing) {
                let ind = pPr.getElementsByTagName("w:ind")[0];
                if (!ind) {
                  ind = xmlDoc.createElementNS(W_NS, "w:ind");
                  pPr.appendChild(ind);
                }
                ind.setAttribute("w:firstLine", spec.firstLineIndent);
              }

              let targetRun =
                runs.find(
                  (r) =>
                    r.getElementsByTagName("w:t").length > 0 &&
                    r.getElementsByTagName("w:drawing").length === 0
                ) || runs.find((r) => r.getElementsByTagName("w:t").length > 0);

              if (targetRun) {
                let rPr = targetRun.getElementsByTagName("w:rPr")[0];
                if (!rPr) {
                  rPr = xmlDoc.createElementNS(W_NS, "w:rPr");
                  targetRun.insertBefore(rPr, targetRun.firstChild);
                }

                let rFonts = rPr.getElementsByTagName("w:rFonts")[0];
                if (!rFonts) {
                  rFonts = xmlDoc.createElementNS(W_NS, "w:rFonts");
                  rPr.appendChild(rFonts);
                }
                rFonts.setAttribute("w:ascii", spec.font);
                rFonts.setAttribute("w:hAnsi", spec.font);
                rFonts.setAttribute("w:cs", spec.font);

                const targetSize = isHeading ? spec.headingSizeHalfPt : spec.bodySizeHalfPt;
                let sz = rPr.getElementsByTagName("w:sz")[0];
                if (!sz) {
                  sz = xmlDoc.createElementNS(W_NS, "w:sz");
                  rPr.appendChild(sz);
                }
                sz.setAttribute("w:val", targetSize);

                let szCs = rPr.getElementsByTagName("w:szCs")[0];
                if (!szCs) {
                  szCs = xmlDoc.createElementNS(W_NS, "w:szCs");
                  rPr.appendChild(szCs);
                }
                szCs.setAttribute("w:val", targetSize);

                if (isHeading && rPr.getElementsByTagName("w:b").length === 0) {
                  const bEl = xmlDoc.createElementNS(W_NS, "w:b");
                  rPr.appendChild(bEl);
                }

                const bestT = targetRun.getElementsByTagName("w:t")[0];
                if (bestT) {
                  bestT.setAttribute("xml:space", "preserve");
                  bestT.textContent = newText;
                }

                for (const r of runs) {
                  if (r === targetRun) continue;
                  const rTs = Array.from(r.getElementsByTagName("w:t")).filter(
                    (t) => !isInsideTextBox(t)
                  );
                  for (const t of rTs) {
                    t.textContent = "";
                  }
                }
              }

              pIndex++;
            }
          }

          const serializer = new XMLSerializer();
          const updatedXml = serializer.serializeToString(xmlDoc);
          zip.file("word/document.xml", updatedXml);
          blob = await zip.generateAsync({
            type: "blob",
            mimeType:
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          });
        }
      } catch (e) {
        console.error("XML formatlanarkən xəta:", e);
      }
    }

    if (!blob) {
      const paragraphs = translatedList.map(
        (line) =>
          new Paragraph({
            children: [
              new TextRun({
                text: line,
                font: spec.font,
                size: Number(spec.bodySizeHalfPt),
              }),
            ],
            spacing: { after: 200, line: Number(spec.lineSpacing) },
          })
      );

      const refParagraphs =
        result.references?.length > 0
          ? [
              new Paragraph({
                text: "References",
                heading: HeadingLevel.HEADING_2,
                spacing: { before: 300, after: 150 },
              }),
              ...result.references.map(
                (ref) =>
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: ref,
                        font: spec.font,
                        size: Number(spec.bodySizeHalfPt),
                      }),
                    ],
                    spacing: { after: 120 },
                  })
              ),
            ]
          : [];

      const doc = new Document({
        sections: [{ properties: {}, children: [...paragraphs, ...refParagraphs] }],
      });
      blob = await Packer.toBlob(doc);
    }

    const outName = fileName ? `Q1_Q2_${fileName}` : "ScholarForge_Article.docx";
    const file = new File([blob], outName, {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: outName });
        return;
      } catch (e) {}
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = outName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const copyToClipboard = (content) => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadFile = (content, filename) => {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div style={{ backgroundColor: "#020617", color: "#f1f5f9", minHeight: "100vh", padding: "20px", fontFamily: "sans-serif" }}>
      <div style={{ maxWidth: "1100px", margin: "0 auto" }}>
        <header style={{ borderBottom: "1px solid #1e293b", paddingBottom: "16px", marginBottom: "24px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h1 style={{ fontSize: "24px", fontWeight: "bold", color: "#818cf8", margin: 0 }}>
              ScholarForge AI — Q1/Q2 Akademik Redaktor
            </h1>
            <p style={{ color: "#94a3b8", fontSize: "13px", marginTop: "4px" }}>
              Məqalə və dissertasiyaların jurnal standartlarına çevrilməsi və Anti-AI insan üslubu mühərriki
            </p>
          </div>
          <div style={{ backgroundColor: "#064e3b", border: "1px solid #059669", padding: "6px 12px", borderRadius: "999px", color: "#6ee7b7", fontSize: "12px", display: "flex", alignItems: "center", gap: "6px" }}>
            <ShieldCheck size={16} />
            <span>Anti-AI Burstiness Aktivdir</span>
          </div>
        </header>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px", marginBottom: "20px", backgroundColor: "#0f172a", padding: "16px", borderRadius: "12px", border: "1px solid #1e293b" }}>
          <div>
            <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "4px" }}>Hədəf Jurnal Standartı</label>
            <select value={journal} onChange={(e) => setJournal(e.target.value)} style={{ width: "100%", backgroundColor: "#1e293b", color: "#fff", border: "1px solid #334155", borderRadius: "8px", padding: "8px", fontSize: "13px" }}>
              <option>Q1 IEEE Transactions</option>
              <option>Q1 Elsevier (ScienceDirect)</option>
              <option>Q2 Springer Nature</option>
              <option>Azərbaycan AAK Dissertasiya Standartı</option>
            </select>
          </div>

          <div>
            <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "4px" }}>İstinad Sistemi</label>
            <select value={citationStyle} onChange={(e) => setCitationStyle(e.target.value)} style={{ width: "100%", backgroundColor: "#1e293b", color: "#fff", border: "1px solid #334155", borderRadius: "8px", padding: "8px", fontSize: "13px" }}>
              <option>IEEE [1]</option>
              <option>APA 7th (Müəllif, İl)</option>
              <option>Harvard</option>
              <option>Vancouver</option>
              <option>Chicago</option>
            </select>
          </div>

          <div>
            <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "4px" }}>Çıxış Dili</label>
            <select value={language} onChange={(e) => setLanguage(e.target.value)} style={{ width: "100%", backgroundColor: "#1e293b", color: "#fff", border: "1px solid #334155", borderRadius: "8px", padding: "8px", fontSize: "13px" }}>
              <option>Akademik İngilis dili</option>
              <option>Azərbaycan elmi dili</option>
              <option>Türk akademik dili</option>
              <option>Rus elmi dili</option>
            </select>
          </div>

          <div>
            <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "4px" }}>İnsan Üslubu Səviyyəsi</label>
            <select value={humanizeLevel} onChange={(e) => setHumanizeLevel(e.target.value)} style={{ width: "100%", backgroundColor: "#1e293b", color: "#fff", border: "1px solid #334155", borderRadius: "8px", padding: "8px", fontSize: "13px" }}>
              <option>Maksimum (Turnitin/GPTZero Keçidi)</option>
              <option>Balanslı Akademik</option>
            </select>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "20px" }}>
          <div style={{ backgroundColor: "#0f172a", border: "1px solid #1e293b", borderRadius: "12px", padding: "16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <span style={{ fontSize: "14px", fontWeight: "600", display: "flex", alignItems: "center", gap: "6px" }}>
                <FileText size={16} color="#818cf8" /> İlkin Mətn və ya Word Faylı
              </span>
              <input ref={fileInputRef} type="file" accept=".docx" onChange={handleDocxUpload} style={{ display: "none" }} />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={readingDocx}
                style={{ backgroundColor: "#312e81", color: "#c7d2fe", border: "1px solid #4338ca", padding: "6px 12px", borderRadius: "8px", fontSize: "12px", cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" }}
              >
                <Upload size={14} />
                {readingDocx ? "Oxunur..." : "Word (.docx) Yüklə"}
              </button>
            </div>

            {fileName && (
              <div style={{ marginBottom: "8px", fontSize: "12px", color: "#34d399", backgroundColor: "#064e3b", padding: "6px 10px", borderRadius: "6px", display: "flex", alignItems: "center", gap: "6px" }}>
                <FileCheck2 size={14} />
                <span>Yükləndi: {fileName} ({paragraphList.length} abzas — ikiqat redaktə, sabit şəkil və jurnal formatı)</span>
              </div>
            )}

            <textarea
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value);
                setParagraphList([]);
              }}
              placeholder="Yuxarıdakı düymədən .docx faylı seçin və ya mətni buraya yapışdırın..."
              style={{ width: "100%", height: "300px", backgroundColor: "#020617", color: "#e2e8f0", border: "1px solid #1e293b", borderRadius: "8px", padding: "12px", fontSize: "13px", resize: "none", boxSizing: "border-box" }}
            />

            <button
              onClick={handleTransform}
              disabled={loading || !inputText.trim()}
              style={{ marginTop: "12px", width: "100%", backgroundColor: loading ? "#334155" : "#4f46e5", color: "#fff", fontWeight: "600", padding: "12px", borderRadius: "8px", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", fontSize: "14px" }}
            >
              <Sparkles size={16} />
              {loading ? progressText || "Emal edilir..." : "Jurnal Standartına Çevir və Tərcümə Et"}
            </button>
          </div>

          <div style={{ backgroundColor: "#0f172a", border: "1px solid #1e293b", borderRadius: "12px", padding: "16px" }}>
            {!result ? (
              <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "#64748b", textAlign: "center", padding: "60px 20px" }}>
                <BookOpen size={40} style={{ opacity: 0.4, marginBottom: "10px" }} />
                <p style={{ fontSize: "13px" }}>Çevrilmiş məqalə, istinad siyahısı, hazır Word (.docx) və AI detektor hesabatı burada görünəcək.</p>
              </div>
            ) : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px", marginBottom: "12px" }}>
                  <div style={{ backgroundColor: "#020617", padding: "10px", borderRadius: "8px", border: "1px solid #1e293b" }}>
                    <div style={{ fontSize: "11px", color: "#94a3b8" }}>İnsan Yazısı</div>
                    <div style={{ fontSize: "18px", fontWeight: "bold", color: "#34d399" }}>{formatScore(result.audit?.humanScore)}%</div>
                  </div>
                  <div style={{ backgroundColor: "#020617", padding: "10px", borderRadius: "8px", border: "1px solid #1e293b" }}>
                    <div style={{ fontSize: "11px", color: "#94a3b8" }}>Jurnal Uyğunluğu</div>
                    <div style={{ fontSize: "18px", fontWeight: "bold", color: "#22d3ee" }}>{formatScore(result.audit?.q1Readiness)}%</div>
                  </div>
                  <div style={{ backgroundColor: "#020617", padding: "10px", borderRadius: "8px", border: "1px solid #1e293b" }}>
                    <div style={{ fontSize: "11px", color: "#94a3b8" }}>Cümlə Ritmi</div>
                    <div style={{ fontSize: "12px", fontWeight: "600", color: "#818cf8", marginTop: "4px" }}>{result.audit?.burstiness}</div>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "6px", borderBottom: "1px solid #1e293b", paddingBottom: "8px", marginBottom: "10px", flexWrap: "wrap" }}>
                  <button onClick={() => setActiveTab("article")} style={{ padding: "6px 10px", borderRadius: "6px", border: "none", fontSize: "12px", cursor: "pointer", backgroundColor: activeTab === "article" ? "#4f46e5" : "#1e293b", color: "#fff" }}>
                    Hazır Mətn & İstinadlar
                  </button>
                  <button onClick={() => setActiveTab("latex")} style={{ padding: "6px 10px", borderRadius: "6px", border: "none", fontSize: "12px", cursor: "pointer", backgroundColor: activeTab === "latex" ? "#4f46e5" : "#1e293b", color: "#fff", display: "flex", alignItems: "center", gap: "4px" }}>
                    <Code2 size={14} /> LaTeX & BibTeX
                  </button>
                  <button onClick={() => setActiveTab("review")} style={{ padding: "6px 10px", borderRadius: "6px", border: "none", fontSize: "12px", cursor: "pointer", backgroundColor: activeTab === "review" ? "#4f46e5" : "#1e293b", color: "#fff" }}>
                    Rəyçi Auditi
                  </button>
                </div>

                <div style={{ height: "240px", overflowY: "auto", backgroundColor: "#020617", padding: "12px", borderRadius: "8px", border: "1px solid #1e293b", fontSize: "13px", lineHeight: "1.6" }}>
                  {activeTab === "article" && (
                    <>
                      <p style={{ whiteSpace: "pre-line", margin: 0 }}>{result.transformedText}</p>
                      {result.references?.length > 0 && (
                        <div style={{ borderTop: "1px solid #1e293b", marginTop: "12px", paddingTop: "10px" }}>
                          <h4 style={{ fontSize: "12px", color: "#818cf8", marginBottom: "6px" }}>Formatlanmış Ədəbiyyat Siyahısı:</h4>
                          <ul style={{ paddingLeft: "18px", fontSize: "12px", color: "#cbd5e1" }}>
                            {result.references.map((ref, idx) => (
                              <li key={idx}>{ref}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}

                  {activeTab === "latex" && (
                    <pre style={{ fontSize: "12px", color: "#67e8f9", whiteSpace: "pre-wrap", margin: 0 }}>
                      {result.latexCode}{"\n\n% --- BIBTEX ---\n"}{result.bibtex}
                    </pre>
                  )}

                  {activeTab === "review" && (
                    <div>
                      <h4 style={{ fontSize: "12px", color: "#fbbf24", marginBottom: "6px" }}>Q1/Q2 Rəyçi Qeydləri:</h4>
                      <ul style={{ paddingLeft: "18px", fontSize: "12px", color: "#cbd5e1" }}>
                        {result.audit?.reviewerNotes?.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px", marginTop: "12px" }}>
                  <button onClick={() => copyToClipboard(activeTab === "latex" ? result.latexCode : result.transformedText)} style={{ backgroundColor: "#1e293b", color: "#fff", padding: "8px", borderRadius: "8px", border: "none", fontSize: "12px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                    {copied ? <Check size={14} color="#34d399" /> : <Copy size={14} />}
                    {copied ? "Kopyalandı" : "Kopyala"}
                  </button>
                  <button onClick={downloadAsDocx} style={{ backgroundColor: "#047857", color: "#fff", padding: "8px", borderRadius: "8px", border: "none", fontSize: "12px", fontWeight: "600", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                    <Download size={14} /> .DOCX Yüklə
                  </button>
                  <button onClick={() => downloadFile(result.latexCode, "paper.tex")} style={{ backgroundColor: "#1e293b", color: "#fff", padding: "8px", borderRadius: "8px", border: "none", fontSize: "12px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                    <Download size={14} /> .TEX Yüklə
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
