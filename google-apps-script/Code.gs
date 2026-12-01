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
