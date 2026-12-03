// Demo mode: loads fictional candidates (demo/resumes/) into the in-memory folder so anyone can try the app.
// Every person, school email and phone number here is made up.
import * as store from './store.js';
import { extractFields } from './parse.js';
import { blankCandidate, SCHEMA_VERSION } from './schema.js';

const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
const stamp = n => new Date(Date.now() - n * 864e5).toISOString();

// Text as the parser would read it from each file (the scanned one would go through OCR).
const PEOPLE = [
  { file: 'Jane_Tremblay_CV.pdf', days: 4, source: 'fair', sourceDetail: 'Fall career fair', receivedBy: 'Alex Martin',
    lookingFor: 'internship', candidateStatus: 'student', stage: 'shortlisted', notes: 'Great questions at the kiosk about our data stack.',
    text: `Jane Tremblay
jane.tremblay@example.com | (514) 555-0142 | linkedin.com/in/jane-tremblay-demo | github.com/jtremblay-demo
EDUCATION
Université de Montréal | 2022 – 2026
B.Sc. Computer Science, minor in Statistics
EXPERIENCE
Data Analyst Intern, Northwind Logistics (summer 2025)
• Built a delivery-delay dashboard in Power BI used by 3 regional teams
• Automated weekly SQL extracts, saving 4 hours per week
PROJECTS
Bike-share demand forecast: gradient boosting on 3 years of trip data (PyTorch, pandas)
SKILLS
Python, SQL, PyTorch, Pandas, Power BI, Git
LANGUAGES
French, English` },
  { file: 'Marc-Antoine_Gagnon_Resume.pdf', days: 11, source: 'linkedin', receivedBy: 'Sam Leblanc',
    lookingFor: 'full-time', candidateStatus: 'seeking', stage: 'interviewed', notes: '',
    text: `MARC-ANTOINE GAGNON
marc.gagnon@example.com · 438 555 0187 · linkedin.com/in/ma-gagnon-demo
Education
Polytechnique Montréal — M.Eng. Industrial Engineering, 2025
Polytechnique Montréal — B.Eng. Industrial Engineering, 2023
Experience
Operations Research Intern, Fictive Rail Co. (2024)
– Optimized crew scheduling with linear programming; cut overtime 12%
Teaching Assistant, Probability & Statistics (2023 – 2025)
Skills
Python, Spark, Databricks, SQL, Tableau, Airflow, Statistics` },
  { file: 'Priya_Raman_CV.pdf', days: 26, source: 'referral', sourceDetail: 'Referred by a team member', receivedBy: 'Alex Martin',
    lookingFor: 'either', candidateStatus: 'student', stage: '', notes: '',
    text: `Priya Raman
priya.raman@example.com | 514-555-0163 | github.com/praman-demo
Summary
Statistics graduate student focused on survival models and experiment design.
Education
McGill University | M.Sc. Statistics | expected 2026
University of Toronto | B.Sc. Mathematics | 2024
Research
Thesis: Bayesian survival models for subscription churn
Poster, Statistical Society of Canada annual meeting (2025)
Skills
R, Python, Machine Learning, XGBoost, scikit-learn, SQL, Git` },
  { file: 'Lucas_Fernandes_Resume.pdf', days: 40, source: 'portal', receivedBy: 'Sam Leblanc',
    lookingFor: 'internship', candidateStatus: 'student', stage: '', notes: '',
    text: `Lucas Fernandes
lucas.fernandes@example.com | (438) 555-0119 | linkedin.com/in/lfernandes-demo
Education
Concordia University | B.Sc. Actuarial Mathematics | 2023 – 2027
SOA Exam P passed (2025)
Experience
Pricing Intern, Example Mutual (fall 2025)
• Rebuilt a rating-factor workbook in Excel and VBA
• Ran SAS loss-ratio reports for the auto line
Skills
Excel, VBA, SAS, SQL, Python, Actuarial
Looking for
Summer 2026 internship` },
  { file: 'Amelie_Cote_CV_scan.jpg', days: 2, source: 'paper', sourceDetail: 'Handed in at the kiosk', receivedBy: 'Alex Martin',
    lookingFor: 'full-time', candidateStatus: 'seeking', stage: '', notes: 'Paper resume, scanned with a phone.', ocr: 91,
    text: `Amélie Côté
amelie.cote@example.com | 418 555-0174 | linkedin.com/in/amelie-cote-demo
FORMATION
HEC Montréal | Maîtrise en intelligence d'affaires | 2025
Université Laval | Baccalauréat en économique | 2023
EXPÉRIENCE
Stagiaire en analytique, Coopérative Fictive (2024)
- Tableaux de bord Power BI pour la direction
- Requêtes SQL et modèles DAX
COMPÉTENCES
Power BI, DAX, SQL, Azure, Python, Excel
LANGUES
Français, anglais` },
];

// Two fictional committee members who already scored some candidates (scores stay hidden until you score too).
const MEMBERS = [
  { name: 'Alex Martin', slug: 'alex-martin', scores: { 0: [4, 3, 5, 5], 1: [5, 4, 4, 4], 2: [5, 3, 5, 4] } },
  { name: 'Sam Leblanc', slug: 'sam-leblanc', scores: { 0: [4, 4, 4, 5], 1: [4, 4, 5, 3], 3: [3, 2, 4, 4] } },
];

export async function seedDemo(criteria) {
  const ids = [];
  for (const p of PEOPLE) {
    const date = daysAgo(p.days);
    const ext = p.file.match(/\.[a-z]+$/i)[0].toLowerCase();
    const fields = extractFields(p.text, p.text.split('\n')[0]);
    const id = `${date}-${fields.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-')}-demo`;
    ids.push(id);
    const res = await fetch(`demo/resumes/${p.file}`);
    if (!res.ok) throw new Error(`Couldn't load the demo file ${p.file}.`);
    await store.writeBlob('resumes', `${id}${ext}`, await res.blob());
    const c = {
      ...blankCandidate(), ...fields, schemaVersion: SCHEMA_VERSION, id,
      lookingFor: p.lookingFor, candidateStatus: p.candidateStatus, source: p.source, sourceDetail: p.sourceDetail || '',
      dateSubmitted: date, receivedBy: p.receivedBy, stage: p.stage, notes: p.notes,
      resumeFile: `resumes/${id}${ext}`, resumeText: p.text,
      parse: p.ocr ? { method: 'ocr', confidence: p.ocr } : { method: 'text', confidence: null },
      createdAt: stamp(p.days), createdBy: p.receivedBy, updatedAt: stamp(p.days), updatedBy: p.receivedBy,
    };
    await store.writeJSON('candidates', `${id}.json`, c);
  }
  for (const m of MEMBERS) {
    const scores = {}, seen = {};
    for (const [i, vals] of Object.entries(m.scores)) {
      scores[ids[i]] = Object.fromEntries(criteria.map((c, k) => [c.key, vals[k]]));
      scores[ids[i]].at = stamp(1);
    }
    ids.forEach((id, i) => { if (i !== 4) seen[id] = stamp(1); });
    await store.writeJSON('_users', `${m.slug}.json`, { name: m.name, slug: m.slug, former: false, createdAt: stamp(60), seen, scores });
  }
}
