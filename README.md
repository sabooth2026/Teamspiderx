# Team SPIDERx website

Static site for teamspiderx.com, hosted on GitHub Pages.

## Structure

- `index.html`: homepage
- `css/style.css`: all styles (colors live at the top under `:root`)
- `images/`: photos. Until a file exists, its spot shows as a dark tile.
  - `hero.jpg`: big top photo (landscape, ~2400px wide)
  - `elite.jpg`, `program.jpg`: program cards
  - `athletes/<first-last>.jpg`: Team USA portraits (portrait, 4:5)
  - `results/result-1.jpg` … `result-3.jpg`: podium photos (16:10)
  - `cards/card-1.jpg` … `card-3.jpg`: Archémon card images
- `CNAME`: custom domain for GitHub Pages

Keep photos under ~400 KB each (resize to 2000px or less on the long side).

## Publishing

Repo **Settings → Pages**: Source = "Deploy from a branch", Branch = `main`, folder `/ (root)`.
Custom domain: `teamspiderx.com`, then tick **Enforce HTTPS**.

DNS at the domain registrar:
- `A` records for `@`: 185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153
- `CNAME` for `www`: `sabooth2026.github.io`
