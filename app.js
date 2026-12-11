const CHECHEN_TRANSLATION_ID = 106;
const CURRENT_APP_VERSION = "2026.12.12.41";
const LAST_SEEN_VERSION_KEY = "quran-chechen-last-seen-version";
const ACCEPTED_UPDATE_KEY = "quran-chechen-accepted-update-v2";
const BASMALA = "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ";
const NOTES_STORAGE_KEY = "quran-chechen-notes-v1";
const BOOKMARKS_STORAGE_KEY = "quran-chechen-page-bookmarks-v1";
const READING_MODE_STORAGE_KEY = "quran-chechen-reading-mode-v1";
const LAST_PAGE_STORAGE_KEY = "quran-chechen-last-page-v1";
const MAX_QURAN_PAGE = 604;

const state = {
  chapters: [],
  activeChapter: 1,
  chapterCache: new Map(),
  russianTranslationCache: new Map(),
  pageCache: new Map(),
  pageRequests: new Map(),
  footnoteCache: new Map(),
  notes: [],
  bookmarks: [],
  currentVerses: [],
  activeView: "reader",
  editingVerseKey: null,
  pendingVerseKey: null,
  requestController: null,
  activeFootnoteMarker: null,
  readingMode: localStorage.getItem(READING_MODE_STORAGE_KEY) === "arabic" ? "arabic" : "translation",
  activePage: Math.min(MAX_QURAN_PAGE, Math.max(1, Number(localStorage.getItem(LAST_PAGE_STORAGE_KEY)) || 1)),
  activePageChapterId: null,
  pageRequestController: null,
  pageTransitioning: false,
  suppressPageTap: false,
};

const elements = {
  list: document.querySelector("#surahList"),
  verses: document.querySelector("#verses"),
  title: document.querySelector("#surahTitle"),
  meta: document.querySelector("#surahMeta"),
  status: document.querySelector("#readerStatus"),
  basmala: document.querySelector("#basmala"),
  template: document.querySelector("#verseTemplate"),
  fontSize: document.querySelector("#fontSize"),
  menuButton: document.querySelector("#menuButton"),
  closeSidebar: document.querySelector("#closeSidebar"),
  scrim: document.querySelector("#scrim"),
  reader: document.querySelector("#reader"),
  notesView: document.querySelector("#notesView"),
  notesList: document.querySelector("#notesList"),
  notesCount: document.querySelector("#notesCount"),
  notesBadge: document.querySelector("#notesBadge"),
  bookmarksView: document.querySelector("#bookmarksView"),
  learningView: document.querySelector("#learningView"),
  bookmarksList: document.querySelector("#bookmarksList"),
  bookmarksCount: document.querySelector("#bookmarksCount"),
  navItems: document.querySelectorAll("[data-view-target]"),
  noteDialog: document.querySelector("#noteDialog"),
  mushafTranslation: document.querySelector("#mushafTranslation"),
  mushafTranslationClose: document.querySelector("#mushafTranslationClose"),
  mushafTranslationNote: document.querySelector("#mushafTranslationNote"),
  mushafTranslationKey: document.querySelector("#mushafTranslationKey"),
  mushafTranslationArabic: document.querySelector("#mushafTranslationArabic"),
  mushafTranslationText: document.querySelector("#mushafTranslationText"),
  mushafTranslationFootnote: document.querySelector("#mushafTranslationFootnote"),
  noteForm: document.querySelector("#noteForm"),
  noteDialogClose: document.querySelector("#noteDialogClose"),
  noteDialogTitle: document.querySelector("#noteDialogTitle"),
  noteVerseKey: document.querySelector("#noteVerseKey"),
  noteText: document.querySelector("#noteText"),
  deleteNote: document.querySelector("#deleteNote"),
  pageBookmarkButton: document.querySelector("#pageBookmarkButton"),
  themeButton: document.querySelector("#themeButton"),
  readingModeButtons: document.querySelectorAll("[data-reading-mode]"),
  mushafPager: document.querySelector("#mushafPager"),
  mushafPageCounter: document.querySelector("#mushafPageCounter"),
  previousPage: document.querySelector("#previousPage"),
  nextPage: document.querySelector("#nextPage"),
  russianDialog: document.querySelector("#russianDialog"),
  russianDialogClose: document.querySelector("#russianDialogClose"),
  russianVerseKey: document.querySelector("#russianVerseKey"),
  russianTranslationText: document.querySelector("#russianTranslationText"),
  updateDialog: document.querySelector("#updateDialog"),
  updateDialogClose: document.querySelector("#updateDialogClose"),
  updateVersion: document.querySelector("#updateVersion"),
  updateChanges: document.querySelector("#updateChanges"),
  updateAppButton: document.querySelector("#updateAppButton"),
};

let pendingAppVersion = CURRENT_APP_VERSION;

let mushafChromeTimer;
let swipeStart = null;
let resizeFitTimer;
let pageTapTimer;
let verseHoldTimer;
let popupVerse = null;
let bookmarkScrollFrame = 0;
let translationTouch = null;
let translationTapBlockedUntil = 0;
let editingVerse = null;
let translationGeneration = 0;

const footnotePopover = document.createElement("aside");
footnotePopover.className = "footnote-popover";
footnotePopover.hidden = true;
footnotePopover.setAttribute("role", "dialog");
footnotePopover.setAttribute("aria-label", "Пояснение к переводу");
footnotePopover.innerHTML = `
  <button class="footnote-close" type="button" aria-label="Закрыть пояснение">×</button>
  <div class="footnote-content"></div>`;
document.body.append(footnotePopover);

const footnoteContent = footnotePopover.querySelector(".footnote-content");
const footnoteClose = footnotePopover.querySelector(".footnote-close");
let footnoteCloseTimer;

function loadNotes() {
  try {
    const saved = JSON.parse(localStorage.getItem(NOTES_STORAGE_KEY) || "[]");
    state.notes = Array.isArray(saved) ? saved : [];
  } catch {
    state.notes = [];
  }
  updateNotesIndicators();
}

function persistNotes() {
  localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(state.notes));
  updateNotesIndicators();
}

function loadBookmarks() {
  try {
    const saved = JSON.parse(localStorage.getItem(BOOKMARKS_STORAGE_KEY) || "[]");
    state.bookmarks = Array.isArray(saved)
      ? saved.map((item) => typeof item === "number" ? { page: item, addedAt: 0 } : item)
        .filter((item) => item?.mode === "translation"
          ? typeof item.verseKey === "string" && /^[1-9]\d*:[1-9]\d*$/.test(item.verseKey)
          : Number.isInteger(item?.page) && item.page >= 1 && item.page <= MAX_QURAN_PAGE)
      : [];
  } catch {
    state.bookmarks = [];
  }
  updateBookmarkIndicators();
}

function persistBookmarks() {
  localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(state.bookmarks));
  updateBookmarkIndicators();
}

function bookmarkIdentity(bookmark) {
  return bookmark.mode === "translation" ? "translation:" + bookmark.verseKey : "page:" + bookmark.page;
}

function currentReadingBookmark() {
  if (state.readingMode === "arabic") {
    return { page: state.activePage };
  }
  const cards = elements.verses.querySelectorAll(".verse-card[data-verse-key]");
  if (!cards.length) return null;
  const topbar = document.querySelector(".topbar");
  const top = topbar.offsetHeight + 8;
  const card = Array.from(cards).find((item) => item.getBoundingClientRect().bottom > top) || cards[cards.length - 1];
  const verseKey = card.dataset.verseKey;
  return { mode: "translation", verseKey };
}

function updateBookmarkIndicators() {
  const bookmark = state.activeView === "reader" ? currentReadingBookmark() : null;
  const saved = Boolean(bookmark && state.bookmarks.some((item) => bookmarkIdentity(item) === bookmarkIdentity(bookmark)));
  elements.bookmarksCount.textContent = state.bookmarks.length;
  elements.pageBookmarkButton.classList.toggle("active", saved);
  elements.pageBookmarkButton.setAttribute("aria-pressed", String(saved));
  const target = state.readingMode === "arabic" ? "страницу" : "аят";
  elements.pageBookmarkButton.setAttribute("aria-label", saved ? "Удалить " + target + " из закладок" : "Добавить " + target + " в закладки");
  elements.pageBookmarkButton.disabled = !bookmark;
}

function toggleCurrentPageBookmark() {
  if (state.activeView !== "reader" || state.pageTransitioning) return;
  const bookmark = currentReadingBookmark();
  if (!bookmark) return;
  const id = bookmarkIdentity(bookmark);
  if (state.bookmarks.some((item) => bookmarkIdentity(item) === id)) {
    state.bookmarks = state.bookmarks.filter((item) => bookmarkIdentity(item) !== id);
  } else {
    state.bookmarks = [...state.bookmarks, { ...bookmark, addedAt: Date.now() }];
  }
  persistBookmarks();
}

function updateNotesIndicators() {
  const count = state.notes.length;
  elements.notesCount.textContent = count;
  elements.notesBadge.textContent = count;
  elements.notesBadge.hidden = count === 0;
}

function noteForVerse(verseKey) {
  return state.notes.find((note) => note.verseKey === verseKey);
}

function localDataUrl(path) {
  const url = new URL(path, window.location.href);
  url.searchParams.set("v", CURRENT_APP_VERSION);
  return url;
}

async function fetchJson(url, signal) {
  const response = await fetch(url, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Local Quran data: ${response.status}`);
  return response.json();
}

function showUpdateDialog(manifest) {
  pendingAppVersion = manifest.version || CURRENT_APP_VERSION;
  elements.updateVersion.textContent = pendingAppVersion;
  elements.updateChanges.replaceChildren();
  (manifest.changes || []).forEach((change) => {
    const item = document.createElement("li");
    item.textContent = change;
    elements.updateChanges.append(item);
  });
  if (!elements.updateDialog.open) elements.updateDialog.showModal();
}

function compareAppVersions(a, b) {
  const valid = /^\d+(?:\.\d+){3}$/;
  if (!valid.test(a) || !valid.test(b)) return null;
  const left = a.split(".").map(Number), right = b.split(".").map(Number);
  for (let i = 0; i < 4; i += 1) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

async function reloadAppVersion(version) {
  await window.quranOffline?.prepareUpdate();
  const url = new URL("./index.html", window.location.href);
  url.hash = window.location.hash;
  url.searchParams.set("v", version);
  url.searchParams.set("refresh", Date.now());
  window.location.replace(url.href);
}

async function checkForUpdates() {
  try {
    const url = new URL("./version.json", window.location.href);
    url.searchParams.set("t", Date.now());
    const response = await fetch(url, { cache: "no-store", headers: { Accept: "application/json" } });
    if (!response.ok) return;
    const manifest = await response.json();
    const comparison = compareAppVersions(manifest.version, CURRENT_APP_VERSION);
    if (comparison === null) return;
    if (comparison <= 0) {
      // Running version is authoritative; never prompt to install it or downgrade it.
      localStorage.setItem(LAST_SEEN_VERSION_KEY, CURRENT_APP_VERSION);
      const accepted = localStorage.getItem(ACCEPTED_UPDATE_KEY);
      if (accepted && compareAppVersions(accepted, CURRENT_APP_VERSION) <= 0) {
        localStorage.removeItem(ACCEPTED_UPDATE_KEY);
      }
      return;
    }
    const accepted = localStorage.getItem(ACCEPTED_UPDATE_KEY) || localStorage.getItem(LAST_SEEN_VERSION_KEY);
    if (accepted === manifest.version) {
      // Already accepted: silently retry once from an old entry URL, without a dialog loop.
      const currentUrl = new URL(window.location.href);
      if (currentUrl.searchParams.get("v") !== manifest.version) await reloadAppVersion(manifest.version);
      return;
    }
    showUpdateDialog(manifest);
  } catch {}
}

async function applyAppUpdate() {
  if (compareAppVersions(pendingAppVersion, CURRENT_APP_VERSION) !== 1) {
    elements.updateDialog.close();
    return;
  }
  elements.updateAppButton.disabled = true;
  elements.updateAppButton.textContent = "Обновление…";
  try {
    localStorage.setItem(ACCEPTED_UPDATE_KEY, pendingAppVersion);
    await reloadAppVersion(pendingAppVersion);
  } catch {
    localStorage.removeItem(ACCEPTED_UPDATE_KEY);
    elements.updateAppButton.disabled = false;
    elements.updateAppButton.textContent = "Повторить обновление";
  }
}

async function loadChapters() {
  state.chapters = await fetchJson(localDataUrl("./data/chapters.json"));
  renderChapterList();
}

async function fetchChapterVerses(chapterId, signal) {
  if (state.chapterCache.has(chapterId)) return state.chapterCache.get(chapterId);

  const verses = await fetchJson(localDataUrl(`./data/chapters/${chapterId}.json`), signal);
  if (!Array.isArray(verses) || !verses.length) throw new Error(`Incomplete local Quran chapter ${chapterId}`);
  state.chapterCache.set(chapterId, verses);
  return verses;
}

async function fetchQuranPage(pageNumber, signal) {
  if (state.pageCache.has(pageNumber)) return state.pageCache.get(pageNumber);
  if (state.pageRequests.has(pageNumber)) return state.pageRequests.get(pageNumber);

  // Bound slow or stalled page requests, including prefetch requests.
  const controller = new AbortController();
  const abort = () => controller.abort();
  let timedOut = false;
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timeout = window.setTimeout(() => {
    timedOut = true;
    abort();
  }, 12000);
  const request = fetchJson(localDataUrl(`./data/pages/${pageNumber}.json`), controller.signal)
    .then((verses) => {
      if (!Array.isArray(verses) || !verses.length) throw new Error(`Incomplete local Quran page ${pageNumber}`);
      state.pageCache.set(pageNumber, verses);
      return verses;
    })
    .catch((error) => {
      if (timedOut) throw new Error("Page request timed out");
      throw error;
    })
    .finally(() => {
      window.clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      state.pageRequests.delete(pageNumber);
    });

  state.pageRequests.set(pageNumber, request);
  return request;
}

function prefetchAdjacentPages(pageNumber) {
  const pages = [pageNumber - 1, pageNumber + 1]
    .filter((page) => page >= 1 && page <= MAX_QURAN_PAGE && !state.pageCache.has(page));

  const schedule = window.requestIdleCallback || ((callback) => window.setTimeout(callback, 80));
  schedule(() => {
    pages.forEach((page) => fetchQuranPage(page).catch(() => {}));
  });
}

function renderChapterList(query = "", list = elements.list, activeChapter = state.activeView === "learning" ? learning.chapter : state.activeChapter, navigate = state.activeView === "learning" ? selectLearningSurah : navigateToChapter) {
  const normalized = query.trim().toLocaleLowerCase("ru");
  const filtered = state.chapters.filter((chapter) => {
    return String(chapter.id).includes(normalized) || chapter.name_arabic.includes(normalized);
  });

  list.replaceChildren();
  if (!filtered.length) {
    const empty = document.createElement("p");
    empty.className = "empty-list";
    empty.textContent = "Сура не найдена";
    list.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  filtered.forEach((chapter) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `surah-link${chapter.id === activeChapter ? " active" : ""}`;
    button.dataset.chapter = chapter.id;
    button.setAttribute("aria-current", chapter.id === activeChapter ? "page" : "false");

    const index = document.createElement("span");
    index.className = "surah-index";
    index.textContent = chapter.id;

    const info = document.createElement("span");
    info.className = "surah-info";
    const label = document.createElement("strong");
    label.textContent = `Сура ${chapter.id}`;
    const count = document.createElement("small");
    count.textContent = `${chapter.verses_count} аятов`;
    info.append(label, count);

    const arabic = document.createElement("span");
    arabic.className = "surah-arabic";
    arabic.lang = "ar";
    arabic.dir = "rtl";
    arabic.textContent = surahDisplayName(chapter);

    button.append(index, info, arabic);
    button.addEventListener("click", () => navigate(chapter.id));
    fragment.append(button);
  });

  list.append(fragment);
}

function setLoading() {
  elements.verses.setAttribute("aria-busy", "true");
  elements.status.className = "reader-status";
  elements.status.textContent = "";
  elements.verses.innerHTML = `
    <div class="loading-card"><span></span><span></span><span></span></div>
    <div class="loading-card"><span></span><span></span><span></span></div>
    <div class="loading-card"><span></span><span></span><span></span></div>`;
}

// The original Hafs font contains placeholder outlines for these three
// Uthmani annotation code points. Use a verified compatible font for the
// complete affected word; never replace or normalize any source character.
function renderQuranSourceText(element, source) {
  const value = String(source ?? "");
  if (!/[\u06DF\u06E3\u06EB]/u.test(value)) {
    element.textContent = value;
    return;
  }
  const fragment = document.createDocumentFragment();
  let cursor = 0;
  for (const match of value.matchAll(/\S+/gu)) {
    if (!/[\u06DF\u06E3\u06EB]/u.test(match[0])) continue;
    fragment.append(document.createTextNode(value.slice(cursor, match.index)));
    const word = document.createElement("span");
    word.className = "quran-annotation-word";
    word.textContent = match[0];
    fragment.append(word);
    cursor = match.index + match[0].length;
  }
  fragment.append(document.createTextNode(value.slice(cursor)));
  if (fragment.textContent !== value) throw new Error("Quran text integrity mismatch");
  element.replaceChildren(fragment);
}

function renderTranslationVerses(verses) {
  const fragment = document.createDocumentFragment();

  if (state.activeChapter === 7) {
    const notice = document.createElement("p");
    notice.className = "translation-unavailable";
    notice.textContent = "Чеченский перевод суры 7 временно недоступен. Арабский текст сохранён полностью.";
    fragment.append(notice);
  }

  verses.forEach((verse) => {
    const node = elements.template.content.cloneNode(true);
    const card = node.querySelector(".verse-card");
    const verseKey = verse.verse_key;
    card.dataset.verseKey = verseKey;
    node.querySelector(".verse-number").textContent = verse.verse_number;

    // The Arabic string is inserted as plain text, without normalization or transformation.
    renderQuranSourceText(node.querySelector(".arabic-text"), verse.text_uthmani);

    // Quran.com translation markup is preserved exactly as returned by the official resource.
    const translation = verse.translations?.find((item) => item.resource_id === CHECHEN_TRANSLATION_ID);
    const translationNode = node.querySelector(".chechen-text");
    setSafeTranslation(translationNode, translation?.text);
    translationNode.hidden = !translation?.text;

    const noteButton = node.querySelector(".note-action");
    noteButton.dataset.verseKey = verseKey;
    noteButton.setAttribute("aria-label", `Добавить заметку к аяту ${verseKey}`);

    const savedNote = noteForVerse(verseKey);
    if (savedNote) {
      card.classList.add("has-note");
      card.style.setProperty("--note-color", savedNote.color);
      noteButton.querySelector(".note-action-label").textContent = "Изменить";
      noteButton.setAttribute("aria-label", `Изменить заметку к аяту ${verseKey}`);
      const preview = node.querySelector(".saved-note-preview");
      if (savedNote.text) {
        preview.textContent = savedNote.text;
        preview.hidden = false;
      }
    }

    const russianButton = node.querySelector(".russian-translation-action");
    russianButton.dataset.verseKey = verseKey;
    russianButton.setAttribute("aria-label", `Показать русский перевод аята ${verseKey}`);

    fragment.append(node);
  });

  elements.verses.replaceChildren(fragment);
  elements.verses.setAttribute("aria-busy", "false");
  enhanceFootnoteMarkers();

  scrollToPendingVerse();
}

async function fetchRussianChapter(chapterId) {
  if (state.russianTranslationCache.has(chapterId)) {
    return state.russianTranslationCache.get(chapterId);
  }

  const translations = await fetchJson(localDataUrl(`./data/russian/${chapterId}.json`));
  if (!Array.isArray(translations) || !translations.length) {
    throw new Error(`Incomplete local Russian translation for chapter ${chapterId}`);
  }
  const byVerse = new Map(translations.map((translation) => [translation.verse_key, translation.text]));
  state.russianTranslationCache.set(chapterId, byVerse);
  return byVerse;
}

async function openRussianTranslation(verseKey) {
  const chapterId = Number(verseKey.split(":")[0]);
  elements.russianVerseKey.textContent = verseKey;
  elements.russianTranslationText.className = "russian-translation-text loading";
  elements.russianTranslationText.textContent = "Загрузка перевода…";
  if (!elements.russianDialog.open) elements.russianDialog.showModal();

  try {
    const translations = await fetchRussianChapter(chapterId);
    const text = translations.get(verseKey);
    if (!text) throw new Error(`Russian translation is unavailable for ${verseKey}`);
    elements.russianTranslationText.className = "russian-translation-text";
    setSafeTranslation(elements.russianTranslationText, text);
  } catch {
    elements.russianTranslationText.className = "russian-translation-text error";
    elements.russianTranslationText.textContent = "Русский перевод временно недоступен.";
  }
}

function closeRussianTranslation() {
  if (elements.russianDialog.open) elements.russianDialog.close();
}

function toArabicIndic(number) {
  return String(number).replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[Number(digit)]);
}

function verseChapterId(verse) {
  return verse.chapter_id || Number(String(verse.verse_key || "").split(":")[0]);
}

// Display-only chapter titles from https://api.alquran.cloud/v1/surah (2026-12-03).
// The original Quran.com chapter metadata and all verse files remain untouched.
const SURAH_DISPLAY_NAMES = Object.freeze(["سُورَةُ ٱلْفَاتِحَةِ","سُورَةُ البَقَرَةِ","سُورَةُ آلِ عِمۡرَانَ","سُورَةُ النِّسَاءِ","سُورَةُ المَائـِدَةِ","سُورَةُ الأَنۡعَامِ","سُورَةُ الأَعۡرَافِ","سُورَةُ الأَنفَالِ","سُورَةُ التَّوۡبَةِ","سُورَةُ يُونُسَ","سُورَةُ هُودٍ","سُورَةُ يُوسُفَ","سُورَةُ الرَّعۡدِ","سُورَةُ إِبۡرَاهِيمَ","سُورَةُ الحِجۡرِ","سُورَةُ النَّحۡلِ","سُورَةُ الإِسۡرَاءِ","سُورَةُ الكَهۡفِ","سُورَةُ مَرۡيَمَ","سُورَةُ طه","سُورَةُ الأَنبِيَاءِ","سُورَةُ الحَجِّ","سُورَةُ المُؤۡمِنُونَ","سُورَةُ النُّورِ","سُورَةُ الفُرۡقَانِ","سُورَةُ الشُّعَرَاءِ","سُورَةُ النَّمۡلِ","سُورَةُ القَصَصِ","سُورَةُ العَنكَبُوتِ","سُورَةُ الرُّومِ","سُورَةُ لُقۡمَانَ","سُورَةُ السَّجۡدَةِ","سُورَةُ الأَحۡزَابِ","سُورَةُ سَبَإٍ","سُورَةُ فَاطِرٍ","سُورَةُ يسٓ","سُورَةُ الصَّافَّاتِ","سُورَةُ صٓ","سُورَةُ الزُّمَرِ","سُورَةُ غَافِرٍ","سُورَةُ فُصِّلَتۡ","سُورَةُ الشُّورَىٰ","سُورَةُ الزُّخۡرُفِ","سُورَةُ الدُّخَانِ","سُورَةُ الجَاثِيَةِ","سُورَةُ الأَحۡقَافِ","سُورَةُ مُحَمَّدٍ","سُورَةُ الفَتۡحِ","سُورَةُ الحُجُرَاتِ","سُورَةُ قٓ","سُورَةُ الذَّارِيَاتِ","سُورَةُ الطُّورِ","سُورَةُ النَّجۡمِ","سُورَةُ القَمَرِ","سُورَةُ الرَّحۡمَٰن","سُورَةُ الوَاقِعَةِ","سُورَةُ الحَدِيدِ","سُورَةُ المُجَادلَةِ","سُورَةُ الحَشۡرِ","سُورَةُ المُمۡتَحنَةِ","سُورَةُ الصَّفِّ","سُورَةُ الجُمُعَةِ","سُورَةُ المُنَافِقُونَ","سُورَةُ التَّغَابُنِ","سُورَةُ الطَّلَاقِ","سُورَةُ التَّحۡرِيمِ","سُورَةُ المُلۡكِ","سُورَةُ القَلَمِ","سُورَةُ الحَاقَّةِ","سُورَةُ المَعَارِجِ","سُورَةُ نُوحٍ","سُورَةُ الجِنِّ","سُورَةُ المُزَّمِّلِ","سُورَةُ المُدَّثِّرِ","سُورَةُ القِيَامَةِ","سُورَةُ الإِنسَانِ","سُورَةُ المُرۡسَلَاتِ","سُورَةُ النَّبَإِ","سُورَةُ النَّازِعَاتِ","سُورَةُ عَبَسَ","سُورَةُ التَّكۡوِيرِ","سُورَةُ الانفِطَارِ","سُورَةُ المُطَفِّفِينَ","سُورَةُ الانشِقَاقِ","سُورَةُ البُرُوجِ","سُورَةُ الطَّارِقِ","سُورَةُ الأَعۡلَىٰ","سُورَةُ الغَاشِيَةِ","سُورَةُ الفَجۡرِ","سُورَةُ البَلَدِ","سُورَةُ الشَّمۡسِ","سُورَةُ اللَّيۡلِ","سُورَةُ الضُّحَىٰ","سُورَةُ الشَّرۡحِ","سُورَةُ التِّينِ","سُورَةُ العَلَقِ","سُورَةُ القَدۡرِ","سُورَةُ البَيِّنَةِ","سُورَةُ الزَّلۡزَلَةِ","سُورَةُ العَادِيَاتِ","سُورَةُ القَارِعَةِ","سُورَةُ التَّكَاثُرِ","سُورَةُ العَصۡرِ","سُورَةُ الهُمَزَةِ","سُورَةُ الفِيلِ","سُورَةُ قُرَيۡشٍ","سُورَةُ المَاعُونِ","سُورَةُ الكَوۡثَرِ","سُورَةُ الكَافِرُونَ","سُورَةُ النَّصۡرِ","سُورَةُ المَسَدِ","سُورَةُ الإِخۡلَاصِ","سُورَةُ الفَلَقِ","سُورَةُ النَّاسِ"]);
function surahDisplayName(chapter) {
  return SURAH_DISPLAY_NAMES[chapter?.id - 1] || chapter?.name_arabic || "";
}

function chapterLabel(chapterId) {
  const chapter = state.chapters.find((item) => item.id === chapterId);
  if (!chapter) return `Сура ${chapterId}`;
  return surahDisplayName(chapter);
}

function appendSurahOpening(container, chapterId) {
  const chapter = state.chapters.find((item) => item.id === chapterId);
  const opening = document.createElement("div");
  opening.className = "mushaf-surah-opening";
  const title = document.createElement("p");
  title.lang = "ar";
  title.dir = "rtl";
  title.textContent = surahDisplayName(chapter);
  opening.append(title);
  if (chapterId !== 1 && chapterId !== 9) {
    const basmala = document.createElement("p");
    basmala.className = "mushaf-basmala";
    basmala.lang = "ar";
    basmala.dir = "rtl";
    basmala.textContent = BASMALA;
    opening.append(basmala);
  }
  container.append(opening);
}

function fitMushafText(text) {
  if(text.closest("#learningPage")) { fitLearningText(text); return; }
  // Always start from the stylesheet size, including after rotation.
  text.style.fontSize = "";
  if (window.matchMedia("(orientation: landscape)").matches) return;
  const maximum = Number.parseFloat(getComputedStyle(text).fontSize);
  if (!Number.isFinite(maximum) || text.clientHeight === 0) return;
  const fits = () => text.scrollHeight <= text.clientHeight + 1
    && text.scrollWidth <= text.clientWidth + 1;
  if (fits()) return;

  let low = Math.min(20, maximum);
  let high = maximum;
  let fitted = low;
  for (let step = 0; step < 9; step += 1) {
    const candidate = (low + high) / 2;
    text.style.fontSize = `${candidate}px`;
    if (fits()) {
      fitted = candidate;
      low = candidate;
    } else {
      high = candidate;
    }
  }
  // If the minimum does not fit, CSS allows scrolling within this same page.
  text.style.fontSize = `${fitted}px`;
}

// Fit against the actual natural text height, not a centered overflow box on mobile Safari.
function fitLearningText(text) {
  if(!text?.isConnected || !text.clientWidth || !text.clientHeight) return;
  const height=text.clientHeight, width=text.clientWidth;
  text.style.alignContent="start";
  const opening=["1","2"].includes(text.parentElement.dataset.pageNumber);
  let low=12, high=Math.min(56,width*(opening?.115:.105)), best=low;
  for(let n=0;n<12;n++){
    const size=(low+high)/2;
    text.style.fontSize=size+"px";
    const range=document.createRange();range.selectNodeContents(text);
    const bounds=range.getBoundingClientRect();
    const fits=bounds.height<=height-4 && text.scrollHeight<=height+2;
    if(fits){best=size;low=size;}else high=size;
  }
  text.style.fontSize=best+"px";
  text.style.alignContent=opening?"center":"start";
}
function renderArabicPage(verses, pageNumber, direction = 0, learningTarget = null) {
  const page = document.createElement("article");
  page.className = "mushaf-page";
  // Animate only the incoming, fully laid-out page, never the drag itself.
  page.dataset.pageNumber = pageNumber;
  page.setAttribute("aria-label", `Страница ${pageNumber}`);

  const firstVerse = verses[0];
  const chapterIds = [...new Set(verses.map(verseChapterId).filter(Boolean))];
  const header = document.createElement("header");
  header.className = "mushaf-page-header";
  const juz = document.createElement("span");
  juz.textContent = `джуз ${firstVerse?.juz_number || ""}`;
  const surah = document.createElement("span");
  surah.textContent = chapterIds.map(chapterLabel).join(" · ");
  header.append(juz, surah);

  const text = document.createElement("div");
  text.className = "mushaf-page-text";
  text.lang = "ar";
  text.dir = "rtl";

  verses.forEach((verse) => {
    const chapterId = verseChapterId(verse);
    if (verse.verse_number === 1) appendSurahOpening(text, chapterId);
    const ayah = document.createElement("span");
    ayah.className = "mushaf-ayah";
    ayah.dataset.verseKey = verse.verse_key;
    // Render the complete source ayah as one unmodified text node.
    // The decorative number is a separate element, never part of the Quran string.
    const sourceText = document.createElement("span");
    sourceText.className = "mushaf-ayah-text";
    renderQuranSourceText(sourceText, verse.text_uthmani);

    const marker = document.createElement("span");
    marker.className = "mushaf-ayah-marker";
    marker.setAttribute("aria-label", `Аят ${verse.verse_number}`);
    marker.textContent = toArabicIndic(verse.verse_number);
    ayah.append(sourceText, marker);
    text.append(ayah, document.createTextNode(" "));
  });

  const footer = document.createElement("footer");
  footer.className = "mushaf-page-number";
  footer.textContent = pageNumber;
  page.append(header, text, footer);
  if (learningTarget) { learningTarget.replaceChildren(page); return page; }
  clearMushafSelection();
  elements.verses.replaceChildren(page);
  elements.verses.setAttribute("aria-busy", "false");
  // Fit before the browser paints the newly inserted page.
  fitMushafText(text);
  text.scrollTop = 0;
  if (direction) page.classList.add(direction > 0 ? "turn-in-from-left" : "turn-in-from-right");
  resetQuranScroll();
  requestAnimationFrame(() => {
    if (page.isConnected && state.readingMode === "arabic" && state.activeView === "reader") resetQuranScroll();
  });
}

function resetQuranScroll() {
  if (state.readingMode !== "arabic" || state.activeView !== "reader") return;
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  elements.reader.scrollTop = 0;
  elements.verses.scrollTop = 0;
}

async function showQuranPage(pageNumber, direction = 0) {
  const nextPage = Math.min(MAX_QURAN_PAGE, Math.max(1, pageNumber));
  if (state.pageTransitioning || state.readingMode !== "arabic") return;
  state.pageTransitioning = true;
  if (state.pageRequestController) state.pageRequestController.abort();
  state.pageRequestController = new AbortController();
  elements.verses.setAttribute("aria-busy", "true");

  try {
    const verses = await fetchQuranPage(nextPage, state.pageRequestController.signal);
    if (state.readingMode !== "arabic") return;
    state.activePage = nextPage;
    localStorage.setItem(LAST_PAGE_STORAGE_KEY, String(nextPage));
    document.title = `Страница ${nextPage}`;
    const firstChapterId = verseChapterId(verses[0]);
    if (firstChapterId) {
      state.activeChapter = firstChapterId;
      state.activePageChapterId = firstChapterId;
    }
    elements.mushafPageCounter.textContent = `${nextPage} / ${MAX_QURAN_PAGE}`;
    elements.previousPage.disabled = nextPage === 1;
    elements.nextPage.disabled = nextPage === MAX_QURAN_PAGE;
    updateBookmarkIndicators();
    renderArabicPage(verses, nextPage, direction);
    prefetchAdjacentPages(nextPage);
    renderChapterList();
  } catch (error) {
    if (error.name !== "AbortError" && state.readingMode === "arabic") {
      // Keep the current page visible if a swipe request fails.
      if (!elements.verses.querySelector(".mushaf-page")) {
        elements.verses.innerHTML = '<p class="mushaf-page-error">Не удалось загрузить страницу. Коснитесь экрана и попробуйте ещё раз.</p>';
      }
    }
  } finally {
    elements.verses.setAttribute("aria-busy", "false");
    state.pageTransitioning = false;
  }
}

function scrollToPendingVerse() {

  if (state.pendingVerseKey) {
    const target = elements.verses.querySelector(`[data-verse-key="${state.pendingVerseKey}"]`);
    if (target) {
      requestAnimationFrame(() => {
        if (!target.isConnected || state.readingMode !== "translation" || state.activeView !== "reader") return;
        target.scrollIntoView({ behavior: "instant", block: "start" });
        updateBookmarkIndicators();
      });
      state.pendingVerseKey = null;
    }
  }
}

function renderVerses(verses) {
  state.currentVerses = verses;
  closeFootnote();
  if (state.readingMode === "arabic") {
    const chapterPage = verses[0]?.page_number || state.activePage;
    showQuranPage(chapterPage);
  }
  else {
    renderTranslationVerses(verses);
    updateBookmarkIndicators();
  }
}

function setMushafChrome(visible, { autoHide = true } = {}) {
  clearTimeout(mushafChromeTimer);
  document.body.classList.toggle("mushaf-chrome-visible", visible);
  elements.mushafPager.hidden = !visible || state.readingMode !== "arabic";
  if (visible && autoHide && state.readingMode === "arabic") {
    mushafChromeTimer = window.setTimeout(() => setMushafChrome(false), 3500);
  }
}

function turnPage(direction) {
  if (state.readingMode !== "arabic" || state.activeView !== "reader" || state.pageTransitioning) return;
  const target = state.activePage + direction;
  if (target < 1 || target > MAX_QURAN_PAGE) return;
  setMushafChrome(false);
  showQuranPage(target, direction);
}

function updateReaderViewport() {
  const viewport = document.querySelector('meta[name="viewport"]');
  const base = "width=device-width, initial-scale=1.0, viewport-fit=cover";
  const fullPage = state.activeView === "learning" || (state.readingMode === "arabic" && state.activeView === "reader");
  document.documentElement.classList.toggle("quran-full-page", fullPage);
  if (fullPage && "scrollRestoration" in history) history.scrollRestoration = "manual";
  if (viewport) {
    const next = fullPage ? base + ", maximum-scale=1.0, user-scalable=no" : base;
    if (viewport.content !== next) viewport.content = next;
  }
}

function updateReadingModeControls() {
  const arabicMode = state.readingMode === "arabic";
  updateReaderViewport();
  document.body.classList.toggle("arabic-reading-mode", arabicMode);
  elements.pageBookmarkButton.hidden = state.activeView !== "reader";
  updateBookmarkIndicators();
  elements.readingModeButtons.forEach((button) => {
    const active = button.dataset.readingMode === state.readingMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function setReadingMode(mode) {
  if ((mode !== "arabic" && mode !== "translation") || mode === state.readingMode) return;
  saveTranslationPosition();
  setTranslationChrome(true);
  clearMushafSelection();
  state.readingMode = mode;
  localStorage.setItem(READING_MODE_STORAGE_KEY, mode);
  updateReadingModeControls();
  if (mode === "arabic") {
    state.requestController?.abort();
    state.pendingVerseKey = null;
    resetQuranScroll();
    const chapterPage = state.activePageChapterId === state.activeChapter
      ? state.activePage
      : state.currentVerses[0]?.page_number || state.activePage;
    setMushafChrome(false);
    showQuranPage(chapterPage);
  } else {
    setMushafChrome(true, { autoHide: false });
    // Quran pages may change activeChapter independently of the translation reader.
    const saved = readTranslationPosition();
    const chapterId = saved?.chapter || state.activeChapter;
    if (saved) history.replaceState(null, "", "#" + chapterId);
    showChapter(chapterId, saved);
  }
}

const READING_POSITION_KEY = "quranche-translation-position-v1";
let translationPositionReady = false;
function saveTranslationPosition() {
  if (!translationPositionReady || state.readingMode !== "translation" || state.activeView !== "reader" || elements.reader.hidden) return;
  const cards = elements.verses.querySelectorAll(".verse-card");
  if (!cards.length) return;
  const card = Array.from(cards).find(node => node.getBoundingClientRect().bottom > 0) || cards[cards.length - 1];
  if (!card.dataset.verseKey.startsWith(state.activeChapter + ":")) return;
  const position = { chapter: state.activeChapter, verse: card.dataset.verseKey, offset: card.getBoundingClientRect().top, top: window.scrollY, reader: elements.reader.scrollTop, verses: elements.verses.scrollTop };
  try { localStorage.setItem(READING_POSITION_KEY, JSON.stringify(position)); } catch {}
}
function readTranslationPosition() {
  try {
    const p = JSON.parse(localStorage.getItem(READING_POSITION_KEY) || "null");
    if (p && Number.isInteger(p.chapter) && p.chapter >= 1 && p.chapter <= 114 && typeof p.verse === "string" && /^\d+:\d+$/.test(p.verse) && p.verse.startsWith(p.chapter + ":") && Number.isFinite(p.offset)) return p;
  } catch {}
  return null;
}
window.addEventListener("pagehide", saveTranslationPosition);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveTranslationPosition(); });
let translationReturnPosition = null;
function setActiveView(view) {
  const previousView = state.activeView;
  if (previousView === "learning" && view !== "learning") { closeMenu(); window.quranTilawa?.leave(); setLearningChrome(true); }
  if (previousView === "reader" && view !== "reader" && state.readingMode === "translation") {
    saveTranslationPosition();
    translationReturnPosition = { chapter: state.activeChapter, top: window.scrollY, reader: elements.reader.scrollTop, verses: elements.verses.scrollTop };
  }
  setTranslationChrome(true);
  clearMushafSelection();
  state.activeView = view;
  if (previousView === "learning" || view === "learning") renderChapterList();
  updateReaderViewport();
  closeFootnote();
  const libraryView = view === "notes" || view === "bookmarks" || view === "learning";
  document.body.classList.toggle("learning-mode", view === "learning");
  document.body.classList.toggle("notes-mode", view === "notes");
  document.body.classList.toggle("bookmarks-mode", view === "bookmarks");
  document.body.classList.toggle("library-mode", libraryView);
  elements.reader.hidden = view !== "reader";
  elements.notesView.hidden = view !== "notes";
  elements.bookmarksView.hidden = view !== "bookmarks";
  elements.learningView.hidden = view !== "learning";
  elements.pageBookmarkButton.hidden = view !== "reader";
  updateBookmarkIndicators();
  elements.navItems.forEach((button) => {
    const active = button.dataset.viewTarget === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (view === "notes") {
    if (state.readingMode === "arabic") setMushafChrome(true, { autoHide: false });
    closeMenu();
    renderNotes();
    document.title = "Тептар";
    window.scrollTo({ top: 0, behavior: "instant" });
  } else if (view === "learning") {
    if (state.readingMode === "arabic") setMushafChrome(true, { autoHide: false });
    closeMenu();
    setLearningChrome(true);
    document.title = "|аморан раж";
    window.scrollTo({ top: 0, behavior: "instant" });
    if (window.quranTilawa) window.quranTilawa.enter(); else prepareLearning();
  } else if (view === "bookmarks") {
    if (state.readingMode === "arabic") setMushafChrome(true, { autoHide: false });
    closeMenu();
    renderBookmarks();
    document.title = "Билгалонаш";
    window.scrollTo({ top: 0, behavior: "instant" });
  } else {
    if (state.readingMode === "arabic") {
      document.title = `Страница ${state.activePage}`;
      setMushafChrome(true);
    } else {
      const chapter = state.chapters.find((item) => item.id === state.activeChapter);
      if (chapter) document.title = surahDisplayName(chapter);
      if (previousView !== "reader" && translationReturnPosition) {
        const saved = translationReturnPosition;
        translationReturnPosition = null;
        if (saved.chapter === state.activeChapter && !state.pendingVerseKey) {
          window.scrollTo({ top: saved.top, left: 0, behavior: "instant" });
          elements.reader.scrollTop = saved.reader;
          elements.verses.scrollTop = saved.verses;
        }
      }
    }
  }
}


// Separate learning page and local word-level self-check history.
const LEARNING_HISTORY_KEY = "quranche-learning-errors-v1";
const LEARNING_PAGE_KEY = "quranche-learning-page-v1";
const LEARNING_JOURNAL_KEY = "quranche-learning-journal-v1";
const learning = { page: 0, chapter: 1, generation: 0, words: [], cursor: 0, errors: new Set(), errorCount: 0, pending: new Set(), withdrawn: new Set(), due: new Set(), reading: null, prior: new Set(), revealed: false, hints: true, history: new Set() };
try {
  const saved = JSON.parse(localStorage.getItem(LEARNING_HISTORY_KEY) || "[]");
  if (Array.isArray(saved)) learning.history = new Set(saved.filter(key => typeof key === "string" && /^\d+:\d+:\d+$/.test(key)));
} catch {}
const lesson = Object.fromEntries(["Menu","Page","Status","Errors","Progress","Reveal","Hints","Reset"].map(key => [key, document.getElementById("learning" + key)]));
let learningJournal=[];
try {
  const saved=JSON.parse(localStorage.getItem(LEARNING_JOURNAL_KEY)||"[]");
  if(Array.isArray(saved))learningJournal=saved.filter(x=>x&&typeof x.key==="string"&&/^\d+:\d+:\d+$/.test(x.key)&&Number.isInteger(x.page)&&typeof x.id==="string").slice(0,500);
}catch{}
const journalDialog=document.getElementById("learningJournal"),journalList=document.getElementById("learningJournalList");
let journalAll=false;
function learningErrorLabel(kind){
  return ({wrong_word:"Неправильное слово",added_word:"Лишние слова",omitted_word:"Пропущенное слово",skipped_passage:"Пропуск отрывка",short_vowel:"Огласовка",missing_shadda:"Шадда",madd_natural:"Мадд",tafkheem:"Тафхим — утолщение звука",ghunna:"Гунна",qalqalah:"Калькаля"})[kind]||(String(kind).startsWith("consonant_")?"Произношение буквы":"Произношение");
}
function learningArticulation(kind,value){
  const meanings={
    tafkheem:{moraqaq:"Мягкое (тонкое) произношение",low_mofakham:"Утолщённое произношение, меньшая степень",mofakham:"Утолщённое (твёрдое) произношение"},
    ghunna:{none:"Без гунны",nasal:"Носовое звучание",held:"Продлённое носовое звучание"},
    qalqalah:{none:"Без калькали",sughra:"Малая калькаля",kubra:"Большая калькаля"}
  };
  return meanings[kind]?.[value]||null;
}
function saveLearningJournal(){
  try{localStorage.setItem(LEARNING_JOURNAL_KEY,JSON.stringify(learningJournal));}catch{}
  if(journalDialog.open)renderLearningJournal();
}
function recordLearningIssue(t,e,word){
  const id=t.journalSegment+":"+e.id;
  const previous=learningJournal.find(x=>x.id===id);
  if(previous){if(e.state==="resolved")previous.corrected=true;saveLearningJournal();return;}
  learningJournal.unshift({id,key:word.key,page:learning.page,kind:e.errorClass||"unknown",time:Date.now(),expected:word.node.textContent||"",context:word.node.closest(".mushaf-ayah-text")?.textContent||"",expectedPhones:typeof e.expected==="string"?e.expected.slice(0,300):"",observed:typeof e.observed==="string"?e.observed.slice(0,300):"",corrected:e.state==="resolved"});
  learningJournal=learningJournal.slice(0,500);saveLearningJournal();
}
function correctLearningIssue(key){
  let changed=false;
  for(const item of learningJournal)if(item.key===key&&!item.corrected){item.corrected=true;changed=true;}
  if(changed)saveLearningJournal();
}
function renderLearningJournal(){
  document.getElementById("learningJournalPage").setAttribute("aria-pressed",String(!journalAll));
  document.getElementById("learningJournalAll").setAttribute("aria-pressed",String(journalAll));
  journalList.replaceChildren();
  const items=learningJournal.filter(x=>journalAll||x.page===learning.page);
  const el=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.textContent=value;return n;};
  if(!items.length){journalList.append(el("p","learning-journal-empty","Пока нет зарегистрированных ошибок."));return;}
  for(const item of items){
    const card=document.createElement("article");card.className="learning-journal-entry";
    const [surah,ayah,word]=item.key.split(":");
    const header=el("div","learning-journal-entry-head","");
    header.append(el("strong","",surah+":"+ayah+" · "+learningErrorLabel(item.kind)),el("span","",item.corrected?"Исправлено":"Отмечено"));
    card.append(header,el("p","learning-journal-meta","Страница "+item.page+" · слово "+word+" · "+new Date(item.time).toLocaleString()));
    // Opening the journal is not permission to reveal an outstanding answer while the microphone is active.
    const hide=window.quranTilawa?.active()&&!item.corrected;
    const expected=el("div","learning-journal-expected",hide?"Скрыто до исправления или остановки чтения":item.expected||"Недоступно");
    if(!hide){expected.dir="rtl";expected.lang="ar";}
    card.append(el("span","learning-journal-label","Ожидалось"),expected);
    if(!hide&&item.context){
      const context=el("div","learning-journal-context","");context.dir="rtl";context.lang="ar";
      let n=0,cursor=0;
      for(const token of item.context.matchAll(/\S+/gu)){
        context.append(document.createTextNode(item.context.slice(cursor,token.index)));
        if(/\p{L}/u.test(token[0])&&++n===Number(word))context.append(el("mark","learning-journal-target",token[0]));
        else context.append(document.createTextNode(token[0]));
        cursor=token.index+token[0].length;
      }
      context.append(document.createTextNode(item.context.slice(cursor)));card.append(context);
    }
    const expectedArt=learningArticulation(item.kind,item.expectedPhones),heardArt=learningArticulation(item.kind,item.observed);
    if(expectedArt)card.append(el("p","learning-journal-phones","Ожидаемое произношение: "+expectedArt));
    if(heardArt)card.append(el("span","learning-journal-label","Как услышала модель"),el("p","learning-journal-phones",heardArt));
    else {
      if(!hide&&item.expectedPhones&&!expectedArt)card.append(el("p","learning-journal-phones","Ожидаемые звуки (фонемы): "+item.expectedPhones));
      card.append(el("span","learning-journal-label","Распознано (фонемы)"),el("p","learning-journal-phones",item.observed||"Движок не передал распознанные звуки"));
    }
    if(["tafkheem","ghunna","qalqalah","madd_natural"].includes(item.kind))card.append(el("p","learning-journal-meta","Замечание к произношению, не замена слова. Может быть неточным."));
    journalList.append(card);
  }
}
lesson.Errors.addEventListener("click",()=>{journalAll=false;renderLearningJournal();if(!journalDialog.open)journalDialog.showModal();});
document.getElementById("learningJournalClose").addEventListener("click",()=>journalDialog.close());
document.getElementById("learningJournalPage").addEventListener("click",()=>{journalAll=false;renderLearningJournal();});
document.getElementById("learningJournalAll").addEventListener("click",()=>{journalAll=true;renderLearningJournal();});
function storeLearningHistory() {
  try { localStorage.setItem(LEARNING_HISTORY_KEY, JSON.stringify([...learning.history])); }
  catch { lesson.Status.textContent = "Не удалось сохранить историю ошибок на устройстве."; }
}
function refreshLearning() {
  for (const [index, word] of learning.words.entries()) {
    const pending = learning.pending.has(word.key) || learning.withdrawn.has(word.key);
    const visible = !pending && (learning.revealed || index < learning.cursor || word.hint);
    word.node.classList.toggle("learning-hidden-word", !visible);
    word.node.classList.toggle("learning-prior-error", learning.hints && learning.prior.has(word.key) && !visible);
    word.node.classList.toggle("learning-current-error", pending && (learning.errors.has(word.key) || learning.due.has(word.key)));
    word.node.classList.toggle("learning-reading", learning.reading === word.key);
    word.node.setAttribute("aria-hidden", String(!visible));
  }
  lesson.Errors.textContent = "Ошибки: " + learning.errorCount + (learning.due.size ? " · проверка: " + learning.due.size : "");
  lesson.Errors.setAttribute("aria-label","Журнал ошибок. На этой странице: "+learning.errorCount);
  const verified = learning.words.slice(0, learning.cursor).filter(w => !learning.pending.has(w.key)&&!learning.withdrawn.has(w.key)).length;
  lesson.Progress.textContent = "Проверено: " + verified + " / " + learning.words.length;
  lesson.Reveal.setAttribute("aria-pressed", String(learning.revealed));
  lesson.Reveal.disabled = !!window.quranTilawa?.active();
  lesson.Hints.setAttribute("aria-pressed", String(learning.hints));
}
function resetLearningPass() {
  learning.cursor = 0;
  learning.errors = new Set();
  learning.errorCount = 0;
  learning.pending = new Set();
  learning.withdrawn = new Set();
  learning.due = new Set();
  learning.reading = null;
  learning.prior = new Set(learning.history);
  learning.revealed = false;
  learning.words.forEach(word => { word.hint = false; });
  refreshLearning();
}
function createLearningWords(page, verses) {
  const result = [];
  for (const [index, ayah] of [...page.querySelectorAll(".mushaf-ayah-text")].entries()) {
    const verse = verses[index], source = verse.text_uthmani;
    const fragment = document.createDocumentFragment();
    let cursor = 0, wordNumber = 0;
    for (const match of source.matchAll(/\S+/gu)) {
      fragment.append(document.createTextNode(source.slice(cursor, match.index)));
      const token = match[0];
      // Quran stop marks separated by spaces are not counted as spoken words.
      if (!/\p{L}/u.test(token)) fragment.append(document.createTextNode(token));
      else {
        const node = document.createElement("span");
        node.className = "learning-word";
        renderQuranSourceText(node, token);
        const word = { key: verse.verse_key + ":" + (++wordNumber), node, hint: false };
        result.push(word);
        fragment.append(node);
      }
      cursor = match.index + token.length;
    }
    fragment.append(document.createTextNode(source.slice(cursor)));
    if (fragment.textContent !== source) throw new Error("Quran text integrity mismatch");
    ayah.replaceChildren(fragment);
  }
  return result;
}
async function loadLearningPage(number, {continuous=false}={}) {
  if (!Number.isInteger(number) || number < 1 || number > MAX_QURAN_PAGE) return false;
  if(!continuous && window.quranTilawa?.active()) return window.quranTilawa.navigate(number);
  const generation = ++learning.generation;
  lesson.Status.textContent = "Загрузка страницы…";
  try {
    const verses = await fetchQuranPage(number);
    if (generation !== learning.generation || state.activeView !== "learning") return false;
    const staging = document.createElement("div");
    const page = renderArabicPage(verses, number, 0, staging);
    const words = createLearningWords(page, verses);
    if (!words.length) throw new Error("No words");
    learning.words = words;
    learning.page = number;
    learning.chapter = verseChapterId(verses[0]);
    if(state.activeView === "learning") renderChapterList();
    lesson.Page.replaceChildren(page);
    resetLearningPass();
    try { localStorage.setItem(LEARNING_PAGE_KEY, String(number)); } catch {}
    lesson.Status.textContent = continuous ? "Слушаю чтение · офлайн" : "Нажмите «Читать»";
    window.quranTilawa?.refresh();
    const text=page.querySelector(".mushaf-page-text");
    if (state.activeView === "learning") {fitLearningText(text);document.fonts?.ready.then(()=>{if(text.isConnected&&state.activeView==="learning")fitLearningText(text);});}
    prefetchAdjacentPages(number);
    return true;
  } catch {
    if (generation === learning.generation) lesson.Status.textContent = "Не удалось загрузить страницу. Повторите попытку.";
    return false;
  }
}
function prepareLearning() {
  if (!state.chapters.length) { lesson.Status.textContent = "Список сур пока недоступен."; return; }
  if (!learning.page) {
    let saved = 0;
    try { saved = Number(localStorage.getItem(LEARNING_PAGE_KEY)); } catch {}
    loadLearningPage(Number.isInteger(saved) && saved >= 1 && saved <= MAX_QURAN_PAGE ? saved : state.activePage);
  } else {
    refreshLearning();
    const text = lesson.Page.querySelector(".mushaf-page-text");
    if (text) fitMushafText(text);
  }
}
async function selectLearningSurah(chapterId) {
  closeMenu();
  setLearningChrome(false);
  const generation = learning.generation;
  lesson.Status.textContent = "Загрузка суры…";
  try {
    const verses = await fetchChapterVerses(chapterId);
    if (generation !== learning.generation) return;
    const number = Number(verses[0]?.page_number);
    if (!Number.isInteger(number) || number < 1 || number > MAX_QURAN_PAGE) throw new Error("Missing page");
    await loadLearningPage(number);
  } catch {
    if (generation === learning.generation) lesson.Status.textContent = "Не удалось открыть суру.";
  }
}
function setLearningChrome(visible) {
  document.body.classList.toggle("learning-chrome-hidden", !visible);
  for(const node of [document.querySelector(".learning-toolbar"),document.querySelector(".learning-panel"),document.querySelector(".bottom-nav")]) {
    if(node) node.inert = !visible && state.activeView === "learning";
  }
}
lesson.Menu.addEventListener("click", () => {
  renderChapterList();
  openMenu();
  const active=elements.list.querySelector(".surah-link.active");
  active?.scrollIntoView({block:"nearest"});
});
lesson.Reveal.addEventListener("click", () => { if (window.quranTilawa?.active()) return; learning.revealed = !learning.revealed; refreshLearning(); });
lesson.Hints.addEventListener("click", () => { learning.hints = !learning.hints; refreshLearning(); });
lesson.Reset.addEventListener("click", () => { if(window.quranTilawa?.active()) window.quranTilawa.navigate(learning.page); else resetLearningPass(); });
let learningTouch = null, suppressLearningClick = 0;
lesson.Page.addEventListener("click", () => {
  if(state.activeView !== "learning" || performance.now() < suppressLearningClick) return;
  setLearningChrome(document.body.classList.contains("learning-chrome-hidden"));
});
lesson.Page.addEventListener("touchstart", event => { const t = event.touches[0]; learningTouch = t && {x:t.clientX,y:t.clientY}; }, {passive:true});
lesson.Page.addEventListener("touchend", event => {
  const t = event.changedTouches[0], start = learningTouch; learningTouch = null;
  if (!t || !start) return;
  const dx = t.clientX-start.x, dy = t.clientY-start.y;
  if (Math.max(Math.abs(dx),Math.abs(dy)) > 25) {
    suppressLearningClick = performance.now() + 400;
    setLearningChrome(false);
    if(Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)*1.25) loadLearningPage(learning.page + (dx>0?1:-1));
  }
}, {passive:true});
lesson.Page.addEventListener("touchcancel", () => { learningTouch = null; });
window.addEventListener("resize", () => { if (state.activeView === "learning") { const text = lesson.Page.querySelector(".mushaf-page-text"); if (text) fitMushafText(text); } });
refreshLearning();

// Render only inert translation markup; source JSON is never rewritten.
function safeTranslationFragment(html) {
  const template = document.createElement("template");
  template.innerHTML = String(html ?? "");
  const output = document.createDocumentFragment();
  const allowed = new Set(["SUP","SUB","B","STRONG","I","EM","U","BR","P","SPAN","DIV","UL","OL","LI","SMALL","BLOCKQUOTE","S","DEL","INS","MARK","BIDI","BDI","BDO"]);
  function appendSafe(source, target) {
    for (const child of source.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) { target.append(document.createTextNode(child.data)); continue; }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      if (!allowed.has(child.tagName)) { appendSafe(child, target); continue; }
      const node = document.createElement(child.tagName.toLowerCase());
      if (child.tagName === "SUP" && /^\d+$/.test(child.getAttribute("foot_note") || "")) node.setAttribute("foot_note", child.getAttribute("foot_note"));
      for (const attr of ["dir","lang"]) {
        const value = child.getAttribute(attr);
        if (value && (attr === "dir" ? /^(rtl|ltr|auto)$/.test(value) : /^[a-zA-Z0-9-]+$/.test(value))) node.setAttribute(attr,value);
      }
      appendSafe(child,node);
      target.append(node);
    }
  }
  appendSafe(template.content,output);
  return output;
}
function setSafeTranslation(node, html) { node.replaceChildren(safeTranslationFragment(html)); }

function stripFootnoteMarkup(html) {
  const template = document.createElement("template");
  template.content.append(safeTranslationFragment(html));
  template.content.querySelectorAll("sup[foot_note]").forEach((marker) => marker.remove());
  return template.innerHTML;
}

function formatNoteDate(timestamp) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

function renderNotes() {
  updateNotesIndicators();
  elements.notesList.replaceChildren();

  if (!state.notes.length) {
    const empty = document.createElement("div");
    empty.className = "notes-empty";
    empty.innerHTML = `
      <div>
        <span class="notes-empty-icon" aria-hidden="true">≡</span>
        <h3>Заметок пока нет</h3>
        <p>Откройте любой аят, нажмите «Заметка», выберите цвет и сохраните свой текст.</p>
      </div>`;
    elements.notesList.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  [...state.notes]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .forEach((note) => {
      const card = document.createElement("article");
      card.className = "note-card";
      card.style.setProperty("--note-color", note.color);
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", `Перейти к аяту ${note.verseKey}`);

      const head = document.createElement("div");
      head.className = "note-card-head";
      const titleWrap = document.createElement("div");
      const title = document.createElement("p");
      title.className = "note-card-title";
      title.append(document.createTextNode(`Сура ${note.chapterId} · ${note.verseKey}`));
      const arabicName = document.createElement("span");
      arabicName.lang = "ar";
      arabicName.dir = "rtl";
      arabicName.textContent = note.chapterArabic;
      title.append(arabicName);
      const meta = document.createElement("p");
      meta.className = "note-card-meta";
      meta.textContent = `Аят ${note.verseNumber}`;
      titleWrap.append(title, meta);

      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "note-edit";
      edit.textContent = "Править";
      edit.addEventListener("click", (event) => {
        event.stopPropagation();
        openNoteDialog(note.verseKey, note);
      });
      head.append(titleWrap, edit);

      const arabic = document.createElement("p");
      arabic.className = "note-card-arabic";
      arabic.lang = "ar";
      arabic.dir = "rtl";
      renderQuranSourceText(arabic, note.arabic);

      const translation = document.createElement("p");
      translation.className = "note-card-translation";
      translation.lang = "ce";
      setSafeTranslation(translation, stripFootnoteMarkup(note.translationHtml));

      card.append(head, arabic, translation);
      if (note.text) {
        const userText = document.createElement("p");
        userText.className = "note-card-user-text";
        userText.textContent = note.text;
        card.append(userText);
      }
      const date = document.createElement("p");
      date.className = "note-card-date";
      date.textContent = formatNoteDate(note.updatedAt);
      card.append(date);

      const openVerse = () => navigateToVerse(note.chapterId, note.verseKey);
      card.addEventListener("click", openVerse);
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openVerse();
        }
      });
      fragment.append(card);
    });

  elements.notesList.append(fragment);
}

function renderBookmarks() {
  updateBookmarkIndicators();
  elements.bookmarksList.replaceChildren();

  if (!state.bookmarks.length) {
    const empty = document.createElement("div");
    empty.className = "notes-empty";
    empty.innerHTML = `
      <div>
        <span class="notes-empty-icon bookmark-empty-icon" aria-hidden="true">◇</span>
        <h3>Закладок пока нет</h3>
        <p>Откройте страницу или перевод и нажмите значок закладки вверху справа.</p>
      </div>`;
    elements.bookmarksList.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  [...state.bookmarks]
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
    .forEach((bookmark) => {
      const card = document.createElement("article");
      card.className = "bookmark-card";

      const open = document.createElement("button");
      open.type = "button";
      open.className = "bookmark-card-open";
      open.innerHTML = `
        <span class="bookmark-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6.5 4.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v17l-5.5-4-5.5 4z" /></svg></span>
        <span><strong></strong><small></small></span>`;
      const isTranslation = bookmark.mode === "translation";
      open.querySelector("strong").textContent = isTranslation ? "Аят " + bookmark.verseKey : "Страница " + bookmark.page;
      open.querySelector("small").textContent = isTranslation ? "Гочдар · Открыть перевод" : "Quran · Открыть страницу";
      open.addEventListener("click", () => isTranslation ? openBookmarkedTranslation(bookmark.verseKey) : openBookmarkedPage(bookmark.page));

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "bookmark-remove";
      remove.textContent = "Удалить";
      remove.setAttribute("aria-label", "Удалить закладку " + (isTranslation ? bookmark.verseKey : bookmark.page));
      remove.addEventListener("click", () => {
        state.bookmarks = state.bookmarks.filter((item) => bookmarkIdentity(item) !== bookmarkIdentity(bookmark));
        persistBookmarks();
        renderBookmarks();
      });

      card.append(open, remove);
      fragment.append(card);
    });

  elements.bookmarksList.append(fragment);
}

async function openBookmarkedPage(pageNumber) {
  state.readingMode = "arabic";
  state.activePage = pageNumber;
  localStorage.setItem(READING_MODE_STORAGE_KEY, "arabic");
  localStorage.setItem(LAST_PAGE_STORAGE_KEY, String(pageNumber));
  updateReadingModeControls();
  setActiveView("reader");
  await showQuranPage(pageNumber);
}

async function openBookmarkedTranslation(verseKey) {
  const chapterId = Number(verseKey.split(":")[0]);
  state.readingMode = "translation";
  localStorage.setItem(READING_MODE_STORAGE_KEY, "translation");
  updateReadingModeControls();
  setActiveView("reader");
  state.pendingVerseKey = verseKey;
  history.replaceState(null, "", "#" + chapterId);
  await showChapter(chapterId);
}

function openNoteDialog(verseKey, suppliedNote = null, suppliedVerse = null) {
  const existing = suppliedNote || noteForVerse(verseKey);
  const verse = suppliedVerse || state.currentVerses.find((item) => item.verse_key === verseKey);
  if (!existing && !verse) return;
  editingVerse = verse || null;
  state.editingVerseKey = verseKey;
  elements.noteVerseKey.textContent = verseKey;
  elements.noteDialogTitle.textContent = existing ? "Изменить заметку" : "Новая заметка";
  elements.noteText.value = existing?.text || "";
  elements.deleteNote.hidden = !existing;
  const color = existing?.color || "#ffe85a";
  const radio = elements.noteForm.querySelector(`input[name="noteColor"][value="${color}"]`);
  if (radio) radio.checked = true;
  elements.noteDialog.showModal();
  elements.noteDialogClose.focus({ preventScroll: true });
}

function closeNoteDialog() {
  if (elements.noteDialog.open) elements.noteDialog.close();
  state.editingVerseKey = null;
  editingVerse = null;
}

function saveCurrentNote() {
  const verseKey = state.editingVerseKey;
  if (!verseKey) return;
  const existing = noteForVerse(verseKey);
  const verse = editingVerse || state.currentVerses.find((item) => item.verse_key === verseKey);
  if (!existing && !verse) return;
  const chapterId = Number(verseKey.split(":")[0]);
  const chapter = state.chapters.find((item) => item.id === chapterId);
  const translation = verse?.translations?.find((item) => item.resource_id === CHECHEN_TRANSLATION_ID);
  const selectedColor = elements.noteForm.querySelector('input[name="noteColor"]:checked')?.value || "#ffe85a";
  const record = {
    verseKey,
    chapterId,
    verseNumber: existing?.verseNumber ?? verse.verse_number,
    chapterArabic: existing?.chapterArabic ?? chapter?.name_arabic ?? "",
    arabic: existing?.arabic ?? verse.text_uthmani,
    translationHtml: existing?.translationHtml ?? translation?.text ?? "",
    text: elements.noteText.value.trim(),
    color: selectedColor,
    updatedAt: Date.now(),
  };
  state.notes = [...state.notes.filter((note) => note.verseKey !== verseKey), record];
  persistNotes();
  closeNoteDialog();
  if (state.activeView === "reader" && state.readingMode === "arabic") {
    clearMushafSelection();
    } else if (state.activeView === "reader") renderVerses(state.currentVerses);
  else renderNotes();
}

function deleteCurrentNote() {
  const verseKey = state.editingVerseKey;
  if (!verseKey) return;
  state.notes = state.notes.filter((note) => note.verseKey !== verseKey);
  persistNotes();
  closeNoteDialog();
  if (state.activeView === "reader" && state.readingMode === "arabic") {
    clearMushafSelection();
    } else if (state.activeView === "reader") renderVerses(state.currentVerses);
  else renderNotes();
}

function isMushafReader() {
  return state.readingMode === "arabic" && state.activeView === "reader";
}

function pageVerseByKey(key) {
  return state.pageCache.get(state.activePage)?.find((verse) => verse.verse_key === key);
}

async function resolveMushafVerse(key) {
  const pageVerse = pageVerseByKey(key);
  if (!pageVerse) throw new Error("Verse not on current page");
  const chapterId = Number(key.split(":")[0]);
  const chapterVerses = await fetchChapterVerses(chapterId);
  const verse = chapterVerses.find((item) => item.verse_key === key);
  // Only attach the matching existing translation; keep the page's Arabic source intact.
  return { ...pageVerse, translations: verse?.translations };
}

function clearMushafSelection() {
  window.clearTimeout(verseHoldTimer);
}

function isTranslationReader() {
  return state.readingMode === "translation" && state.activeView === "reader";
}

function setTranslationChrome(visible) {
  document.body.classList.toggle("translation-chrome-hidden", !visible && isTranslationReader());
  if (visible) {
    translationTouch = null;
    if (isTranslationReader()) updateBookmarkIndicators();
  }
}

function noteFromMushafTranslation() {
  if (!elements.mushafTranslation.open || !popupVerse || elements.mushafTranslationNote.disabled) return;
  const verse = popupVerse;
  elements.mushafTranslation.close();
  openNoteDialog(verse.verse_key, null, verse);
}

async function openMushafTranslation(key) {
  const verse = pageVerseByKey(key);
  if (!verse || !isMushafReader()) return;
  clearMushafSelection();
  setMushafChrome(false);
  const generation = ++translationGeneration;
  popupVerse = verse;
  elements.mushafTranslationNote.disabled = true;
  elements.mushafTranslationNote.setAttribute("aria-label", noteForVerse(key) ? "Изменить заметку" : "Добавить в заметки");
  elements.mushafTranslationKey.textContent = key;
  renderQuranSourceText(elements.mushafTranslationArabic, verse.text_uthmani);
  elements.mushafTranslationText.textContent = "Загрузка перевода…";
  elements.mushafTranslationFootnote.hidden = true;
  elements.mushafTranslationFootnote.replaceChildren();
  window.getSelection()?.removeAllRanges();
  if (!elements.mushafTranslation.open) elements.mushafTranslation.showModal();
  window.getSelection()?.removeAllRanges();
  try {
    const resolved = await resolveMushafVerse(key);
    if (generation !== translationGeneration || !elements.mushafTranslation.open) return;
    popupVerse = resolved;
    elements.mushafTranslationNote.disabled = false;
    const translation = resolved.translations?.find((item) => item.resource_id === CHECHEN_TRANSLATION_ID);
    if (translation?.text) {
      setSafeTranslation(elements.mushafTranslationText, translation.text);
      elements.mushafTranslationText.querySelectorAll("sup[foot_note]").forEach((marker) => {
        marker.tabIndex = 0;
        marker.setAttribute("role", "button");
      });
    } else elements.mushafTranslationText.textContent = "Чеченский перевод этого аята недоступен.";
  } catch {
    if (generation === translationGeneration && elements.mushafTranslation.open) {
      elements.mushafTranslationText.textContent = "Не удалось загрузить перевод. Попробуйте ещё раз.";
      elements.mushafTranslationNote.disabled = false;
    }
  }
}

async function openMushafTranslationFootnote(marker) {
  const generation = translationGeneration;
  const panel = elements.mushafTranslationFootnote;
  panel.hidden = false;
  panel.textContent = "Загрузка пояснения…";
  try {
    const html = await fetchFootnote(marker.getAttribute("foot_note"));
    if (generation === translationGeneration && elements.mushafTranslation.open) setSafeTranslation(panel, html);
  } catch {
    if (generation === translationGeneration && elements.mushafTranslation.open) panel.textContent = "Пояснение временно недоступно.";
  }
}

function navigateToVerse(chapterId, verseKey) {
  state.pendingVerseKey = verseKey;
  setActiveView("reader");
  const hash = `#${chapterId}`;
  if (window.location.hash === hash) showChapter(chapterId);
  else window.location.hash = hash;
}

function enhanceFootnoteMarkers() {
  elements.verses.querySelectorAll("sup[foot_note]").forEach((marker) => {
    marker.tabIndex = 0;
    marker.setAttribute("role", "button");
    marker.setAttribute("aria-label", `Открыть сноску ${marker.textContent.trim()}`);
    marker.setAttribute("aria-expanded", "false");
  });
}

function positionFootnote(marker) {
  if (window.matchMedia("(max-width: 520px)").matches) return;
  const rect = marker.getBoundingClientRect();
  const width = Math.min(370, window.innerWidth - 24);
  const height = footnotePopover.offsetHeight || 180;
  const left = Math.min(Math.max(12, rect.left - 10), window.innerWidth - width - 12);
  const below = rect.bottom + 10;
  const top = below + height <= window.innerHeight - 12
    ? below
    : Math.max(12, rect.top - height - 10);
  footnotePopover.style.left = `${left}px`;
  footnotePopover.style.top = `${top}px`;
}

function closeFootnote({ restoreFocus = false } = {}) {
  const marker = state.activeFootnoteMarker;
  if (!marker || footnotePopover.hidden) return;
  marker.setAttribute("aria-expanded", "false");
  footnotePopover.classList.remove("is-open");
  clearTimeout(footnoteCloseTimer);
  footnoteCloseTimer = setTimeout(() => {
    footnotePopover.hidden = true;
    if (restoreFocus && marker.isConnected) marker.focus();
  }, 180);
  state.activeFootnoteMarker = null;
}

async function fetchFootnote(id) {
  if (!/^\d+$/.test(String(id))) throw new Error('Invalid footnote identifier');
  if (state.footnoteCache.has(id)) return state.footnoteCache.get(id);
  const footnote = await fetchJson(localDataUrl(`./data/footnotes/${id}.json`));
  if (!footnote?.text) throw new Error("Local footnote is unavailable");
  state.footnoteCache.set(id, footnote.text);
  return footnote.text;
}

async function openFootnote(marker) {
  const id = marker.getAttribute("foot_note");
  if (!id) return;

  if (state.activeFootnoteMarker && state.activeFootnoteMarker !== marker) {
    state.activeFootnoteMarker.setAttribute("aria-expanded", "false");
  }
  clearTimeout(footnoteCloseTimer);
  state.activeFootnoteMarker = marker;
  marker.setAttribute("aria-expanded", "true");
  footnoteContent.className = "footnote-content loading";
  footnoteContent.textContent = "Загрузка пояснения…";
  footnotePopover.hidden = false;
  requestAnimationFrame(() => {
    footnotePopover.classList.add("is-open");
    positionFootnote(marker);
  });

  try {
    const text = await fetchFootnote(id);
    if (state.activeFootnoteMarker !== marker) return;
    footnoteContent.className = "footnote-content";
    setSafeTranslation(footnoteContent, text);
    requestAnimationFrame(() => positionFootnote(marker));
  } catch (error) {
    if (state.activeFootnoteMarker !== marker) return;
    footnoteContent.className = "footnote-content";
    footnoteContent.textContent = "Пояснение временно недоступно.";
    requestAnimationFrame(() => positionFootnote(marker));
  }
}

async function showChapter(chapterId, resumePosition = null) {
  const chapter = state.chapters.find((item) => item.id === chapterId);
  if (!chapter) return;

  translationPositionReady = false;
  state.activeChapter = chapterId;
  renderChapterList();
  elements.title.textContent = surahDisplayName(chapter);
  elements.meta.textContent = `Сура ${chapter.id} · ${chapter.verses_count} аятов`;
  elements.basmala.textContent = BASMALA;
  elements.basmala.hidden = chapterId === 1 || chapterId === 9;
  document.title = surahDisplayName(chapter);
  setLoading();

  if (state.requestController) state.requestController.abort();
  state.requestController = new AbortController();
  const controller = state.requestController;

  try {
    const verses = await fetchChapterVerses(chapterId, controller.signal);
    if (controller.signal.aborted || state.requestController !== controller || chapterId !== state.activeChapter) return;
    const restoreVerse = state.pendingVerseKey && state.readingMode === "translation";
    renderVerses(verses);
    if (state.readingMode === "translation") {
      if (resumePosition && !restoreVerse) {
        const card = elements.verses.querySelector('.verse-card[data-verse-key="' + resumePosition.verse + '"]');
        if (card) {
          window.scrollTo({top: resumePosition.top || 0, behavior:"instant"});
          elements.reader.scrollTop = resumePosition.reader || 0;
          elements.verses.scrollTop = resumePosition.verses || 0;
          window.scrollTo({top: window.scrollY + card.getBoundingClientRect().top - resumePosition.offset, behavior:"instant"});
        }
      } else if (!restoreVerse) elements.reader.scrollIntoView({ behavior: "instant", block: "start" });
      requestAnimationFrame(() => {
        if (state.requestController !== controller || state.activeChapter !== chapterId || state.readingMode !== "translation" || state.activeView !== "reader") return;
        translationPositionReady = true;
        saveTranslationPosition();
      });
    }
  } catch (error) {
    if (error.name === "AbortError" || controller.signal.aborted || state.requestController !== controller) return;
    elements.verses.replaceChildren();
    elements.verses.setAttribute("aria-busy", "false");
    elements.status.className = "reader-status error";
    elements.status.textContent = "Не удалось загрузить локальный текст Корана. Обновите страницу.";
  }
}

function navigateToChapter(chapterId) {
  closeFootnote();
  const hash = `#${chapterId}`;
  closeMenu();
  if (window.location.hash === hash) showChapter(chapterId);
  else window.location.hash = hash;
}

function chapterFromHash() {
  const value = Number(window.location.hash.slice(1));
  return Number.isInteger(value) && value >= 1 && value <= 114 ? value : 1;
}

function openMenu() {
  setTranslationChrome(true);
  if (state.readingMode === "arabic" && state.activeView === "reader") {
    setMushafChrome(true, { autoHide: false });
  }
  document.body.classList.add("menu-open");
  elements.menuButton.setAttribute("aria-expanded", "true");
}

function closeMenu() {
  const wasOpen = document.body.classList.contains("menu-open");
  document.body.classList.remove("menu-open");
  elements.menuButton.setAttribute("aria-expanded", "false");
  if (wasOpen && state.readingMode === "arabic" && state.activeView === "reader") setMushafChrome(true);
}

elements.fontSize.addEventListener("input", (event) => {
  document.documentElement.style.setProperty("--arabic-size", `${event.target.value}px`);
});
function setAppTheme(theme, persist = true) {
  const light = theme === "light";
  const value = light ? "light" : "dark";
  document.documentElement.dataset.theme = value;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = light ? "#ffffff" : "#000000";
  elements.themeButton.setAttribute("aria-label", light ? "Включить тёмную тему" : "Включить светлую тему");
  elements.themeButton.title = light ? "Тёмная тема" : "Светлая тема";
  elements.themeButton.setAttribute("aria-pressed", String(light));
  if (persist) {
    try { localStorage.setItem("quran-chechen-theme", value); } catch {}
  }
}
setAppTheme(document.documentElement.dataset.theme, false);
elements.themeButton.addEventListener("click", () => {
  setAppTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
});
elements.pageBookmarkButton.addEventListener("click", toggleCurrentPageBookmark);
elements.readingModeButtons.forEach((button) => {
  button.addEventListener("click", () => setReadingMode(button.dataset.readingMode));
});
elements.previousPage.addEventListener("click", () => turnPage(-1));
elements.nextPage.addEventListener("click", () => turnPage(1));
elements.menuButton.addEventListener("click", openMenu);
elements.closeSidebar.addEventListener("click", closeMenu);
elements.scrim.addEventListener("click", closeMenu);
elements.navItems.forEach((button) => {
  button.addEventListener("click", () => {
    const view = button.dataset.viewTarget;
    setActiveView(view);
  });
});
elements.mushafTranslationNote.addEventListener("click", noteFromMushafTranslation);
elements.mushafTranslationClose.addEventListener("click", () => elements.mushafTranslation.close());
elements.mushafTranslation.addEventListener("close", () => { translationGeneration += 1; popupVerse = null; });
elements.mushafTranslation.addEventListener("click", (event) => {
  if (event.target === elements.mushafTranslation) elements.mushafTranslation.close();
  const marker = event.target.closest("sup[foot_note]");
  if (marker) openMushafTranslationFootnote(marker);
});
elements.mushafTranslation.addEventListener("keydown", (event) => {
  const marker = event.target.closest("sup[foot_note]");
  if (marker && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    openMushafTranslationFootnote(marker);
  }
});
elements.noteDialogClose.addEventListener("click", closeNoteDialog);
elements.noteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  saveCurrentNote();
});
elements.deleteNote.addEventListener("click", deleteCurrentNote);
elements.noteDialog.addEventListener("click", (event) => {
  if (event.target === elements.noteDialog) closeNoteDialog();
});
elements.russianDialogClose.addEventListener("click", closeRussianTranslation);
elements.russianDialog.addEventListener("click", (event) => {
  if (event.target === elements.russianDialog) closeRussianTranslation();
});
elements.updateDialogClose.addEventListener("click", () => elements.updateDialog.close());
elements.updateDialog.addEventListener("click", (event) => {
  if (event.target === elements.updateDialog) elements.updateDialog.close();
});
elements.updateAppButton.addEventListener("click", applyAppUpdate);
// Reading chrome responds only to real gestures, never programmatic scrolling.
elements.reader.addEventListener("touchstart", (event) => {
  translationTouch = null;
  if (!isTranslationReader() || event.touches.length !== 1) return;
  const touch = event.touches[0];
  translationTouch = { x: touch.clientX, y: touch.clientY, id: touch.identifier, moved: false };
}, { passive: true });
elements.reader.addEventListener("touchmove", (event) => {
  if (!translationTouch || !isTranslationReader() || event.touches.length !== 1) return;
  const touch = event.touches[0];
  if (touch.identifier !== translationTouch.id) return;
  if (Math.abs(touch.clientY - translationTouch.y) >= 12 || Math.abs(touch.clientX - translationTouch.x) >= 16) {
    translationTouch.moved = true;
    translationTapBlockedUntil = Date.now() + 350;
    setTranslationChrome(false);
  }
}, { passive: true });
["touchend", "touchcancel"].forEach((type) => {
  elements.reader.addEventListener(type, () => {
    if (translationTouch?.moved) translationTapBlockedUntil = Date.now() + 350;
    translationTouch = null;
  }, { passive: true });
});
elements.reader.addEventListener("wheel", () => {
  if (isTranslationReader()) setTranslationChrome(false);
}, { passive: true });
elements.reader.addEventListener("click", (event) => {
  if (!isTranslationReader() || !document.body.classList.contains("translation-chrome-hidden") || Date.now() < translationTapBlockedUntil) return;
  if (event.target.closest("button, a, input, textarea, sup[foot_note]")) return;
  setTranslationChrome(true);
});
elements.mushafTranslation.addEventListener("contextmenu", (event) => event.preventDefault());
elements.verses.addEventListener("click", (event) => {
  if (state.readingMode === "arabic") {
    if (state.suppressPageTap || state.pageTransitioning) return;
    if (event.target.closest(".mushaf-page-error")) {
      if (!document.fonts?.check('400 28px "QuranUthmanicHafs"', BASMALA) || !document.fonts?.check('400 28px "QuranUthmaniMarks"', "\u06DF\u06E3\u06EB")) window.location.reload();
      else showQuranPage(state.activePage);
      return;
    }
    clearMushafSelection();
    const visible = document.body.classList.contains("mushaf-chrome-visible");
    setMushafChrome(!visible);
    return;
  }
  const noteButton = event.target.closest(".note-action");
  if (noteButton) {
    openNoteDialog(noteButton.dataset.verseKey);
    return;
  }
  const russianButton = event.target.closest(".russian-translation-action");
  if (russianButton) {
    openRussianTranslation(russianButton.dataset.verseKey);
    return;
  }
  const marker = event.target.closest("sup[foot_note]");
  if (marker) openFootnote(marker);
});
function suppressMushafTap() {
  state.suppressPageTap = true;
  window.clearTimeout(pageTapTimer);
  pageTapTimer = window.setTimeout(() => { state.suppressPageTap = false; }, 280);
}

elements.verses.addEventListener("touchstart", (event) => {
  window.clearTimeout(verseHoldTimer);
  swipeStart = null;
  if (state.readingMode !== "arabic" || state.activeView !== "reader") return;
  if (event.touches.length !== 1) {
    suppressMushafTap();
    if (event.cancelable) event.preventDefault();
    return;
  }
  if (state.pageTransitioning) return;
  const touch = event.touches[0];
  const ayah = event.target.closest(".mushaf-ayah");
  const start = { x: touch.clientX, y: touch.clientY, id: touch.identifier, axis: null, key: ayah?.dataset.verseKey, held: false };
  swipeStart = start;
  if (start.key) verseHoldTimer = window.setTimeout(() => {
    if (swipeStart === start && !start.axis && isMushafReader()) {
      // Arm the action, but wait for the finger to lift before showing the dialog.
      start.held = true;
      suppressMushafTap();
    }
  }, 550);
}, { passive: false });
elements.verses.addEventListener("touchmove", (event) => {
  if (state.readingMode !== "arabic" || state.activeView !== "reader") return;
  if (event.touches.length !== 1) {
    window.clearTimeout(verseHoldTimer);
    swipeStart = null;
    suppressMushafTap();
    if (event.cancelable) event.preventDefault();
    return;
  }
  if (!swipeStart) return;
  const touch = event.touches[0];
  const dx = Math.abs(touch.clientX - swipeStart.x);
  const dy = Math.abs(touch.clientY - swipeStart.y);
  if (Math.max(dx, dy) >= 10) window.clearTimeout(verseHoldTimer);
  if (swipeStart.held) {
    if (event.cancelable) event.preventDefault();
    return;
  }
  if (!swipeStart.axis && Math.max(dx, dy) >= 12) {
    swipeStart.axis = dx > dy * 1.2 ? "x" : "y";
  }
  if (swipeStart.axis === "x" && event.cancelable) event.preventDefault();
}, { passive: false });
elements.verses.addEventListener("touchend", (event) => {
  window.clearTimeout(verseHoldTimer);
  const start = swipeStart;
  swipeStart = null;
  if (!start || state.readingMode !== "arabic" || state.activeView !== "reader") return;
  if (start.held) {
    suppressMushafTap();
    if (event.cancelable) event.preventDefault();
    window.getSelection()?.removeAllRanges();
    openMushafTranslation(start.key);
    return;
  }
  const touch = Array.from(event.changedTouches).find((item) => item.identifier === start.id);
  if (!touch) return;
  const dx = touch.clientX - start.x;
  const dy = touch.clientY - start.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) >= 12) suppressMushafTap();
  if (start.axis === "y" || Math.abs(dx) < 52 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
  if (event.cancelable) event.preventDefault();
  // Preserve the Quran's right-to-left page progression.
  turnPage(dx > 0 ? 1 : -1);
}, { passive: false });
elements.verses.addEventListener("touchcancel", () => {
  window.clearTimeout(verseHoldTimer);
  if (swipeStart) suppressMushafTap();
  swipeStart = null;
}, { passive: true });
// Safari may ignore viewport zoom limits; block pinch gestures in the full-page reader only.
["gesturestart", "gesturechange", "gestureend"].forEach((type) => {
  elements.verses.addEventListener(type, (event) => {
    if (state.readingMode === "arabic" && state.activeView === "reader" && event.cancelable) {
      window.clearTimeout(verseHoldTimer);
      swipeStart = null;
      suppressMushafTap();
      event.preventDefault();
    }
  }, { passive: false });
});
elements.verses.addEventListener("contextmenu", (event) => {
  if (!isMushafReader()) return;
  event.preventDefault();
  const ayah = event.target.closest(".mushaf-ayah");
  if (ayah && !swipeStart && !elements.mushafTranslation.open && !state.suppressPageTap) openMushafTranslation(ayah.dataset.verseKey);
});
elements.verses.addEventListener("keydown", (event) => {
  const marker = event.target.closest("sup[foot_note]");
  if (marker && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    openFootnote(marker);
  }
});
footnoteClose.addEventListener("click", () => closeFootnote({ restoreFocus: true }));
document.addEventListener("pointerdown", (event) => {
  if (!footnotePopover.hidden && !footnotePopover.contains(event.target) && !event.target.closest("sup[foot_note]")) {
    closeFootnote();
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeMenu();
    closeFootnote({ restoreFocus: true });
    if (elements.noteDialog.open) closeNoteDialog();
    if (elements.russianDialog.open) closeRussianTranslation();
  }
  if (elements.noteDialog.open || elements.mushafTranslation.open || elements.russianDialog.open || elements.updateDialog.open || document.getElementById("offlineDialog")?.open || event.target.matches?.("input, textarea")) return;
  if (state.readingMode === "arabic" && event.key === "ArrowRight") turnPage(1);
  if (state.readingMode === "arabic" && event.key === "ArrowLeft") turnPage(-1);
});
window.addEventListener("resize", () => {
  if (state.activeFootnoteMarker) positionFootnote(state.activeFootnoteMarker);
  window.clearTimeout(resizeFitTimer);
  resizeFitTimer = window.setTimeout(() => {
    const mushafText = elements.verses.querySelector(".mushaf-page-text");
    if (mushafText && state.readingMode === "arabic" && state.activeView === "reader") fitMushafText(mushafText);
  }, 120);
});
window.addEventListener("scroll", () => {
  closeFootnote();
  if (state.activeView !== "reader" || state.readingMode !== "translation" || bookmarkScrollFrame) return;
  bookmarkScrollFrame = requestAnimationFrame(() => {
    bookmarkScrollFrame = 0;
    updateBookmarkIndicators();
    saveTranslationPosition();
  });
}, { passive: true });
window.addEventListener("hashchange", () => showChapter(chapterFromHash()));

async function init() {
  loadNotes();
  loadBookmarks();
  updateReadingModeControls();
  try {
    // Wait for the Quran.com font before laying out any Quran text.
    if (!document.fonts) throw new Error("Quran font loading is unavailable");
    const loadedFonts = await document.fonts.load('400 28px "QuranUthmanicHafs"', BASMALA);
    const annotationFonts = await document.fonts.load('400 28px "QuranUthmaniMarks"', "\u06DF\u06E3\u06EB");
    if (!loadedFonts.length || !annotationFonts.length || [...loadedFonts, ...annotationFonts].some((font) => font.status !== "loaded")) {
      throw new Error("Official Quran font failed to load");
    }
    await loadChapters();
    if (state.readingMode === "arabic") {
      state.activeChapter = chapterFromHash();
      renderChapterList();
      updateReadingModeControls();
      setMushafChrome(false);
      await showQuranPage(state.activePage);
    } else {
      const saved = readTranslationPosition();
      const chapter = window.location.hash ? chapterFromHash() : (saved?.chapter || 1);
      if ("scrollRestoration" in history) history.scrollRestoration = "manual";
      await showChapter(chapter, saved?.chapter === chapter ? saved : null);
    }
  } catch (error) {
    elements.list.innerHTML = '<p class="empty-list">Список сур недоступен</p>';
    elements.verses.replaceChildren();
    elements.status.className = "reader-status error";
    elements.status.textContent = "Не удалось загрузить локальные данные Корана или официальный шрифт. Обновите страницу.";
    if (state.readingMode === "arabic") {
      const errorMessage = document.createElement("p");
      errorMessage.className = "mushaf-page-error";
      errorMessage.textContent = "Не удалось загрузить данные или шрифт Корана. Перезагрузите приложение.";
      elements.verses.append(errorMessage);
    }
  }
  if (state.activeView === "learning") { if (window.quranTilawa) window.quranTilawa.enter(); else prepareLearning(); }
  checkForUpdates();
}

// Local-only backup; no network transfer.
const backupButton = document.createElement("button");
backupButton.type = "button";
backupButton.className = "icon-button";
backupButton.textContent = "Экспорт заметок и закладок";
backupButton.style.cssText = "width:auto;height:auto;padding:10px;font-size:12px;margin:8px 0";
backupButton.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({format:"quranche-backup-v1",notes:state.notes,bookmarks:state.bookmarks},null,2)],{type:"application/json"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = "quranche-backup.json";
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
});
elements.notesView.querySelector("header").after(backupButton);

init();
