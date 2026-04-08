MLB Edge Board PWA

What this app does
- MLB-only team selector
- Sortable batting and pitching tables
- Player detail cards
- Favorites
- Model-based projections using current season, prior season, and career data
- Large text slider and high-contrast mode

Important note about iPhone home screen install
A true PWA must be opened from a web address over HTTPS (or localhost). That means the files usually need to be hosted online first.

Fastest way to use it on iPhone
1. Put these files on any simple static host such as GitHub Pages, Netlify, or Cloudflare Pages.
2. Open the hosted web address in Safari on your iPhone.
3. Tap Share.
4. Tap Add to Home Screen.

If you want to preview it on a computer first
1. Put all files in one folder.
2. Run a simple local server from that folder.
   Example with Python:
   python3 -m http.server 8000
3. Open http://localhost:8000 in your browser.

Files included
- index.html
- styles.css
- app.js
- service-worker.js
- manifest.webmanifest
- icons folder
