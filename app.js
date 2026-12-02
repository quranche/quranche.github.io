const API_BASE = "https://api.quran.com/api/v4";
const CHECHEN_TRANSLATION_ID = 106;
const BASMALA = "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ";
const NOTES_STORAGE_KEY = "quran-chechen-notes-v1";
const READING_MODE_STORAGE_KEY = "quran-chechen-reading-mode-v1";
const LAST_PAGE_STORAGE_KEY = "quran-chechen-last-page-v1";
const MAX_QURAN_PAGE = 604;

const state = {
  chapters: [],
  activeChapter: 1,
  chapterCache: new Map(),
  pageCache: new Map(),
  pageRequests: new Map(),
  footnoteCache: new Map(),
  notes: [],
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
  search: document.querySelector("#surahSearch"),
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
  bottomSearch: document.querySelector("#bottomSearch"),
  navItems: document.querySelectorAll("[data-view-target]"),
  noteDialog: document.querySelector("#noteDialog"),
  noteForm: document.querySelector("#noteForm"),
  noteDialogClose: document.querySelector("#noteDialogClose"),
  noteDialogTitle: document.querySelector("#noteDialogTitle"),
  noteVerseKey: document.querySelector("#noteVerseKey"),
  noteText: document.querySelector("#noteText"),
  deleteNote: document.querySelector("#deleteNote"),
  readerOptionsButton: document.querySelector("#readerOptionsButton"),
  readerOptionsMenu: document.querySelector("#readerOptionsMenu"),
  readerOptionsHint: document.querySelector("#readerOptionsHint"),
  readingModeButtons: document.querySelectorAll("[data-reading-mode]"),
  mushafPager: document.querySelector("#mushafPager"),
  mushafPageCounter: document.querySelector("#mushafPageCounter"),
  previousPage: document.querySelector("#previousPage"),
  nextPage: document.querySelector("#nextPage"),
};

let mushafChromeTimer;
let swipeStart = null;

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

function updateNotesIndicators() {
  const count = state.notes.length;
  elements.notesCount.textContent = count;
  elements.notesBadge.textContent = count;
  elements.notesBadge.hidden = count === 0;
}

function noteForVerse(verseKey) {
  return state.notes.find((note) => note.verseKey === verseKey);
}

function apiUrl(path, params = {}) {
  const url = new URL(`${API_BASE}${path}`);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  return url;
}

function localDataUrl(path) {
  return new URL(path, window.location.href);
}

async function fetchJson(url, signal) {
  const response = await fetch(url, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Quran.com API: ${response.status}`);
  return response.json();
}

async function loadChapters() {
  try {
    state.chapters = await fetchJson(localDataUrl("./data/chapters.json"));
  } catch {
    const data = await fetchJson(apiUrl("/chapters", { language: "ce" }));
    state.chapters = data.chapters;
  }
  renderChapterList();
}

async function fetchChapterPages(chapterId, signal, includeTranslations) {
  const collected = [];
  let page = 1;
  let expectedCount = null;

  while (page) {
    const params = {
      language: "ce",
      fields: "text_uthmani",
      words: "false",
      per_page: 50,
      page,
    };
    if (includeTranslations) params.translations = CHECHEN_TRANSLATION_ID;

    const data = await fetchJson(apiUrl(`/verses/by_chapter/${chapterId}`, params), signal);
    const verses = Array.isArray(data.verses) ? data.verses : [];
    expectedCount ??= data.pagination?.total_records ?? null;

    if (!verses.length && expectedCount > 0) {
      return { verses: collected, complete: false };
    }

    collected.push(...verses);
    page = data.pagination?.next_page ?? null;
  }

  return {
    verses: collected,
    complete: expectedCount === null || collected.length === expectedCount,
  };
}

async function fetchChapterTranslations(chapterId, signal) {
  const translations = new Map();
  let page = 1;

  while (page) {
    const data = await fetchJson(apiUrl(`/quran/translations/${CHECHEN_TRANSLATION_ID}`, {
      chapter_number: chapterId,
      per_page: 50,
      page,
    }), signal);

    (data.translations || []).forEach((translation) => {
      if (translation.verse_key) translations.set(translation.verse_key, translation);
    });
    page = data.pagination?.next_page ?? null;
  }

  return translations;
}

async function fetchChapterVerses(chapterId, signal) {
  if (state.chapterCache.has(chapterId)) return state.chapterCache.get(chapterId);

  try {
    const localVerses = await fetchJson(localDataUrl(`./data/chapters/${chapterId}.json`), signal);
    if (Array.isArray(localVerses) && localVerses.length) {
      state.chapterCache.set(chapterId, localVerses);
      return localVerses;
    }
  } catch (error) {
    if (error.name === "AbortError") throw error;
  }

  const combined = await fetchChapterPages(chapterId, signal, true);
  if (combined.complete && combined.verses.length) {
    state.chapterCache.set(chapterId, combined.verses);
    return combined.verses;
  }

  const arabic = await fetchChapterPages(chapterId, signal, false);
  if (!arabic.complete || !arabic.verses.length) {
    throw new Error(`Incomplete Quran chapter ${chapterId}`);
  }

  let translations = new Map();
  try {
    translations = await fetchChapterTranslations(chapterId, signal);
  } catch (error) {
    if (error.name === "AbortError") throw error;
  }

  const verses = arabic.verses.map((verse) => {
    const translation = translations.get(verse.verse_key);
    return translation ? { ...verse, translations: [translation] } : verse;
  });

  state.chapterCache.set(chapterId, verses);
  return verses;
}

async function fetchQuranPage(pageNumber, signal) {
  if (state.pageCache.has(pageNumber)) return state.pageCache.get(pageNumber);
  if (state.pageRequests.has(pageNumber)) return state.pageRequests.get(pageNumber);

  const request = fetchJson(localDataUrl(`./data/pages/${pageNumber}.json`), signal)
    .catch((error) => {
      if (error.name === "AbortError") throw error;
      return fetchJson(apiUrl(`/verses/by_page/${pageNumber}`, {
        fields: "text_uthmani",
        words: "false",
        per_page: 50,
      }), signal).then((data) => data.verses);
    })
    .then((verses) => {
      state.pageCache.set(pageNumber, verses);
      return verses;
    })
    .finally(() => {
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

function renderChapterList(query = "") {
  const normalized = query.trim().toLocaleLowerCase("ru");
  const filtered = state.chapters.filter((chapter) => {
    return String(chapter.id).includes(normalized) || chapter.name_arabic.includes(normalized);
  });

  elements.list.replaceChildren();
  if (!filtered.length) {
    const empty = document.createElement("p");
    empty.className = "empty-list";
    empty.textContent = "Сура не найдена";
    elements.list.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  filtered.forEach((chapter) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `surah-link${chapter.id === state.activeChapter ? " active" : ""}`;
    button.dataset.chapter = chapter.id;
    button.setAttribute("aria-current", chapter.id === state.activeChapter ? "page" : "false");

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
    arabic.textContent = chapter.name_arabic;

    button.append(index, info, arabic);
    button.addEventListener("click", () => navigateToChapter(chapter.id));
    fragment.append(button);
  });

  elements.list.append(fragment);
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

function renderTranslationVerses(verses) {
  const fragment = document.createDocumentFragment();

  verses.forEach((verse) => {
    const node = elements.template.content.cloneNode(true);
    const card = node.querySelector(".verse-card");
    const verseKey = verse.verse_key;
    card.dataset.verseKey = verseKey;
    node.querySelector(".verse-number").textContent = verse.verse_number;

    // The Arabic string is inserted as plain text, without normalization or transformation.
    node.querySelector(".arabic-text").textContent = verse.text_uthmani;

    // Quran.com translation markup is preserved exactly as returned by the official resource.
    const translation = verse.translations?.find((item) => item.resource_id === CHECHEN_TRANSLATION_ID);
    const translationNode = node.querySelector(".chechen-text");
    translationNode.innerHTML = translation?.text ?? "";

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

    fragment.append(node);
  });

  elements.verses.replaceChildren(fragment);
  elements.verses.setAttribute("aria-busy", "false");
  enhanceFootnoteMarkers();

  scrollToPendingVerse();
}

function toArabicIndic(number) {
  return String(number).replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[Number(digit)]);
}

function verseChapterId(verse) {
  return verse.chapter_id || Number(String(verse.verse_key || "").split(":")[0]);
}

function chapterLabel(chapterId) {
  const chapter = state.chapters.find((item) => item.id === chapterId);
  if (!chapter) return `Сура ${chapterId}`;
  return `${chapter.name_simple || `Сура ${chapterId}`}  ${chapter.name_arabic}`;
}

function appendSurahOpening(container, chapterId) {
  const chapter = state.chapters.find((item) => item.id === chapterId);
  const opening = document.createElement("div");
  opening.className = "mushaf-surah-opening";
  const title = document.createElement("p");
  title.lang = "ar";
  title.dir = "rtl";
  title.textContent = chapter?.name_arabic || "";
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
  let low = 20;
  let high = Number.parseFloat(getComputedStyle(text).fontSize);
  let fitted = low;

  for (let step = 0; step < 7; step += 1) {
    const candidate = (low + high) / 2;
    text.style.fontSize = `${candidate}px`;
    if (text.scrollHeight <= text.clientHeight + 1) {
      fitted = candidate;
      low = candidate;
    } else {
      high = candidate;
    }
  }

  text.style.fontSize = `${fitted}px`;
}

function renderArabicPage(verses, pageNumber, direction = 0) {
  const page = document.createElement("article");
  page.className = "mushaf-page";
  if (direction) page.classList.add(direction > 0 ? "enter-from-left" : "enter-from-right");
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
    // The Quran string is inserted verbatim as plain text from Quran.com.
    ayah.textContent = verse.text_uthmani;

    const marker = document.createElement("span");
    marker.className = "mushaf-ayah-marker";
    marker.setAttribute("aria-label", `Аят ${verse.verse_number}`);
    marker.textContent = toArabicIndic(verse.verse_number);
    text.append(ayah, document.createTextNode(" "), marker, document.createTextNode(" "));
  });

  const footer = document.createElement("footer");
  footer.className = "mushaf-page-number";
  footer.textContent = pageNumber;
  page.append(header, text, footer);
  elements.verses.replaceChildren(page);
  elements.verses.setAttribute("aria-busy", "false");
  requestAnimationFrame(() => {
    fitMushafText(text);
    requestAnimationFrame(() => {
      page.classList.remove("enter-from-right", "enter-from-left");
    });
  });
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
    document.title = `Страница ${nextPage} — Къуръан`;
    const firstChapterId = verseChapterId(verses[0]);
    if (firstChapterId) {
      state.activeChapter = firstChapterId;
      state.activePageChapterId = firstChapterId;
    }
    elements.mushafPageCounter.textContent = `${nextPage} / ${MAX_QURAN_PAGE}`;
    elements.previousPage.disabled = nextPage === 1;
    elements.nextPage.disabled = nextPage === MAX_QURAN_PAGE;
    renderArabicPage(verses, nextPage, direction);
    prefetchAdjacentPages(nextPage);
    renderChapterList(elements.search.value);
  } catch (error) {
    if (error.name !== "AbortError") {
      elements.verses.innerHTML = '<p class="mushaf-page-error">Не удалось загрузить страницу. Коснитесь экрана и попробуйте ещё раз.</p>';
    }
  } finally {
    state.pageTransitioning = false;
  }
}

function scrollToPendingVerse() {

  if (state.pendingVerseKey) {
    const target = elements.verses.querySelector(`[data-verse-key="${state.pendingVerseKey}"]`);
    if (target) {
      requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "center" }));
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
  else renderTranslationVerses(verses);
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
  if (state.readingMode !== "arabic") return;
  const target = state.activePage + direction;
  if (target < 1 || target > MAX_QURAN_PAGE) return;
  setMushafChrome(false);
  showQuranPage(target, direction);
}

function updateReadingModeControls() {
  const arabicMode = state.readingMode === "arabic";
  document.body.classList.toggle("arabic-reading-mode", arabicMode);
  elements.readingModeButtons.forEach((button) => {
    const active = button.dataset.readingMode === state.readingMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  elements.readerOptionsHint.textContent = arabicMode
    ? "Одна статичная страница. Листайте свайпом влево или вправо."
    : "Арабский текст и чеченский перевод с пояснениями."
}

function setReadingMode(mode) {
  if (mode !== "arabic" && mode !== "translation") return;
  state.readingMode = mode;
  localStorage.setItem(READING_MODE_STORAGE_KEY, mode);
  updateReadingModeControls();
  closeReaderOptions();
  if (mode === "arabic") {
    const chapterPage = state.activePageChapterId === state.activeChapter
      ? state.activePage
      : state.currentVerses[0]?.page_number || state.activePage;
    setMushafChrome(false);
    showQuranPage(chapterPage);
  } else {
    setMushafChrome(true, { autoHide: false });
    showChapter(state.activeChapter);
  }
}

function openReaderOptions() {
  if (state.activeView !== "reader") return;
  elements.readerOptionsMenu.hidden = false;
  elements.readerOptionsButton.setAttribute("aria-expanded", "true");
  requestAnimationFrame(() => elements.readerOptionsMenu.classList.add("is-open"));
}

function closeReaderOptions({ restoreFocus = false } = {}) {
  if (elements.readerOptionsMenu.hidden) return;
  elements.readerOptionsMenu.classList.remove("is-open");
  elements.readerOptionsButton.setAttribute("aria-expanded", "false");
  window.setTimeout(() => {
    elements.readerOptionsMenu.hidden = true;
    if (restoreFocus) elements.readerOptionsButton.focus();
  }, 180);
}

function toggleReaderOptions() {
  if (elements.readerOptionsMenu.hidden) openReaderOptions();
  else closeReaderOptions({ restoreFocus: true });
}

function setActiveView(view) {
  state.activeView = view;
  closeFootnote();
  closeReaderOptions();
  document.body.classList.toggle("notes-mode", view === "notes");
  elements.reader.hidden = view !== "reader";
  elements.notesView.hidden = view !== "notes";
  elements.navItems.forEach((button) => {
    const active = button.dataset.viewTarget === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (view === "notes") {
    closeMenu();
    renderNotes();
    document.title = "Заметки — Къуръан";
    window.scrollTo({ top: 0, behavior: "smooth" });
  } else {
    const chapter = state.chapters.find((item) => item.id === state.activeChapter);
    if (chapter) document.title = `${chapter.name_arabic} — Къуръан`;
  }
}

function stripFootnoteMarkup(html) {
  const template = document.createElement("template");
  template.innerHTML = html || "";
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
      arabic.textContent = note.arabic;

      const translation = document.createElement("p");
      translation.className = "note-card-translation";
      translation.lang = "ce";
      translation.innerHTML = stripFootnoteMarkup(note.translationHtml);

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

function openNoteDialog(verseKey, suppliedNote = null) {
  const existing = suppliedNote || noteForVerse(verseKey);
  const verse = state.currentVerses.find((item) => item.verse_key === verseKey);
  if (!existing && !verse) return;
  state.editingVerseKey = verseKey;
  elements.noteVerseKey.textContent = verseKey;
  elements.noteDialogTitle.textContent = existing ? "Изменить заметку" : "Новая заметка";
  elements.noteText.value = existing?.text || "";
  elements.deleteNote.hidden = !existing;
  const color = existing?.color || "#ffe85a";
  const radio = elements.noteForm.querySelector(`input[name="noteColor"][value="${color}"]`);
  if (radio) radio.checked = true;
  elements.noteDialog.showModal();
  requestAnimationFrame(() => elements.noteText.focus());
}

function closeNoteDialog() {
  if (elements.noteDialog.open) elements.noteDialog.close();
  state.editingVerseKey = null;
}

function saveCurrentNote() {
  const verseKey = state.editingVerseKey;
  if (!verseKey) return;
  const existing = noteForVerse(verseKey);
  const verse = state.currentVerses.find((item) => item.verse_key === verseKey);
  if (!existing && !verse) return;
  const chapterId = existing?.chapterId ?? state.activeChapter;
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
  if (state.activeView === "reader") renderVerses(state.currentVerses);
  else renderNotes();
}

function deleteCurrentNote() {
  const verseKey = state.editingVerseKey;
  if (!verseKey) return;
  state.notes = state.notes.filter((note) => note.verseKey !== verseKey);
  persistNotes();
  closeNoteDialog();
  if (state.activeView === "reader") renderVerses(state.currentVerses);
  else renderNotes();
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
  if (state.footnoteCache.has(id)) return state.footnoteCache.get(id);

  try {
    const localFootnote = await fetchJson(localDataUrl(`./data/footnotes/${id}.json`));
    if (localFootnote?.text) {
      state.footnoteCache.set(id, localFootnote.text);
      return localFootnote.text;
    }
  } catch {}

  const data = await fetchJson(apiUrl(`/foot_notes/${id}`));
  const footnote = data.foot_note ?? data.footNote ?? data.footnote;
  if (!footnote?.text) throw new Error("Footnote is unavailable");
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
    footnoteContent.innerHTML = text;
    requestAnimationFrame(() => positionFootnote(marker));
  } catch (error) {
    if (state.activeFootnoteMarker !== marker) return;
    footnoteContent.className = "footnote-content";
    footnoteContent.textContent = "Пояснение временно недоступно.";
    requestAnimationFrame(() => positionFootnote(marker));
  }
}

async function showChapter(chapterId) {
  const chapter = state.chapters.find((item) => item.id === chapterId);
  if (!chapter) return;

  state.activeChapter = chapterId;
  renderChapterList(elements.search.value);
  elements.title.textContent = chapter.name_arabic;
  elements.meta.textContent = `Сура ${chapter.id} · ${chapter.verses_count} аятов`;
  elements.basmala.textContent = BASMALA;
  elements.basmala.hidden = chapterId === 1 || chapterId === 9;
  document.title = `${chapter.name_arabic} — Къуръан`;
  setLoading();

  if (state.requestController) state.requestController.abort();
  state.requestController = new AbortController();

  try {
    const verses = await fetchChapterVerses(chapterId, state.requestController.signal);
    if (chapterId !== state.activeChapter) return;
    renderVerses(verses);
    document.querySelector("#reader").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    if (error.name === "AbortError") return;
    elements.verses.replaceChildren();
    elements.verses.setAttribute("aria-busy", "false");
    elements.status.className = "reader-status error";
    elements.status.textContent = "Не удалось загрузить текст из Quran.com. Проверьте соединение и обновите страницу.";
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
  document.body.classList.add("menu-open");
  elements.menuButton.setAttribute("aria-expanded", "true");
}

function closeMenu() {
  document.body.classList.remove("menu-open");
  elements.menuButton.setAttribute("aria-expanded", "false");
}

elements.search.addEventListener("input", (event) => renderChapterList(event.target.value));
elements.fontSize.addEventListener("input", (event) => {
  document.documentElement.style.setProperty("--arabic-size", `${event.target.value}px`);
});
elements.readerOptionsButton.addEventListener("click", toggleReaderOptions);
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
    if (view === "notes" && state.readingMode === "arabic") setReadingMode("translation");
    setActiveView(view);
  });
});
elements.bottomSearch.addEventListener("click", () => {
  setActiveView("reader");
  if (window.matchMedia("(max-width: 900px)").matches) openMenu();
  requestAnimationFrame(() => elements.search.focus());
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
elements.verses.addEventListener("click", (event) => {
  if (state.readingMode === "arabic") {
    if (state.suppressPageTap) return;
    const visible = document.body.classList.contains("mushaf-chrome-visible");
    setMushafChrome(!visible);
    return;
  }
  const noteButton = event.target.closest(".note-action");
  if (noteButton) {
    openNoteDialog(noteButton.dataset.verseKey);
    return;
  }
  const marker = event.target.closest("sup[foot_note]");
  if (marker) openFootnote(marker);
});
elements.verses.addEventListener("touchstart", (event) => {
  if (state.readingMode !== "arabic" || event.touches.length !== 1) return;
  const touch = event.touches[0];
  swipeStart = {
    x: touch.clientX,
    y: touch.clientY,
    page: elements.verses.querySelector(".mushaf-page"),
    horizontal: false,
  };
}, { passive: true });
elements.verses.addEventListener("touchmove", (event) => {
  if (state.readingMode !== "arabic" || !swipeStart || event.touches.length !== 1) return;
  const touch = event.touches[0];
  const deltaX = touch.clientX - swipeStart.x;
  const deltaY = touch.clientY - swipeStart.y;
  if (!swipeStart.horizontal && Math.abs(deltaX) > 10 && Math.abs(deltaX) > Math.abs(deltaY) * 1.15) {
    swipeStart.horizontal = true;
  }
  if (!swipeStart.horizontal || !swipeStart.page) return;
  swipeStart.page.classList.add("is-dragging");
  swipeStart.page.style.transform = `translate3d(${deltaX * 0.2}px, 0, 0)`;
  swipeStart.page.style.opacity = String(1 - Math.min(Math.abs(deltaX) / 1200, 0.1));
}, { passive: true });
elements.verses.addEventListener("touchend", (event) => {
  if (state.readingMode !== "arabic" || !swipeStart) return;
  const touch = event.changedTouches[0];
  const deltaX = touch.clientX - swipeStart.x;
  const deltaY = touch.clientY - swipeStart.y;
  const draggedPage = swipeStart.page;
  swipeStart = null;

  if (draggedPage) {
    draggedPage.classList.remove("is-dragging");
    draggedPage.style.transform = "";
    draggedPage.style.opacity = "";
  }

  if (Math.abs(deltaX) < 52 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;
  state.suppressPageTap = true;
  // Quran pages progress from right to left: a rightward swipe opens the next page.
  turnPage(deltaX > 0 ? 1 : -1);
  window.setTimeout(() => { state.suppressPageTap = false; }, 320);
}, { passive: true });
elements.verses.addEventListener("touchcancel", () => {
  if (swipeStart?.page) {
    swipeStart.page.classList.remove("is-dragging");
    swipeStart.page.style.transform = "";
    swipeStart.page.style.opacity = "";
  }
  swipeStart = null;
}, { passive: true });
elements.verses.addEventListener("keydown", (event) => {
  const marker = event.target.closest("sup[foot_note]");
  if (marker && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    openFootnote(marker);
  }
});
footnoteClose.addEventListener("click", () => closeFootnote({ restoreFocus: true }));
document.addEventListener("pointerdown", (event) => {
  if (!elements.readerOptionsMenu.hidden && !elements.readerOptionsMenu.contains(event.target) && !elements.readerOptionsButton.contains(event.target)) {
    closeReaderOptions();
  }
  if (!footnotePopover.hidden && !footnotePopover.contains(event.target) && !event.target.closest("sup[foot_note]")) {
    closeFootnote();
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeFootnote({ restoreFocus: true });
    closeReaderOptions({ restoreFocus: true });
    if (elements.noteDialog.open) closeNoteDialog();
  }
  if (state.readingMode === "arabic" && event.key === "ArrowRight") turnPage(1);
  if (state.readingMode === "arabic" && event.key === "ArrowLeft") turnPage(-1);
});
window.addEventListener("resize", () => {
  if (state.activeFootnoteMarker) positionFootnote(state.activeFootnoteMarker);
});
window.addEventListener("scroll", () => closeFootnote(), { passive: true });
window.addEventListener("hashchange", () => showChapter(chapterFromHash()));

async function init() {
  loadNotes();
  updateReadingModeControls();
  try {
    await loadChapters();
    if (state.readingMode === "arabic") {
      state.activeChapter = chapterFromHash();
      renderChapterList();
      updateReadingModeControls();
      setMushafChrome(false);
      await showQuranPage(state.activePage);
    } else {
      await showChapter(chapterFromHash());
    }
  } catch (error) {
    elements.list.innerHTML = '<p class="empty-list">Список сур недоступен</p>';
    elements.verses.replaceChildren();
    elements.status.className = "reader-status error";
    elements.status.textContent = "Не удалось соединиться с Quran.com. Обновите страницу позднее.";
  }
}

init();
