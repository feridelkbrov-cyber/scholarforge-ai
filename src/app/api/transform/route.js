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

    const isAzerbaijani = language.toLowerCase().includes("azərbaycan");

    const azRules = isAzerbaijani
      ? `
AZƏRBAYCAN DİLİ ÜÇÜN XÜSUSİ QƏTİ QAYDALAR:
- Qətiyyən Türkiyə türkcəsi sözləri və şəkilçiləri işlətmə! ("makinə", "məşin" YOX -> "maşın"; "geliştirildi" YOX -> "inkişaf etdirildi / yaradıldı"; "bilgisayar" YOX -> "kompüter"; "hesap" YOX -> "hesab"; "kullanan" YOX -> "istifadə edən").
- Orijinal ingilis mətnindəki skan/hərf xətalarını düzəlt: "Biaise Pascal" -> "Blez Paskal (Blaise Pascal)", "Passerine" -> "Paskalina (Pascaline)", "Liebniz" -> "Leybnits (Leibniz)", "Charles Babbage" -> "Çarlz Bebbic", "form England" -> "İngiltərədən", "paper taper" -> "kağız lent".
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

    // Gemini funksiyası (Azərbaycan dili üçün ən yüksək dəqiqlik)
    const tryGemini = async () => {
      if (!process.env.GEMINI_API_KEY) return null;
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY.trim());
      const geminiModels = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"];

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

    // Groq funksiyası (İkiqat korrektor yoxlaması ilə)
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
                !id.includes("vision")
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
              temperature: 0.15,
              frequency_penalty: 0.5,
              response_format: { type: "json_object" },
            }),
          });

          if (groqRes.ok) {
            const groqData = await groqRes.json();
            const content = groqData.choices?.[0]?.message?.content;
            if (content) {
              const parsed = JSON.parse(content);
              if (Array.isArray(parsed.translatedParagraphs) && parsed.translatedParagraphs.length > 0) {
                // Korrektor keçidi
                const proofPrompt = `Sən peşəkar ${language} dili filoloq-korrektorusan. Orijinal ("original") və ilkin tərcüməni ("draft") yoxla. Bütün qrammatik, orfoqrafik və terminoloji səhvləri düzəlt.${azRules} Massivin uzunluğu DƏQİQ ${parsed.translatedParagraphs.length} olmalıdır. YALNIZ {"corrected": [...]} JSON qaytar.`;

                try {
                  const proofRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
                    method: "POST",
                    headers: {
                      "Authorization": `Bearer ${apiKey}`,
                      "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                      model: modelId,
                      messages: [
                        { role: "system", content: proofPrompt },
                        {
                          role: "user",
                          content: JSON.stringify({
                            original: inputList,
                            draft: parsed.translatedParagraphs,
                          }),
                        },
                      ],
                      temperature: 0.1,
                      response_format: { type: "json_object" },
                    }),
                  });

                  if (proofRes.ok) {
                    const proofData = await proofRes.json();
                    const proofContent = proofData.choices?.[0]?.message?.content;
                    if (proofContent) {
                      const proofParsed = JSON.parse(proofContent);
                      if (
                        Array.isArray(proofParsed.corrected) &&
                        proofParsed.corrected.length === parsed.translatedParagraphs.length
                      ) {
                        parsed.translatedParagraphs = proofParsed.corrected;
                      }
                    }
                  }
                } catch (_) {}

                return parsed;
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
      return null;
    };

    // Azərbaycan dili üçün əvvəl Gemini-ni yoxla (ən təmiz dil keyfiyyəti), sonra Groq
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
