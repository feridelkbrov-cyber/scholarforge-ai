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
