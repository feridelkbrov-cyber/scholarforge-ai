import { GoogleGenerativeAI } from "@google/generative-ai";
import { NextResponse } from "next/server";

export const maxDuration = 60;

export async function POST(req) {
  try {
    const { paragraphs, text, journal, citationStyle, humanizeLevel, language } = await req.json();

    const inputList = Array.isArray(paragraphs) && paragraphs.length > 0
      ? paragraphs
      : (text || "").split(/\n+/).filter((l) => l.trim());

    if (inputList.length === 0) {
      return NextResponse.json(
        { error: "Zəhmət olmasa emal üçün mətn daxil edin." },
        { status: 400 }
      );
    }

    const systemPrompt = `Sən Q1/Q2 elmi jurnal redaktoru və peşəkar akademik tərcüməçisən.
Sənə ${inputList.length} elementdən ibarət JSON massivi ("paragraphs") verilir.
MƏCBURİ QAYDALAR:
1. Massivdəki BÜTÜN ${inputList.length} elementi — BÖYÜK HƏRFLƏRLƏ YAZILMIŞ BAŞLIQLAR DA DAXİL OLMAQLA ("NAPIER'S BONES", "THE PASCAL'S CALCULATOR" və s. hamısını) — 100% "${language}" dilinə tərcümə et! Heç bir cümlə, başlıq və ya abzas ingilis dilində qalmamalıdır!
2. Mətni "${journal}" standartına, "${citationStyle}" istinad üslubuna (${humanizeLevel}) uyğunlaşdır.
3. Cavabdakı "translatedParagraphs" massivində DƏQİQ ${inputList.length} element olmalıdır. Heç bir elementi atlama və birləşdirmə.
4. AI şablon sözləri işlətmə. Faizləri 0-100 arası tam ədəd yaz.

YALNIZ bu JSON formatında cavab ver:
{
  "translatedParagraphs": ["0-cı elementin ${language} dilində tam tərcüməsi", "1-ci elementin tam tərcüməsi"],
  "references": ["İstinad 1"],
  "latexCode": "${language} dilində qısa LaTeX kodu",
  "bibtex": "@article{...}",
  "audit": {
    "humanScore": 96,
    "burstiness": "Yüksək",
    "q1Readiness": 94,
    "reviewerNotes": ["Rəy 1"]
  }
}`;

    const userPayload = JSON.stringify({ paragraphs: inputList });

    let groqError = null;
    let geminiError = null;

    // 1. GROQ (Hesabda aktiv olan modelləri avtomatik tapır)
    if (process.env.GROQ_API_KEY) {
      const apiKey = process.env.GROQ_API_KEY.trim();
      try {
        let candidateModels = [
          "llama-3.1-8b-instant",
          "qwen-qwq-32b",
          "deepseek-r1-distill-llama-70b",
          "gemma2-9b-it",
        ];

        const modelsRes = await fetch("https://api.groq.com/openai/v1/models", {
          headers: { "Authorization": `Bearer ${apiKey}` },
        });
        if (modelsRes.ok) {
          const modelsData = await modelsRes.json();
          const liveIds = (modelsData.data || [])
            .map((m) => m.id)
            .filter(
              (id) =>
                !id.includes("whisper") &&
                !id.includes("guard") &&
                !id.includes("tts") &&
                !id.includes("playai")
            );
          if (liveIds.length > 0) {
            candidateModels = liveIds;
          }
        }

        for (const modelId of candidateModels) {
          const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: modelId,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPayload },
              ],
              temperature: 0.4,
              response_format: { type: "json_object" },
            }),
          });

          if (groqRes.ok) {
            const groqData = await groqRes.json();
            const content = groqData.choices?.[0]?.message?.content;
            if (content) {
              const parsed = JSON.parse(content);
              if (Array.isArray(parsed.translatedParagraphs) && parsed.translatedParagraphs.length > 0) {
                return NextResponse.json(parsed);
              }
            }
          } else {
            const errText = await groqRes.text();
            groqError = `Groq (${modelId} - ${groqRes.status}): ${errText}`;
          }
        }
      } catch (err) {
        groqError = `Groq bağlantı xətası: ${err.message}`;
      }
    } else {
      groqError = "GROQ_API_KEY tapılmadı.";
    }

    // 2. EHTİYAT GEMINI
    if (process.env.GEMINI_API_KEY) {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY.trim());
      const geminiModels = ["gemini-3.8-flash-lite-preview", "gemini-3.8-flash"];

      for (const modelName of geminiModels) {
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.4,
            },
          });
          const result = await model.generateContent([systemPrompt, userPayload]);
          if (result) {
            const parsed = JSON.parse(result.response.text());
            if (Array.isArray(parsed.translatedParagraphs) && parsed.translatedParagraphs.length > 0) {
              return NextResponse.json(parsed);
            }
          }
        } catch (err) {
          geminiError = err.message;
        }
      }
    }

    throw new Error(`${groqError || ""} | Gemini: ${geminiError || "məşğuldur"}`);
  } catch (error) {
    return NextResponse.json(
      { error: `Xəta: ${error.message || "Naməlum server xətası"}` },
      { status: 500 }
    );
  }
}
