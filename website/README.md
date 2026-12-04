# Norman Road Priorities: website for the judges

Two pages, plain files, no build step:

| File | What it is |
|---|---|
| `index.html` | **Map (home page)**: pick a question (top combined rank, highest V/C, most collisions, each ward's #1, look up a segment) and the map answers it. A **Data** switch picks Highest or Recent counts; on phones the options sit in a drawer over the map |
| `overview.html` | Overview: key numbers, each person's finding (Q1–Q5), each ward's #1 priority, and the Highest vs. recent-data comparison |
| `advanced.html` | Advanced map, linked from the home page and overview: congestion, crashes or ward priority; Highest or Recent counts; crash heat map, satellite, ward picker, road search, top-20 lists, year-by-year details |

## Hosting

Upload the whole `website/` folder to any web server and open `index.html` (the map). Nothing else to install.
The light-gray and satellite backgrounds load from Esri (no API key needed), so viewers need an internet connection.
The pages also work opened straight from disk (double-click `index.html`).

Links can open either map at a spot: `index.html#ward=5` (a ward), `index.html#seg=12` (one segment), `index.html#road=Flood` (a search); the same work on `advanced.html`. The home map also takes `#top`, `#crowd`, `#crash`, `#ward` and `#search`, and the phone's Back button steps back through its screens.

## QR code on the title slide

The deck's QR code points to a placeholder address. Once the site has its real address, run from the repository folder:

```bash
pip install segno
python3 website/tools/make_qr.py https://YOUR-ADDRESS/ --deck MIS3213_FS26_Group101.pptx
```

That rewrites `website/assets/qr-code.png` and swaps the picture on slide 1 of the deck.

## Updating the data

`data/site-data.js` is generated; do not edit it by hand. It comes from the group's master notebook
(`tools/source/UpdatedData_Q1-5_Group101.ipynb`, the one behind `Norman_Priority_Rankings.xlsx` and the slides) run on the raw
files in the repository folder, with the group's checked lane counts (`tools/source/lanes_lookup.csv`):

```bash
python3 website/tools/build_data.py
```

Needs Python with pandas, geopandas, openpyxl, matplotlib and seaborn. The overview page computes its numbers from this file, so
it updates on its own.

Both maps share the Highest/Recent choice (saved in the browser), so switching on one carries over to the other. The **Recent** view uses the FY25 and FY26 counts and the crashes since July 1, 2024, ranked with the group's own ranking function.
Roads with no count in those two years are shown dashed and are not ranked in that view.

## Credits

Map library: [Leaflet](https://leafletjs.com) and [Leaflet.heat](https://github.com/Leaflet/Leaflet.heat) (in `vendor/`, with their licenses).
Map tiles and imagery © Esri (Esri, HERE, Garmin, © OpenStreetMap contributors).
