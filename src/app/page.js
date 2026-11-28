  const handleTransform = async () => {
    if (!inputText.trim()) return;
    setLoading(true);
    setResult(null);

    const sourceArray =
      paragraphList.length > 0
        ? paragraphList
        : inputText.split(/\n+/).filter((l) => l.trim());

    const chunks = splitArrayIntoChunks(sourceArray, 700);
    let allTranslatedParagraphs = [];
    let combinedRefs = [];
    let combinedLatex = [];
    let combinedBibtex = [];
    let lastAudit = null;

    const translateBatch = async (batch, label) => {
      for (let attempt = 1; attempt <= 3; attempt++) {
        setProgressText(
          attempt === 1 ? label : `${label} (Yenidən yoxlanılır ${attempt}/3)...`
        );

        const res = await fetch("/api/transform", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paragraphs: batch,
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

        if (res.ok && !parsed.error && Array.isArray(parsed.translatedParagraphs)) {
          return parsed;
        }

        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 2000));
        } else {
          throw new Error(parsed.error || `Server xətası: ${res.status}`);
        }
      }
    };

    try {
      for (let i = 0; i < chunks.length; i++) {
        const data = await translateBatch(
          chunks[i],
          `Hissə ${i + 1} / ${chunks.length} tərcümə edilir...`
        );

        const chunkTranslated = data.translatedParagraphs;
        for (let idx = 0; idx < chunks[i].length; idx++) {
          let tr = chunkTranslated[idx] ? String(chunkTranslated[idx]).trim() : "";
          // Əgər AI hansısa abzası və ya başlığı atlayıb orijinal dildə saxlayıbsa, təkbaşına tərcümə et
          if (!tr || tr.toLowerCase() === chunks[i][idx].toLowerCase()) {
            const singleData = await translateBatch(
              [chunks[i][idx]],
              `Hissə ${i + 1} (${idx + 1}-ci abzas tamamlanır)...`
            );
            tr = singleData.translatedParagraphs?.[0]
              ? String(singleData.translatedParagraphs[0]).trim()
              : chunks[i][idx];
          }
          allTranslatedParagraphs.push(tr);
        }

        if (Array.isArray(data.references)) combinedRefs.push(...data.references);
        if (data.latexCode) combinedLatex.push(data.latexCode);
        if (data.bibtex) combinedBibtex.push(data.bibtex);
        if (data.audit) lastAudit = data.audit;
      }

      setResult({
        translatedParagraphs: allTranslatedParagraphs,
        transformedText: allTranslatedParagraphs.join("\n\n"),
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
