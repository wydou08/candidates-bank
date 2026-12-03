# Candidates Bank

A small browser app for recruitment committees: drop in resumes (PDF or scanned images), have them parsed
automatically, and keep every candidate in one searchable, sortable table. Each committee member scores candidates
on their own, and other members' scores stay hidden until you have saved yours, so the person who met a candidate
doesn't sway everyone else.

**[Try the live demo](https://wydou08.github.io/candidates-bank/#demo)**: fictional candidates, works in any modern
browser, nothing is saved.

It needs **no server, no database and no install**. The app is static files you can host anywhere (GitHub Pages
works). All candidate data lives in a folder **you** choose, so it never leaves your own storage.

![Candidates Bank: the candidate table, in demo mode](docs/screenshot.png)

## Features

- **Parse resumes in the browser.** Text PDFs are read with PDF.js; scanned PDFs and photos fall back to OCR with
  Tesseract.js (English and French by default: change `OCR_LANGS` in `js/parse.js`). Name, email, phone, links, school, program, graduation year and skills are filled in for you to
  check against the original, which is shown beside the form.
- **One table for everything.** Search across names, schools, skills and the full resume text; filter by source,
  stage or internship vs. full-time; sort any column.
- **Blind scoring.** 4 criteria from 1 to 5 stars, with anchors for each level. Other members' scores are
  revealed only after you score.
- **Unseen tracking.** Each member sees their own unseen candidates in bold.
- **Duplicate warning** when a name or email already exists, including in the archive.
- **Batch import.** Drop a stack of files; source, date and "received by" carry over to the next file.
- **Retention built in.** Candidates move to an archive after 12 months and are deleted after 24 (both
  configurable), resume file included. A privacy page explains this to your team.

## Quick start

1. **Create an empty data folder** your team can all reach: a synced SharePoint, OneDrive, Google Drive or Dropbox
   folder, or simply a local folder if you're on your own. The first person to open it sets up the bank there;
   everyone else then opens the same folder.
2. **Host the app.** Fork this repo and turn on GitHub Pages (Settings → Pages → Deploy from branch). Or run it
   locally with any static server, for example `python3 -m http.server` in the repo folder, then open
   `http://localhost:8000`.
3. **Open it in Chrome or Edge**, click **Choose data folder**, allow editing, then pick your name (or add
   yourself under "I'm new"). The app creates everything else it needs in the folder.

> Real use needs the browser's File System Access API: Chrome and Edge have it; in Brave, enable
> `brave://flags/#file-system-access-api`. Firefox and Safari don't support it yet, but they can run the demo.

## Make it yours

Everything you'd want to change is in `js/schema.js`:

| Setting | What it controls |
|---|---|
| `APP` | Title, subtitle, footer text and the privacy contact shown on the privacy page |
| `RETENTION` | Months before archiving, and months in the archive before deletion |
| `SOURCES` | Where a resume came from (paper, career fair, referral…) |
| `LOOKING_FOR`, `CANDIDATE_STATUS`, `STAGES` | The dropdown lists |
| `CRITERIA` | Scoring criteria, with the description shown for 1, 3 and 5 stars |

To show a logo, add `assets/logo.png`. It's hidden automatically when the file is missing.

## What goes in the data folder

| Folder | Contents |
|---|---|
| `candidates/` | One `.json` file per active candidate |
| `resumes/` | The original resume files (PDF, JPG, PNG) |
| `archive/` | Archived candidates (one `.json` each) |
| `_users/` | One file per member: which candidates they've seen, and their scores |

The `demo/` folder in this repo holds the fictional resumes used by the demo. Every name, email and phone number in
it is made up.

Everything is plain JSON, so your data is never locked into this app. Don't edit the files by hand while people are
using it; the app checks for conflicting edits when you save.

## Privacy

Resumes are parsed entirely in the browser: no resume content is sent to any outside service. The only network
requests download the reading libraries (PDF.js and Tesseract.js) from a public CDN. The footer's **Privacy & retention** page explains to your
team how candidate data is stored, who can see it, how long it is kept and how candidates can have it removed. Make
it yours in `js/schema.js`:

- `privacyContact`: who to contact (required before real use).
- `privacyLaws`: the laws you follow, e.g. `'GDPR'` or `'PIPEDA and Québec\'s Law 25'`.
- `privacyPage`: point to your own statement instead, e.g. `'privacy.html'` (a fragment of HTML in this repo).

The built-in page describes how the app is set up; it isn't legal advice, so check it with your own privacy office.

## Credits

Inspired by the resume parser in [OpenResume](https://github.com/xitanggg/open-resume) by Xitang Zhao. This project
is a separate implementation and shares no code with it. Built with [PDF.js](https://mozilla.github.io/pdf.js/) and
[Tesseract.js](https://tesseract.projectnaptha.com/).

## License

[MIT](LICENSE)
