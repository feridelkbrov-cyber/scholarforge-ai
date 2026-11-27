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

    const systemPrompt = `Sən Q1/Q2 elmi jurnal redaktoru və akademik tərcüməçisən.
Mətni MÜTLƏQ "${language}" dilinə tərcümə et və "${journal}" standartına, "${citationStyle}" istinad üslubuna (${humanizeLevel}) uyğunlaşdır.
AI şablon sözləri işlətmə ("Furthermore", "Moreover", "Delve into", "Crucial", "In conclusion"), cümlə uzunluqlarını dəyiş (Burstiness). Faizləri 0-100 arası tam ədəd yaz.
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

    let lastError = null;

    // 1. SÜRƏTLİ MÜHƏRRİK: GROQ (Llama 3.3 70B)
    if (process.env.GROQ_API_KEY) {
      try {
        const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${process.env.GROQ_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "llama-3.3-70b-versatile",
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: text },
            ],
            temperature: 0.7,
            response_format: { type: "json_object" },
          }),
        });

        if (groqRes.ok) {
          const groqData = await groqRes.json();
          const content = groqData.choices?.[0]?.message?.content;
          if (content) {
            return NextResponse.json(JSON.parse(content));
          }
        } else {
          const errText = await groqRes.text();
          lastError = new Error(`Groq xətası: ${errText}`);
        }
      } catch (err) {
        lastError = err;
      }
    }

    // 2. EHTİYAT MÜHƏRRİK: AKTUAL GEMINI MODELLƏRİ
    if (process.env.GEMINI_API_KEY) {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const geminiModels = [
        "gemini-3.8-flash-lite-preview",
        "gemini-3.8-flash",
        "gemini-3.1-pro-preview",
      ];

      for (const modelName of geminiModels) {
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.7,
            },
          });
          const result = await model.generateContent([systemPrompt, text]);
          if (result) {
            return NextResponse.json(JSON.parse(result.response.text()));
          }
        } catch (err) {
          lastError = err;
        }
      }
    }

    throw lastError || new Error("AI açarı tapılmadı və ya modellər məşğuldur.");
  } catch (error) {
    return NextResponse.json(
      { error: `Xəta: ${error.message || "Naməlum server xətası"}` },
      { status: 500 }
    );
  }
}
