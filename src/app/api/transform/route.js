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
- Əgər daxil edilən mətn ARTİQ Azərbaycan dilindədirsə, onu olduğu kimi kopyalama! Cümlələrin quruluşunu dəyiş, elmi sinonimlərdən və akademik ifadələrdən istifadə edərək mətni yüksək səviyyədə PARAFRAZ ET (yenidən ifadə et), amma əsas mənanı, faktları və elmi fikri 100% qoru!
- Qətiyyən Türkiyə türkcəsi sözləri və şəkilçiləri işlətmə! ("makinə", "məşin" YOX -> "maşın"; "geliştirildi" YOX -> "inkişaf etdirildi"; "bilgisayar" YOX -> "kompüter"; "hesap" YOX -> "hesab"; "kullanan" YOX -> "istifadə edən").
- Orijinal mətndəki skan/hərf xətalarını düzəlt: "Biaise Pascal" -> "Blez Paskal (Blaise Pascal)", "Passerine" -> "Paskalina (Pascaline)", "Liebniz" -> "Leybnits (Leibniz)", "Charles Babbage" -> "Çarlz Bebbic".
- Elmi üslubda şəxssiz/məchul növ işlət və durğu işarələrinə ("ki" bağlayıcısından sonra vergül, ara sözlərdən sonra vergül, təriflərdə tire) tam əməl et.`
      : "";

    const systemPrompt = `Sən yüksək ixtisaslı elmi redaktor, akademik parafraz mütəxəssisi, tərcüməçi və Q1/Q2 jurnal rəyçisisən.
Sənə ${inputList.length} abzasdan ibarət JSON massivi ("paragraphs") verilir.

TAPŞIRIQ:
1. Hər bir abzası "${language}" dilində təqdim et:
   - Əgər mətn başqa dildədirsə, "${language}" dilinə 100% dəqiq akademik tərcümə et.
   - Əgər mətn ARTİQ "${language}" dilindədirsə, mənanı 100% qorumaq şərtilə cümlə strukturlarını dəyiş, elmi üslubu dərinləşdir (Akademik Parafraz).
2. Mətni "${journal}" standartına, "${citationStyle}" istinad üslubuna (${humanizeLevel}) uyğunlaşdır.
3. Heç bir sözü və ya cümləni təkrarlama, durğu işarələrini düzgün qoy.
4. Cavabdakı "translatedParagraphs" massivinin uzunluğu DƏQİQ ${inputList.length} olmalıdır.
${azRules}

YALNIZ bu JSON formatında cavab ver:
{
  "translatedParagraphs": ["0-cı abzasın redaktə edilmiş forması", "1-ci abzasın redaktə edilmiş forması"],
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
    const errors = [];

    // 1. GOOGLE GEMINI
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
              temperature: 0.4,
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
          errors.push(`Gemini: ${err.message.slice(0, 80)}`);
        }
      }
      return null;
    };

    // 2. OPENROUTER (12 saniyə vaxt limiti ilə)
    const tryOpenRouter = async () => {
      if (!process.env.OPENROUTER_API_KEY) return null;
      const apiKey = process.env.OPENROUTER_API_KEY.trim();
      const orModels = [
        "qwen/qwen-2.5-72b-instruct",
        "meta-llama/llama-3.3-70b-instruct:free",
        "openrouter/auto",
      ];

      for (const modelId of orModels) {
        try {
          const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            signal: AbortSignal.timeout(12000),
            headers: {
              "Authorization": `Bearer ${apiKey}`,
              "Content-Type": "application/json",
              "HTTP-Referer": "https://scholarforge-ai-murex.vercel.app",
              "X-Title": "ScholarForge AI",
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

          if (res.ok) {
            const data = await res.json();
            const raw = data.choices?.[0]?.message?.content || "";
            const cleaned = raw.replace(/```json\s*|```/g, "").trim();
            const parsed = JSON.parse(cleaned);
            if (Array.isArray(parsed.translatedParagraphs) && parsed.translatedParagraphs.length === inputList.length) {
              return parsed;
            }
          } else {
            errors.push(`OpenRouter (${res.status})`);
          }
        } catch (err) {
          errors.push(`OpenRouter: ${err.message.slice(0, 60)}`);
        }
      }
      return null;
    };

    // 3. COHERE (12 saniyə vaxt limiti ilə)
    const tryCohere = async () => {
      if (!process.env.COHERE_API_KEY) return null;
      const apiKey = process.env.COHERE_API_KEY.trim();
      const cohereModels = ["command-r-plus-08-2024", "command-r-08-2024"];

      for (const modelId of cohereModels) {
        try {
          const res = await fetch("https://api.cohere.com/v2/chat", {
            method: "POST",
            signal: AbortSignal.timeout(12000),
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

          if (res.ok) {
            const data = await res.json();
            const raw = data.message?.content?.[0]?.text || "";
            const cleaned = raw.replace(/```json\s*|```/g, "").trim();
            const parsed = JSON.parse(cleaned);
            if (Array.isArray(parsed.translatedParagraphs) && parsed.translatedParagraphs.length === inputList.length) {
              return parsed;
            }
          } else {
            errors.push(`Cohere (${res.status})`);
          }
        } catch (err) {
          errors.push(`Cohere: ${err.message.slice(0, 60)}`);
        }
      }
      return null;
    };

    // 4. GROQ (Sürətli 12s timeout ilə)
    const tryGroq = async () => {
      if (!process.env.GROQ_API_KEY) return null;
      const apiKey = process.env.GROQ_API_KEY.trim();
      try {
        let candidateModels = ["qwen-qwq-32b", "deepseek-r1-distill-llama-70b", "llama-3.1-8b-instant"];
        const modelsRes = await fetch("https://api.groq.com/openai/v1/models", {
          signal: AbortSignal.timeout(6000),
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
            candidateModels = liveIds.slice(0, 4);
          }
        }

        for (const modelId of candidateModels) {
          try {
            const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
              method: "POST",
              signal: AbortSignal.timeout(12000),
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
                frequency_penalty: 0.5,
                response_format: { type: "json_object" },
              }),
            });

            if (res.ok) {
              const groqData = await res.json();
              const content = groqData?.choices?.[0]?.message?.content;
              if (content) {
                const parsed = JSON.parse(content);
                if (Array.isArray(parsed.translatedParagraphs) && parsed.translatedParagraphs.length === inputList.length) {
                  return parsed;
                }
              }
            } else if (res.status === 429) {
              await wait(3500);
            } else {
              errors.push(`Groq (${modelId} - ${res.status})`);
            }
          } catch (err) {
            errors.push(`Groq (${modelId}): ${err.message.slice(0, 50)}`);
          }
        }
      } catch (err) {
        errors.push(`Groq: ${err.message.slice(0, 60)}`);
      }
      return null;
    };

    const pipeline = isAzerbaijani
      ? [tryGemini, tryOpenRouter, tryCohere, tryGroq]
      : [tryOpenRouter, tryCohere, tryGroq, tryGemini];

    for (const engine of pipeline) {
      const result = await engine();
      if (result) {
        return NextResponse.json(result);
      }
    }

    throw new Error(errors.slice(0, 3).join(" | ") || "Server məşğuldur, yenidən yoxlayın.");
  } catch (error) {
    return NextResponse.json(
      { error: `Xəta: ${error.message || "Naməlum server xətası"}` },
      { status: 500 }
    );
  }
}
