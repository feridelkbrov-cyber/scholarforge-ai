import { GoogleGenerativeAI } from "@google/generative-ai";
import { NextResponse } from "next/server";

export const maxDuration = 60;

export async function POST(req) {
  try {
    const { text, journal, citationStyle, humanizeLevel, language } = await req.json();

    if (!text || text.trim().length < 5) {
      return NextResponse.json(
        { error: "Zəhmət olmasa emal üçün mətn daxil edin." },
        { status: 400 }
      );
    }

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        { error: "Vercel Environment Variables bölməsində GEMINI_API_KEY tapılmadı." },
        { status: 500 }
      );
    }

    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

    const systemPrompt = `Sən Q1/Q2 elmi jurnal redaktoru və akademik tərcüməçisən.
Mətni MÜTLƏQ "${language}" dilinə tərcümə et və "${journal}" standartına, "${citationStyle}" istinad üslubuna (${humanizeLevel}) uyğunlaşdır.
AI şablon sözləri işlətmə, cümlə uzunluqlarını dəyiş (Burstiness). Faizləri 0-100 arası tam ədəd yaz.
YALNIZ bu JSON formatında cavab ver:
{
  "transformedText": "100% ${language} dilində tərcümə edilmiş akademik mətn",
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

    // Google AI Studio-dakı bütün aktiv modellər (biri 503 versə dərhal digərinə keçir)
    const models = [
      "gemini-3.8-flash",
      "gemini-3.8-flash-lite-preview",
      "gemini-2.5-flash-lite",
      "gemini-2.5-pro",
    ];

    let result = null;
    let lastError = null;

    for (const modelName of models) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.7,
          },
        });
        result = await model.generateContent([systemPrompt, text]);
        if (result) break;
      } catch (err) {
        lastError = err;
      }
    }

    if (!result) {
      throw lastError || new Error("Bütün modellər hazırda məşğuldur, bir az sonra yoxlayın.");
    }

    const parsedData = JSON.parse(result.response.text());
    return NextResponse.json(parsedData);
  } catch (error) {
    return NextResponse.json(
      { error: `Xəta: ${error.message || "Naməlum server xətası"}` },
      { status: 500 }
    );
  }
}
