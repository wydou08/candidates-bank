// Candidate data format and shared lists. Change labels here, not in the UI code.
export const SCHEMA_VERSION = 1;

// Your team's settings: change these, not the UI code.
// To show a logo, add assets/logo.png (it is hidden automatically when the file is missing).
export const APP = {
  title: 'Recruitment Committee',   // e.g. 'Acme Data Science Recruitment'
  subtitle: 'Candidates Bank',
  footer: 'Candidate data stays in your own folder · this app is code only',
  privacyContact: 'your privacy office (contact to be added)',
  privacyReviewed: '',              // e.g. 'Reviewed with the privacy office on 2026-12-15'
  // Which privacy laws apply to you, as shown on the built-in privacy page.
  privacyLaws: 'the privacy laws that apply to you (for example GDPR in Europe, PIPEDA in Canada, or Québec\'s Law 25)',
  // Your own privacy statement instead of the built-in page: an HTML file in this repo, e.g. 'privacy.html'.
  privacyPage: '',
};

export const RETENTION = { activeMonths: 12, archiveMonths: 12 }; // 1 year active, then 1 year archived, then deleted

export const SOURCES = [
  ['paper', 'Paper'], ['portal', 'Portal'], ['fair', 'Career fair'], ['referral', 'Referral'],
  ['email', 'Email'], ['linkedin', 'LinkedIn'], ['hr', 'HR'],
];
export const LOOKING_FOR = [['', '—'], ['internship', 'Internship'], ['full-time', 'Full-time'], ['either', 'Either']];
export const CANDIDATE_STATUS = [['', '—'], ['student', 'Student'], ['seeking', 'Actively seeking'], ['employed', 'Employed']];
export const STAGES = [['', '—'], ['shortlisted', 'Shortlisted'], ['interviewed', 'Interviewed'], ['offer', 'Offer'], ['hired', 'Hired']];

export const CRITERIA = [
  { key: 'technical', label: 'Technical skills', anchors: ['Few relevant tools', 'Solid core (e.g. Python, SQL, stats)', 'Advanced, shown in real projects'] },
  { key: 'experience', label: 'Relevant experience', anchors: ['None', 'School projects or 1 internship', 'Several internships or strong projects'] },
  { key: 'fit', label: 'Academic fit', anchors: ['Wrong program or timing', 'Related program, timing works', 'Ideal program, level and grad date'] },
  { key: 'clarity', label: 'Resume clarity', anchors: ['Hard to follow', 'Clear', 'Concise and results-focused'] },
];

export const label = (list, v) => (list.find(([k]) => k === v) || [, v || '—'])[1];

export function slugify(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'unknown';
}

export const today = () => new Date().toISOString().slice(0, 10);

export function newId(name, date) {
  const rand = Math.random().toString(16).slice(2, 6);
  return `${date || today()}-${slugify(name)}-${rand}`;
}

export function blankCandidate() {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: null,
    name: '', email: '', phone: '', linkedin: '', github: '',
    school: '', program: '', gradYear: null,
    skills: [],
    lookingFor: '', candidateStatus: '',
    source: '', sourceDetail: '',
    dateSubmitted: today(),
    receivedBy: '',
    stage: '',
    notes: '',
    resumeFile: '',
    resumeText: '',       // extracted text, used for keyword search
    parse: { method: '', confidence: null },
    createdAt: null, createdBy: '', updatedAt: null, updatedBy: '', archivedAt: null,
  };
}

/* Months between an ISO date (YYYY-MM-DD) and now; null if the date is invalid. */
export function monthsSince(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d)) return null;
  const n = new Date();
  return (n.getFullYear() - d.getFullYear()) * 12 + (n.getMonth() - d.getMonth()) - (n.getDate() < d.getDate() ? 1 : 0);
}
