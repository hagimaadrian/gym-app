# Note pentru modificări

- Aplicație statică (HTML/CSS/JS vanilla, fără build), publicată cu GitHub Pages din ramura `main`.
- La **orice** modificare a fișierelor publicate, crește `APP_VERSION` în `app.js` și `CACHE` în `sw.js` (altfel telefonul păstrează versiunea veche din cache).
- Datele utilizatorului stau în `localStorage` (cheia `gymapp.v1`). Nu schimba forma datelor fără migrare.
- Valorile scrise în Google Sheets (nume exerciții, faze, tipuri) sunt fără diacritice.
- Interfața e în română.
