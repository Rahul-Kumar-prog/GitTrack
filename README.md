# GitHub Git Tracker — Chrome Extension

Track your GitHub activity on issues and PRs. Stay on top of all your contributions.

---

## What it does

- **Auto-tracks** your activity on GitHub issues and PRs
- **Shows status** — open (green), closed (red), merged (purple)
- **One-click jump** — click any card to open the issue directly
- **Auto-cleans** — remove all closed/merged issues with one button
- **Search & filter** — find comments by repo name, issue title, or content
- **Local storage only** — your data never leaves your browser

---

## How to install (Developer Mode)

1. Open Chrome and go to: `chrome://extensions/`
2. Toggle **Developer mode** ON (top-right corner)
3. Click **"Load unpacked"**
4. Select the `github-tracker` folder (this folder)
5. The extension icon will appear in your Chrome toolbar ✓

---

## How to use

1. Go to any GitHub issue or PR: `github.com/owner/repo/issues/123`
2. Write a comment and submit it
3. Click the extension icon in Chrome toolbar — your comment appears!
4. Click any card to jump straight to that issue
5. Use the **trash icon** to remove closed/merged issues from the list
6. Use the **filter** to show only open, closed, or merged issues

---

## File structure

```
github-tracker/
├── manifest.json        ← Extension config (Chrome reads this)
├── popup.html           ← The UI you see when clicking the icon
├── css/
│   └── popup.css        ← Styling
├── js/
│   ├── content.js       ← Runs on GitHub pages, detects comments
│   ├── background.js    ← Handles storage (service worker)
│   └── popup.js         ← UI logic
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## Publishing to Chrome Web Store (when ready)

1. Zip the entire `github-tracker` folder
2. Go to [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
3. Pay one-time $5 developer fee
4. Upload your zip, fill in description & screenshots
5. Submit for review (usually 1-3 days)

---

## Tech stack

- **Manifest V3** — latest Chrome extension standard
- **Vanilla JavaScript** — no frameworks needed
- **Chrome Storage API** — local storage, no backend required
- **GitHub DOM** — detects comment forms directly on the page

---

## Limitations & notes

- Data is stored **only on this device/browser** (local storage)
- Works on `github.com` — not GitHub Enterprise (can be added)
- Issue status (open/closed/merged) updates when you visit that issue page
- Comments are stored for up to 500 entries, then oldest are dropped
