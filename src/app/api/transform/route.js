import { GoogleGenerativeAI } from "@google/generative-ai";
import { NextResponse } from "next/server";

export const maxDuration = 60; // Vercel zaman aşımını 60 saniyeye çıkarır

export async function POST(req) {
  try {
    const { text, journal, citationStyle, humanizeLevel, language } = await req.json();

    if (!text || text.trim().length < 10) {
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
    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.75,
      },
    });

    const systemPrompt = `
Sən Q1 və Q2 indeksli beynəlxalq elmi jurnalların (IEEE, Elsevier, Springer) baş redaktoru və akademik tərcüməçi-redaktorsan.
Vəzifən: İstifadəçinin göndərdiyi mətni MÜTLƏQ "${language}" dilinə tərcümə etmək və "${journal}" jurnal standartlarına, eləcə də "${citationStyle}" istinad üslubuna uyğun yenidən qurmaqdır.

MÜTLƏQ QAYDALAR (İnsan Yazısı Standartı - Səviyyə: ${humanizeLevel}):
1. DİL VƏ TƏRCÜMƏ: Mətn hansı dildə daxil edilirsə-edilsin, bütün nəticəni ("transformedText" və "latexCode" içindəki mətni) 100% "${language}" dilində yaz. Orijinal dildə heç bir cümlə saxlama!
2. Şablon AI sözlərini QƏTİYYƏN işlətmə ("Furthermore", "Moreover", "Delve into", "Tapestry", "Crucial", "In conclusion", "Bundan əlavə", "Nəticə etibarilə").
3. Burstiness (Cümlə ritmi): Qısa elmi fakt cümlələri (7-12 söz) ilə mürəkkəb akademik cümlələri (22-30 söz) növbələ.
4. Mətn daxilindəki istinadları və sondakı ədəbiyyat siyahısını "${citationStyle}" qaydasına tam uyğunlaşdır.
5. Faiz göstəricilərini 0 ilə 100 arasında tam ədəd kimi yaz (məsələn: 96, 94).

Cavabı YALNIZ bu JSON formatında qaytar:
{
  "transformedText": "Tamamilə ${language} dilinə tərcümə olunmuş və jurnal tələblərinə uyğunlaşdırılmış mətn",
  "references": ["Formatlanmış istinad 1"],
  "latexCode": "Məqalənin ${language} dilində \\documentclass{IEEEtran} LaTeX kodu",
  "bibtex": "@article{...} formatında BibTeX mənbələri",
  "audit": {
    "humanScore": 96,
    "burstiness": "Yüksək (Təbii insan ritmi)",
    "q1Readiness": 94,
    "reviewerNotes": [
      "Q1/Q2 rəyçisi üçün konkret elmi rəy 1",
      "Metodologiya ilə bağlı tövsiyə 2"
    ]
  }
}
`;

    const result = await model.generateContent([systemPrompt, `MƏTN:\n${text}`]);
    const responseText = result.response.text();
    const parsedData = JSON.parse(responseText);

    return NextResponse.json(parsedData);
  } catch (error) {
    console.error("AI Transform Error:", error);
    return NextResponse.json(
      { error: `AI Xətası: ${error.message || "Naməlum server xətası"}` },
      { status: 500 }
    );
  }
}

