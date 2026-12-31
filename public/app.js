const homeView = document.getElementById('homeView');
const detailView = document.getElementById('detailView');
const readerView = document.getElementById('readerView');

const mangaGrid = document.getElementById('mangaGrid');
const loadingHome = document.getElementById('loadingHome');
const listTitle = document.getElementById('listTitle');
const searchInput = document.getElementById('searchInput');
const searchBtn = document.getElementById('searchBtn');

const mangaInfo = document.getElementById('mangaInfo');
const chapterList = document.getElementById('chapterList');
const langFilter = document.getElementById('langFilter');

const mangaPageImg = document.getElementById('mangaPageImg');
const selectionCanvas = document.getElementById('selectionCanvas');
const translationOverlay = document.getElementById('translationOverlay');
const translationPanel = document.getElementById('translationPanel');
const translationList = document.getElementById('translationList');
const ocrStatus = document.getElementById('ocrStatus');

const pageIndicator = document.getElementById('pageIndicator');
const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const translatePageBtn = document.getElementById('translatePageBtn');
const selectAreaBtn = document.getElementById('selectAreaBtn');
const clearOverlayBtn = document.getElementById('clearOverlayBtn');
const ocrLangSelect = document.getElementById('ocrLang');

let currentManga = null;
let currentChapters = [];
let currentPages = [];
let currentPageIndex = 0;
let isSelectingArea = false;

function proxiedImg(url) {
  return `/api/image?url=${encodeURIComponent(url)}`;
}

function getTitle(attrs) {
  return (
    attrs.title.th ||
    attrs.title.en ||
    Object.values(attrs.title)[0] ||
    'ไม่มีชื่อเรื่อง'
  );
}

function getCoverUrl(manga) {
  const rel = manga.relationships.find((r) => r.type === 'cover_art');
  if (!rel || !rel.attributes) return '';
  return proxiedImg(`https://uploads.mangadex.org/covers/${manga.id}/${rel.attributes.fileName}.256.jpg`);
}

function showHome() {
  homeView.classList.remove('hidden');
  detailView.classList.add('hidden');
  readerView.classList.add('hidden');
  document.getElementById('novelReaderView').classList.add('hidden');
  document.getElementById('aboutView').classList.add('hidden');
}

function showDetail() {
  homeView.classList.add('hidden');
  detailView.classList.remove('hidden');
  readerView.classList.add('hidden');
}

function backToDetail() {
  showDetail();
}

function showReader() {
  homeView.classList.add('hidden');
  detailView.classList.add('hidden');
  readerView.classList.remove('hidden');
}

async function loadMangaList(query = '') {
  mangaGrid.innerHTML = '';
  loadingHome.classList.remove('hidden');
  listTitle.textContent = query ? `ผลการค้นหา: "${query}"` : 'มังงะยอดนิยม (MangaDex)';

  try {
    const ratingParams = currentCategory === '20+'
      ? 'contentRating[]=pornographic'
      : currentCategory === '18+'
      ? 'contentRating[]=erotica'
      : currentCategory === 'doujinshi'
      ? 'contentRating[]=erotica&contentRating[]=pornographic&contentRating[]=suggestive&contentRating[]=safe'
      : 'contentRating[]=safe&contentRating[]=suggestive';
    let url = `/api/mangadex/manga?limit=24&includes[]=cover_art&${ratingParams}`;
    if (currentCategory === 'th') url += `&availableTranslatedLanguage[]=th`;
    else if (currentCategory === 'en') url += `&availableTranslatedLanguage[]=en`;
    else if (currentCategory === 'zh') url += `&originalLanguage[]=zh&originalLanguage[]=zh-hk`;
    else if (currentCategory === 'ko') url += `&originalLanguage[]=ko`;
    else if (currentCategory === 'ja') url += `&originalLanguage[]=ja`;
    else if (currentCategory === 'webtoon') {
      if (!window.webtoonTagId) {
        const tagRes = await fetch('/api/mangadex/manga/tag');
        const tagData = await tagRes.json();
        const found = (tagData.data || []).find((t) => (t.attributes?.name?.en || '').toLowerCase() === 'long strip');
        if (found) window.webtoonTagId = found.id;
      }
      if (window.webtoonTagId) url += `&includedTags[]=${window.webtoonTagId}`;
    }
    else if (currentCategory === 'doujinshi') {
      if (!window.doujinshiTagId) {
        const tagRes = await fetch('/api/mangadex/manga/tag');
        const tagData = await tagRes.json();
        const found = (tagData.data || []).find((t) => (t.attributes?.name?.en || '').toLowerCase() === 'doujinshi');
        if (found) window.doujinshiTagId = found.id;
      }
      if (window.doujinshiTagId) url += `&includedTags[]=${window.doujinshiTagId}`;
      url += `&availableTranslatedLanguage[]=th`;
    }
    if (query) {
      url += `&title=${encodeURIComponent(query)}`;
    } else if (currentSort === 'latest') {
      url += `&order[latestUploadedChapter]=desc`;
    } else {
      url += `&order[followedCount]=desc`;
    }
    const res = await fetch(url);
    const data = await res.json();
    renderMangaGrid(data.data || []);
  } catch (err) {
    mangaGrid.innerHTML = `<p style="color:#ff6b6b">โหลดข้อมูลไม่สำเร็จ: ${err.message}</p>`;
  } finally {
    loadingHome.classList.add('hidden');
  }
}

function getHistory() {
  try { return JSON.parse(localStorage.getItem('mangaweb_history') || '{}'); } catch { return {}; }
}

function saveHistory(id, entry) {
  const hist = getHistory();
  hist[id] = { ...(hist[id] || {}), ...entry, updatedAt: Date.now() };
  localStorage.setItem('mangaweb_history', JSON.stringify(hist));
  fetch('/api/history', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, ...hist[id] }),
  }).catch(() => {});
}

// Sync SQLite history on startup
fetch('/api/history')
  .then((r) => r.json())
  .then((serverHist) => {
    const merged = { ...getHistory(), ...serverHist };
    localStorage.setItem('mangaweb_history', JSON.stringify(merged));
  })
  .catch(() => {});

function renderMangaGrid(list) {
  if (!list.length) {
    mangaGrid.innerHTML = '<p>ไม่พบมังงะที่ค้นหา</p>';
    return;
  }
  const hist = getHistory();
  mangaGrid.innerHTML = '';
  list.forEach((manga, idx) => {
    const card = document.createElement('div');
    card.className = 'manga-card';
    card.style.position = 'relative';
    const title = getTitle(manga.attributes);
    const cover = getCoverUrl(manga);
    const h = hist[manga.id];
    const hotBadge = idx < 20 ? `<span style="position:absolute;top:8px;left:8px;background:#e03131;color:#fff;font-size:11px;padding:2px 6px;border-radius:4px;font-weight:700;">🔥 ยอดฮิต #${idx + 1}</span>` : '';
    const readBadge = h ? `<span style="position:absolute;top:8px;right:8px;background:#2b8a3e;color:#fff;font-size:11px;padding:2px 6px;border-radius:4px;font-weight:700;">✓ ${h.chapterLabel || 'เคยอ่าน'}</span>` : '';
    card.innerHTML = `
      ${hotBadge}${readBadge}
      <img src="${cover}" alt="${title}" loading="lazy" />
      <div class="manga-card-title">${title}</div>
    `;
    card.onclick = () => openMangaDetail(manga);
    mangaGrid.appendChild(card);
  });
}

async function openMangaDetail(manga) {
  currentManga = manga;
  showDetail();
  const title = getTitle(manga.attributes);
  const desc = manga.attributes.description?.th || manga.attributes.description?.en || 'ไม่มีคำอธิบาย';
  const cover = getCoverUrl(manga);

  mangaInfo.innerHTML = `
    <img src="${cover}" alt="${title}" />
    <div class="manga-info-text">
      <h2>${title}</h2>
      <p style="margin-bottom:12px;">${desc.slice(0, 500)}${desc.length > 500 ? '...' : ''}</p>
      <button id="bookmarkMangaBtn" onclick="toggleBookmark('${manga.id}', 'manga', '${title.replace(/'/g, "\\'")}', '${cover}')">☆ เพิ่มในรายการโปรด</button>
    </div>
  `;

  chapterList.innerHTML = '<div class="loading">กำลังโหลดรายชื่อตอน...</div>';
  try {
    const res = await fetch(`/api/mangadex/manga/${manga.id}/feed?limit=100&order[chapter]=desc&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&contentRating[]=pornographic`);
    const data = await res.json();
    currentChapters = data.data || [];
    renderChapters();
  } catch (err) {
    chapterList.innerHTML = `<p style="color:#ff6b6b">โหลดรายชื่อตอนไม่สำเร็จ: ${err.message}</p>`;
  }
}

let currentChapterIndex = -1;
let filteredChaptersList = [];

function renderChapters() {
  const lang = langFilter.value;
  filteredChaptersList = currentChapters
    .filter((ch) => (lang === 'all' ? true : ch.attributes.translatedLanguage === lang))
    .sort((a, b) => {
      const aTh = a.attributes.translatedLanguage === 'th' ? 0 : 1;
      const bTh = b.attributes.translatedLanguage === 'th' ? 0 : 1;
      if (aTh !== bTh) return aTh - bTh;
      return Number(b.attributes.chapter || 0) - Number(a.attributes.chapter || 0);
    });
  const filtered = filteredChaptersList;
  if (!filtered.length) {
    chapterList.innerHTML = '<p>ไม่พบตอนในภาษาที่เลือก</p>';
    return;
  }
  const hist = getHistory()[currentManga?.id];
  chapterList.innerHTML = '';
  filtered.forEach((ch) => {
    const item = document.createElement('div');
    item.className = 'chapter-item';
    const chNum = ch.attributes.chapter ? `ตอนที่ ${ch.attributes.chapter}` : 'One-shot';
    const chTitle = ch.attributes.title ? ` - ${ch.attributes.title}` : '';
    const isLast = hist && hist.chapterId === ch.id;
    const badge = isLast ? ` <span style="color:#51cf66;font-size:0.8rem;">(อ่านล่าสุด หน้า ${hist.pageIndex + 1})</span>` : '';
    item.innerHTML = `
      <span>${chNum}${chTitle}${badge}</span>
      <span class="chapter-lang">${ch.attributes.translatedLanguage}</span>
    `;
    item.onclick = () => openChapter(ch);
    chapterList.appendChild(item);
  });
}

langFilter.addEventListener('change', renderChapters);

async function openChapter(ch) {
  currentChapterIndex = filteredChaptersList.findIndex((c) => c.id === ch.id);
  document.getElementById('prevChapterBtn').disabled = currentChapterIndex < 0 || currentChapterIndex >= filteredChaptersList.length - 1;
  document.getElementById('nextChapterBtn').disabled = currentChapterIndex <= 0;
  showReader();
  const chNum = ch.attributes.chapter ? `ตอนที่ ${ch.attributes.chapter}` : 'One-shot';
  document.getElementById('readerTitle').textContent = `${getTitle(currentManga.attributes)} - ${chNum}`;
  clearTranslation();

  try {
    if (ch.attributes.externalUrl && !ch.attributes.pages) {
      alert('ตอนนี้เป็นลิงก์ภายนอกของ MangaDex: ' + ch.attributes.externalUrl);
      backToDetail();
      return;
    }
    const res = await fetch(`/api/mangadex/at-home/server/${ch.id}`);
    const data = await res.json();
    const baseUrl = data.baseUrl;
    const hash = data.chapter?.hash;
    const files = data.chapter?.data?.length ? data.chapter.data : (data.chapter?.dataSaver || []);
    const mode = data.chapter?.data?.length ? 'data' : 'data-saver';
    if (!files.length) {
      alert('ไม่พบไฟล์รูปภาพในตอนนี้ (อาจเป็นตอนลิงก์ภายนอกหรือถูกลบแล้ว)');
      backToDetail();
      return;
    }

    currentPages = files.map((f) => proxiedImg(`${baseUrl}/${mode}/${hash}/${f}`));
    const hist = getHistory()[currentManga?.id];
    currentPageIndex = (hist && hist.chapterId === ch.id && hist.pageIndex < currentPages.length) ? hist.pageIndex : 0;
    saveHistory(currentManga.id, { type: 'manga', chapterId: ch.id, chapterLabel: chNum, pageIndex: currentPageIndex });
    renderPage();
  } catch (err) {
    alert('โหลดหน้าการ์ตูนไม่สำเร็จ: ' + err.message);
  }
}

function renderPage() {
  if (!currentPages.length) return;
  clearTranslation();
  if (currentManga) {
    saveHistory(currentManga.id, { pageIndex: currentPageIndex });
  }
  mangaPageImg.src = currentPages[currentPageIndex];
  pageIndicator.textContent = `${currentPageIndex + 1} / ${currentPages.length}`;
  prevPageBtn.disabled = currentPageIndex === 0;
  nextPageBtn.disabled = currentPageIndex === currentPages.length - 1;
}

prevPageBtn.onclick = () => {
  if (currentPageIndex > 0) {
    currentPageIndex--;
    renderPage();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
};

nextPageBtn.onclick = () => {
  if (currentPageIndex < currentPages.length - 1) {
    currentPageIndex++;
    renderPage();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
};

// --- OCR & Translation ---
function setOcrStatus(msg, show = true) {
  ocrStatus.textContent = msg;
  ocrStatus.classList.toggle('hidden', !show);
}

function clearTranslation() {
  translationOverlay.innerHTML = '';
  translationList.innerHTML = '';
  translationPanel.classList.add('hidden');
  clearOverlayBtn.classList.add('hidden');
  setOcrStatus('', false);
}

clearOverlayBtn.onclick = clearTranslation;

let chapterTranslationCache = {};

async function translateText(text) {
  const target = document.getElementById('targetLangSelect')?.value || 'th';
  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, target, source: 'auto' }),
  });
  const data = await res.json();
  return data.translatedText || '';
}

const LANG_TO_TESS = {
  en: 'eng', ja: 'jpn', ko: 'kor', zh: 'chi_sim', 'zh-hk': 'chi_tra',
  vi: 'vie', th: 'tha', es: 'spa', fr: 'fra', de: 'deu', ru: 'rus', id: 'ind', pt: 'por', ar: 'ara'
};

function getEffectiveOcrLang() {
  if (ocrLangSelect.value !== 'auto') return ocrLangSelect.value;
  const chLang = filteredChaptersList[currentChapterIndex]?.attributes?.translatedLanguage;
  return LANG_TO_TESS[chLang] || 'eng+jpn';
}

async function runOcrOnCanvas(canvas, offsetX = 0, offsetY = 0) {
  const lang = getEffectiveOcrLang();
  setOcrStatus(`กำลังสแกนข้อความด้วย OCR (${lang})...`);

  try {
    const result = await Tesseract.recognize(canvas, lang, {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          setOcrStatus(`กำลังอ่านข้อความ... ${Math.round(m.progress * 100)}%`);
        }
      },
    });

    const lines = (result.data.lines || []).filter(
      (l) => l.text && l.text.trim().length > 1 && l.confidence > 30
    );

    if (!lines.length) {
      setOcrStatus('ไม่พบข้อความที่ชัดเจนในบริเวณนี้');
      return;
    }

    setOcrStatus(`พบ ${lines.length} บรรทัด กำลังแปลเป็นภาษาไทย...`);
    translationList.innerHTML = '';
    translationPanel.classList.remove('hidden');
    clearOverlayBtn.classList.remove('hidden');

    const scaleX = mangaPageImg.clientWidth / mangaPageImg.naturalWidth;
    const scaleY = mangaPageImg.clientHeight / mangaPageImg.naturalHeight;

    for (const line of lines) {
      const origText = line.text.replace(/\n/g, ' ').trim();
      const thText = await translateText(origText);
      if (!thText) continue;

      // Overlay bubble
      const bbox = line.bbox;
      const bubble = document.createElement('div');
      bubble.className = 'translated-bubble';
      bubble.style.left = `${(bbox.x0 + offsetX) * scaleX}px`;
      bubble.style.top = `${(bbox.y0 + offsetY) * scaleY}px`;
      bubble.textContent = thText;
      translationOverlay.appendChild(bubble);

      // List item
      const row = document.createElement('div');
      row.className = 'translation-row';
      row.innerHTML = `<div>${thText}</div><div class="orig">${origText}</div>`;
      translationList.appendChild(row);
    }

    setOcrStatus('แปลเสร็จสิ้น!', true);
  } catch (err) {
    setOcrStatus('เกิดข้อผิดพลาดในการแปล: ' + err.message);
  }
}

translatePageBtn.onclick = async () => {
  if (!mangaPageImg.complete || !mangaPageImg.naturalWidth) return;
  clearTranslation();
  const canvas = document.createElement('canvas');
  canvas.width = mangaPageImg.naturalWidth;
  canvas.height = mangaPageImg.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(mangaPageImg, 0, 0);
  await runOcrOnCanvas(canvas, 0, 0);
};

// Drag-to-select area OCR
let dragStart = null;

selectAreaBtn.onclick = () => {
  isSelectingArea = !isSelectingArea;
  selectAreaBtn.classList.toggle('active', isSelectingArea);
  selectionCanvas.classList.toggle('hidden', !isSelectingArea);
  if (isSelectingArea) {
    selectionCanvas.width = mangaPageImg.clientWidth;
    selectionCanvas.height = mangaPageImg.clientHeight;
    setOcrStatus('ลากเมาส์คลุมกรอบคำพูดที่ต้องการแปลบนภาพ');
  } else {
    setOcrStatus('', false);
  }
};

selectionCanvas.addEventListener('mousedown', (e) => {
  const rect = selectionCanvas.getBoundingClientRect();
  dragStart = { x: e.clientX - rect.left, y: e.clientY - rect.top };
});

selectionCanvas.addEventListener('mousemove', (e) => {
  if (!dragStart) return;
  const rect = selectionCanvas.getBoundingClientRect();
  const curX = e.clientX - rect.left;
  const curY = e.clientY - rect.top;
  const ctx = selectionCanvas.getContext('2d');
  ctx.clearRect(0, 0, selectionCanvas.width, selectionCanvas.height);
  ctx.strokeStyle = '#ff6740';
  ctx.lineWidth = 2;
  ctx.fillStyle = 'rgba(255, 103, 64, 0.15)';
  const x = Math.min(dragStart.x, curX);
  const y = Math.min(dragStart.y, curY);
  const w = Math.abs(curX - dragStart.x);
  const h = Math.abs(curY - dragStart.y);
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);
});

selectionCanvas.addEventListener('mouseup', async (e) => {
  if (!dragStart) return;
  const rect = selectionCanvas.getBoundingClientRect();
  const curX = e.clientX - rect.left;
  const curY = e.clientY - rect.top;
  const x = Math.min(dragStart.x, curX);
  const y = Math.min(dragStart.y, curY);
  const w = Math.abs(curX - dragStart.x);
  const h = Math.abs(curY - dragStart.y);
  dragStart = null;

  const ctx = selectionCanvas.getContext('2d');
  ctx.clearRect(0, 0, selectionCanvas.width, selectionCanvas.height);

  if (w < 10 || h < 10) return;

  isSelectingArea = false;
  selectAreaBtn.classList.remove('active');
  selectionCanvas.classList.add('hidden');

  const scaleX = mangaPageImg.naturalWidth / mangaPageImg.clientWidth;
  const scaleY = mangaPageImg.naturalHeight / mangaPageImg.clientHeight;
  const sx = Math.round(x * scaleX);
  const sy = Math.round(y * scaleY);
  const sw = Math.round(w * scaleX);
  const sh = Math.round(h * scaleY);

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  cropCanvas.getContext('2d').drawImage(mangaPageImg, sx, sy, sw, sh, 0, 0, sw, sh);
  await runOcrOnCanvas(cropCanvas, sx, sy);
});

let currentMode = 'manga';
let currentCategory = 'all';
let currentSort = 'popular';
let novelPages = [];
let novelPageIndex = 0;

function setSort(sort) {
  currentSort = sort;
  document.getElementById('sortPopularBtn').className = sort === 'popular' ? '' : 'back-btn';
  document.getElementById('sortLatestBtn').className = sort === 'latest' ? '' : 'back-btn';
  document.getElementById('sortPopularBtn').style.marginBottom = '0';
  document.getElementById('sortLatestBtn').style.marginBottom = '0';
  const q = searchInput.value.trim();
  if (currentMode === 'manga') loadMangaList(q);
  else loadNovelList(q);
}

function selectCategory(cat, btn) {
  currentCategory = cat;
  document.querySelectorAll('#categoryBar button').forEach((b) => {
    b.className = b === btn ? '' : 'back-btn';
    b.style.marginBottom = '0';
  });
  const q = searchInput.value.trim();
  if (currentMode === 'manga') loadMangaList(q);
  else loadNovelList(q);
}

function switchMode(mode) {
  currentMode = mode;
  document.getElementById('modeMangaBtn').className = mode === 'manga' ? '' : 'back-btn';
  document.getElementById('modeNovelBtn').className = mode === 'novel' ? '' : 'back-btn';
  document.getElementById('modeMangaBtn').style.marginBottom = '0';
  document.getElementById('modeNovelBtn').style.marginBottom = '0';
  showHome();
  const q = searchInput.value.trim();
  if (mode === 'manga') loadMangaList(q);
  else loadNovelList(q);
}

async function loadNovelList(query = '') {
  mangaGrid.innerHTML = '';
  loadingHome.classList.remove('hidden');
  listTitle.textContent = query ? `ค้นหานิยาย: "${query}"` : 'นิยายฟรีทั่วโลกยอดนิยม (Gutendex)';
  try {
    let url = `/api/gutendex/books/?sort=${currentSort === 'latest' ? 'descending' : 'popular'}`;
    if (currentCategory === '18+') url += `&topic=erotic`;
    else if (currentCategory !== 'all') url += `&languages=${currentCategory}`;
    if (query) url += `&search=${encodeURIComponent(query)}`;
    const res = await fetch(url);
    const data = await res.json();
    const list = data.results || [];
    if (!list.length) {
      mangaGrid.innerHTML = '<p>ไม่พบนิยายที่ค้นหา</p>';
      return;
    }
    const hist = getHistory();
    mangaGrid.innerHTML = '';
    list.forEach((book, idx) => {
      const card = document.createElement('div');
      card.className = 'manga-card';
      card.style.position = 'relative';
      const cover = book.formats['image/jpeg'] ? proxiedImg(book.formats['image/jpeg']) : '';
      const author = book.authors?.[0]?.name || 'Unknown';
      const h = hist['novel_' + book.id];
      const hotBadge = idx < 20 ? `<span style="position:absolute;top:8px;left:8px;background:#e03131;color:#fff;font-size:11px;padding:2px 6px;border-radius:4px;font-weight:700;">🔥 ยอดฮิต #${idx + 1}</span>` : '';
      const readBadge = h ? `<span style="position:absolute;top:8px;right:8px;background:#2b8a3e;color:#fff;font-size:11px;padding:2px 6px;border-radius:4px;font-weight:700;">✓ หน้า ${(h.pageIndex || 0) + 1}</span>` : '';
      card.innerHTML = `
        ${hotBadge}${readBadge}
        <img src="${cover}" alt="${book.title}" loading="lazy" />
        <div class="manga-card-title">${book.title}<br><small style="color:var(--text-muted)">${author}</small></div>
      `;
      card.onclick = () => openNovel(book);
      mangaGrid.appendChild(card);
    });
  } catch (err) {
    mangaGrid.innerHTML = `<p style="color:#ff6b6b">โหลดนิยายไม่สำเร็จ: ${err.message}</p>`;
  } finally {
    loadingHome.classList.add('hidden');
  }
}

async function openNovel(book) {
  const textUrl = book.formats['text/plain; charset=utf-8'] || book.formats['text/plain; charset=us-ascii'] || book.formats['text/plain'];
  if (!textUrl) return alert('ไม่พบไฟล์ข้อความของเรื่องนี้');

  homeView.classList.add('hidden');
  detailView.classList.add('hidden');
  readerView.classList.add('hidden');
  document.getElementById('novelReaderView').classList.remove('hidden');
  document.getElementById('novelReaderTitle').textContent = book.title;

  const statusEl = document.getElementById('novelStatus');
  statusEl.textContent = 'กำลังโหลดเนื้อหานิยาย...';
  statusEl.classList.remove('hidden');
  document.getElementById('novelContentBox').textContent = '';

  try {
    const res = await fetch(`/api/novel-text?url=${encodeURIComponent(textUrl)}`);
    const fullText = await res.text();
    novelPages = [];
    for (let i = 0; i < Math.min(fullText.length, 300000); i += 1800) {
      novelPages.push(fullText.slice(i, i + 1800));
    }
    const hist = getHistory()['novel_' + book.id];
    novelPageIndex = (hist && hist.pageIndex < novelPages.length) ? hist.pageIndex : 0;
    window.currentNovelId = 'novel_' + book.id;
    saveHistory(window.currentNovelId, { type: 'novel', pageIndex: novelPageIndex });
    statusEl.classList.add('hidden');
    await renderNovelPage();
  } catch (err) {
    statusEl.textContent = 'โหลดเนื้อหานิยายไม่สำเร็จ: ' + err.message;
  }
}

async function renderNovelPage() {
  if (!novelPages.length) return;
  if (window.currentNovelId) {
    saveHistory(window.currentNovelId, { pageIndex: novelPageIndex });
  }
  const box = document.getElementById('novelContentBox');
  const statusEl = document.getElementById('novelStatus');
  document.getElementById('novelPageIndicator').textContent = `${novelPageIndex + 1} / ${novelPages.length}`;
  document.getElementById('prevNovelPageBtn').disabled = novelPageIndex === 0;
  document.getElementById('nextNovelPageBtn').disabled = novelPageIndex === novelPages.length - 1;

  const orig = novelPages[novelPageIndex];
  if (document.getElementById('novelAutoTranslate').checked) {
    statusEl.textContent = 'กำลังแปลเป็นภาษาไทย...';
    statusEl.classList.remove('hidden');
    box.textContent = await translateText(orig);
    statusEl.classList.add('hidden');
  } else {
    box.textContent = orig;
  }
}

document.getElementById('prevNovelPageBtn').onclick = () => {
  if (novelPageIndex > 0) { novelPageIndex--; renderNovelPage(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
};
document.getElementById('nextNovelPageBtn').onclick = () => {
  if (novelPageIndex < novelPages.length - 1) { novelPageIndex++; renderNovelPage(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
};
document.getElementById('novelAutoTranslate').onchange = renderNovelPage;

searchBtn.onclick = () => currentMode === 'manga' ? loadMangaList(searchInput.value.trim()) : loadNovelList(searchInput.value.trim());
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') currentMode === 'manga' ? loadMangaList(searchInput.value.trim()) : loadNovelList(searchInput.value.trim());
});

const autoTranslateToggle = document.getElementById('autoTranslateToggle');
const fitScreenBtn = document.getElementById('fitScreenBtn');
const readingModeBtn = document.getElementById('readingModeBtn');
const pageWrapper = document.getElementById('pageWrapper');
const webtoonContainer = document.getElementById('webtoonContainer');

let isWebtoonMode = false;

const fitMenuToggleBtn = document.getElementById('fitMenuToggleBtn');
fitMenuToggleBtn.onclick = () => {
  document.body.classList.toggle('show-fit-toolbar');
};

fitScreenBtn.onclick = () => {
  const isFit = readerView.classList.toggle('fit-screen');
  document.body.classList.toggle('is-fit-screen', isFit);
  document.body.classList.remove('show-fit-toolbar');
  fitMenuToggleBtn.classList.toggle('hidden', !isFit);
  if (isFit) {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    fitScreenBtn.textContent = '✕ ออกเต็มจอ';
  } else {
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    fitScreenBtn.textContent = '⛶ Fit';
  }
};

readingModeBtn.onclick = () => {
  isWebtoonMode = !isWebtoonMode;
  readingModeBtn.textContent = isWebtoonMode ? 'โหมด: Webtoon (ไถขึ้นลง)' : 'โหมด: ทีละหน้า';
  pageWrapper.classList.toggle('hidden', isWebtoonMode);
  webtoonContainer.classList.toggle('hidden', !isWebtoonMode);
  document.querySelector('.reader-nav').classList.toggle('hidden', isWebtoonMode);
  if (isWebtoonMode) {
    webtoonContainer.innerHTML = currentPages
      .map((src, i) => `<img src="${src}" alt="Page ${i + 1}" loading="lazy" />`)
      .join('');
  }
};

// Swipe left/right OR up/down to change page in single-page mode
let touchStartX = 0;
let touchStartY = 0;
pageWrapper.addEventListener('touchstart', (e) => {
  touchStartX = e.changedTouches[0].screenX;
  touchStartY = e.changedTouches[0].screenY;
}, { passive: true });

pageWrapper.addEventListener('touchend', (e) => {
  if (isWebtoonMode || isSelectingArea || currentZoom > 1) return;
  const diffX = e.changedTouches[0].screenX - touchStartX;
  const diffY = e.changedTouches[0].screenY - touchStartY;
  if (Math.abs(diffX) > Math.abs(diffY)) {
    if (diffX < -50 && currentPageIndex < currentPages.length - 1) nextPageBtn.click();
    else if (diffX > 50 && currentPageIndex > 0) prevPageBtn.click();
  } else {
    if (diffY < -50 && currentPageIndex < currentPages.length - 1) nextPageBtn.click();
    else if (diffY > 50 && currentPageIndex > 0) prevPageBtn.click();
  }
}, { passive: true });

// Zoom In/Out & Pinch-to-Zoom
let currentZoom = 1;
const zoomLevelLabel = document.getElementById('zoomLevelLabel');
const readerStage = document.getElementById('readerStage');

function applyZoom(z) {
  currentZoom = Math.min(3, Math.max(1, z));
  const target = isWebtoonMode ? webtoonContainer : pageWrapper;
  target.style.transformOrigin = 'top center';
  target.style.transform = `scale(${currentZoom})`;
  if (zoomLevelLabel) zoomLevelLabel.textContent = `${Math.round(currentZoom * 100)}%`;
}

document.getElementById('zoomInBtn').onclick = () => applyZoom(currentZoom + 0.25);
document.getElementById('zoomOutBtn').onclick = () => applyZoom(currentZoom - 0.25);
if (zoomLevelLabel) zoomLevelLabel.onclick = () => applyZoom(1);

let pinchStartDist = 0;
let pinchStartZoom = 1;
readerStage.addEventListener('touchstart', (e) => {
  if (e.touches.length === 2) {
    pinchStartDist = Math.hypot(
      e.touches[0].pageX - e.touches[1].pageX,
      e.touches[0].pageY - e.touches[1].pageY
    );
    pinchStartZoom = currentZoom;
  }
}, { passive: true });

readerStage.addEventListener('touchmove', (e) => {
  if (e.touches.length === 2 && pinchStartDist > 0) {
    const dist = Math.hypot(
      e.touches[0].pageX - e.touches[1].pageX,
      e.touches[0].pageY - e.touches[1].pageY
    );
    applyZoom(pinchStartZoom * (dist / pinchStartDist));
  }
}, { passive: true });

function renderCachedTranslation(pageIdx) {
  const cached = chapterTranslationCache[pageIdx];
  if (!cached || !cached.length) return false;
  translationList.innerHTML = '';
  translationPanel.classList.remove('hidden');
  clearOverlayBtn.classList.remove('hidden');
  const scaleX = mangaPageImg.clientWidth / (mangaPageImg.naturalWidth || 1);
  const scaleY = mangaPageImg.clientHeight / (mangaPageImg.naturalHeight || 1);
  cached.forEach((item) => {
    const bubble = document.createElement('div');
    bubble.className = 'translated-bubble';
    bubble.style.left = `${item.x * scaleX}px`;
    bubble.style.top = `${item.y * scaleY}px`;
    bubble.textContent = item.translated;
    translationOverlay.appendChild(bubble);
    const row = document.createElement('div');
    row.className = 'translation-row';
    row.innerHTML = `<div>${item.translated}</div><div class="orig">${item.orig}</div>`;
    translationList.appendChild(row);
  });
  setOcrStatus('แสดงคำแปลที่แคชไว้แล้ว', true);
  return true;
}

document.getElementById('translateAllBtn').onclick = async () => {
  if (!currentPages.length) return;
  const lang = getEffectiveOcrLang();
  chapterTranslationCache = {};
  for (let i = 0; i < currentPages.length; i++) {
    setOcrStatus(`กำลังแปลทั้งตอน: หน้า ${i + 1} / ${currentPages.length}...`, true);
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = currentPages[i];
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      const result = await Tesseract.recognize(canvas, lang);
      const lines = (result.data.lines || []).filter((l) => l.text && l.text.trim().length > 1 && l.confidence > 30);
      const items = [];
      for (const line of lines) {
        const orig = line.text.replace(/\n/g, ' ').trim();
        const translated = await translateText(orig);
        if (translated) items.push({ x: line.bbox.x0, y: line.bbox.y0, orig, translated });
      }
      chapterTranslationCache[i] = items;
    } catch (e) {
      console.error('Translate page error', i, e);
    }
  }
  setOcrStatus(`แปลทั้งตอนเสร็จสิ้น (${currentPages.length} หน้า)! กดอ่านได้เลย`, true);
  renderCachedTranslation(currentPageIndex);
};

mangaPageImg.addEventListener('load', () => {
  if (renderCachedTranslation(currentPageIndex)) return;
  if (autoTranslateToggle && autoTranslateToggle.checked) {
    translatePageBtn.click();
  }
});

async function toggleBookmark(id, type, title, coverUrl) {
  const res = await fetch('/api/bookmarks/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, type, title, coverUrl }),
  });
  const data = await res.json();
  const btn = document.getElementById('bookmarkMangaBtn');
  if (btn) btn.textContent = data.bookmarked ? '★ บันทึกในรายการโปรดแล้ว' : '☆ เพิ่มในรายการโปรด';
}

async function showBookmarksView() {
  showHome();
  listTitle.textContent = '⭐ รายการโปรด (Bookmarks)';
  const res = await fetch('/api/bookmarks');
  const list = await res.json();
  if (!list.length) {
    mangaGrid.innerHTML = '<p>ยังไม่มีรายการโปรด</p>';
    return;
  }
  const hist = getHistory();
  mangaGrid.innerHTML = list
    .map((b) => {
      const h = hist[b.id];
      const readBadge = h
        ? `<span style="position:absolute;top:8px;right:8px;background:#2b8a3e;color:#fff;font-size:11px;padding:2px 6px;border-radius:4px;font-weight:700;">✓ ${h.chapterLabel || ''} หน้า ${(h.pageIndex || 0) + 1}</span>`
        : '';
      return `
      <div class="manga-card" style="position:relative;">
        ${readBadge}
        <img src="${b.cover_url || ''}" alt="${b.title}" loading="lazy" />
        <div class="manga-card-title">${b.title}</div>
      </div>
    `;
    })
    .join('');
}

function showAboutView() {
  homeView.classList.add('hidden');
  detailView.classList.add('hidden');
  readerView.classList.add('hidden');
  document.getElementById('novelReaderView').classList.add('hidden');
  document.getElementById('aboutView').classList.remove('hidden');
}

function showHistoryView() {
  document.getElementById('modeMangaBtn').className = 'back-btn';
  document.getElementById('modeNovelBtn').className = 'back-btn';
  document.getElementById('modeHistoryBtn').className = '';
  document.getElementById('modeMangaBtn').style.marginBottom = '0';
  document.getElementById('modeNovelBtn').style.marginBottom = '0';
  document.getElementById('modeHistoryBtn').style.marginBottom = '0';
  showHome();
  listTitle.textContent = 'ประวัติการอ่านล่าสุด';
  const hist = getHistory();
  const entries = Object.entries(hist).sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
  if (!entries.length) {
    mangaGrid.innerHTML = '<p>ยังไม่มีประวัติการอ่าน</p>';
    return;
  }
  mangaGrid.innerHTML = entries
    .map(([id, h]) => `
      <div class="manga-card" style="padding:14px;">
        <div style="font-weight:700;margin-bottom:6px;">${h.type === 'novel' ? '📖 นิยาย' : '📚 มังงะ'} (${id.slice(0, 12)}...)</div>
        <div style="color:var(--text-muted);font-size:0.85rem;">${h.chapterLabel || ''} หน้า ${(h.pageIndex || 0) + 1}</div>
      </div>
    `)
    .join('');
}

document.getElementById('prevChapterBtn').onclick = () => {
  if (currentChapterIndex >= 0 && currentChapterIndex < filteredChaptersList.length - 1) {
    openChapter(filteredChaptersList[currentChapterIndex + 1]);
  }
};

document.getElementById('nextChapterBtn').onclick = () => {
  if (currentChapterIndex > 0) {
    openChapter(filteredChaptersList[currentChapterIndex - 1]);
  }
};

document.addEventListener('keydown', (e) => {
  if (readerView.classList.contains('hidden')) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'ArrowRight') nextPageBtn.click();
  else if (e.key === 'ArrowLeft') prevPageBtn.click();
  else if (e.key === 'f' || e.key === 'F') fitScreenBtn.click();
});

// --- Email + OTP Auth ---
const loginOverlay = document.getElementById('loginOverlay');
const userBadge = document.getElementById('userBadge');
const userEmailLabel = document.getElementById('userEmailLabel');

function checkAuth() {
  const email = localStorage.getItem('mangaweb_user_email');
  if (email) {
    loginOverlay.classList.add('hidden');
    userBadge.classList.remove('hidden');
    const isAdmin = email.toLowerCase() === 'parinya.parsitsilsiri@gmail.com';
    userEmailLabel.textContent = email;
    const adminBtn = document.getElementById('adminLinkBtn');
    if (adminBtn) adminBtn.classList.toggle('hidden', !isAdmin);
  } else {
    loginOverlay.classList.remove('hidden');
    userBadge.classList.add('hidden');
  }
}

function logoutUser() {
  localStorage.removeItem('mangaweb_user_email');
  document.getElementById('findSecretQBtn').onclick = async () => {
  const email = document.getElementById('forgotEmailInput').value.trim();
  const errEl = document.getElementById('loginError');
  errEl.style.color = '#ff6b6b';
  errEl.textContent = '';
  const res = await fetch(`/api/auth/secret-question?email=${encodeURIComponent(email)}`);
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error || 'ไม่พบข้อมูล';
    return;
  }
  document.getElementById('forgotSecretQText').textContent = 'คำถามลับ: ' + data.secretQuestion;
  document.getElementById('forgotStep2').classList.remove('hidden');
};

document.getElementById('resetPwBtn').onclick = async () => {
  const email = document.getElementById('forgotEmailInput').value.trim();
  const secretAnswer = document.getElementById('forgotSecretAInput').value.trim();
  const newPassword = document.getElementById('forgotNewPwInput').value;
  const errEl = document.getElementById('loginError');
  errEl.style.color = '#ff6b6b';
  errEl.textContent = '';
  const res = await fetch('/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, secretAnswer, newPassword }),
  });
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error || 'กู้รหัสผ่านไม่สำเร็จ';
    return;
  }
  errEl.style.color = '#51cf66';
  errEl.textContent = data.message;
};

checkAuth();
}

function switchAuthTab(tab) {
  document.getElementById('loginFormBox').classList.toggle('hidden', tab !== 'login');
  document.getElementById('registerFormBox').classList.toggle('hidden', tab !== 'register');
  document.getElementById('forgotFormBox').classList.toggle('hidden', tab !== 'forgot');
  document.getElementById('tabLoginBtn').className = tab === 'login' ? '' : 'back-btn';
  document.getElementById('tabRegisterBtn').className = tab === 'register' ? '' : 'back-btn';
  document.getElementById('tabLoginBtn').style.marginBottom = '0';
  document.getElementById('tabRegisterBtn').style.marginBottom = '0';
  document.getElementById('loginError').textContent = '';
}

document.getElementById('togglePassBtn').onclick = () => {
  const pwInput = document.getElementById('loginPasswordInput');
  const isPass = pwInput.type === 'password';
  pwInput.type = isPass ? 'text' : 'password';
  document.getElementById('togglePassBtn').textContent = isPass ? '🙈' : '👁';
};

document.getElementById('toggleRegPassBtn').onclick = () => {
  const pwInput = document.getElementById('regPasswordInput');
  const isPass = pwInput.type === 'password';
  pwInput.type = isPass ? 'text' : 'password';
  document.getElementById('toggleRegPassBtn').textContent = isPass ? '🙈' : '👁';
};

function updatePwChecklist() {
  const pw = document.getElementById('regPasswordInput').value;
  const cf = document.getElementById('regConfirmInput').value;
  const setChk = (id, ok, text) => {
    const el = document.getElementById(id);
    el.style.color = ok ? '#51cf66' : 'var(--text-muted)';
    el.textContent = (ok ? '✓ ' : '○ ') + text;
  };
  setChk('chkLen', pw.length >= 8, 'ยาวอย่างน้อย 8 ตัวอักษร');
  setChk('chkUpper', /[A-Z]/.test(pw), 'มีตัวพิมพ์ใหญ่ (A-Z)');
  setChk('chkLower', /[a-z]/.test(pw), 'มีตัวพิมพ์เล็ก (a-z)');
  setChk('chkSpec', /[^a-zA-Z0-9]/.test(pw), 'มีอักขระพิเศษ (!@#$%...)');
  setChk('chkMatch', pw.length > 0 && pw === cf, 'รหัสผ่านตรงกัน');
}

document.getElementById('regPasswordInput').addEventListener('input', updatePwChecklist);
document.getElementById('regConfirmInput').addEventListener('input', updatePwChecklist);

// Load remembered credentials
(function loadRemembered() {
  const savedEmail = localStorage.getItem('mangaweb_saved_email');
  const savedPass = localStorage.getItem('mangaweb_saved_pass');
  if (savedEmail) document.getElementById('loginEmailInput').value = savedEmail;
  if (savedPass) document.getElementById('loginPasswordInput').value = savedPass;
})();

document.getElementById('registerBtn').onclick = async () => {
  const email = document.getElementById('regEmailInput').value.trim();
  const password = document.getElementById('regPasswordInput').value;
  const confirm = document.getElementById('regConfirmInput').value;
  const secretQuestion = document.getElementById('regSecretQ').value;
  const secretAnswer = document.getElementById('regSecretA').value.trim();
  const errEl = document.getElementById('loginError');
  errEl.style.color = '#ff6b6b';
  errEl.textContent = '';
  if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*[^a-zA-Z0-9]).{8,}$/.test(password)) {
    errEl.textContent = 'รหัสผ่านต้องมีตัวใหญ่ ตัวเล็ก อักขระพิเศษ และยาวอย่างน้อย 8 ตัว';
    return;
  }
  if (password !== confirm) {
    errEl.textContent = 'รหัสผ่านทั้งสองช่องไม่ตรงกัน';
    return;
  }
  if (!secretAnswer) {
    errEl.textContent = 'กรุณากรอกคำตอบคำถามลับ';
    return;
  }
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, secretQuestion, secretAnswer }),
  });
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error || 'สมัครสมาชิกไม่สำเร็จ';
    return;
  }
  errEl.style.color = '#51cf66';
  errEl.textContent = data.message;
};

document.getElementById('loginBtn').onclick = async () => {
  const email = document.getElementById('loginEmailInput').value.trim();
  const password = document.getElementById('loginPasswordInput').value;
  const errEl = document.getElementById('loginError');
  errEl.style.color = '#ff6b6b';
  errEl.textContent = '';
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error || 'เข้าสู่ระบบไม่สำเร็จ';
    return;
  }
  if (data.status === 'expired') {
    errEl.textContent = `สิทธิ์การอ่านของ ${data.email} หมดอายุแล้ว กรุณาติดต่อแอดมินเพื่อต่ออายุ`;
    return;
  }
  if (data.status !== 'approved') {
    errEl.style.color = '#fcc419';
    errEl.textContent = `บัญชี ${data.email} อยู่ระหว่างรออนุมัติจากแอดมิน (สถานะ: ${data.status})`;
    return;
  }
  if (document.getElementById('rememberPassCheck').checked) {
    localStorage.setItem('mangaweb_saved_email', email);
    localStorage.setItem('mangaweb_saved_pass', password);
  } else {
    localStorage.removeItem('mangaweb_saved_email');
    localStorage.removeItem('mangaweb_saved_pass');
  }
  localStorage.setItem('mangaweb_user_email', data.email);
  document.getElementById('findSecretQBtn').onclick = async () => {
  const email = document.getElementById('forgotEmailInput').value.trim();
  const errEl = document.getElementById('loginError');
  errEl.style.color = '#ff6b6b';
  errEl.textContent = '';
  const res = await fetch(`/api/auth/secret-question?email=${encodeURIComponent(email)}`);
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error || 'ไม่พบข้อมูล';
    return;
  }
  document.getElementById('forgotSecretQText').textContent = 'คำถามลับ: ' + data.secretQuestion;
  document.getElementById('forgotStep2').classList.remove('hidden');
};

document.getElementById('resetPwBtn').onclick = async () => {
  const email = document.getElementById('forgotEmailInput').value.trim();
  const secretAnswer = document.getElementById('forgotSecretAInput').value.trim();
  const newPassword = document.getElementById('forgotNewPwInput').value;
  const errEl = document.getElementById('loginError');
  errEl.style.color = '#ff6b6b';
  errEl.textContent = '';
  const res = await fetch('/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, secretAnswer, newPassword }),
  });
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error || 'กู้รหัสผ่านไม่สำเร็จ';
    return;
  }
  errEl.style.color = '#51cf66';
  errEl.textContent = data.message;
};

checkAuth();
};

document.getElementById('findSecretQBtn').onclick = async () => {
  const email = document.getElementById('forgotEmailInput').value.trim();
  const errEl = document.getElementById('loginError');
  errEl.style.color = '#ff6b6b';
  errEl.textContent = '';
  const res = await fetch(`/api/auth/secret-question?email=${encodeURIComponent(email)}`);
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error || 'ไม่พบข้อมูล';
    return;
  }
  document.getElementById('forgotSecretQText').textContent = 'คำถามลับ: ' + data.secretQuestion;
  document.getElementById('forgotStep2').classList.remove('hidden');
};

document.getElementById('resetPwBtn').onclick = async () => {
  const email = document.getElementById('forgotEmailInput').value.trim();
  const secretAnswer = document.getElementById('forgotSecretAInput').value.trim();
  const newPassword = document.getElementById('forgotNewPwInput').value;
  const errEl = document.getElementById('loginError');
  errEl.style.color = '#ff6b6b';
  errEl.textContent = '';
  const res = await fetch('/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, secretAnswer, newPassword }),
  });
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error || 'กู้รหัสผ่านไม่สำเร็จ';
    return;
  }
  errEl.style.color = '#51cf66';
  errEl.textContent = data.message;
};

checkAuth();

// Initial load
loadMangaList();
