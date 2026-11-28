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
    margins: { top: "1134", bottom: "1134", left: "1701", right: "567" }, // 20mm, 20mm, 30mm, 10mm
  },
  "Q1 IEEE Transactions": {
    font: "Times New Roman",
    bodySizeHalfPt: "20", // 10pt
    headingSizeHalfPt: "22", // 11pt
    lineSpacing: "240", // 1.0 sətir aralığı
    firstLineIndent: "283", // 0.5 sm
    margins: { top: "1080", bottom: "1440", left: "936", right: "936" },
  },
  "Q1 Elsevier (ScienceDirect)": {
    font: "Times New Roman",
    bodySizeHalfPt: "24", // 12pt
    headingSizeHalfPt: "28", // 14pt
    lineSpacing: "360", // 1.5 sətir aralığı
    firstLineIndent: "567", // 1.0 sm
    margins: { top: "1440", bottom: "1440", left: "1440", right: "1440" },
  },
  "Q2 Springer Nature": {
    font: "Times New Roman",
    bodySizeHalfPt: "22", // 11pt
    headingSizeHalfPt: "26", // 13pt
    lineSpacing: "276", // 1.15 sətir aralığı
    firstLineIndent: "425", // 0.75 sm
    margins: { top: "1440", bottom: "1440", left: "1440", right: "1440" },
  },
};

export default function ScholarForgePage() {
  const [inputText, setInputText] = useState("");
  const [fileName, setFileName] = useState("");
  const [originalBuffer, setOriginalBuffer] = useState(null);
  const [taggedLines, setTaggedLines] = useState([]);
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

  const splitIntoChunks = (linesArray, maxChars = 1500) => {
    const chunks = [];
    let current = "";

    for (const line of linesArray) {
      if ((current + "\n" + line).length > maxChars && current.trim().length > 0) {
        chunks.push(current.trim());
        current = line;
      } else {
        current += (current ? "\n" : "") + line;
      }
    }
    if (current.trim()) chunks.push(current.trim());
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

        const extractedTagged = [];
        const plainDisplay = [];
        let pIndex = 0;

        for (const p of paragraphs) {
          // Cədvəl içindəki yazılara toxunmuruq ki, cədvəl strukturu olduğu kimi qalsın
          let insideTable = false;
          let parent = p.parentNode;
          while (parent) {
            if (parent.nodeName === "w:tbl") {
              insideTable = true;
              break;
            }
            parent = parent.parentNode;
          }
          if (insideTable) continue;

          const tNodes = Array.from(p.getElementsByTagName("w:t"));
          const text = tNodes.map((t) => t.textContent).join("").trim();
          if (text.length > 0) {
            extractedTagged.push(`[P${pIndex}] ${text}`);
            plainDisplay.push(text);
            pIndex++;
          }
        }

        if (extractedTagged.length === 0) {
          alert("Faylın içində oxuna bilən mətn tapılmadı.");
        } else {
          setTaggedLines(extractedTagged);
          setInputText(plainDisplay.join("\n\n"));
        }
      } else {
        const extracted = await mammoth.extractRawText({ arrayBuffer });
        setInputText(extracted.value);
        setTaggedLines([]);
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

    const sourceLines =
      taggedLines.length > 0
        ? taggedLines
        : inputText
            .split(/\n+/)
            .filter((l) => l.trim())
            .map((l, idx) => `[P${idx}] ${l.trim()}`);

    const chunks = splitIntoChunks(sourceLines, 1500);
    let combinedTaggedText = [];
    let combinedRefs = [];
    let combinedLatex = [];
    let combinedBibtex = [];
    let lastAudit = null;

    try {
      for (let i = 0; i < chunks.length; i++) {
        let data = null;

        for (let attempt = 1; attempt <= 3; attempt++) {
          setProgressText(
            attempt === 1
              ? `Hissə ${i + 1} / ${chunks.length} emal edilir...`
              : `Hissə ${i + 1} / ${chunks.length} (Yenidən yoxlanılır ${attempt}/3)...`
          );

          const res = await fetch("/api/transform", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: chunks[i],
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

          if (res.ok && !parsed.error) {
            data = parsed;
            break;
          }

          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 2500));
          } else {
            throw new Error(parsed.error || `Server xətası: ${res.status}`);
          }
        }

        combinedTaggedText.push(data.transformedText);
        if (Array.isArray(data.references)) combinedRefs.push(...data.references);
        if (data.latexCode) combinedLatex.push(data.latexCode);
        if (data.bibtex) combinedBibtex.push(data.bibtex);
        if (data.audit) lastAudit = data.audit;
      }

      const fullRaw = combinedTaggedText.join("\n");
      const cleanPreview = fullRaw.replace(/\[P\d+\]\s*/g, "");

      setResult({
        rawTaggedText: fullRaw,
        transformedText: cleanPreview,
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

  // SEÇİLƏN JURNAL STANDARTININ ŞRİFT, ÖLÇÜ, DÜZLƏNDİRMƏ VƏ SƏTİR ARALIĞINI TƏTBİQ EDİR, ŞƏKİL VƏ CƏDVƏLLƏRİ OLDUĞU KİMİ SAXLAYIR
  const downloadAsDocx = async () => {
    if (!result) return;

    const spec = JOURNAL_SPECS[journal] || JOURNAL_SPECS["Q1 IEEE Transactions"];
    const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

    const translatedMap = {};
    const regex = /\[P(\d+)\]\s*([\s\S]*?)(?=\n?\[P\d+\]|$)/g;
    let match;
    while ((match = regex.exec(result.rawTaggedText || "")) !== null) {
      translatedMap[Number(match[1])] = match[2].trim();
    }

    const fallbackLines = result.transformedText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    let blob;

    if (originalBuffer) {
      try {
        const zip = await JSZip.loadAsync(originalBuffer);
        const docXmlFile = zip.file("word/document.xml");

        if (docXmlFile) {
          const xmlText = await docXmlFile.async("string");
          const parser = new DOMParser();
          const xmlDoc = parser.parseFromString(xmlText, "application/xml");

          // 1. Səhifə kənarlarını (Margins) seçilən jurnal standartına uyğunlaşdır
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

          const paragraphs = Array.from(xmlDoc.getElementsByTagName("w:p"));
          let pIndex = 0;

          for (const p of paragraphs) {
            // Cədvəl (<w:tbl>) içindədirsə, heç nəyinə toxunma (olduğu kimi qalsın)
            let insideTable = false;
            let parent = p.parentNode;
            while (parent) {
              if (parent.nodeName === "w:tbl") {
                insideTable = true;
                break;
              }
              parent = parent.parentNode;
            }
            if (insideTable) continue;

            // İçində şəkil (<w:drawing> və ya <w:pict>) varsa, şəkli qoru
            const hasDrawing =
              p.getElementsByTagName("w:drawing").length > 0 ||
              p.getElementsByTagName("w:pict").length > 0;

            const tNodes = Array.from(p.getElementsByTagName("w:t"));
            const fullText = tNodes.map((t) => t.textContent).join("").trim();

            if (fullText.length > 0) {
              const newText =
                translatedMap[pIndex] !== undefined
                  ? translatedMap[pIndex]
                  : fallbackLines[pIndex] || fullText;

              const runs = Array.from(p.getElementsByTagName("w:r"));
              const isHeading =
                runs.some((r) => r.getElementsByTagName("w:b").length > 0) ||
                (newText.length < 95 && !newText.endsWith("."));

              // Paraqraf xüsusiyyətlərini (<w:pPr>) jurnal standartına uyğunlaşdır
              let pPr = p.getElementsByTagName("w:pPr")[0];
              if (!pPr) {
                pPr = xmlDoc.createElementNS(W_NS, "w:pPr");
                p.insertBefore(pPr, p.firstChild);
              }

              // Düzləndirmə (Justification): Başlıq mərkəzdə idisə mərkəzdə qalsın, əsas mətn Justify olsun
              let jc = pPr.getElementsByTagName("w:jc")[0];
              const oldAlign = jc ? jc.getAttribute("w:val") : null;
              if (!jc) {
                jc = xmlDoc.createElementNS(W_NS, "w:jc");
                pPr.appendChild(jc);
              }
              if (hasDrawing || (isHeading && oldAlign === "center")) {
                jc.setAttribute("w:val", "center");
              } else if (isHeading) {
                jc.setAttribute("w:val", oldAlign || "left");
              } else {
                jc.setAttribute("w:val", "both"); // Justify (iki tərəfdən bərabər)
              }

              // Sətir aralığı (<w:spacing>)
              let spacing = pPr.getElementsByTagName("w:spacing")[0];
              if (!spacing) {
                spacing = xmlDoc.createElementNS(W_NS, "w:spacing");
                pPr.appendChild(spacing);
              }
              spacing.setAttribute("w:line", spec.lineSpacing);
              spacing.setAttribute("w:lineRule", "auto");
              spacing.setAttribute("w:after", isHeading ? "160" : "120");
              if (isHeading) spacing.setAttribute("w:before", "240");

              // Abzas başı boşluğu (<w:ind>) yalnız əsas mətn abzasları üçün
              if (!isHeading && !hasDrawing) {
                let ind = pPr.getElementsByTagName("w:ind")[0];
                if (!ind) {
                  ind = xmlDoc.createElementNS(W_NS, "w:ind");
                  pPr.appendChild(ind);
                }
                ind.setAttribute("w:firstLine", spec.firstLineIndent);
              }

              // İlk mətn run-ını jurnal şriftinə və ölçüsünə uyğunlaşdır
              let targetRun = runs.find((r) => r.getElementsByTagName("w:t").length > 0) || runs[0];
              if (targetRun) {
                let rPr = targetRun.getElementsByTagName("w:rPr")[0];
                if (!rPr) {
                  rPr = xmlDoc.createElementNS(W_NS, "w:rPr");
                  targetRun.insertBefore(rPr, targetRun.firstChild);
                }

                // Font adı (Times New Roman)
                let rFonts = rPr.getElementsByTagName("w:rFonts")[0];
                if (!rFonts) {
                  rFonts = xmlDoc.createElementNS(W_NS, "w:rFonts");
                  rPr.appendChild(rFonts);
                }
                rFonts.setAttribute("w:ascii", spec.font);
                rFonts.setAttribute("w:hAnsi", spec.font);
                rFonts.setAttribute("w:cs", spec.font);

                // Şrift ölçüsü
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

                // Başlıqları tünd (Bold) et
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
                  const rTs = Array.from(r.getElementsByTagName("w:t"));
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
      const paragraphs = fallbackLines.map(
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
                <span>Yükləndi: {fileName} ({journal} standartına formatlanacaq, şəkil/cədvəl qorunur)</span>
              </div>
            )}

            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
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
