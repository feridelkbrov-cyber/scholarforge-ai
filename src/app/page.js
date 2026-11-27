  const handleTransform = async () => {
    if (!inputText.trim()) return;
    setLoading(true);
    setResult(null);

    const chunks = splitIntoChunks(inputText, 2000); // 20 yerine ~11 parça yapar, daha hızlı biter
    let combinedText = [];
    let combinedRefs = [];
    let combinedLatex = [];
    let combinedBibtex = [];
    let lastAudit = null;

    try {
      for (let i = 0; i < chunks.length; i++) {
        let data = null;

        // Her parça için 503 yoğunluk hatasına karşı 3 kez otomatik tekrar dene
        for (let attempt = 1; attempt <= 3; attempt++) {
          setProgressText(
            attempt === 1
              ? `Hissə ${i + 1} / ${chunks.length} emal edilir...`
              : `Hissə ${i + 1} / ${chunks.length} (Google sunucusu gözlənilir, cəhd ${attempt}/3)...`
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

          const rawText = await res.text();
          let parsed;
          try {
            parsed = JSON.parse(rawText);
          } catch {
            parsed = { error: `Server cavab vermədi (Status ${res.status})` };
          }

          if (res.ok && !parsed.error) {
            data = parsed;
            break;
          }

          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 3500)); // 3.5 saniye bekleyip tekrar dener
          } else {
            throw new Error(parsed.error || `Server xətası: ${res.status}`);
          }
        }

        combinedText.push(data.transformedText);
        if (Array.isArray(data.references)) combinedRefs.push(...data.references);
        if (data.latexCode) combinedLatex.push(data.latexCode);
        if (data.bibtex) combinedBibtex.push(data.bibtex);
        if (data.audit) lastAudit = data.audit;

        // Bir sonraki parçaya geçmeden önce API limitine takılmamak için 1 saniye bekle
        if (i < chunks.length - 1) {
          await new Promise((r) => setTimeout(r, 1000));
        }
      }

      setResult({
        transformedText: combinedText.join("\n\n"),
        references: [...new Set(combinedRefs)],
        latexCode: combinedLatex.join("\n\n"),
        bibtex: combinedBibtex.join("\n\n"),
        audit: lastAudit,
      });
    } catch (err) {
      alert(err.message);
    } finally {
      setLoading(false);
      setProgressText("");
    }
  };
