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
YALNIZ aşağıdakı JSON formatında cavab ver, başqa heç nə yazma:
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

    let groqError = null;
    let geminiError = null;

    // 1. ƏSAS MÜHƏRRİK: GROQ (Hesabda aktiv olan modelləri avtomatik tapır)
    if (process.env.GROQ_API_KEY) {
      const apiKey = process.env.GROQ_API_KEY.trim();
      try {
        let candidateModels = [
          "llama-3.1-8b-instant",
          "qwen-qwq-32b",
          "deepseek-r1-distill-llama-70b",
          "gemma2-9b-it",
        ];

        // Groq hesabındakı mövcud aktiv modelləri canlı yoxla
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
            groqError = `Groq (${modelId} - ${groqRes.status}): ${errText}`;
          }
        }
      } catch (err) {
        groqError = `Groq bağlantı xətası: ${err.message}`;
      }
    } else {
      groqError = "GROQ_API_KEY tapılmadı.";
    }

    // 2. EHTİYAT MÜHƏRRİK: GOOGLE GEMINI
    if (process.env.GEMINI_API_KEY) {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY.trim());
      const geminiModels = ["gemini-3.8-flash-lite-preview", "gemini-3.8-flash"];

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
