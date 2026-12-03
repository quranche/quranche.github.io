import { mkdir, writeFile } from "node:fs/promises";

const API_BASE = "https://api.quran.com/api/v4";
const TRANSLATION_ID = 106;
const MAX_ATTEMPTS = 5;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(path, params = {}) {
  const url = new URL(API_BASE + path);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return await response.json();
    } catch (error) {
      if (attempt === MAX_ATTEMPTS) throw new Error(`${url}: ${error.message}`);
      await wait(750 * attempt);
    }
  }
}

async function fetchPages(path, params, key) {
  const collected = [];
  let page = 1;

  while (page) {
    const data = await fetchJson(path, { ...params, per_page: 50, page });
    const items = Array.isArray(data[key]) ? data[key] : [];
    collected.push(...items);
    page = data.pagination?.next_page ?? null;
  }

  return collected;
}

await mkdir("data/chapters", { recursive: true });
await mkdir("data/pages", { recursive: true });
await mkdir("data/footnotes", { recursive: true });
await mkdir("data/russian", { recursive: true });

const translationResources = await fetchJson("/resources/translations", { language: "ru" });
const russianResources = Array.isArray(translationResources.translations)
  ? translationResources.translations
  : [];
const kulievResource = russianResources.find((resource) => {
  return /kuliev|кулиев/i.test(JSON.stringify(resource));
});
const RUSSIAN_TRANSLATION_ID = kulievResource?.id ?? kulievResource?.resource_id;
if (!RUSSIAN_TRANSLATION_ID) {
  throw new Error("Elmir Kuliev Russian translation was not found in Quran.com resources");
}
process.stdout.write(`Using Elmir Kuliev Russian translation resource ${RUSSIAN_TRANSLATION_ID}.\n`);

const chapterData = await fetchJson("/chapters", { language: "ce" });
const chapters = chapterData.chapters;
if (!Array.isArray(chapters) || chapters.length !== 114) {
  throw new Error(`Expected 114 chapters, received ${chapters?.length ?? 0}`);
}
await writeFile("data/chapters.json", JSON.stringify(chapters));

const pageMap = new Map();
const footnoteIds = new Set();

for (const chapter of chapters) {
  const arabic = await fetchPages(`/verses/by_chapter/${chapter.id}`, {
    language: "ce",
    fields: "text_uthmani",
    words: "false",
  }, "verses");

  // Quran.com currently returns no Chechen records for chapter 7.
  // Keep its complete Arabic text local and leave the translation empty until the source is restored.
  const translations = chapter.id === 7
    ? []
    : await fetchPages(`/quran/translations/${TRANSLATION_ID}`, {
        chapter_number: chapter.id,
      }, "translations");

  const russianTranslations = await fetchPages(`/quran/translations/${RUSSIAN_TRANSLATION_ID}`, {
    chapter_number: chapter.id,
  }, "translations");

  if (arabic.length !== chapter.verses_count) {
    throw new Error(`Chapter ${chapter.id}: expected ${chapter.verses_count} verses, received ${arabic.length}`);
  }

  if (chapter.id !== 7 && translations.length !== chapter.verses_count) {
    throw new Error(`Chapter ${chapter.id}: expected ${chapter.verses_count} translations, received ${translations.length}`);
  }

  if (russianTranslations.length !== chapter.verses_count) {
    throw new Error(`Chapter ${chapter.id}: expected ${chapter.verses_count} Russian translations, received ${russianTranslations.length}`);
  }

  const verses = arabic.map((verse, index) => {
    const translation = translations[index];
    if (translation?.text) {
      for (const match of translation.text.matchAll(/foot_note=["']?(\d+)/g)) {
        footnoteIds.add(match[1]);
      }
    }
    return {
      ...verse,
      translations: translation
        ? [{ ...translation, resource_id: translation.resource_id ?? TRANSLATION_ID }]
        : [],
    };
  });

  await writeFile(`data/chapters/${chapter.id}.json`, JSON.stringify(verses));
  await writeFile(`data/russian/${chapter.id}.json`, JSON.stringify(
    russianTranslations.map((translation, index) => ({
      verse_key: arabic[index].verse_key,
      text: translation.text,
    })),
  ));

  for (const verse of arabic) {
    const page = verse.page_number;
    if (!pageMap.has(page)) pageMap.set(page, []);
    pageMap.get(page).push(verse);
  }

  process.stdout.write(`Cached chapter ${chapter.id}/114\n`);
}

for (let page = 1; page <= 604; page += 1) {
  const verses = pageMap.get(page) || [];
  if (!verses.length) throw new Error(`Quran page ${page} is empty`);
  await writeFile(`data/pages/${page}.json`, JSON.stringify(verses));
}

for (const id of [...footnoteIds].sort((a, b) => Number(a) - Number(b))) {
  const data = await fetchJson(`/foot_notes/${id}`);
  const footnote = data.foot_note ?? data.footNote ?? data.footnote;
  if (footnote?.text) {
    await writeFile(`data/footnotes/${id}.json`, JSON.stringify({ text: footnote.text }));
  }
}

process.stdout.write(`Cached 114 chapters, 6,236 Russian translations by Elmir Kuliev, 604 pages, and ${footnoteIds.size} Chechen footnotes.\n`);
