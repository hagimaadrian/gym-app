# GYM – jurnal de antrenament

Aplicație web (PWA) pentru iPhone: merge offline, datele stau pe telefon și se copiază în Google Sheets.

## Instalare pe iPhone
1. Deschide în **Safari** adresa aplicației (GitHub Pages).
2. Butonul Share → **Adaugă pe ecranul principal**.

## Ce face
- **Azi**: ciclul, săptămâna și faza (Încălzire → Încărcare progresivă → MAX → Deload), exercițiile zilei cu variante de rezervă, 5 serii de lucru cu greutatea recomandată (încălzirea doar ca reper), cronometru de pauză, cronometru de ședință (vizibil mereu sus), verdict „prea greu / prea ușor”, total pe zi și comparații.
- **Progres**: 1RM estimat și volum în timp, recorduri, comparații pe sesiune / săptămână / ciclu / an, serii grele pe grupă musculară, istoric.
- **Obiective**: progres spre țintă (kg fix sau × greutatea corporală) și termen estimat; jurnal de greutate corporală.
- **Setări**: cicluri, exerciții și 1RM de pornire, sincronizare Google Sheets, copie de siguranță.

## Formule
- 1RM estimat = media Epley și Brzycki, din serii de max. 10 repetări, cu repetări efective = repetări + RIR.
- Greutatea recomandată = 1RM × procentul pentru (repetări țintă + RIR țintă), rotunjit la 2,5 kg (bară/aparat) sau 2 kg (gantere).
- Deload = 50% din 1RM.
- Volum = kg × repetări (la gantere × 2).

## Sincronizare Google Sheets
Vezi instrucțiunile din `google-apps-script/Code.gs`.
