// Resume parsing: PDF text layer first, OCR (Tesseract, English + French) for scans and photos.
const PDFJS_BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build';
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const MIN_CHARS_PER_PAGE = 100;
const OCR_SCALE = 3;
const OCR_LANGS = 'eng+fra';   // Tesseract language codes, e.g. 'eng', 'eng+spa'

let pdfjs = null, ocrWorker = null;

async function getPdfjs() {
  if (!pdfjs) {
    pdfjs = await import(`${PDFJS_BASE}/pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.min.mjs`;
  }
  return pdfjs;
}
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res;
    s.onerror = () => rej(new Error('Could not load OCR library from the CDN.'));
    document.head.append(s);
  });
}
async function getOcr(progress) {
  if (ocrWorker) return ocrWorker;
  if (!window.Tesseract) await loadScript(TESS_URL);
  progress?.('Loading OCR engine (first time only)…');
  ocrWorker = await Tesseract.createWorker(OCR_LANGS, 1);
  return ocrWorker;
}

function itemsToText(items) {
  return items.map(it => (it.str || '') + (it.hasEOL ? '\n' : '')).join('');
}
function largestFontLine(items) {
  const it = items.filter(x => x.str && x.str.trim());
  if (!it.length) return null;
  const h = x => Math.abs(x.transform?.[3] || 0) || x.height || 0;
  const max = Math.max(...it.map(h));
  return it.filter(x => h(x) >= max * 0.95).map(x => x.str).join(' ').trim();
}
function tallestTopLine(data) {
  const lines = (data.lines || []).filter(l => l.text.trim().length > 3);
  if (!lines.length) return null;
  const bottom = Math.max(...lines.map(l => l.bbox.y1));
  const top = lines.filter(l => l.bbox.y0 < bottom * 0.3);
  const hgt = l => l.bbox.y1 - l.bbox.y0;
  return (top.length ? top : lines).reduce((a, b) => (hgt(b) > hgt(a) ? b : a)).text.trim();
}
async function renderPage(pdf, n) {
  const page = await pdf.getPage(n);
  const vp = page.getViewport({ scale: OCR_SCALE });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return c;
}

/* Returns { text, hint, method, confidence, pages } */
export async function parseFile(file, progress) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (isPdf) {
    const lib = await getPdfjs();
    const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages = pdf.numPages, parts = [];
    let hint = null;
    for (let i = 1; i <= pages; i++) {
      const c = await (await pdf.getPage(i)).getTextContent();
      if (i === 1) hint = largestFontLine(c.items);
      parts.push(itemsToText(c.items));
    }
    const text = parts.join('\n\n');
    if (text.replace(/\s/g, '').length / pages >= MIN_CHARS_PER_PAGE) {
      return { text, hint, method: 'text', confidence: null, pages };
    }
    const w = await getOcr(progress);
    const out = [], confs = [];
    hint = null;
    for (let i = 1; i <= pages; i++) {
      progress?.(`Reading scanned page ${i} of ${pages}…`);
      const { data } = await w.recognize(await renderPage(pdf, i));
      if (i === 1) hint = tallestTopLine(data);
      out.push(data.text); confs.push(data.confidence);
    }
    return { text: out.join('\n\n'), hint, method: 'ocr', confidence: Math.round(confs.reduce((a, b) => a + b, 0) / confs.length), pages };
  }
  if (file.type.startsWith('image/')) {
    const w = await getOcr(progress);
    progress?.('Reading image…');
    const { data } = await w.recognize(file);
    return { text: data.text, hint: tallestTopLine(data), method: 'ocr', confidence: Math.round(data.confidence), pages: 1 };
  }
  throw new Error('Only PDF, JPG and PNG files are supported.');
}

/* ---------- field extraction (OCR-tolerant) ---------- */
const HEADINGS = /^(resume|résumé|curriculum|cv|profile|profil|summary|sommaire|education|formation|experience|expérience|skills|compétences|contact|projects|projets)\b/i;

const SKILLS = ['Python', 'R', 'SQL', 'SAS', 'Excel', 'VBA', 'Power BI', 'Tableau', 'Spark', 'PySpark', 'Databricks', 'Snowflake',
  'AWS', 'Azure', 'GCP', 'Pandas', 'NumPy', 'scikit-learn', 'TensorFlow', 'PyTorch', 'Keras', 'Machine Learning', 'Deep Learning',
  'NLP', 'Statistics', 'Git', 'Docker', 'Java', 'C++', 'JavaScript', 'Hadoop', 'Airflow', 'dbt', 'Looker', 'MATLAB', 'Julia',
  'Prophet', 'XGBoost', 'LLM', 'Actuarial', 'Power Query', 'DAX'];

const NOT_A_NAME = /\b(universit\w*|coll[eè]ge|[ée]cole|polytechnique|institut\w*|c[ée]gep|school|academy|inc|ltd|corp\w*|bank|banque|group|groupe|faculty|facult[ée]|department|d[ée]partement|of|de|des|du)\b/i;
function isNameLike(s) {
  return !!s && s.length <= 40 && !HEADINGS.test(s) && !NOT_A_NAME.test(s) &&
    /^[\p{L}'’.-]+(?: [\p{L}'’.-]+){1,3}$/u.test(s);
}
function nameFrom(line) {
  if (!line) return null;
  const part = line.split(/\s*(?:[|•·,;–—]| - )\s*/)[0].replace(/\s+/g, ' ').trim();
  if (!isNameLike(part)) return null;
  // "HARSH PATEL" -> "Harsh Patel"
  return part === part.toUpperCase() ? part.toLowerCase().replace(/(^|[\s'’-])\p{L}/gu, m => m.toUpperCase()) : part;
}
function normalizeContacts(t) {
  return t.replace(/\s*\(at\)\s*/gi, '@').replace(/\s*@\s*/g, '@')
    .replace(/(@[\w-]+(?:\.[\w-]+)*)\s*[.,]?\s+(com|ca|org|net|edu|io)\b/gi, '$1.$2');
}
function findPhone(t) {
  const strict = /(?:\+?1[\s.\-–]*)?\(?\b\d{3}\)?[\s.\-–]*\d{3}[\s.\-–]*\d{4}\b/;
  const fmt = m => {
    const n = m.replace(/\D/g, '').slice(-10);
    return /^[2-9]/.test(n) ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : null;
  };
  let m = t.match(strict);
  if (m && fmt(m[0])) return fmt(m[0]);
  const fixed = t.replace(/[\w()|+-]+/g, tok => {
    const dig = (tok.match(/\d/g) || []).length;
    return dig >= 2 && dig >= tok.replace(/[()+-]/g, '').length / 2
      ? tok.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8') : tok;
  });
  m = fixed.match(strict);
  return m ? fmt(m[0]) : null;
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function extractFields(raw, hint) {
  const t = normalizeContacts(raw || '');
  const lines = t.split('\n').map(s => s.trim()).filter(Boolean);
  const maxYear = new Date().getFullYear() + 6;
  const years = [...new Set((t.match(/\b(?:19|20)\d{2}\b/g) || []).map(Number))].filter(y => y >= 1990 && y <= maxYear).sort();
  const li = t.match(/\/\s*in\s*\/\s*([\w-]{3,})/i);
  const gh = t.match(/git\s*hub\s*[.,]?\s*com\s*\/\s*([\w-]{2,})/i);
  const cut = s => (s || '').split(/\s*(?:[|•·;–—]|\b\d{4}\b)/)[0].replace(/[\s,;:(-]+$/, '').trim();
  // A line often holds both, e.g. "McGill University | M.Sc. Statistics | 2026": keep only the matching part.
  const part = (re) => { const l = lines.find(x => re.test(x)); return l ? (l.split(/\s*(?:[|•·;]| [–—] )\s*/).find(x => re.test(x)) || l) : ''; };
  const SCHOOL_RE = /universit|polytechnique|\bHEC\b|coll[eè]ge|[ée]cole|c[ée]gep|institut/i;
  const DEGREE_RE = /\b(bachelor|master|b\.?\s?sc|m\.?\s?sc|bsc|msc|b\.?\s?eng|m\.?\s?eng|baccalaur[ée]at|ma[iî]trise|ph\.?\s?d|doctorat|mba|dess|dec)\b/i;
  const school = cut(part(SCHOOL_RE));
  const program = cut(part(DEGREE_RE));
  const skills = SKILLS.filter(s => new RegExp(`(^|[^\\w+])${esc(s)}($|[^\\w+])`, s.length <= 2 ? '' : 'i').test(t));
  return {
    name: nameFrom(hint) || lines.slice(0, 8).map(nameFrom).find(Boolean) || '',
    email: t.match(/[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/i)?.[0] || '',
    phone: findPhone(t) || '',
    linkedin: li ? `linkedin.com/in/${li[1]}` : '',
    github: gh ? `github.com/${gh[1]}` : '',
    school: school.slice(0, 80),
    program: program.slice(0, 80),
    gradYear: years.length ? years[years.length - 1] : null,
    skills,
  };
}
