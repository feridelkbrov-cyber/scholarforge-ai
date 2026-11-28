import { GoogleGenerativeAI } from "@google/generative-ai";
import { NextResponse } from "next/server";

export const maxDuration = 60;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

    const isAzerbaijani = language.toLowerCase().includes("azərbaycan");

    const azRules = isAzerbaijani
      ? `
AZƏRBAYCAN DİLİ ÜÇÜN XÜSUSİ QƏTİ QAYDALAR:
- Qətiyyən Türkiyə türkcəsi sözləri və şəkilçiləri işlətmə! ("makinə", "məşin" YOX -> "maşın"; "geliştirildi" YOX -> "inkişaf etdirildi / yaradıldı"; "bilgisayar" YOX -> "kompüter"; "hesap" YOX -> "hesab"; "kullanan" YOX -> "istifadə edən").
- Orijinal mətndəki skan/hərf xətalarını düzəlt: "Biaise Pascal" -> "Blez Paskal (Blaise Pascal)", "Passerine" -> "Paskalina (Pascaline)", "Liebniz" -> "Leybnits (Leibniz)", "Charles Babbage" -> "Çarlz Bebbic", "form England" -> "İngiltərədən", "paper taper" -> "kağız lent".
- Elmi və ədəbi Azərbaycan dilinin orfoqrafiya və üslub normalarına 100% əməl et.`
      : "";

    const systemPrompt = `Sən yüksək ixtisaslı elmi tərcüməçi, filoloq-korrektor və Q1/Q2 jurnal redaktorusan.
Sənə ${inputList.length} abzasdan ibarət JSON massivi ("paragraphs") verilir.

TAPŞIRIQ:
1. Massivdəki HƏR BİR abzası mənasına 100% uyğun şəkildə "${language}" dilinə tərcümə et.
2. Mətni "${journal}" standartına, "${citationStyle}" istinad üslubuna (${humanizeLevel}) uyğunlaşdır.
3. Heç bir sözü və ya cümləni təkrarlama.
4. Cavabdakı "translatedParagraphs" massivinin uzunluğu DƏQİQ ${inputList.length} olmalıdır.
${azRules}

YALNIZ bu JSON formatında cavab ver:
{
  "translatedParagraphs": ["0-cı abzasın 100% düzgün tərcüməsi", "1-ci abzasın tərcüməsi"],
  "references": ["İstinad 1"],
  "latexCode": "${language} dilində qısa LaTeX kodu",
  "bibtex": "@article{...}",
  "audit": {
    "humanScore": 98,
    "burstiness": "Yüksək",
    "q1Readiness": 97,
    "reviewerNotes": ["Rəy 1"]
  }
}`;

    const userPayload = JSON.stringify({ paragraphs: inputList });

    let groqError = null;
    let geminiError = null;

    const tryGemini = async () => {
      if (!process.env.GEMINI_API_KEY) return null;
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY.trim());
      const geminiModels = ["gemini-3.8-flash-lite-preview", "gemini-3.8-flash"];

      for (const modelName of geminiModels) {
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.15,
            },
          });
          const result = await model.generateContent([systemPrompt, userPayload]);
          if (result) {
            const parsed = JSON.parse(result.response.text());
            if (Array.isArray(parsed.translatedParagraphs) && parsed.translatedParagraphs.length === inputList.length) {
              return parsed;
            }
          }
        } catch (err) {
          geminiError = err.message;
        }
      }
      return null;
    };

    const callGroqWithRetry = async (apiKey, modelId, messages, temp) => {
      for (let retry = 0; retry < 2; retry++) {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: modelId,
            messages,
            temperature: temp,
            frequency_penalty: 0.5,
            response_format: { type: "json_object" },
          }),
        });

        if (res.ok) {
          return await res.json();
        }

        const errText = await res.text();
        // Əgər 429 (dəqiqəlik token limiti) gələrsə, mesajdakı saniyə qədər gözlə və təkrar yoxla
        if (res.status === 429 && retry === 0) {
          const matchSec = errText.match(/try again in ([0-9.]+)s/i);
          const sleepMs = matchSec ? Math.min(Math.ceil(parseFloat(matchSec[1]) * 1000) + 1000, 22000) : 18000;
          await wait(sleepMs);
          continue;
        }

        throw new Error(`Groq (${modelId} - ${res.status}): ${errText}`);
      }
    };

    const tryGroq = async () => {
      if (!process.env.GROQ_API_KEY) {
        groqError = "GROQ_API_KEY tapılmadı.";
        return null;
      }
      const apiKey = process.env.GROQ_API_KEY.trim();
      try {
        let candidateModels = ["qwen-qwq-32b", "deepseek-r1-distill-llama-70b", "llama-3.1-8b-instant"];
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
                !id.includes("vision") &&
                !id.includes("orpheus") &&
                !id.includes("canopylabs") &&
                !id.includes("allam")
            );

          if (liveIds.length > 0) {
            liveIds.sort((a, b) => {
              const score = (name) => {
                if (name.includes("120b") || name.includes("70b") || name.includes("qwen") || name.includes("deepseek") || name.includes("llama-4")) return 0;
                if (name.includes("32b") || name.includes("27b") || name.includes("24b") || name.includes("versatile")) return 1;
                return 2;
              };
              return score(a) - score(b);
            });
            candidateModels = liveIds;
          }
        }

        for (const modelId of candidateModels) {
          try {
            const groqData = await callGroqWithRetry(
              apiKey,
              modelId,
              [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPayload },
              ],
              0.15
            );

            const content = groqData?.choices?.[0]?.message?.content;
            if (content) {
              const parsed = JSON.parse(content);
              if (Array.isArray(parsed.translatedParagraphs) && parsed.translatedParagraphs.length > 0) {
                // Korrektor keçidi
                const proofPrompt = `Sən peşəkar ${language} dili filoloq-korrektorusan. Orijinal ("original") və ilkin tərcüməni ("draft") yoxla. Bütün qrammatik, orfoqrafik və terminoloji səhvləri düzəlt.${azRules} Massivin uzunluğu DƏQİQ ${parsed.translatedParagraphs.length} olmalıdır. YALNIZ {"corrected": [...]} JSON qaytar.`;

                try {
                  const proofData = await callGroqWithRetry(
                    apiKey,
                    modelId,
                    [
                      { role: "system", content: proofPrompt },
                      {
                        role: "user",
                        content: JSON.stringify({
                          original: inputList,
                          draft: parsed.translatedParagraphs,
                        }),
                      },
                    ],
                    0.1
                  );

                  const proofContent = proofData?.choices?.[0]?.message?.content;
                  if (proofContent) {
                    const proofParsed = JSON.parse(proofContent);
                    if (
                      Array.isArray(proofParsed.corrected) &&
                      proofParsed.corrected.length === parsed.translatedParagraphs.length
                    ) {
                      parsed.translatedParagraphs = proofParsed.corrected;
                    }
                  }
                } catch (_) {}

                return parsed;
              }
            }
          } catch (err) {
            groqError = err.message;
          }
        }
      } catch (err) {
        groqError = `Groq bağlantı xətası: ${err.message}`;
      }
      return null;
    };

    if (isAzerbaijani) {
      const gemResult = await tryGemini();
      if (gemResult) return NextResponse.json(gemResult);

      const groqResult = await tryGroq();
      if (groqResult) return NextResponse.json(groqResult);
    } else {
      const groqResult = await tryGroq();
      if (groqResult) return NextResponse.json(groqResult);

      const gemResult = await tryGemini();
      if (gemResult) return NextResponse.json(gemResult);
    }

    throw new Error(`${groqError || ""} | Gemini: ${geminiError || "məşğuldur"}`);
  } catch (error) {
    return NextResponse.json(
      { error: `Xəta: ${error.message || "Naməlum server xətası"}` },
      { status: 500 }
    );
  }
}
