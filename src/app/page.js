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

  const splitArrayIntoChunks = (arr, maxChars = 700) => {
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

    const chunks = splitArrayIntoChunks(sourceArray, 700);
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
          `Hissə ${i + 1} / ${chunks.length} tərcümə edilir...`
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

          const paragraphs = Array.from(xmlDoc.getElementsByTag
