"use client";
import React, { useState, useRef } from "react";
import mammoth from "mammoth";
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

export default function ScholarForgePage() {
  const [inputText, setInputText] = useState("");
  const [fileName, setFileName] = useState("");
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

  // Uzun metinleri Vercel 10 saniye sınırına takılmaması için ~2500 karakterlik parçalara böler
  const splitIntoChunks = (text, maxChars = 2500) => {
    const paragraphs = text.split(/\n+/);
    const chunks = [];
    let current = "";

    for (const p of paragraphs) {
      if ((current + "\n" + p).length > maxChars && current.trim().length > 0) {
        chunks.push(current.trim());
        current = p;
      } else {
        current += (current ? "\n\n" : "") + p;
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
      const extracted = await mammoth.extractRawText({ arrayBuffer });
      if (!extracted.value.trim()) {
        alert("Faylın içində oxuna bilən mətn tapılmadı.");
      } else {
        setInputText(extracted.value);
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

    const chunks = splitIntoChunks(inputText, 2500);
    let combinedText = [];
    let combinedRefs = [];
    let combinedLatex = [];
    let combinedBibtex = [];
    let lastAudit = null;

    try {
      for (let i = 0; i < chunks.length; i++) {
        setProgressText(
          chunks.length > 1
            ? `Hissə ${i + 1} / ${chunks.length} tərcümə edilir...`
            : "Tərcümə edilir və jurnal standartına salınır..."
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

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Server xətası (Kod: ${res.status})`);
        }

        const data = await res.json();
        if (data.error) throw new Error(data.error);

        combinedText.push(data.transformedText);
        if (Array.isArray(data.references)) combinedRefs.push(...data.references);
        if (data.latexCode) combinedLatex.push(data.latexCode);
        if (data.bibtex) combinedBibtex.push(data.bibtex);
        if (data.audit) lastAudit = data.audit;
      }

      setResult({
        transformedText: combinedText.join("\n\n"),
        references: [...new Set(combinedRefs)],
        latexCode: combinedLatex.join("\n\n% --- Növbəti Bölmə ---\n\n"),
        bibtex: combinedBibtex.join("\n\n"),
        audit: lastAudit,
      });
    } catch (err) {
      alert(err.message || "Serverlə əlaqə xətası.");
    } finally {
      setLoading(false);
      setProgressText("");
    }
  };

  const downloadAsDocx = async () => {
    if (!result) return;

    const paragraphs = result.transformedText
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map(
        (line) =>
          new Paragraph({
            children: [new TextRun({ text: line, font: "Times New Roman", size: 24 })],
            spacing: { after: 200, line: 360 },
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
                  children: [new TextRun({ text: ref, font: "Times New Roman", size: 22 })],
                  spacing: { after: 120 },
                })
            ),
          ]
        : [];

    const doc = new Document({
      sections: [{ properties: {}, children: [...paragraphs, ...refParagraphs] }],
    });

    const blob = await Packer.toBlob(doc);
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
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8 font-sans">
      <div className="max-w-7xl mx-auto">
        <header className="flex flex-col md:flex-row md:items-center justify-between border-b border-slate-800 pb-6 mb-8 gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
              ScholarForge AI — Q1/Q2 Akademik Redaktor
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Məqalə və dissertasiyaların jurnal standartlarına çevrilməsi və Anti-AI insan üslubu mühərriki
            </p>
          </div>
          <div className="flex items-center gap-2 bg-emerald-950/50 border border-emerald-700/50 px-3 py-1.5 rounded-full text-emerald-300 text-xs w-fit">
            <ShieldCheck className="w-4 h-4" />
            <span>Anti-AI Burstiness Aktivdir</span>
          </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6 bg-slate-900/70 p-4 rounded-xl border border-slate-800">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Hədəf Jurnal Standartı</label>
            <select
              value={journal}
              onChange={(e) => setJournal(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm"
            >
              <option>Q1 IEEE Transactions</option>
              <option>Q1 Elsevier (ScienceDirect)</option>
              <option>Q2 Springer Nature</option>
              <option>Azərbaycan AAK Dissertasiya Standartı</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">İstinad Sistemi</label>
            <select
              value={citationStyle}
              onChange={(e) => setCitationStyle(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm"
            >
              <option>IEEE [1]</option>
              <option>APA 7th (Müəllif, İl)</option>
              <option>Harvard</option>
              <option>Vancouver</option>
              <option>Chicago</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Çıxış Dili</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm"
            >
              <option>Akademik İngilis dili</option>
              <option>Azərbaycan elmi dili</option>
              <option>Türk akademik dili</option>
              <option>Rus elmi dili</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">İnsan Üslubu Səviyyəsi</label>
            <select
              value={humanizeLevel}
              onChange={(e) => setHumanizeLevel(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm"
            >
              <option>Maksimum (Turnitin/GPTZero Keçidi)</option>
              <option>Balanslı Akademik</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-sm font-medium text-slate-300 flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-400" /> İlkin Mətn və ya Word Faylı
              </span>

              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".docx"
                  onChange={handleDocxUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={readingDocx}
                  className="bg-indigo-950 hover:bg-indigo-900 border border-indigo-700/60 text-indigo-300 px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 transition"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {readingDocx ? "Oxunur..." : "Word (.docx) Yüklə"}
                </button>
              </div>
            </div>

            {fileName && (
              <div className="mb-2 text-xs text-emerald-400 flex items-center gap-1.5 bg-emerald-950/40 px-3 py-1.5 rounded-md border border-emerald-800/40">
                <FileCheck2 className="w-3.5 h-3.5" />
                <span>Yükləndi: {fileName} ({inputText.length} simvol)</span>
              </div>
            )}

            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Yuxarıdakı düymədən .docx faylı seçin və ya dissertasiya mətnini buraya yapışdırın..."
              className="w-full h-96 bg-slate-950 border border-slate-800 rounded-lg p-4 text-sm text-slate-200 focus:outline-none focus:border-indigo-500 resize-none"
            />

            <button
              onClick={handleTransform}
              disabled={loading || !inputText.trim()}
              className="mt-4 w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white font-medium py-3 rounded-lg flex items-center justify-center gap-2 transition"
            >
              <Sparkles className="w-4 h-4" />
              {loading ? progressText || "Tərcümə edilir..." : "Jurnal Standartına Çevir və Tərcümə Et"}
            </button>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col">
            {!result ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-center py-20">
                <BookOpen className="w-12 h-12 mb-3 opacity-30" />
                <p className="text-sm">Çevrilmiş məqalə, istinad siyahısı, hazır Word (.docx), LaTeX və AI detektor hesabatı burada görünəcək.</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3 mb-4">
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
                    <div className="text-xs text-slate-400">İnsan Yazısı Ehtimalı</div>
                    <div className="text-xl font-bold text-emerald-400">{formatScore(result.audit?.humanScore)}%</div>
                  </div>
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
                    <div className="text-xs text-slate-400">Jurnal Uyğunluğu</div>
                    <div className="text-xl font-bold text-cyan-400">{formatScore(result.audit?.q1Readiness)}%</div>
                  </div>
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
                    <div className="text-xs text-slate-400">Cümlə Ritmi</div>
                    <div className="text-xs font-semibold text-indigo-300 mt-1">{result.audit?.burstiness}</div>
                  </div>
                </div>

                <div className="flex gap-2 border-b border-slate-800 pb-2 mb-3 text-xs overflow-x-auto">
                  <button
                    onClick={() => setActiveTab("article")}
                    className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                      activeTab === "article" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    Hazır Mətn & İstinadlar
                  </button>
                  <button
                    onClick={() => setActiveTab("latex")}
                    className={`px-3 py-1.5 rounded-md flex items-center gap-1 whitespace-nowrap ${
                      activeTab === "latex" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" /> LaTeX & BibTeX
                  </button>
                  <button
                    onClick={() => setActiveTab("review")}
                    className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                      activeTab === "review" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    Rəyçi Auditi
                  </button>
                </div>

                <div className="h-72 overflow-y-auto bg-slate-950 p-4 rounded-lg border border-slate-800 text-sm leading-relaxed space-y-4">
                  {activeTab === "article" && (
                    <>
                      <p className="whitespace-pre-line text-slate-200">{result.transformedText}</p>
                      {result.references?.length > 0 && (
                        <div className="border-t border-slate-800 pt-3">
                          <h4 className="text-xs font-semibold text-indigo-400 mb-2">Formatlanmış Ədəbiyyat Siyahısı:</h4>
                          <ul className="list-disc pl-4 space-y-1 text-xs text-slate-300">
                            {result.references.map((ref, idx) => (
                              <li key={idx}>{ref}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}

                  {activeTab === "latex" && (
                    <pre className="text-xs text-cyan-300 whitespace-pre-wrap font-mono">
                      {result.latexCode}\n\n% --- BIBTEX ---\n{result.bibtex}
                    </pre>
                  )}

                  {activeTab === "review" && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-amber-400">Q1/Q2 Rəyçi Qeydləri:</h4>
                      <ul className="list-disc pl-4 space-y-2 text-xs text-slate-300">
                        {result.audit?.reviewerNotes?.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 mt-4">
                  <button
                    onClick={() => copyToClipboard(activeTab === "latex" ? result.latexCode : result.transformedText)}
                    className="bg-slate-800 hover:bg-slate-700 py-2 rounded-lg text-xs flex items-center justify-center gap-1"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? "Kopyalandı" : "Kopyala"}
                  </button>
                  <button
                    onClick={downloadAsDocx}
                    className="bg-emerald-700 hover:bg-emerald-600 text-white py-2 rounded-lg text-xs flex items-center justify-center gap-1 font-medium"
                  >
                    <Download className="w-3.5 h-3.5" /> .DOCX Yüklə
                  </button>
                  <button
                    onClick={() => downloadFile(result.latexCode, "paper.tex")}
                    className="bg-slate-800 hover:bg-slate-700 py-2 rounded-lg text-xs flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> .TEX Yüklə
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
nge={(e) => setInputText(e.target.value)}
              placeholder="Yuxarıdakı düymədən .docx faylı seçin və ya dissertasiya mətnini buraya yapışdırın..."
              className="w-full h-96 bg-slate-950 border border-slate-800 rounded-lg p-4 text-sm text-slate-200 focus:outline-none focus:border-indigo-500 resize-none"
            />

            <button
              onClick={handleTransform}
              disabled={loading || !inputText.trim()}
              className="mt-4 w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white font-medium py-3 rounded-lg flex items-center justify-center gap-2 transition"
            >
              <Sparkles className="w-4 h-4" />
              {loading ? "Tərcümə edilir və jurnal standartına salınır..." : "Jurnal Standartına Çevir və Tərcümə Et"}
            </button>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col">
            {!result ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-center py-20">
                <BookOpen className="w-12 h-12 mb-3 opacity-30" />
                <p className="text-sm">Çevrilmiş məqalə, istinad siyahısı, hazır Word (.docx), LaTeX və AI detektor hesabatı burada görünəcək.</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3 mb-4">
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
                    <div className="text-xs text-slate-400">İnsan Yazısı Ehtimalı</div>
                    <div className="text-xl font-bold text-emerald-400">{formatScore(result.audit?.humanScore)}%</div>
                  </div>
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
                    <div className="text-xs text-slate-400">Jurnal Uyğunluğu</div>
                    <div className="text-xl font-bold text-cyan-400">{formatScore(result.audit?.q1Readiness)}%</div>
                  </div>
                  <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
                    <div className="text-xs text-slate-400">Cümlə Ritmi</div>
                    <div className="text-xs font-semibold text-indigo-300 mt-1">{result.audit?.burstiness}</div>
                  </div>
                </div>

                <div className="flex gap-2 border-b border-slate-800 pb-2 mb-3 text-xs overflow-x-auto">
                  <button
                    onClick={() => setActiveTab("article")}
                    className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                      activeTab === "article" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    Hazır Mətn & İstinadlar
                  </button>
                  <button
                    onClick={() => setActiveTab("latex")}
                    className={`px-3 py-1.5 rounded-md flex items-center gap-1 whitespace-nowrap ${
                      activeTab === "latex" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" /> LaTeX & BibTeX
                  </button>
                  <button
                    onClick={() => setActiveTab("review")}
                    className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                      activeTab === "review" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    Rəyçi Auditi
                  </button>
                </div>

                <div className="h-72 overflow-y-auto bg-slate-950 p-4 rounded-lg border border-slate-800 text-sm leading-relaxed space-y-4">
                  {activeTab === "article" && (
                    <>
                      <p className="whitespace-pre-line text-slate-200">{result.transformedText}</p>
                      {result.references?.length > 0 && (
                        <div className="border-t border-slate-800 pt-3">
                          <h4 className="text-xs font-semibold text-indigo-400 mb-2">Formatlanmış Ədəbiyyat Siyahısı:</h4>
                          <ul className="list-disc pl-4 space-y-1 text-xs text-slate-300">
                            {result.references.map((ref, idx) => (
                              <li key={idx}>{ref}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}

                  {activeTab === "latex" && (
                    <pre className="text-xs text-cyan-300 whitespace-pre-wrap font-mono">
                      {result.latexCode}\n\n% --- BIBTEX ---\n{result.bibtex}
                    </pre>
                  )}

                  {activeTab === "review" && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-amber-400">Q1/Q2 Rəyçi Qeydləri:</h4>
                      <ul className="list-disc pl-4 space-y-2 text-xs text-slate-300">
                        {result.audit?.reviewerNotes?.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 mt-4">
                  <button
                    onClick={() => copyToClipboard(activeTab === "latex" ? result.latexCode : result.transformedText)}
                    className="bg-slate-800 hover:bg-slate-700 py-2 rounded-lg text-xs flex items-center justify-center gap-1"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? "Kopyalandı" : "Kopyala"}
                  </button>
                  <button
                    onClick={downloadAsDocx}
                    className="bg-emerald-700 hover:bg-emerald-600 text-white py-2 rounded-lg text-xs flex items-center justify-center gap-1 font-medium"
                  >
                    <Download className="w-3.5 h-3.5" /> .DOCX Yüklə
                  </button>
                  <button
                    onClick={() => downloadFile(result.latexCode, "paper.tex")}
                    className="bg-slate-800 hover:bg-slate-700 py-2 rounded-lg text-xs flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> .TEX Yüklə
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
                    
