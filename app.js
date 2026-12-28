/* =========================================================
   言葉ノート · JLPT N5–N1 Japanese Vocabulary Learning App
   Lazy-loads data/levels/*.json and data/topics/*.json on demand.
   Uses data/search_index.json for instant kana/kanji/Chinese search.
   ========================================================= */

/**
 * Asset base URL configurations.
 * Change these two prefixes to CDN / image host URLs when deploying.
 * - Image URL: encodeURI(IMAGE_BASE_URL + item.image)
 * - Audio URL: encodeURI(AUDIO_BASE_URL + "{word|ex}/{level}/{order:04d}_{safe_head}.mp3")
 */
const IMAGE_BASE_URL = "images/";
const AUDIO_BASE_URL = "audio/";

/**
 * Sponsor / support modal slot configurations.
 * Customize title, image path, description, and optional link URL for each slot.
 * - title / description: leave empty to use localized defaults from locales/*.json
 * - image: relative path (e.g. "assets/sponsor/slot1.png") or full URL; missing images show a clean placeholder
 * - url: optional link button URL (leave empty to hide)
 */
const SPONSOR_SLOTS = [
  {
    id: 'wechat',
    titleKey: 'sponsor.slot1_title',
    descKey: 'sponsor.slot1_desc',
    title: '',
    image: 'assets/sponsor/slot1.png',
    description: '',
    url: '',
  },
  {
    id: 'alipay',
    titleKey: 'sponsor.slot2_title',
    descKey: 'sponsor.slot2_desc',
    title: '',
    image: 'assets/sponsor/slot2.png',
    description: '',
    url: '',
  },
  {
    id: 'coffee',
    titleKey: 'sponsor.slot3_title',
    descKey: 'sponsor.slot3_desc',
    title: '',
    image: 'assets/sponsor/slot3.png',
    description: '',
    url: '',
  },
];

window.APP_CONFIG = Object.assign(
  { IMAGE_BASE_URL, AUDIO_BASE_URL, SPONSOR_SLOTS },
  window.APP_CONFIG || {}
);

const STORAGE_KEYS = {
  favorites: 'jlpt_vocab_favorites_v1',
  locale: 'jlpt_vocab_locale_v1',
  theme: 'jlpt_vocab_theme_v1',
  session: 'jlpt_vocab_session_v1',
};

const SUPPORTED_LOCALES = ['zh-CN', 'en', 'ja'];
const LEVEL_ORDER = { N5: 1, N4: 2, N3: 3, N2: 4, N1: 5 };
const PAGE_SIZE = 24;

// Map CJK Radical Supplement chars found in the dataset to standard kanji for search & highlighting.
const RADICAL_MAP = {
  '\u2EA0': '民', // ⺠
  '\u2EC6': '角', // ⻆
  '\u2ED1': '長', // ⻑
  '\u2ED8': '青', // ⻘
  '\u2EDD': '食', // ⻝
  '\u2EE8': '麦', // ⻨
  '\u2EED': '歯', // ⻭
};
const RADICAL_RE = /[\u2EA0\u2EC6\u2ED1\u2ED8\u2EDD\u2EE8\u2EED]/g;

// Small combining kana that attach to the preceding mora.
const SMALL_KANA_RE = /[ゃゅょぁぃぅぇぉャュョァィゥェォ]/;

// ---------- Application State ----------
const state = {
  locale: 'zh-CN',
  dict: {},
  localeCache: new Map(),
  theme: 'light',

  manifest: null,
  searchIndex: [],
  indexById: new Map(),

  levelCache: new Map(),      // level -> array of word objects
  topicCache: new Map(),      // slug -> array of word objects
  wordById: new Map(),        // id -> full word object
  inFlightLevels: new Map(),  // level -> Promise
  inFlightTopics: new Map(),  // slug -> Promise

  favorites: new Set(),
  expandedIds: new Set(),

  view: 'browse',             // 'browse' | 'favorites'
  query: '',
  level: '',                  // '' for all levels (instant global search), or 'N5'..'N1'
  topic: '',                  // '' for all topics, or topic slug
  sort: 'default',            // 'default' | 'kana' | 'level'
  page: 1,
  totalPages: 1,
  favPage: 1,
  browseSnapshot: {
    query: '',
    level: '',
    topic: '',
    sort: 'default',
    page: 1,
    scrollY: 0,
  },
  pendingRestoreScrollY: null,
  sponsorRendered: false,

  renderToken: 0,
  audioEl: null,
  audioToken: 0,
  speakingBtn: null,
  toastTimer: null,
};

// ---------- DOM References ----------
const el = {
  brandLink: document.getElementById('brandLink'),
  navBrowse: document.getElementById('navBrowse'),
  navFavorites: document.getElementById('navFavorites'),
  favCountBadge: document.getElementById('favCountBadge'),
  langBtns: Array.from(document.querySelectorAll('.lang-btn')),
  themeToggle: document.getElementById('themeToggle'),
  sponsorBtn: document.getElementById('sponsorBtn'),

  heroSection: document.getElementById('heroSection'),
  heroSubtitle: document.getElementById('heroSubtitle'),
  searchInput: document.getElementById('searchInput'),
  searchClear: document.getElementById('searchClear'),

  favoritesHeader: document.getElementById('favoritesHeader'),
  favoritesSubtitle: document.getElementById('favoritesSubtitle'),
  clearFavoritesBtn: document.getElementById('clearFavoritesBtn'),

  filtersPanel: document.getElementById('filtersPanel'),
  levelChips: document.getElementById('levelChips'),
  topicChips: document.getElementById('topicChips'),
  topicsToggle: document.getElementById('topicsToggle'),

  toolbar: document.getElementById('toolbar'),
  resultsSummary: document.getElementById('resultsSummary'),
  resetFiltersBtn: document.getElementById('resetFiltersBtn'),
  sortWrap: document.getElementById('sortWrap'),
  sortSelect: document.getElementById('sortSelect'),

  loadingBar: document.getElementById('loadingBar'),
  loadingText: document.getElementById('loadingText'),
  errorState: document.getElementById('errorState'),
  retryBtn: document.getElementById('retryBtn'),
  emptyState: document.getElementById('emptyState'),
  emptyTitle: document.getElementById('emptyTitle'),
  emptyDesc: document.getElementById('emptyDesc'),
  emptyActionBtn: document.getElementById('emptyActionBtn'),

  cardGrid: document.getElementById('cardGrid'),
  pagination: document.getElementById('pagination'),
  prevPageBtn: document.getElementById('prevPageBtn'),
  nextPageBtn: document.getElementById('nextPageBtn'),
  pageJumpForm: document.getElementById('pageJumpForm'),
  pageJumpPrefix: document.getElementById('pageJumpPrefix'),
  pageJumpInput: document.getElementById('pageJumpInput'),
  pageJumpTotal: document.getElementById('pageJumpTotal'),
  pageJumpBtn: document.getElementById('pageJumpBtn'),
  scrollTopBtn: document.getElementById('scrollTopBtn'),
  scrollBottomBtn: document.getElementById('scrollBottomBtn'),
  sponsorModal: document.getElementById('sponsorModal'),
  sponsorCloseBtn: document.getElementById('sponsorCloseBtn'),
  sponsorGrid: document.getElementById('sponsorGrid'),
  footerWordTotal: document.getElementById('footerWordTotal'),
  toast: document.getElementById('toast'),
};

// ---------- Utilities ----------
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeRadicals(str) {
  return String(str || '').replace(RADICAL_RE, (ch) => RADICAL_MAP[ch] || ch);
}

function katakanaToHiragana(str) {
  return str.replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

function normalizeSearchText(str) {
  return katakanaToHiragana(normalizeRadicals(str).normalize('NFKC'))
    .toLowerCase()
    .trim();
}

function t(key, vars = {}) {
  const parts = key.split('.');
  let cur = state.dict;
  for (const p of parts) {
    if (cur && typeof cur === 'object' && p in cur) {
      cur = cur[p];
    } else {
      return key;
    }
  }
  if (typeof cur !== 'string') return key;
  return cur.replace(/\{(\w+)\}/g, (_, k) =>
    vars[k] !== undefined ? String(vars[k]) : `{${k}}`
  );
}

function formatNumber(n) {
  try {
    return Number(n).toLocaleString(state.locale);
  } catch {
    return String(n);
  }
}

function showToast(message) {
  if (!message) return;
  el.toast.textContent = message;
  el.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2400);
}

function setLoading(isLoading, textKey = 'status.loading_words') {
  el.loadingBar.hidden = !isLoading;
  if (isLoading) {
    el.loadingText.textContent = t(textKey);
  }
}

function normalizeBaseUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.endsWith('/') ? s : `${s}/`;
}

function getEffectiveImageBaseUrl() {
  const raw = window.APP_CONFIG && 'IMAGE_BASE_URL' in window.APP_CONFIG
    ? window.APP_CONFIG.IMAGE_BASE_URL
    : IMAGE_BASE_URL;
  return normalizeBaseUrl(raw);
}

function getEffectiveAudioBaseUrl() {
  const raw = window.APP_CONFIG && 'AUDIO_BASE_URL' in window.APP_CONFIG
    ? window.APP_CONFIG.AUDIO_BASE_URL
    : AUDIO_BASE_URL;
  return normalizeBaseUrl(raw);
}

// Match scripts/generate_voicevox.py sanitize_filename() 1:1
function sanitizeAudioFilename(name, fallback = 'word') {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/[\s.]+$/, '');
  return cleaned || String(fallback || 'word').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
}

function buildImageUrl(item) {
  const base = getEffectiveImageBaseUrl();
  const rel = String(item?.image || item?.i || '').replace(/^\/+/, '');
  if (!base || !rel) return '';
  return encodeURI(base + rel);
}

function buildImageFallbackUrl(item) {
  const base = getEffectiveImageBaseUrl();
  const rel = String(item?.image || item?.i || '').replace(/^\/+/, '');
  if (!base || !rel) return '';
  // Convert 4-digit padded filename (e.g. N5/0001_見せる.jpg) to 3-digit (N5/001_見せる.jpg)
  const rel3 = rel.replace(/(^|\/)0(\d{3}_)/, '$1$2');
  if (rel3 === rel) return '';
  return encodeURI(base + rel3);
}

function buildAudioUrl(item, kind = 'word') {
  const base = getEffectiveAudioBaseUrl();
  const level = String(item?.level || item?.l || '').toUpperCase();
  const rawOrder = item?.order ?? item?.o;
  const head = item?.head || item?.h || '';
  if (!base || !level || rawOrder === undefined || rawOrder === null || rawOrder === '') {
    return '';
  }
  const orderStr = String(parseInt(rawOrder, 10)).padStart(4, '0');
  const safeHead = sanitizeAudioFilename(head, item?.id || 'word');
  const safeKind = kind === 'ex' ? 'ex' : 'word';
  return encodeURI(`${base}${safeKind}/${level}/${orderStr}_${safeHead}.mp3`);
}

function getWordLevelFromId(id) {
  const m = /^(N[1-5])-/.exec(String(id || ''));
  return m ? m[1] : '';
}

function saveSessionState(overrideScrollY) {
  try {
    const scrollY = typeof overrideScrollY === 'number'
      ? Math.max(0, Math.round(overrideScrollY))
      : Math.max(0, Math.round(window.scrollY || 0));

    if (state.view === 'browse') {
      state.browseSnapshot = {
        query: state.query,
        level: state.level,
        topic: state.topic,
        sort: state.sort,
        page: state.page,
        scrollY,
      };
    } else {
      state.favPage = state.page;
    }

    const payload = {
      view: state.view,
      browse: state.browseSnapshot,
      favPage: state.favPage,
      favScrollY: state.view === 'favorites' ? scrollY : 0,
    };
    sessionStorage.setItem(STORAGE_KEYS.session, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function loadSessionState() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEYS.session);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;

    const validSort = ['default', 'kana', 'level'];
    const validLevels = ['', 'N5', 'N4', 'N3', 'N2', 'N1'];
    const browse = data.browse && typeof data.browse === 'object' ? data.browse : {};

    const snapshot = {
      query: typeof browse.query === 'string' ? browse.query : '',
      level: validLevels.includes(browse.level) ? browse.level : '',
      topic: typeof browse.topic === 'string' ? browse.topic : '',
      sort: validSort.includes(browse.sort) ? browse.sort : 'default',
      page: Number.isFinite(Number(browse.page)) && Number(browse.page) >= 1 ? Math.floor(Number(browse.page)) : 1,
      scrollY: Number.isFinite(Number(browse.scrollY)) && Number(browse.scrollY) >= 0 ? Math.floor(Number(browse.scrollY)) : 0,
    };

    const view = data.view === 'favorites' ? 'favorites' : 'browse';
    const favPage = Number.isFinite(Number(data.favPage)) && Number(data.favPage) >= 1 ? Math.floor(Number(data.favPage)) : 1;
    const favScrollY = Number.isFinite(Number(data.favScrollY)) && Number(data.favScrollY) >= 0 ? Math.floor(Number(data.favScrollY)) : 0;

    return { view, browse: snapshot, favPage, favScrollY };
  } catch {
    return null;
  }
}

function scrollToListTop() {
  if (el.toolbar && !el.toolbar.hidden) {
    const targetTop = Math.max(0, el.toolbar.getBoundingClientRect().top + window.scrollY - 72);
    window.scrollTo({ top: targetTop, behavior: 'smooth' });
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function restorePendingScroll(targetY) {
  if (typeof targetY !== 'number' || targetY < 0) return;
  requestAnimationFrame(() => {
    window.scrollTo({ top: targetY, behavior: 'auto' });
  });
}

function loadSavedFavorites() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.favorites);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.filter((x) => typeof x === 'string'));
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function saveFavorites() {
  try {
    localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify([...state.favorites]));
  } catch {
    // ignore quota errors
  }
  updateFavoritesBadge();
}

function updateFavoritesBadge() {
  el.favCountBadge.textContent = String(state.favorites.size);
}

function detectInitialLocale() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.locale);
    if (saved && SUPPORTED_LOCALES.includes(saved)) return saved;
  } catch {
    // ignore
  }
  const navLang = (navigator.language || 'zh-CN').toLowerCase();
  if (navLang.startsWith('ja')) return 'ja';
  if (navLang.startsWith('en')) return 'en';
  return 'zh-CN';
}

function detectInitialTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function applyTheme(theme) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  try {
    localStorage.setItem(STORAGE_KEYS.theme, state.theme);
  } catch {
    // ignore
  }
  const labelKey = state.theme === 'dark' ? 'nav.theme_light' : 'nav.theme_dark';
  const label = t(labelKey);
  el.themeToggle.setAttribute('aria-label', label);
  el.themeToggle.setAttribute('title', label);
}

// ---------- Localization ----------
async function fetchLocaleDict(locale) {
  if (state.localeCache.has(locale)) return state.localeCache.get(locale);
  const res = await fetch(`locales/${locale}.json`);
  if (!res.ok) throw new Error(`Failed to load locale ${locale}`);
  const data = await res.json();
  state.localeCache.set(locale, data);
  return data;
}

function applyStaticTranslations() {
  document.documentElement.lang = state.locale;
  if (state.dict.meta && state.dict.meta.title) {
    document.title = state.dict.meta.title;
  }
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc && state.dict.meta && state.dict.meta.description) {
    metaDesc.setAttribute('content', state.dict.meta.description);
  }

  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    node.textContent = t(key);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
    node.setAttribute('placeholder', t(node.getAttribute('data-i18n-placeholder')));
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach((node) => {
    node.setAttribute('aria-label', t(node.getAttribute('data-i18n-aria-label')));
  });
  document.querySelectorAll('[data-i18n-title]').forEach((node) => {
    node.setAttribute('title', t(node.getAttribute('data-i18n-title')));
  });

  if (state.sponsorRendered) {
    renderSponsorSlots();
  }

  el.langBtns.forEach((btn) => {
    const active = btn.getAttribute('data-lang') === state.locale;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  // Update theme button tooltip
  applyTheme(state.theme);

  // Update total count strings if manifest loaded
  if (state.manifest) {
    const formatted = formatNumber(state.manifest.total_words);
    el.heroSubtitle.textContent = t('hero.subtitle', { count: formatted });
    el.footerWordTotal.textContent = t('footer.word_total', { count: formatted });
  }

  // Update mobile topics toggle text
  updateTopicsToggleLabel();
}

async function setLocale(locale) {
  if (!SUPPORTED_LOCALES.includes(locale)) return;
  try {
    const dict = await fetchLocaleDict(locale);
    state.locale = locale;
    state.dict = dict;
    try {
      localStorage.setItem(STORAGE_KEYS.locale, locale);
    } catch {
      // ignore
    }
    applyStaticTranslations();
    renderFilterChips();
    renderCurrentView();
  } catch (err) {
    console.error(err);
  }
}

// ---------- Data Loading (On-Demand Lazy Cache) ----------
async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${path}`);
  return res.json();
}

function indexFullWords(words) {
  for (const w of words) {
    state.wordById.set(w.id, w);
  }
}

async function loadLevel(level) {
  if (!level || state.levelCache.has(level)) {
    return state.levelCache.get(level) || [];
  }
  if (state.inFlightLevels.has(level)) {
    return state.inFlightLevels.get(level);
  }
  const meta = state.manifest?.levels?.find((l) => l.level === level);
  const path = meta ? meta.file : `data/levels/${level}.json`;
  const promise = fetchJson(path)
    .then((words) => {
      state.levelCache.set(level, words);
      indexFullWords(words);
      state.inFlightLevels.delete(level);
      return words;
    })
    .catch((err) => {
      state.inFlightLevels.delete(level);
      throw err;
    });
  state.inFlightLevels.set(level, promise);
  return promise;
}

async function loadTopic(slug) {
  if (!slug || state.topicCache.has(slug)) {
    return state.topicCache.get(slug) || [];
  }
  if (state.inFlightTopics.has(slug)) {
    return state.inFlightTopics.get(slug);
  }
  const meta = state.manifest?.topics?.find((x) => x.slug === slug);
  const path = meta ? meta.file : `data/topics/${slug}.json`;
  const promise = fetchJson(path)
    .then((words) => {
      state.topicCache.set(slug, words);
      indexFullWords(words);
      state.inFlightTopics.delete(slug);
      return words;
    })
    .catch((err) => {
      state.inFlightTopics.delete(slug);
      throw err;
    });
  state.inFlightTopics.set(slug, promise);
  return promise;
}

async function loadInitialData() {
  el.errorState.hidden = true;
  setLoading(true, 'status.loading_index');
  try {
    const [dict, manifest, rawIndex] = await Promise.all([
      fetchLocaleDict(state.locale),
      fetchJson('data/manifest.json'),
      fetchJson('data/search_index.json'),
    ]);
    state.dict = dict;
    state.manifest = manifest;
    state.searchIndex = rawIndex.map((item) => ({
      ...item,
      _h: normalizeSearchText(item.h),
      _k: normalizeSearchText(item.k),
      _z: normalizeSearchText(item.z),
      _t: Array.isArray(item.t) ? item.t : [],
    }));
    state.indexById = new Map(state.searchIndex.map((item) => [item.id, item]));

    applyStaticTranslations();
    renderFilterChips();

    // Preload N5 so the very first page of "All" renders rich full cards immediately
    if (state.level) {
      setLoading(true, 'status.loading_words');
      await loadLevel(state.level);
    } else {
      await loadLevel('N5');
    }

    setLoading(false);
    await renderCurrentView();
  } catch (err) {
    console.error('Initialization failed:', err);
    setLoading(false);
    el.errorState.hidden = false;
    el.cardGrid.innerHTML = '';
    el.pagination.hidden = true;
  }
}

// ---------- Search & Filtering ----------
function scoreIndexItem(item, terms, fullQuery) {
  let score = 0;
  for (const term of terms) {
    const hIdx = item._h.indexOf(term);
    const kIdx = item._k.indexOf(term);
    const zIdx = item._z.indexOf(term);
    if (hIdx === -1 && kIdx === -1 && zIdx === -1) {
      return -1;
    }
    if (item._h === term || item._k === term) score += 120;
    else if (hIdx === 0 || kIdx === 0) score += 60;
    else if (hIdx !== -1 || kIdx !== -1) score += 30;
    else if (zIdx !== -1) score += 12;
  }
  if (item._h === fullQuery || item._k === fullQuery) score += 80;
  // Slightly prefer easier levels on tie for learners
  score += Math.max(0, 6 - (LEVEL_ORDER[item.l] || 6));
  return score;
}

function searchIndexItems(query, levelFilter, topicFilter) {
  const norm = normalizeSearchText(query);
  const terms = norm.split(/\s+/).filter(Boolean);
  const results = [];
  for (const item of state.searchIndex) {
    if (levelFilter && item.l !== levelFilter) continue;
    if (topicFilter && !item._t.includes(topicFilter)) continue;
    const score = terms.length ? scoreIndexItem(item, terms, norm) : 1;
    if (score >= 0) {
      results.push({ item, score });
    }
  }
  if (terms.length) {
    results.sort((a, b) => b.score - a.score || (LEVEL_ORDER[a.item.l] - LEVEL_ORDER[b.item.l]) || (a.item.o - b.item.o));
  }
  return results.map((r) => r.item);
}

function sortItems(items) {
  if (state.sort === 'default') return items;
  const copy = items.slice();
  if (state.sort === 'kana') {
    copy.sort((a, b) => (a.kana || a.k || '').localeCompare(b.kana || b.k || '', 'ja'));
  } else if (state.sort === 'level') {
    copy.sort((a, b) => {
      const la = LEVEL_ORDER[a.level || a.l] || 99;
      const lb = LEVEL_ORDER[b.level || b.l] || 99;
      if (la !== lb) return la - lb;
      return (a.order || a.o || 0) - (b.order || b.o || 0);
    });
  }
  return copy;
}

// ---------- Pitch Accent Visualization ----------
function splitMorae(kana) {
  const text = String(kana || '').trim();
  const morae = [];
  for (const ch of text) {
    if (SMALL_KANA_RE.test(ch) && morae.length > 0) {
      morae[morae.length - 1] += ch;
    } else {
      morae.push(ch);
    }
  }
  return morae;
}

function localizePitchLabel(rawPitch) {
  if (!rawPitch) return '';
  const m = /^(\S+)\s*(\[\d+\])?/.exec(rawPitch);
  if (!m) return rawPitch;
  const kind = m[1];
  const num = m[2] ? ` ${m[2]}` : '';
  const keyMap = {
    '平板型': 'pitch.heiban',
    '頭高型': 'pitch.atamadaka',
    '中高型': 'pitch.nakadaka',
    '尾高型': 'pitch.odaka',
  };
  const label = keyMap[kind] ? t(keyMap[kind]) : kind;
  return `${label}${num}`;
}

function renderPitchSvg(kana, rawPitch) {
  const m = /\[(\d+)\]/.exec(String(rawPitch || ''));
  if (!m) return '';
  const accent = parseInt(m[1], 10);
  const morae = splitMorae(kana);
  const n = morae.length;
  if (n === 0 || n > 12) return '';

  // NHK pitch height pattern for n morae + trailing particle (length n + 1)
  const highs = [];
  for (let i = 0; i <= n; i++) {
    if (accent === 0) highs.push(i === 0 ? 0 : 1);
    else if (accent === 1) highs.push(i === 0 ? 1 : 0);
    else highs.push(i > 0 && i < accent ? 1 : 0);
  }
  // For odaka / nakadaka, mora index (accent - 1) is the last high mora.
  const step = 12;
  const padX = 5;
  const yHigh = 5;
  const yLow = 15;
  const width = padX * 2 + n * step;
  const height = 20;

  const points = highs.map((h, i) => ({
    x: padX + i * step,
    y: h ? yHigh : yLow,
    isParticle: i === n,
    isDrop: accent > 0 && i === accent - 1,
  }));

  const poly = points.map((p) => `${p.x},${p.y}`).join(' ');
  const dots = points
    .map((p) => {
      if (p.isParticle) {
        return `<circle cx="${p.x}" cy="${p.y}" r="2.3" fill="var(--surface)" stroke="var(--text-muted)" stroke-width="1.2"/>`;
      }
      if (p.isDrop) {
        return `<circle cx="${p.x}" cy="${p.y}" r="3" fill="var(--accent)"/>`;
      }
      return `<circle cx="${p.x}" cy="${p.y}" r="2.4" fill="var(--accent)"/>`;
    })
    .join('');

  return `<svg class="pitch-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">
    <polyline points="${poly}" fill="none" stroke="var(--accent)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.88"/>
    ${dots}
  </svg>`;
}

// ---------- Example Highlighting ----------
function highlightExample(jpText, hl, head, kana) {
  const text = String(jpText || '');
  if (!text) return '';
  const candidates = [hl, head, kana]
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  const normText = normalizeRadicals(text);
  for (const cand of candidates) {
    const normCand = normalizeRadicals(cand);
    const idx = normText.indexOf(normCand);
    if (idx !== -1 && normCand.length > 0) {
      // Slice using normText if length matches (radicals are 1:1 char replacements)
      const end = idx + normCand.length;
      const before = escapeHtml(text.slice(0, idx));
      const match = escapeHtml(text.slice(idx, end));
      const after = escapeHtml(text.slice(end));
      return `${before}<mark class="hl">${match}</mark>${after}`;
    }
  }
  return escapeHtml(text);
}

// ---------- Audio Playback (VOICEVOX MP3 + Web Speech API Fallback) ----------
function stopAllPlayback() {
  state.audioToken += 1;
  if (state.audioEl) {
    try {
      state.audioEl.pause();
      state.audioEl.onended = null;
      state.audioEl.onerror = null;
      state.audioEl.removeAttribute('src');
      state.audioEl.load();
    } catch {
      // ignore audio teardown errors
    }
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  clearSpeakingState();
}

function clearSpeakingState() {
  if (state.speakingBtn) {
    state.speakingBtn.classList.remove('is-speaking');
    state.speakingBtn = null;
  }
}

function getJapaneseVoice() {
  const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
  if (!voices.length) return null;
  const exact = voices.find((v) => v.lang && v.lang.toLowerCase() === 'ja-jp');
  if (exact) return exact;
  return voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('ja')) || null;
}

function speakWithWebSpeech(text, buttonEl, token, silentNoVoice = false) {
  if (token !== state.audioToken) return;
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    clearSpeakingState();
    showToast(t('card.tts_unsupported'));
    return;
  }
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    clearSpeakingState();
    return;
  }

  const utter = new SpeechSynthesisUtterance(cleanText);
  utter.lang = 'ja-JP';
  utter.rate = 0.85;

  const jpVoice = getJapaneseVoice();
  if (jpVoice) {
    utter.voice = jpVoice;
  } else if (!silentNoVoice) {
    showToast(t('card.tts_no_jp_voice'));
  }

  utter.onend = () => {
    if (token === state.audioToken && state.speakingBtn === buttonEl) {
      clearSpeakingState();
    }
  };
  utter.onerror = () => {
    if (token === state.audioToken && state.speakingBtn === buttonEl) {
      clearSpeakingState();
    }
  };

  window.speechSynthesis.speak(utter);
}

function playEntryAudio(audioUrl, fallbackText, buttonEl) {
  const wasSameBtn = state.speakingBtn === buttonEl;
  stopAllPlayback();
  if (wasSameBtn) return;

  const token = state.audioToken;
  state.speakingBtn = buttonEl;
  buttonEl.classList.add('is-speaking');

  if (!audioUrl) {
    speakWithWebSpeech(fallbackText, buttonEl, token, true);
    return;
  }

  if (!state.audioEl) {
    state.audioEl = new Audio();
    state.audioEl.preload = 'none';
  }
  const audio = state.audioEl;
  let fellBack = false;

  const fallbackToTts = () => {
    if (fellBack || token !== state.audioToken) return;
    fellBack = true;
    audio.onended = null;
    audio.onerror = null;
    speakWithWebSpeech(fallbackText, buttonEl, token, true);
  };

  audio.onended = () => {
    if (token === state.audioToken && state.speakingBtn === buttonEl) {
      clearSpeakingState();
    }
  };
  audio.onerror = fallbackToTts;

  try {
    audio.src = audioUrl;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err) => {
        if (err && err.name === 'AbortError') return;
        fallbackToTts();
      });
    }
  } catch {
    fallbackToTts();
  }
}

// ---------- Rendering: Filter Chips ----------
function updateTopicsToggleLabel() {
  const isCollapsed = el.topicChips.classList.contains('is-collapsed');
  const span = el.topicsToggle.querySelector('span');
  if (span) {
    span.textContent = t(isCollapsed ? 'filters.toggle_topics_show' : 'filters.toggle_topics_hide');
  }
  el.topicsToggle.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
}

function getTopicLabel(slug, fallbackName) {
  const key = `topics.${slug}`;
  const localized = t(key);
  return localized === key ? fallbackName : localized;
}

function renderFilterChips() {
  if (!state.manifest) return;

  // Levels
  const allLevelActive = state.level === '' ? ' is-active' : '';
  const levelHtml = [
    `<button type="button" class="chip${allLevelActive}" data-level="">
      <span>${escapeHtml(t('filters.all_levels'))}</span>
      <span class="chip-count">${formatNumber(state.manifest.total_words)}</span>
    </button>`,
    ...state.manifest.levels.map((lv) => {
      const active = state.level === lv.level ? ' is-active' : '';
      return `<button type="button" class="chip${active}" data-level="${escapeHtml(lv.level)}">
        <span>${escapeHtml(lv.level)}</span>
        <span class="chip-count">${formatNumber(lv.count)}</span>
      </button>`;
    }),
  ].join('');
  el.levelChips.innerHTML = levelHtml;

  // Topics (counts adapt dynamically when a specific level is active)
  const totalForTopicRow = state.level
    ? (state.manifest.levels.find((l) => l.level === state.level)?.count || state.manifest.total_words)
    : state.manifest.total_words;
  const allTopicActive = state.topic === '' ? ' is-active' : '';
  const topicHtml = [
    `<button type="button" class="chip${allTopicActive}" data-topic="">
      <span>${escapeHtml(t('filters.all_topics'))}</span>
      <span class="chip-count">${formatNumber(totalForTopicRow)}</span>
    </button>`,
    ...state.manifest.topics.map((tp) => {
      const active = state.topic === tp.slug ? ' is-active' : '';
      const count = state.level ? (tp.by_level?.[state.level] || 0) : tp.count;
      const label = getTopicLabel(tp.slug, tp.name);
      return `<button type="button" class="chip${active}" data-topic="${escapeHtml(tp.slug)}" title="${escapeHtml(tp.description || '')}">
        <span>${escapeHtml(label)}</span>
        <span class="chip-count">${formatNumber(count)}</span>
      </button>`;
    }),
  ].join('');
  el.topicChips.innerHTML = topicHtml;
  el.topicsToggle.hidden = false;
  updateTopicsToggleLabel();
}

// ---------- Rendering: Vocabulary Cards ----------
const SPEAKER_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M11 5 6 9H3v6h3l5 4V5z"/>
  <path d="M15.5 8.5a5 5 0 0 1 0 7"/>
  <path d="M18.6 5.4a9.2 9.2 0 0 1 0 13.2"/>
</svg>`;

const BOOKMARK_SVG = (filled) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4-7 4V4.5a1 1 0 0 1 1-1z"/>
</svg>`;

const CHEVRON_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="m6 9 6 6 6-6"/>
</svg>`;

function renderCardHtml(entry, isStub = false) {
  const id = entry.id;
  const level = entry.level || entry.l || '';
  const head = entry.head || entry.h || '';
  const kana = entry.kana || entry.k || '';
  const pitch = entry.pitch || entry.p || '';
  const pos = entry.pos || '';
  const zhText = Array.isArray(entry.zh) ? entry.zh.join('；') : (entry.z || '');
  const engText = entry.eng || '';
  const topicSlugs = entry.topic_slugs || entry.t || [];
  const imageRel = entry.image || entry.i || '';

  // Alternate kanji display when furigana is formatted as 《漢字》
  const furi = String(entry.furigana || '');
  const altKanjiMatch = /^《(.+)》$/.exec(furi);
  const altKanji = altKanjiMatch ? altKanjiMatch[1] : '';

  const showKanaLine = (kana && kana !== head) || altKanji;
  const saved = state.favorites.has(id);
  const expanded = state.expandedIds.has(id);
  const pitchLabel = localizePitchLabel(pitch);
  const pitchSvg = renderPitchSvg(kana || head, pitch);

  // Image slot with lazy loading, 4-digit -> 3-digit fallback, click-to-zoom lightbox & placeholder
  const imageUrl = buildImageUrl(entry);
  const imageFallbackUrl = buildImageFallbackUrl(entry);
  const imageHtml = imageUrl
    ? `<div class="card-image-wrap" data-action="zoom-image" data-alt="${escapeHtml(head)}" role="button" tabindex="0" aria-label="${escapeHtml(head)}">
        <div class="card-image-placeholder" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4.5" width="18" height="15" rx="2.5"/>
            <circle cx="8.8" cy="9.8" r="1.5"/>
            <path d="m21 15.5-5-4.5-6.5 6-3-2.6L3 17.5"/>
          </svg>
          <span class="placeholder-word">${escapeHtml(head)}</span>
        </div>
        <img loading="lazy" decoding="async" src="${escapeHtml(imageUrl)}" data-fallback-src="${escapeHtml(imageFallbackUrl)}" alt="${escapeHtml(head)}" onerror="if(this.dataset.fallbackSrc&&!this.dataset.triedFallback){this.dataset.triedFallback='1';this.src=this.dataset.fallbackSrc;}else{this.parentElement&&this.parentElement.classList.add('is-missing');this.remove();}">
      </div>`
    : '';

  // Audio URLs matching scripts/generate_voicevox.py naming rule
  const wordAudioUrl = buildAudioUrl(entry, 'word');
  const exAudioUrl = buildAudioUrl(entry, 'ex');

  // Example sentence
  let exampleHtml = '';
  if (!isStub && entry.example && entry.example.jp) {
    const jpHl = highlightExample(entry.example.jp, entry.example.hl, head, kana);
    const exZh = entry.example.zh ? `<p class="example-zh">${escapeHtml(entry.example.zh)}</p>` : '';
    exampleHtml = `<div class="example-box">
      <p class="example-jp">${jpHl}</p>
      ${exZh}
      <button type="button" class="example-speak-btn" data-action="speak" data-audio="${escapeHtml(exAudioUrl)}" data-text="${escapeHtml(entry.example.jp)}" aria-label="${escapeHtml(t('card.speak_example'))}" title="${escapeHtml(t('card.speak_example'))}">
        ${SPEAKER_SVG}
      </button>
    </div>`;
  } else if (isStub) {
    exampleHtml = `<div class="example-box"><div class="skeleton-line" style="width:82%;margin-bottom:8px;"></div><div class="skeleton-line" style="width:60%;"></div></div>`;
  }

  // Topics
  const topicsHtml = topicSlugs
    .map((slug) => {
      const label = getTopicLabel(slug, slug);
      return `<button type="button" class="topic-pill" data-action="filter-topic" data-topic="${escapeHtml(slug)}">${escapeHtml(label)}</button>`;
    })
    .join('');

  // Expandable senses & kanji breakdown
  const hasSenses = !isStub && Array.isArray(entry.senses) && entry.senses.length > 0;
  const hasKanji = !isStub && Array.isArray(entry.kanji) && entry.kanji.length > 0;
  const hasDetails = hasSenses || hasKanji;

  let detailsContent = '';
  if (hasDetails) {
    const sensesHtml = hasSenses
      ? `<div>
          <h4 class="details-section-title">${escapeHtml(t('card.senses_title'))}</h4>
          <ol class="senses-list">
            ${entry.senses.map((s) => {
              const ctx = s.context ? `<span class="sense-context">(${escapeHtml(t('card.context_prefix'))}${escapeHtml(s.context)})</span>` : '';
              const firstEx = Array.isArray(s.examples) && s.examples[0] ? s.examples[0] : null;
              const exHtml = firstEx
                ? `<div class="sense-ex"><span class="sense-ex-jp">${escapeHtml(firstEx.jp)}</span>${firstEx.zh ? `<br>${escapeHtml(firstEx.zh)}` : ''}</div>`
                : '';
              return `<li class="sense-item"><span class="sense-gloss">${escapeHtml(s.gloss)}</span>${ctx}${exHtml}</li>`;
            }).join('')}
          </ol>
        </div>`
      : '';

    const kanjiHtml = hasKanji
      ? `<div>
          <h4 class="details-section-title">${escapeHtml(t('card.kanji_title'))}</h4>
          <div class="kanji-grid">
            ${entry.kanji.map((k) => `<div class="kanji-chip">
              <span class="kanji-char">${escapeHtml(k.char)}</span>
              <div class="kanji-info">
                <span class="kanji-meanings">${escapeHtml(k.meanings || '')}</span>
                <span class="kanji-readings">${escapeHtml(k.readings || '')}</span>
              </div>
            </div>`).join('')}
          </div>
        </div>`
      : '';

    detailsContent = `<div class="card-details" id="details-${escapeHtml(id)}"${expanded ? '' : ' hidden'}>
      ${sensesHtml}
      ${kanjiHtml}
    </div>`;
  }

  return `<article class="vocab-card" data-id="${escapeHtml(id)}">
    <div class="card-top">
      <div class="card-meta-badges">
        ${level ? `<span class="level-badge level-${escapeHtml(level)}">${escapeHtml(level)}</span>` : ''}
        ${pos ? `<span class="pos-tag" title="${escapeHtml(pos)}">${escapeHtml(pos)}</span>` : ''}
      </div>
      <div class="card-actions">
        <button type="button" class="card-icon-btn" data-action="speak" data-audio="${escapeHtml(wordAudioUrl)}" data-text="${escapeHtml(kana || head)}" aria-label="${escapeHtml(t('card.speak_word'))}" title="${escapeHtml(t('card.speak_word'))}">
          ${SPEAKER_SVG}
        </button>
        <button type="button" class="card-icon-btn${saved ? ' is-saved' : ''}" data-action="fav" data-id="${escapeHtml(id)}" aria-pressed="${saved ? 'true' : 'false'}" aria-label="${escapeHtml(t(saved ? 'card.fav_remove' : 'card.fav_add'))}" title="${escapeHtml(t(saved ? 'card.fav_remove' : 'card.fav_add'))}">
          ${BOOKMARK_SVG(saved)}
        </button>
      </div>
    </div>

    ${imageHtml}

    <div class="card-head-row">
      <div class="word-block">
        ${showKanaLine ? `<div class="word-reading-line">
          ${kana && kana !== head ? `<span class="word-kana">${escapeHtml(kana)}</span>` : ''}
          ${altKanji ? `<span class="alt-kanji">${escapeHtml(t('card.alt_form'))}: ${escapeHtml(altKanji)}</span>` : ''}
        </div>` : ''}
        <h2 class="word-head">${escapeHtml(head)}</h2>
      </div>
      ${pitch ? `<div class="pitch-box" title="${escapeHtml(t('card.pitch_label'))}: ${escapeHtml(pitchLabel)}">
        ${pitchSvg}
        <span class="pitch-text">${escapeHtml(pitchLabel)}</span>
      </div>` : ''}
    </div>

    <div class="definitions">
      ${zhText ? `<div class="def-row"><span class="def-lang-tag">${escapeHtml(t('card.zh_label'))}</span><p class="def-zh">${escapeHtml(zhText)}</p></div>` : ''}
      ${engText ? `<div class="def-row"><span class="def-lang-tag">${escapeHtml(t('card.en_label'))}</span><p class="def-en">${escapeHtml(engText)}</p></div>` : (isStub ? `<div class="skeleton-line" style="width:72%;"></div>` : '')}
    </div>

    ${exampleHtml}

    <div class="card-footer">
      <div class="card-topics">${topicsHtml}</div>
      ${hasDetails ? `<button type="button" class="details-toggle" data-action="toggle-details" data-id="${escapeHtml(id)}" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="details-${escapeHtml(id)}">
        <span>${escapeHtml(t(expanded ? 'card.details_hide' : 'card.details_show'))}</span>
        ${CHEVRON_SVG}
      </button>` : ''}
    </div>
    ${detailsContent}
  </article>`;
}

// ---------- Main View Orchestrator ----------
function hasActiveFilters() {
  return Boolean(state.query.trim() || state.level !== '' || state.topic !== '');
}

function updatePagination(totalCount) {
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  state.totalPages = totalPages;
  if (state.page > totalPages) state.page = totalPages;
  if (totalCount <= PAGE_SIZE) {
    el.pagination.hidden = true;
    return;
  }
  el.pagination.hidden = false;
  el.prevPageBtn.disabled = state.page <= 1;
  el.nextPageBtn.disabled = state.page >= totalPages;
  el.pageJumpInput.max = String(totalPages);
  el.pageJumpInput.value = String(state.page);
  el.pageJumpTotal.textContent = t('pagination.page_total', {
    total: formatNumber(totalPages),
  });
}

async function resolveWordList() {
  // Favorites view
  if (state.view === 'favorites') {
    const ids = [...state.favorites];
    return ids.map((id) => state.wordById.get(id) || state.indexById.get(id)).filter(Boolean);
  }

  // Search query present -> search instant search_index.json across active level/topic
  if (state.query.trim()) {
    return searchIndexItems(state.query, state.level, state.topic);
  }

  // Topic selected (with or without level) -> lazy-load topic JSON
  if (state.topic) {
    const topicWords = await loadTopic(state.topic);
    return state.level ? topicWords.filter((w) => w.level === state.level) : topicWords;
  }

  // Specific level selected -> lazy-load level JSON
  if (state.level) {
    return loadLevel(state.level);
  }

  // All levels, no query, no topic -> use search index list, hydrate current page lazily
  return state.searchIndex;
}

async function hydrateSlice(slice, token) {
  const levelsNeeded = new Set();
  for (const item of slice) {
    if (!state.wordById.has(item.id)) {
      const lv = item.level || item.l || getWordLevelFromId(item.id);
      if (lv) levelsNeeded.add(lv);
    }
  }
  if (levelsNeeded.size === 0) return false;
  setLoading(true, 'status.loading_words');
  await Promise.all([...levelsNeeded].map((lv) => loadLevel(lv)));
  if (token === state.renderToken) {
    setLoading(false);
  }
  return true;
}

async function renderCurrentView() {
  if (!state.manifest) return;
  const token = ++state.renderToken;
  el.errorState.hidden = true;

  // Toggle view chrome
  const isFavView = state.view === 'favorites';
  el.navBrowse.classList.toggle('is-active', !isFavView);
  el.navFavorites.classList.toggle('is-active', isFavView);
  el.heroSection.hidden = isFavView;
  el.filtersPanel.hidden = isFavView;
  el.favoritesHeader.hidden = !isFavView;
  el.sortWrap.hidden = isFavView;
  el.resetFiltersBtn.hidden = isFavView || !hasActiveFilters();
  el.searchClear.hidden = !state.query;

  if (isFavView) {
    el.favoritesSubtitle.textContent = t('favorites.subtitle', { count: formatNumber(state.favorites.size) });
    el.clearFavoritesBtn.hidden = state.favorites.size === 0;
  }

  try {
    // Trigger lazy load for selected level/topic
    if (!isFavView && !state.query.trim()) {
      if (state.topic && !state.topicCache.has(state.topic)) {
        setLoading(true, 'status.loading_words');
      } else if (state.level && !state.levelCache.has(state.level)) {
        setLoading(true, 'status.loading_words');
      }
    }

    const allItems = await resolveWordList();
    if (token !== state.renderToken) return;
    setLoading(false);

    const sortedItems = isFavView ? allItems : sortItems(allItems);
    const totalCount = sortedItems.length;

    if (totalCount === 0) {
      el.cardGrid.innerHTML = '';
      el.pagination.hidden = true;
      el.resultsSummary.textContent = '';
      el.emptyState.hidden = false;
      if (state.pendingRestoreScrollY !== null) {
        const target = state.pendingRestoreScrollY;
        state.pendingRestoreScrollY = null;
        restorePendingScroll(target);
      }
      if (isFavView) {
        el.emptyTitle.textContent = t('status.favorites_empty_title');
        el.emptyDesc.textContent = t('status.favorites_empty_desc');
        el.emptyActionBtn.textContent = t('status.go_browse');
        el.emptyActionBtn.dataset.mode = 'browse';
      } else {
        el.emptyTitle.textContent = t('status.no_results_title');
        el.emptyDesc.textContent = t('status.no_results_desc');
        el.emptyActionBtn.textContent = t('filters.reset');
        el.emptyActionBtn.dataset.mode = 'reset';
      }
      saveSessionState();
      return;
    }

    el.emptyState.hidden = true;
    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    const startIdx = (state.page - 1) * PAGE_SIZE;
    const endIdx = Math.min(totalCount, startIdx + PAGE_SIZE);
    const slice = sortedItems.slice(startIdx, endIdx);

    // Update results summary
    if (isFavView) {
      el.resultsSummary.textContent = t('status.results_showing', {
        start: formatNumber(startIdx + 1),
        end: formatNumber(endIdx),
        count: formatNumber(totalCount),
      });
    } else if (state.query.trim()) {
      el.resultsSummary.textContent = `${t('status.results_for', { query: state.query.trim() })} · ${t('status.results_showing', {
        start: formatNumber(startIdx + 1),
        end: formatNumber(endIdx),
        count: formatNumber(totalCount),
      })}`;
    } else {
      el.resultsSummary.textContent = t('status.results_showing', {
        start: formatNumber(startIdx + 1),
        end: formatNumber(endIdx),
        count: formatNumber(totalCount),
      });
    }

    // First paint immediately (using full record if cached, or lightweight stub from search index)
    el.cardGrid.innerHTML = slice
      .map((item) => {
        const full = state.wordById.get(item.id);
        return renderCardHtml(full || item, !full);
      })
      .join('');
    updatePagination(totalCount);

    const scrollTarget = state.pendingRestoreScrollY;
    if (typeof scrollTarget === 'number') {
      restorePendingScroll(scrollTarget);
    }

    // Lazy-hydrate missing full records for the current page
    const hydrated = await hydrateSlice(slice, token);
    if (hydrated && token === state.renderToken) {
      el.cardGrid.innerHTML = slice
        .map((item) => {
          const full = state.wordById.get(item.id);
          return renderCardHtml(full || item, !full);
        })
        .join('');
    }

    if (token === state.renderToken && typeof scrollTarget === 'number') {
      state.pendingRestoreScrollY = null;
      restorePendingScroll(scrollTarget);
      saveSessionState(scrollTarget);
    } else if (token === state.renderToken) {
      saveSessionState();
    }
  } catch (err) {
    if (token !== state.renderToken) return;
    console.error('Failed to render view:', err);
    setLoading(false);
    el.errorState.hidden = false;
    el.cardGrid.innerHTML = '';
    el.pagination.hidden = true;
  }
}

// ---------- Event Handlers ----------
function resetFilters() {
  state.query = '';
  state.level = '';
  state.topic = '';
  state.sort = 'default';
  state.page = 1;
  state.pendingRestoreScrollY = null;
  el.searchInput.value = '';
  el.sortSelect.value = 'default';
  saveSessionState(0);
  renderFilterChips();
  renderCurrentView();
}

function switchToBrowse(restoreScroll = true) {
  if (state.view === 'browse') return;
  state.favPage = state.page;

  const snap = state.browseSnapshot;
  state.view = 'browse';
  state.query = snap.query;
  state.level = snap.level;
  state.topic = snap.topic;
  state.sort = snap.sort;
  state.page = snap.page || 1;
  state.pendingRestoreScrollY = restoreScroll ? (snap.scrollY || 0) : null;

  el.searchInput.value = state.query;
  el.sortSelect.value = state.sort;
  renderFilterChips();
  renderCurrentView();
}

function switchToFavorites() {
  if (state.view === 'favorites') return;
  saveSessionState();
  state.view = 'favorites';
  state.page = state.favPage || 1;
  state.pendingRestoreScrollY = 0;
  saveSessionState(0);
  renderCurrentView();
}

function toggleFavorite(id) {
  if (!id) return;
  const wordObj = state.wordById.get(id) || state.indexById.get(id);
  const wordLabel = wordObj ? (wordObj.head || wordObj.h || id) : id;

  if (state.favorites.has(id)) {
    state.favorites.delete(id);
    showToast(t('toast.fav_removed', { word: wordLabel }));
  } else {
    state.favorites.add(id);
    showToast(t('toast.fav_added', { word: wordLabel }));
  }
  saveFavorites();

  // Update button inline without losing scroll/expanded state
  if (state.view === 'favorites') {
    renderCurrentView();
    return;
  }
  document.querySelectorAll(`[data-action="fav"][data-id="${CSS.escape(id)}"]`).forEach((btn) => {
    const saved = state.favorites.has(id);
    btn.classList.toggle('is-saved', saved);
    btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    const lbl = t(saved ? 'card.fav_remove' : 'card.fav_add');
    btn.setAttribute('aria-label', lbl);
    btn.setAttribute('title', lbl);
    btn.innerHTML = BOOKMARK_SVG(saved);
  });
}

function bindEvents() {
  // Navigation
  el.brandLink.addEventListener('click', (e) => {
    e.preventDefault();
    if (state.view === 'favorites') {
      switchToBrowse(false);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    saveSessionState(0);
  });

  el.navBrowse.addEventListener('click', () => {
    switchToBrowse(true);
  });

  el.navFavorites.addEventListener('click', () => {
    switchToFavorites();
  });

  // Theme, Sponsor & Language
  el.themeToggle.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  if (el.sponsorBtn) {
    el.sponsorBtn.addEventListener('click', openSponsorModal);
  }
  if (el.sponsorModal) {
    el.sponsorModal.addEventListener('click', (e) => {
      if (e.target === el.sponsorModal || e.target.closest('#sponsorCloseBtn')) {
        closeSponsorModal();
      }
    });
  }

  // Floating Scroll Buttons
  if (el.scrollTopBtn) {
    el.scrollTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
  if (el.scrollBottomBtn) {
    el.scrollBottomBtn.addEventListener('click', () => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    });
  }

  // Persist scroll position in sessionStorage (debounced)
  let scrollSaveTimer = null;
  window.addEventListener('scroll', () => {
    if (state.pendingRestoreScrollY !== null) return;
    clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(() => {
      saveSessionState();
    }, 180);
  }, { passive: true });
  window.addEventListener('pagehide', () => saveSessionState());

  el.langBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setLocale(btn.getAttribute('data-lang'));
    });
  });

  // Debounced instant search
  let searchTimer = null;
  el.searchInput.addEventListener('input', () => {
    state.query = el.searchInput.value;
    state.page = 1;
    state.pendingRestoreScrollY = null;
    el.searchClear.hidden = !state.query;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      // When typing a query from default N5 browse, let user search immediately across active scope
      renderCurrentView();
    }, 120);
  });

  el.searchClear.addEventListener('click', () => {
    state.query = '';
    state.page = 1;
    state.pendingRestoreScrollY = null;
    el.searchInput.value = '';
    el.searchInput.focus();
    renderCurrentView();
  });

  // Keyboard shortcuts: '/' focuses search, Escape closes modals or clears search
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const lb = document.getElementById('imageLightbox');
      if (lb && !lb.hidden) {
        closeImageLightbox();
        return;
      }
      if (el.sponsorModal && !el.sponsorModal.hidden) {
        closeSponsorModal();
        return;
      }
      if (document.activeElement === el.searchInput && state.query) {
        state.query = '';
        state.page = 1;
        el.searchInput.value = '';
        renderCurrentView();
      }
      return;
    }
    if (e.key === '/' && document.activeElement !== el.searchInput &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      if (state.view === 'browse') {
        e.preventDefault();
        el.searchInput.focus();
      }
    }
  });

  // Level chips
  el.levelChips.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip[data-level]');
    if (!btn) return;
    state.level = btn.getAttribute('data-level') || '';
    state.page = 1;
    state.pendingRestoreScrollY = null;
    renderFilterChips();
    renderCurrentView();
  });

  // Topic chips
  el.topicChips.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip[data-topic]');
    if (!btn) return;
    state.topic = btn.getAttribute('data-topic') || '';
    state.page = 1;
    state.pendingRestoreScrollY = null;
    renderFilterChips();
    renderCurrentView();
  });

  // Mobile topics collapse toggle
  el.topicsToggle.addEventListener('click', () => {
    el.topicChips.classList.toggle('is-collapsed');
    updateTopicsToggleLabel();
  });

  // Reset & Sort
  el.resetFiltersBtn.addEventListener('click', resetFilters);
  el.sortSelect.addEventListener('change', () => {
    state.sort = el.sortSelect.value;
    state.page = 1;
    state.pendingRestoreScrollY = null;
    renderCurrentView();
  });

  // Favorites clear all
  el.clearFavoritesBtn.addEventListener('click', () => {
    if (state.favorites.size === 0) return;
    const msg = t('favorites.clear_confirm', { count: formatNumber(state.favorites.size) });
    if (window.confirm(msg)) {
      state.favorites.clear();
      saveFavorites();
      showToast(t('toast.fav_cleared'));
      renderCurrentView();
    }
  });

  // Empty & error actions
  el.emptyActionBtn.addEventListener('click', () => {
    if (el.emptyActionBtn.dataset.mode === 'browse') {
      switchToBrowse(true);
    } else {
      resetFilters();
    }
  });
  el.retryBtn.addEventListener('click', () => loadInitialData());

  // Pagination & Jump
  el.prevPageBtn.addEventListener('click', () => {
    if (state.page > 1) {
      state.page -= 1;
      saveSessionState(0);
      renderCurrentView();
      scrollToListTop();
    }
  });
  el.nextPageBtn.addEventListener('click', () => {
    if (state.page < state.totalPages) {
      state.page += 1;
      saveSessionState(0);
      renderCurrentView();
      scrollToListTop();
    }
  });
  if (el.pageJumpForm) {
    el.pageJumpForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = parseInt(el.pageJumpInput.value, 10);
      const total = Math.max(1, state.totalPages || 1);
      const target = Number.isNaN(raw)
        ? state.page
        : Math.min(total, Math.max(1, raw));
      el.pageJumpInput.value = String(target);
      if (target !== state.page) {
        state.page = target;
        saveSessionState(0);
        renderCurrentView();
      }
      scrollToListTop();
    });
  }

  // Delegated card actions
  el.cardGrid.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.getAttribute('data-action');
    if (action === 'speak') {
      playEntryAudio(
        actionEl.getAttribute('data-audio'),
        actionEl.getAttribute('data-text'),
        actionEl
      );
    } else if (action === 'zoom-image') {
      const img = actionEl.querySelector('img');
      if (img && img.currentSrc) {
        openImageLightbox(img.currentSrc, actionEl.getAttribute('data-alt') || '');
      }
    } else if (action === 'fav') {
      toggleFavorite(actionEl.getAttribute('data-id'));
    } else if (action === 'filter-topic') {
      if (state.view === 'favorites') {
        state.favPage = state.page;
      }
      state.view = 'browse';
      state.topic = actionEl.getAttribute('data-topic') || '';
      state.page = 1;
      state.pendingRestoreScrollY = null;
      saveSessionState(0);
      renderFilterChips();
      renderCurrentView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'toggle-details') {
      const id = actionEl.getAttribute('data-id');
      const panel = document.getElementById(`details-${id}`);
      if (!panel) return;
      const expanded = actionEl.getAttribute('aria-expanded') === 'true';
      const next = !expanded;
      if (next) state.expandedIds.add(id);
      else state.expandedIds.delete(id);
      actionEl.setAttribute('aria-expanded', next ? 'true' : 'false');
      const textSpan = actionEl.querySelector('span');
      if (textSpan) textSpan.textContent = t(next ? 'card.details_hide' : 'card.details_show');
      panel.hidden = !next;
    }
  });

  // Lightbox close handlers
  const lb = document.getElementById('imageLightbox');
  if (lb) {
    lb.addEventListener('click', (e) => {
      if (e.target === lb || e.target.closest('.lightbox-close')) {
        closeImageLightbox();
      }
    });
  }

  // Ensure voices are primed on browsers that load them asynchronously
  if ('speechSynthesis' in window && typeof window.speechSynthesis.onvoiceschanged !== 'undefined') {
    window.speechSynthesis.onvoiceschanged = () => {
      window.speechSynthesis.getVoices();
    };
  }
}

// ---------- Sponsor Modal ----------
function renderSponsorSlots() {
  if (!el.sponsorGrid) return;
  const slots = (window.APP_CONFIG && Array.isArray(window.APP_CONFIG.SPONSOR_SLOTS))
    ? window.APP_CONFIG.SPONSOR_SLOTS
    : SPONSOR_SLOTS;

  const placeholderIcon = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="7" height="7" rx="1"/>
    <rect x="14" y="3" width="7" height="7" rx="1"/>
    <rect x="3" y="14" width="7" height="7" rx="1"/>
    <path d="M14 14h3v3h-3zM19 14h2v2M14 19h2v2M18 18h3v3h-3z"/>
  </svg>`;

  el.sponsorGrid.innerHTML = slots.map((slot) => {
    const title = slot.title || (slot.titleKey ? t(slot.titleKey) : '');
    const desc = slot.description || (slot.descKey ? t(slot.descKey) : '');
    const rawImg = String(slot.image || '').trim();
    const imgSrc = rawImg ? encodeURI(rawImg) : '';
    const rawUrl = String(slot.url || '').trim();
    const safeUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';

    const qrBlock = imgSrc
      ? `<div class="sponsor-qr-wrap">
          <div class="sponsor-qr-placeholder" aria-hidden="true">
            ${placeholderIcon}
            <span>${escapeHtml(t('sponsor.qr_placeholder'))}</span>
          </div>
          <img loading="lazy" decoding="async" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(title)}" onerror="this.parentElement&&this.parentElement.classList.add('is-missing');this.remove();">
        </div>`
      : `<div class="sponsor-qr-wrap is-missing">
          <div class="sponsor-qr-placeholder" aria-hidden="true">
            ${placeholderIcon}
            <span>${escapeHtml(t('sponsor.qr_placeholder'))}</span>
          </div>
        </div>`;

    const linkHtml = safeUrl
      ? `<a class="sponsor-link-btn" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">
          <span>${escapeHtml(t('sponsor.open_link'))}</span>
          <span aria-hidden="true">↗</span>
        </a>`
      : '';

    return `<div class="sponsor-slot">
      <h3 class="sponsor-slot-title">${escapeHtml(title)}</h3>
      ${qrBlock}
      ${desc ? `<p class="sponsor-slot-desc">${escapeHtml(desc)}</p>` : ''}
      ${linkHtml}
    </div>`;
  }).join('');

  state.sponsorRendered = true;
}

function openSponsorModal() {
  if (!el.sponsorModal) return;
  if (!state.sponsorRendered) {
    renderSponsorSlots();
  }
  el.sponsorModal.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeSponsorModal() {
  if (!el.sponsorModal) return;
  el.sponsorModal.hidden = true;
  const lb = document.getElementById('imageLightbox');
  if (!lb || lb.hidden) {
    document.body.style.overflow = '';
  }
}

// ---------- Image Lightbox ----------
function openImageLightbox(src, alt) {
  const lb = document.getElementById('imageLightbox');
  const lbImg = document.getElementById('lightboxImg');
  if (!lb || !lbImg || !src) return;
  lbImg.src = src;
  lbImg.alt = alt || '';
  lb.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeImageLightbox() {
  const lb = document.getElementById('imageLightbox');
  const lbImg = document.getElementById('lightboxImg');
  if (!lb) return;
  lb.hidden = true;
  if (lbImg) {
    lbImg.removeAttribute('src');
    lbImg.alt = '';
  }
  if (!el.sponsorModal || el.sponsorModal.hidden) {
    document.body.style.overflow = '';
  }
}

// ---------- Boot ----------
function init() {
  state.locale = detectInitialLocale();
  state.theme = detectInitialTheme();
  state.favorites = loadSavedFavorites();

  // Restore saved browse filters / page / scroll position from sessionStorage
  const savedSession = loadSessionState();
  if (savedSession) {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    state.browseSnapshot = savedSession.browse;
    state.favPage = savedSession.favPage || 1;
    state.view = savedSession.view;
    if (state.view === 'favorites') {
      state.page = state.favPage;
      state.pendingRestoreScrollY = savedSession.favScrollY || 0;
    } else {
      state.query = savedSession.browse.query;
      state.level = savedSession.browse.level;
      state.topic = savedSession.browse.topic;
      state.sort = savedSession.browse.sort;
      state.page = savedSession.browse.page;
      state.pendingRestoreScrollY = savedSession.browse.scrollY || 0;
    }
    el.searchInput.value = state.query;
    el.sortSelect.value = state.sort;
  }

  updateFavoritesBadge();
  applyTheme(state.theme);

  // Collapse topic chips by default on very narrow mobile screens to keep search & cards prominent
  if (window.innerWidth < 700) {
    el.topicChips.classList.add('is-collapsed');
  }

  bindEvents();
  loadInitialData();
}

init();
