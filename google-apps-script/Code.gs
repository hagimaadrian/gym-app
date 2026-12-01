/**
 * GYM app – sincronizare cu Google Sheets
 *
 * Instalare (o singura data):
 *  1. script.google.com -> New project (sau Extensii -> Apps Script din tabel). Lipeste tot acest fisier. Salveaza.
 *     SHEET_ID de mai jos = ID-ul tabelului "GYM and Sports" (din adresa lui).
 *  2. Sus, alege functia "setup" si apasa Run. Accepta permisiunile.
 *     In "Execution log" apare codul secret (TOKEN) – il copiezi in aplicatie.
 *  3. Deploy -> New deployment -> tip "Web app":
 *       Execute as: Me   |   Who has access: Anyone
 *     Apasa Deploy si copiaza "Web app URL" in aplicatie (Setari -> Sincronizare).
 *
 * Greutate din Scurtaturi pe iPhone: GET ...exec?token=COD&action=bw&kg=72,5&date=yyyy-MM-dd (sau POST JSON cu aceleasi campuri)
 *   -> foaia App_Greutate_Health; aplicatia o preia la sincronizare.
 *
 * Aplicatia scrie foile: App_Serii, App_Cardio, App_Greutate, App_Sedinte (rescrise la fiecare sincronizare)
 * si App_Backup (copia completa, folosita la "Restaureaza din Sheets"). Celelalte foi nu sunt atinse.
 */

const SHEET_ID = '1AkxibK5BUnNI84OdWJL1TKVzBkePgNZL65E95xI9DUk'; // tabelul GYM and Sports
const TOKEN_KEY = 'GYM_TOKEN';
const book_ = () => SpreadsheetApp.openById(SHEET_ID);
const BACKUP_SHEET = 'App_Backup';
const CHUNK = 40000;

function setup() {
  const props = PropertiesService.getScriptProperties();
  let tok = props.getProperty(TOKEN_KEY);
  if (!tok) { tok = Utilities.getUuid().replace(/-/g, '').slice(0, 12); props.setProperty(TOKEN_KEY, tok); }
  Logger.log('TOKEN pentru aplicatie: ' + tok);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const p = JSON.parse(e.postData.contents);
    checkToken_(p.token);
    const ss = book_();
    if (p.action === 'bw') return json_(addWeight_(ss, p));
    const tables = p.tables || {};
    Object.keys(tables).forEach(name => {
      if (!/^App_/.test(name)) return; // scrie doar in foile aplicatiei
      writeTable_(ss, name, tables[name]);
    });
    if (p.data) writeBackup_(ss, JSON.stringify(p.data));
    return json_({ ok: true, at: new Date().toISOString() });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function doGet(e) {
  try {
    checkToken_(e.parameter.token);
    if (e.parameter.action === 'bw' && e.parameter.kg) { // din Scurtaturi: ...exec?token=..&action=bw&kg=72,5&date=2026-12-01
      const lock = LockService.getScriptLock(); lock.waitLock(20000);
      try { return json_(addWeight_(book_(), e.parameter)); } finally { lock.releaseLock(); }
    }
    if (e.parameter.action === 'bw') return json_({ ok: true, weights: readWeights_() });
    if (e.parameter.action === 'restore') return json_({ ok: true, data: readBackup_() });
    return json_({ ok: true, msg: 'GYM sync activ' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function checkToken_(t) {
  const tok = PropertiesService.getScriptProperties().getProperty(TOKEN_KEY);
  if (!tok) throw new Error('Tokenul nu e setat: ruleaza functia setup() in Apps Script');
  if (t !== tok) throw new Error('Cod secret gresit');
}

const HEALTH_SHEET = 'App_Greutate_Health';
function addWeight_(ss, p) {
  const kg = parseFloat(String(p.kg).replace(',', '.'));
  if (!(kg > 30 && kg < 250)) throw new Error('Greutate invalida: ' + p.kg);
  let date = String(p.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const sh = sheet_(ss, HEALTH_SHEET);
  if (sh.getLastRow() === 0) { sh.appendRow(['Data', 'Greutate (kg)', 'Primit la']); sh.setFrozenRows(1); sh.getRange('A:A').setNumberFormat('@'); }
  const n = sh.getLastRow() - 1;
  const dates = n > 0 ? sh.getRange(2, 1, n, 1).getDisplayValues().map(r => r[0]) : [];
  const i = dates.indexOf(date);
  const row = [date, Math.round(kg * 10) / 10, new Date()];
  if (i >= 0) sh.getRange(i + 2, 1, 1, 3).setValues([row]); else sh.appendRow(row);
  return { ok: true, date: date, kg: row[1] };
}
function readWeights_() {
  const sh = book_().getSheetByName(HEALTH_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues()
    .map(r => ({ date: r[0], kg: parseFloat(String(r[1]).replace(',', '.')) }))
    .filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.kg > 0);
}

function sheet_(ss, name) { return ss.getSheetByName(name) || ss.insertSheet(name); }

function writeTable_(ss, name, rows) {
  const sh = sheet_(ss, name);
  sh.clearContents();
  if (!rows || !rows.length) return;
  const w = Math.max.apply(null, rows.map(r => r.length));
  const data = rows.map(r => { const x = r.slice(); while (x.length < w) x.push(''); return x; });
  sh.getRange(1, 1, data.length, w).setValues(data);
  sh.getRange(1, 1, 1, w).setFontWeight('bold');
  sh.setFrozenRows(1);
}

function writeBackup_(ss, text) {
  const sh = sheet_(ss, BACKUP_SHEET);
  sh.clearContents();
  const parts = [];
  for (let i = 0; i < text.length; i += CHUNK) parts.push(['#' + text.slice(i, i + CHUNK)]); // '#' = Sheets nu interpreteaza bucata ca formula/numar
  sh.getRange(1, 1).setValue('Backup GYM app ' + new Date().toISOString() + ' – nu modifica aceasta foaie');
  if (parts.length) sh.getRange(2, 1, parts.length, 1).setValues(parts);
}

function readBackup_() {
  const sh = book_().getSheetByName(BACKUP_SHEET);
  if (!sh || sh.getLastRow() < 2) return null;
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  return JSON.parse(vals.map(r => String(r[0]).slice(1)).join(''));
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
