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

    const systemPrompt = `Sən peşəkar elmi tərcüməçi və Q1/Q2 jurnal redaktorusan.
Sənə ${inputList.length} abzasdan ibarət JSON massivi ("paragraphs") verilir.
QƏTİ QAYDALAR:
1. Hər bir abzası DƏQİQ mənasına uyğun şəkildə "${language}" dilinə tərcümə et. Xüsusi adları və terminləri qarışdırma (məsələn, Pascal-ı Pascal kimi, Leibniz-i Leibniz kimi saxla, "Analytical Engine" ifadəsini "Analitik Maşın" kimi düzgün tərcümə et).
2. Heç bir sözü və ya ifadəni təkrarlama! Təbii, səlis və akademik cümlələr qur.
3. Mətni "${journal}" standartına, "${citationStyle}" istinad üslubuna (${humanizeLevel}) uyğunlaşdır.
4. Cavabdakı "translatedParagraphs" massivinin uzunluğu DƏQİQ ${inputList.length} olmalıdır. Hər indeks öz orijinal abzasının tərcüməsi olmalıdır.

YALNIZ bu JSON formatında cavab ver:
{
  "translatedParagraphs": ["0-cı abzasın dəqiq tərcüməsi", "1-ci abzasın dəqiq tərcüməsi"],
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

    // 1. GROQ (Ən güclü modelləri ön sıraya alırıq)
    if (process.env.GROQ_API_KEY) {
      const apiKey = process.env.GROQ_API_KEY.trim();
      try {
        let candidateModels = [
          "qwen-qwq-32b",
          "deepseek-r1-distill-llama-70b",
          "llama-3.1-8b-instant",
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
                !id.includes("playai") &&
                !id.includes("vision")
            );

          if (liveIds.length > 0) {
            // Böyük modelləri (70b, 32b, 120b, qwen, deepseek, llama-4) ən başa çək, 8b-ni sona at
            liveIds.sort((a, b) => {
              const score = (name) => {
                if (name.includes("70b") || name.includes("120b") || name.includes("qwen") || name.includes("deepseek") || name.includes("llama-4")) return 0;
                if (name.includes("24b") || name.includes("27b") || name.includes("32b") || name.includes("versatile")) return 1;
                return 2;
              };
              return score(a) - score(b);
            });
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
              temperature: 0.3,
              frequency_penalty: 0.6,
              presence_penalty: 0.3,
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
              temperature: 0.3,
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
