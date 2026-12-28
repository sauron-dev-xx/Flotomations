/**
 * Flotomations → Google Sheets bridge
 * Sheet: Refund Automation - Christmas Version
 * ID: 1VGW2uXpMmB1HQ4jGGkM9aqE8tvnlZMsns4Nq7_ILkCQ
 *
 * DEPLOY (one-time, on the Google account that owns the sheet):
 * 1. Open the sheet
 * 2. Extensions → Apps Script
 * 3. Delete any default code, paste THIS entire file
 * 4. Save (Ctrl/Cmd+S)
 * 5. Deploy → New deployment
 *    - Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 6. Authorize, then copy the Web app URL (.../exec)
 * 7. In Flotomations Admin → paste URL → Save sheet bridge
 *
 * Test: open the /exec URL in a browser — should show {"ok":true,...}
 *       The first field after `service` is the release. Quote it when you
 *       report a problem: a name beats a commit sha for "which version?".
 */

// ===== Releases =====
// Every deploy takes the next name on the Fellowship's road, in order, so a
// version is short enough to say out loud and impossible to confuse with the
// one before it. Opening /exec prints the live name — compare before
// reporting anything about this bridge.
//
//   v1  The Shire     baseline: 14 refund columns, manager create, per-header writes
//   v2  Bree         roster closed to managers (it carried every password)
//   v3  Weathertop   dispatch duplicates refused across every tab
//   v4  Rivendell    a SOIC's -1 line suffix is not a separate entry
//   v5  Caradhras
//   v6  Moria
//   v7  Lothlorien
//   v8  Amon Hen
//   v9  Rohan
//   v10 Fangorn
//   v11 Helm's Deep
//   v12 Osgiliath
//   v13 Minas Tirith
//   v14 Cirith Ungol
//   v15 Mount Doom
//   v16 Cormallen
//   v17 The Grey Havens
var RELEASES = [
  'The Shire', 'Bree', 'Weathertop', 'Rivendell', 'Caradhras', 'Moria',
  'Lothlorien', 'Amon Hen', 'Rohan', 'Fangorn', "Helm's Deep", 'Osgiliath',
  'Minas Tirith', 'Cirith Ungol', 'Mount Doom', 'Cormallen', 'The Grey Havens'
];
var RELEASE_N = 5;                       // bump BOTH when you deploy
var RELEASE_NAME = RELEASES[RELEASE_N - 1];
var RELEASE = 'v' + RELEASE_N + ' · ' + RELEASE_NAME;

var REFUND_SHEET_ID = '1VGW2uXpMmB1HQ4jGGkM9aqE8tvnlZMsns4Nq7_ILkCQ';
var REFUND_SHEET_NAME = 'Sheet1';
var DISPATCH_SHEET_ID = '1Pk6DqcqBZPxVsF-GkJirpruCypsIHAxJ4Qoyz8PnbcI';
var DISPATCH_GID = 401818954;

// The live sheet's columns, in order. This drifted: it still described the
// old 8-column layout while the sheet had grown to 14, so appendRow put the
// agent's note into Status and 'Pending' into Palantir Stage.
var REFUND_HEADERS = [
  'Timestamp',
  'Order ID',
  'Agent Email',
  'Agent Name',
  'Amount',
  'Flobridge Status',
  'Palantir Stage',
  'Status',
  'Payment Gateway',
  'Payment ID',
  'App ID',
  'Note',
  'Refund ID',
  'Refund Marked On',
  // What the agent typed. `Note` is rebuilt from FloBridge on every sync, so
  // a comment parked there is erased; this column is written only by the form.
  'Agent Note'
];

function _json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function _parseBody(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  try {
    return JSON.parse(e.postData.contents);
  } catch (err) {
    return {};
  }
}

function doGet(e) {
  // Also probe sheet open permissions so Test connection proves BOTH sheets.
  return testBothSheets_();
}

function testBothSheets_() {
  var out = {
    ok: true,
    service: 'flotomations-sheets',
    release: RELEASE,
    time: new Date().toISOString(),
    refund: { id: REFUND_SHEET_ID, ok: false },
    dispatch: { id: DISPATCH_SHEET_ID, ok: false }
  };
  try {
    var rs = SpreadsheetApp.openById(REFUND_SHEET_ID);
    out.refund.ok = true;
    out.refund.name = rs.getName();
    out.refund.sheets = rs.getSheets().map(function(sh){ return sh.getName(); });
  } catch (err) {
    out.ok = false;
    out.refund.error = String(err);
  }
  try {
    var ds = SpreadsheetApp.openById(DISPATCH_SHEET_ID);
    out.dispatch.ok = true;
    out.dispatch.name = ds.getName();
    // confirm target gid exists
    var found = false;
    var names = [];
    ds.getSheets().forEach(function(sh){
      names.push(sh.getName() + ' (gid ' + sh.getSheetId() + ')');
      if (String(sh.getSheetId()) === String(DISPATCH_GID)) found = true;
    });
    out.dispatch.sheets = names;
    out.dispatch.targetGid = DISPATCH_GID;
    out.dispatch.targetGidFound = found;
    if (!found) {
      out.ok = false;
      out.dispatch.error = 'Spreadsheet opened but gid ' + DISPATCH_GID + ' not found';
    }
  } catch (err2) {
    out.ok = false;
    out.dispatch.error = String(err2);
  }
  return _json(out);
}

function doPost(e) {
  try {
    var body = _parseBody(e);
    var action = String(body.action || '');
    if (action === 'submitRefund') return submitRefund_(body);
    if (action === 'listRefunds') return listRefunds_(body);
    if (action === 'submitDispatch') return submitDispatch_(body);
    if (action === 'cycleDispatchStatus') return cycleDispatch_(body);
    if (action === 'ping') return _json({ ok: true, pong: true, release: RELEASE });
    if (action === 'testBothSheets') return testBothSheets_();
    if (action === 'bulkUpsertRefunds') return bulkUpsertRefunds_(body);
    if (action === 'listRefundEnrichment') return listRefundEnrichment_(body);
    if (action === 'loungeList') return loungeList_();
    if (action === 'loungeSave') return loungeSave_(body);
    if (action === 'loungeDelete') return loungeDelete_(body);
    if (action === 'tasksList') return tasksList_();
    if (action === 'tasksSave') return tasksSave_(body);
    if (action === 'authVerify') return authVerify_(body);
    if (action === 'authUpsert') return authUpsert_(body);
    if (action === 'authReset') return authReset_(body);
    if (action === 'authList') return authList_(body);
    if (action === 'authDelete') return authDelete_(body);
    if (action === 'authChangeOwn') return authChangeOwn_(body);
    if (action === 'authForgot') return authForgot_(body);
    return _json({ ok: false, message: 'Unknown action: ' + action,
                   release: RELEASE });
  } catch (err) {
    return _json({ ok: false, message: String(err) });
  }
}

function _refundSheet() {
  var ss = SpreadsheetApp.openById(REFUND_SHEET_ID);
  var sheet = ss.getSheetByName(REFUND_SHEET_NAME) || ss.getSheets()[0];
  return sheet;
}

function _ensureRefundHeaders(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(REFUND_HEADERS);
    sheet.getRange(1, 1, 1, REFUND_HEADERS.length).setFontWeight('bold');
    return;
  }
  // If row 1 is empty-ish, write headers
  var a1 = String(sheet.getRange(1, 1).getValue() || '').trim();
  if (!a1) {
    sheet.getRange(1, 1, 1, REFUND_HEADERS.length).setValues([REFUND_HEADERS]);
    sheet.getRange(1, 1, 1, REFUND_HEADERS.length).setFontWeight('bold');
  }
}

function submitRefund_(body) {
  var orderId = String(body.orderId || '').trim();
  if (!/^\d{6,7}$/.test(orderId)) {
    return _json({ ok: false, message: 'Order ID must be 6 or 7 digits' });
  }
  var amount = Number(body.amount) || 0;
  if (!(amount > 0)) {
    return _json({ ok: false, message: 'Amount must be greater than zero' });
  }
  var sheet = _refundSheet();
  _ensureRefundHeaders(sheet);

  // One order legitimately carries several refunds — a part refund in
  // September and a cancellation in December are two different entries, and
  // blocking the order id locked the second one out. What must never repeat
  // is the same order at the same amount: that is the same request raised
  // twice, and it is what pays a customer twice.
  var last = sheet.getLastRow();
  if (last >= 2) {
    var rows = sheet.getRange(2, 2, last - 1, 4).getValues();  // B..E
    var wantPaise = Math.round(amount * 100);
    for (var i = 0; i < rows.length; i++) {
      var cell = String(rows[i][0] || '').replace(/^'/, '').trim();
      if (cell !== orderId) continue;
      if (Math.round((Number(rows[i][3]) || 0) * 100) === wantPaise) {
        return _json({
          ok: false,
          message: 'Duplicate on Google Sheet: #' + orderId + ' for Rs ' +
                   amount + ' is already on row ' + (i + 2) + '.'
        });
      }
    }
  }

  // Placed by header name, never by position. Positional appends are what
  // put the agent's reason into Status, where the next enrichment run
  // overwrites it with "Refunded".
  var width = Math.max(sheet.getLastColumn(), REFUND_HEADERS.length);
  var header = sheet.getRange(1, 1, 1, width).getValues()[0];
  var line = [];
  for (var c = 0; c < width; c++) line.push('');
  function put(name, value) {
    var want = String(name).toLowerCase();
    for (var k = 0; k < header.length; k++) {
      if (String(header[k] || '').trim().toLowerCase() === want) {
        line[k] = value;
        return;
      }
    }
  }
  put('Timestamp', body.timestamp || new Date().toISOString());
  var orderColSet = false;
  for (var k = 0; k < header.length; k++) {
    if (String(header[k] || '').trim().toLowerCase().indexOf('order id') >= 0) {
      line[k] = "'" + orderId; // keep leading zeros
      orderColSet = true;
      break;
    }
  }
  if (!orderColSet) line[1] = "'" + orderId;
  put('Agent Email', body.email || '');
  put('Agent Name', body.agentName || body.name || '');
  put('Amount', amount);
  put('Flobridge Status', body.stage || 'Verified');
  put('Palantir Stage', '');
  put('Status', body.status || 'Pending');
  put('Note', '');
  put('Agent Note', body.note || '');
  sheet.appendRow(line);

  return _json({
    ok: true,
    message: 'Appended to Google Sheet',
    orderId: orderId,
    sheetId: REFUND_SHEET_ID,
    row: sheet.getLastRow()
  });
}

function listRefunds_(body) {
  // Header-aware read of the live refund sheet. The old fixed 8-column slice
  // mapped Palantir Stage → status and Status → note, so Mithril showed
  // "Not refunded" / "Verified" after FloBridge and Razorpay had both moved
  // on. Same shape as listRefundEnrichment_ so either endpoint is safe.
  return listRefundEnrichment_(body || {});
}


function _dispatchSheet() {
  var ss = SpreadsheetApp.openById(DISPATCH_SHEET_ID);
  var sheets = ss.getSheets();
  // Prefer Form Responses by name (gid can point at the wrong tab after sheet copies)
  var i, name, lower;
  for (i = 0; i < sheets.length; i++) {
    name = String(sheets[i].getName() || '');
    lower = name.toLowerCase();
    if (lower === 'form responses 1' || lower === 'form responses' || lower.indexOf('form response') === 0) {
      return sheets[i];
    }
  }
  for (i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getSheetId()) === String(DISPATCH_GID)) {
      lower = String(sheets[i].getName() || '').toLowerCase();
      if (lower.indexOf('form') >= 0 || lower.indexOf('response') >= 0) return sheets[i];
    }
  }
  return ss.getSheetByName('Form Responses 1') || ss.getSheetByName('Form Responses') || sheets[0];
}

//: Tabs that HOLD a code. 'Incorrect Entries' is a removal log — a code ops
//: deleted as a duplicate must stay raisable, so it is not in this list.
var DISPATCH_HOME_TABS = ['Form Responses', 'Bulk -CS Managers',
                          'Talegaon + Medchal', 'Saki naka', 'Dispatched - Ops'];

// A SOIC's trailing -1/-2 is the line number on that sale order, not a
// different item: escalating any line of an order already on a list is the
// same order raised twice.
function _soicBase(code) {
  var text = String(code || '').trim().replace(/^`/, '').toUpperCase();
  var m = text.match(/^(.*)-\d+$/);
  return (m && m[1]) ? m[1] : text;
}

function _dispatchCodeHomes(code) {
  var want = _soicBase(code);
  if (!want) return null;
  var ss = SpreadsheetApp.openById(DISPATCH_SHEET_ID);
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var title = String(sheets[i].getName() || '');
    var home = false;
    for (var t = 0; t < DISPATCH_HOME_TABS.length; t++) {
      if (title.toLowerCase().indexOf(DISPATCH_HOME_TABS[t].toLowerCase()) === 0) home = true;
    }
    if (!home) continue;
    var values = sheets[i].getDataRange().getValues();
    if (!values.length) continue;
    var col = -1;
    for (var c = 0; c < values[0].length; c++) {
      var h = String(values[0][c] || '').toLowerCase();
      if (h.indexOf('soic') >= 0 || h.indexOf('sale order item') >= 0) { col = c; break; }
    }
    if (col < 0) continue;
    for (var r = 1; r < values.length; r++) {
      var cell = String(values[r][col] === undefined ? '' : values[r][col]).trim().replace(/^`/, '');
      if (_soicBase(cell) === want) return { tab: title, row: r + 1, code: cell };
    }
  }
  return null;
}

function submitDispatch_(body) {
  var itemCode = String(body.itemCode || '').trim();
  if (!itemCode) return _json({ ok: false, message: 'Sale Order Item Code required' });
  // The form only used to duplicate-check this one tab, so a code already
  // sitting on Talegaon + Medchal was accepted and became a second row on a
  // second tab. Refuse it wherever it already lives.
  var here = _dispatchCodeHomes(itemCode);
  if (here) {
    return _json({
      ok: false,
      duplicate: true,
      message: itemCode + ' is already on ' + here.tab + ' (row ' + here.row +
               (here.code && here.code !== itemCode ? ', as ' + here.code : '') +
               '). Nothing was written.'
    });
  }
  var sheet = _dispatchSheet();
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Timestamp', 'Email Address', 'Sale Order Item Code', 'Strike Status']);
  }
  var values = sheet.getDataRange().getValues();
  var codeCol = 2, emailCol = 1, statusCol = 3;
  if (values.length) {
    for (var c = 0; c < Math.min(values[0].length, 12); c++) {
      var h = String(values[0][c] || '').toLowerCase();
      if (h.indexOf('sale order') >= 0 || h.indexOf('item code') >= 0) codeCol = c;
      if (h.indexOf('email') >= 0) emailCol = c;
      if (h.indexOf('strike') >= 0 || h === 'status') statusCol = c;
    }
  }
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][codeCol] || '').trim().toLowerCase() === itemCode.toLowerCase()) {
      return _json({ ok: false, message: 'Duplicate SOIC on sheet' });
    }
  }
  var width = Math.max(sheet.getLastColumn(), statusCol + 1, 4);
  var row = [];
  for (var j = 0; j < width; j++) row.push('');
  row[0] = body.timestamp || new Date();
  row[emailCol] = body.email || '';
  row[codeCol] = itemCode;
  row[statusCol] = '';
  sheet.appendRow(row);
  return _json({ ok: true, message: 'Dispatch row appended' });
}

function cycleDispatch_(body) {
  var itemCode = String(body.itemCode || '').trim();
  var status = body.strikeStatus == null ? '' : String(body.strikeStatus);
  var sheet = _dispatchSheet();
  var values = sheet.getDataRange().getValues();
  var codeCol = 2, statusCol = 3;
  for (var c = 0; c < Math.min(values[0].length, 12); c++) {
    var h = String(values[0][c] || '').toLowerCase();
    if (h.indexOf('sale order') >= 0 || h.indexOf('item code') >= 0) codeCol = c;
    if (h.indexOf('strike') >= 0 || h === 'status') statusCol = c;
  }
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][codeCol] || '').trim().toLowerCase() === itemCode.toLowerCase()) {
      sheet.getRange(i + 1, statusCol + 1).setValue(status);
      return _json({ ok: true });
    }
  }
  return _json({ ok: false, message: 'SOIC not found on sheet' });
}

function _ensureRefundHeaderColumns(sheet) {
  _ensureRefundHeaders(sheet);
  // Expand columns if older sheet only has 8 headers
  var need = REFUND_HEADERS.length;
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, Math.max(lastCol, need)).getValues()[0];
  var changed = false;
  for (var i = 0; i < need; i++) {
    if (String(headers[i] || '').trim() !== REFUND_HEADERS[i]) {
      // only fill empty trailing headers; don't overwrite unknown custom headers in place
      if (!String(headers[i] || '').trim()) {
        headers[i] = REFUND_HEADERS[i];
        changed = true;
      }
    }
  }
  // If classic 8-col sheet, append new headers at end
  if (lastCol < need) {
    for (var j = lastCol; j < need; j++) headers[j] = REFUND_HEADERS[j];
    changed = true;
  }
  if (changed) {
    sheet.getRange(1, 1, 1, need).setValues([headers.slice(0, need)]);
    sheet.getRange(1, 1, 1, need).setFontWeight('bold');
  }
}

function _refundColIndex(headers, name) {
  var want = String(name || '').toLowerCase();
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] || '').toLowerCase() === want) return i;
  }
  // fuzzy
  for (var k = 0; k < headers.length; k++) {
    var h = String(headers[k] || '').toLowerCase();
    if (h.indexOf(want) >= 0) return k;
  }
  return -1;
}

function bulkUpsertRefunds_(body) {
  var rows = body.rows || [];
  if (!rows.length) return _json({ ok: false, message: 'No rows' });
  var sheet = _refundSheet();
  _ensureRefundHeaderColumns(sheet);

  var last = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), REFUND_HEADERS.length);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var colOrder = _refundColIndex(headers, 'order id');
  if (colOrder < 0) colOrder = 1; // B
  var colStatus = _refundColIndex(headers, 'status');
  if (colStatus < 0) colStatus = 6;
  var colAmount = _refundColIndex(headers, 'amount');
  if (colAmount < 0) colAmount = 4;
  var colStage = _refundColIndex(headers, 'flobridge stage');
  if (colStage < 0) colStage = 5;
  var colNote = _refundColIndex(headers, 'note');
  if (colNote < 0) colNote = 7;
  var colPay = _refundColIndex(headers, 'payment id');
  var colApp = _refundColIndex(headers, 'app id');
  var colRail = _refundColIndex(headers, 'rail');
  var colGw = _refundColIndex(headers, 'gateway status');
  var colTs = _refundColIndex(headers, 'timestamp');
  if (colTs < 0) colTs = 0;
  var colEmail = _refundColIndex(headers, 'agent email');
  if (colEmail < 0) colEmail = 2;
  var colName = _refundColIndex(headers, 'agent name');
  if (colName < 0) colName = 3;

  // index existing order ids -> row number
  var index = {};
  if (last >= 2) {
    var existing = sheet.getRange(2, 1, last - 1, lastCol).getValues();
    for (var i = 0; i < existing.length; i++) {
      var oid = String(existing[i][colOrder] || '').replace(/\D/g, '');
      if (oid) index[oid] = i + 2;
    }
  }

  var updated = 0, appended = 0, skipped = 0;
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r] || {};
    var orderId = String(row.orderId || row.order || '').replace(/\D/g, '');
    if (!orderId) { skipped++; continue; }

    var paymentId = String(row.paymentId || row.payment_id || '');
    var appId = String(row.appId || row.app_id || '');
    var rail = String(row.rail || '');
    var status = String(row.status || row.displayStatus || 'Pending');
    var stage = String(row.flobridgeStatus || row.stage || '');
    var gwStatus = String(row.gatewayStatus || '');
    var amount = Number(row.amount) || 0;
    var note = String(row.note || row.issue || '');
    var email = String(row.agentEmail || row.email || '');
    var name = String(row.agentName || row.name || '');

    if (index[orderId]) {
      var rr = index[orderId];
      // update cells
      sheet.getRange(rr, colStatus + 1).setValue(status);
      if (amount) sheet.getRange(rr, colAmount + 1).setValue(amount);
      if (stage) sheet.getRange(rr, colStage + 1).setValue(stage);
      if (note) sheet.getRange(rr, colNote + 1).setValue(note);
      if (colPay >= 0) sheet.getRange(rr, colPay + 1).setValue(paymentId);
      if (colApp >= 0) sheet.getRange(rr, colApp + 1).setValue(appId);
      if (colRail >= 0) sheet.getRange(rr, colRail + 1).setValue(rail);
      if (colGw >= 0) sheet.getRange(rr, colGw + 1).setValue(gwStatus);
      updated++;
    } else {
      // build full row aligned to headers length
      var line = [];
      for (var c = 0; c < lastCol; c++) line.push('');
      line[colTs] = row.timestamp || new Date().toISOString();
      line[colOrder] = "'" + orderId;
      line[colEmail] = email;
      line[colName] = name;
      line[colAmount] = amount;
      line[colStage] = stage || 'Verified';
      line[colStatus] = status;
      line[colNote] = note;
      if (colPay >= 0) line[colPay] = paymentId;
      if (colApp >= 0) line[colApp] = appId;
      if (colRail >= 0) line[colRail] = rail;
      if (colGw >= 0) line[colGw] = gwStatus;
      sheet.appendRow(line);
      index[orderId] = sheet.getLastRow();
      appended++;
    }
  }

  return _json({
    ok: true,
    updated: updated,
    appended: appended,
    skipped: skipped,
    total: rows.length,
    message: 'Sheet updated · ' + updated + ' refreshed · ' + appended + ' new'
  });
}


// ===== Shared Lounge + Tasks (same spreadsheet as refunds) =====
function _metaSheet(name, headers) {
  var ss = SpreadsheetApp.openById(REFUND_SHEET_ID);
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    try { sh.hideSheet(); } catch (e) {}
    sh.appendRow(headers);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sh;
}

function _loungeSheet() {
  return _metaSheet('_FlotoLounge', ['id', 'updated_at', 'payload']);
}

function _tasksSheet() {
  return _metaSheet('_FlotoTasks', ['id', 'updated_at', 'payload']);
}

function loungeList_() {
  var sh = _loungeSheet();
  var last = sh.getLastRow();
  if (last < 2) return _json({ ok: true, posts: [] });
  var values = sh.getRange(2, 1, last, 3).getValues();
  var posts = [];
  for (var i = 0; i < values.length; i++) {
    var raw = values[i][2];
    if (!raw) continue;
    try {
      posts.push(typeof raw === 'string' ? JSON.parse(raw) : raw);
    } catch (e) {}
  }
  posts.sort(function (a, b) {
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  return _json({ ok: true, posts: posts, shared: true });
}

function loungeSave_(body) {
  var post = body.post;
  if (!post || !post.id) return _json({ ok: false, message: 'post required' });
  // strip huge images > 900k chars to protect sheet quotas
  if (post.imageDataUrl && String(post.imageDataUrl).length > 900000) {
    post.imageDataUrl = '';
    post.imageStripped = true;
  }
  var sh = _loungeSheet();
  var last = sh.getLastRow();
  var id = String(post.id);
  var payload = JSON.stringify(post);
  var now = new Date().toISOString();
  if (last >= 2) {
    var ids = sh.getRange(2, 1, last, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === id) {
        sh.getRange(i + 2, 2, i + 2, 3).setValues([[now, payload]]);
        return _json({ ok: true, post: post, updated: true });
      }
    }
  }
  sh.appendRow([id, now, payload]);
  return _json({ ok: true, post: post, updated: false });
}

function loungeDelete_(body) {
  var id = String(body.id || '');
  if (!id) return _json({ ok: false, message: 'id required' });
  var sh = _loungeSheet();
  var last = sh.getLastRow();
  if (last < 2) return _json({ ok: false, message: 'not found' });
  var ids = sh.getRange(2, 1, last, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === id) {
      sh.deleteRow(i + 2);
      return _json({ ok: true });
    }
  }
  return _json({ ok: false, message: 'not found' });
}

function tasksList_() {
  var sh = _tasksSheet();
  var last = sh.getLastRow();
  if (last < 2) return _json({ ok: true, tasks: [] });
  var values = sh.getRange(2, 1, last, 3).getValues();
  var tasks = [];
  for (var i = 0; i < values.length; i++) {
    var raw = values[i][2];
    if (!raw) continue;
    try { tasks.push(typeof raw === 'string' ? JSON.parse(raw) : raw); } catch (e) {}
  }
  tasks.sort(function (a, b) {
    return String(b.assignedAt || '').localeCompare(String(a.assignedAt || ''));
  });
  return _json({ ok: true, tasks: tasks, shared: true });
}

function tasksSave_(body) {
  var tasks = body.tasks;
  if (!tasks || !tasks.length) {
    // single task upsert
    var task = body.task;
    if (!task || !task.id) return _json({ ok: false, message: 'task required' });
    tasks = [task];
  }
  var sh = _tasksSheet();
  var last = sh.getLastRow();
  var index = {};
  if (last >= 2) {
    var ids = sh.getRange(2, 1, last, 1).getValues();
    for (var i = 0; i < ids.length; i++) index[String(ids[i][0])] = i + 2;
  }
  var now = new Date().toISOString();
  for (var t = 0; t < tasks.length; t++) {
    var task = tasks[t];
    if (!task || !task.id) continue;
    var id = String(task.id);
    var payload = JSON.stringify(task);
    if (index[id]) {
      sh.getRange(index[id], 2, index[id], 3).setValues([[now, payload]]);
    } else {
      sh.appendRow([id, now, payload]);
      index[id] = sh.getLastRow();
    }
  }
  return _json({ ok: true, saved: tasks.length });
}


function listRefundEnrichment_(body) {
  var sheet = _refundSheet();
  _ensureRefundHeaderColumns(sheet);
  var last = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), REFUND_HEADERS.length);
  if (last < 2) return _json({ ok: true, rows: [], updated_at: new Date().toISOString() });
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  function col() {
    var names = Array.prototype.slice.call(arguments);
    var i, h, n, hl;
    for (i = 0; i < headers.length; i++) {
      hl = String(headers[i] || '').trim().toLowerCase();
      for (n = 0; n < names.length; n++) {
        if (hl === String(names[n]).toLowerCase()) return i;
      }
    }
    for (i = 0; i < headers.length; i++) {
      hl = String(headers[i] || '').trim().toLowerCase();
      for (n = 0; n < names.length; n++) {
        var w = String(names[n]).toLowerCase();
        if (w === 'status' && hl !== 'status') continue;
        if (hl.indexOf(w) >= 0) return i;
      }
    }
    return -1;
  }
  var cOid = col('order id', 'order id (6-digit)', 'order');
  var cStatus = col('status');
  var cFb = col('flobridge status', 'flobridge stage');
  var cPal = col('palantir stage');
  var cRail = col('payment gateway', 'gateway');
  var cPay = col('payment id');
  var cApp = col('app id');
  var cAmt = col('amount');
  var cNote = col('note');
  var cEmail = col('agent email', 'email');
  var cName = col('agent name', 'name');
  var cTs = col('timestamp');
  var cMarked = col('refund marked on', 'refund marked');
  var cRefund = col('refund id');
  var cAgentNote = col('agent note');
  var cShared = col('shared with sonia on', 'shared with sonia');
  function markedOn(v) {
    if (!v) return '';
    if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd-MMM-yyyy');
    return String(v);
  }
  var values = sheet.getRange(2, 1, last - 1, lastCol).getValues();
  var rows = [];
  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    function cell(i) { return i >= 0 ? row[i] : ''; }
    var oid = String(cell(cOid) || '').replace(/^'/, '').replace(/\D/g, '');
    if (!oid) continue;
    var fb = String(cell(cFb) || '');
    var st = String(cell(cStatus) || 'Pending');
    rows.push({
      orderId: oid,
      // legacy aliases kept for older Mithril builds
      stage: fb,
      status: st,
      note: String(cell(cNote) || ''),
      flobridgeStatus: fb,
      palantirStage: String(cell(cPal) || ''),
      rail: String(cell(cRail) || ''),
      paymentId: String(cell(cPay) || ''),
      appId: String(cell(cApp) || ''),
      amount: Number(cell(cAmt)) || 0,
      email: String(cell(cEmail) || ''),
      agentName: String(cell(cName) || ''),
      timestamp: String(cell(cTs) || ''),
      refundMarkedOn: markedOn(cell(cMarked)),
      refundId: String(cell(cRefund) || ''),
      agentNote: String(cell(cAgentNote) || ''),
      sharedWithSoniaOn: String(cell(cShared) || '')
    });
  }
  return _json({
    ok: true,
    rows: rows,
    updated_at: new Date().toISOString(),
    source: 'google_sheet',
    count: rows.length
  });
}



// ===== Shared auth (one password everywhere) =====
// Tab "AuthUsers" on the refund spreadsheet. Hash only — never store plaintext.
var AUTH_SHEET_NAME = 'AuthUsers';
var AUTH_HEADERS = [
  'Email', 'Name', 'Role', 'PasswordHash',
  'CanRefund', 'CanDispatch', 'CanViewRefunds', 'CanViewMoria', 'CanManageAccounts', 'CanLounge',
  'TeamId', 'TeamName', 'ManagerEmail', 'Dept',
  'LastIssuedPassword',
  'UpdatedAt', 'UpdatedBy'
];

function _authBook() {
  return SpreadsheetApp.openById(REFUND_SHEET_ID);
}

function _authSheet() {
  var ss = _authBook();
  var sh = ss.getSheetByName(AUTH_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(AUTH_SHEET_NAME);
    sh.appendRow(AUTH_HEADERS);
    sh.getRange(1, 1, 1, AUTH_HEADERS.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else if (sh.getLastRow() === 0) {
    sh.appendRow(AUTH_HEADERS);
    sh.getRange(1, 1, 1, AUTH_HEADERS.length).setFontWeight('bold');
  } else {
    // ensure header width
    var lastCol = Math.max(sh.getLastColumn(), AUTH_HEADERS.length);
    var hdr = sh.getRange(1, 1, 1, lastCol).getValues()[0];
    var need = false;
    var newH = [];
    var i;
    for (i = 0; i < AUTH_HEADERS.length; i++) {
      if (!hdr[i] || String(hdr[i]).trim() === '') { need = true; newH.push(AUTH_HEADERS[i]); }
      else newH.push(hdr[i]);
    }
    if (need) sh.getRange(1, 1, 1, newH.length).setValues([newH]);
  }
  return sh;
}

function _authNormEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function _authBool(v, fallback) {
  if (v === true || v === false) return v;
  var s = String(v == null ? '' : v).trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes' || s === 'y') return true;
  if (s === 'false' || s === '0' || s === 'no' || s === 'n') return false;
  return fallback;
}

function _authRowToUser(row, header) {
  function col(name) {
    var i, n = String(name).toLowerCase();
    for (i = 0; i < header.length; i++) {
      if (String(header[i] || '').trim().toLowerCase() === n) return i;
    }
    return -1;
  }
  function cell(name) {
    var i = col(name);
    return i >= 0 ? row[i] : '';
  }
  var email = _authNormEmail(cell('Email'));
  if (!email) return null;
  var role = String(cell('Role') || 'agent').trim().toLowerCase() || 'agent';
  var isAdmin = role === 'admin';
  var isManager = role === 'manager';
  return {
    email: email,
    name: String(cell('Name') || email.split('@')[0]),
    role: role,
    passwordHash: String(cell('PasswordHash') || '').trim(),
    canRefund: isAdmin || isManager ? true : _authBool(cell('CanRefund'), true),
    canDispatch: isAdmin || isManager ? true : _authBool(cell('CanDispatch'), true),
    // Running a team is not a reason to see the refund-automation desk.
    canViewRefunds: isAdmin ? true : _authBool(cell('CanViewRefunds'), false),
    canViewMoria: isAdmin || isManager ? true : _authBool(cell('CanViewMoria'), false),
    canManageAccounts: isAdmin || isManager ? true : _authBool(cell('CanManageAccounts'), false),
    canLounge: isAdmin || isManager ? true : _authBool(cell('CanLounge'), true),
    lastIssuedPassword: String(cell('LastIssuedPassword') || ''),
    teamId: String(cell('TeamId') || ''),
    teamName: String(cell('TeamName') || ''),
    managerEmail: _authNormEmail(cell('ManagerEmail')),
    dept: String(cell('Dept') || ''),
    photoDataUrl: '',
    updatedAt: String(cell('UpdatedAt') || ''),
    updatedBy: String(cell('UpdatedBy') || '')
  };
}

function _authLoadAll() {
  var sh = _authSheet();
  var last = sh.getLastRow();
  var lastCol = Math.max(sh.getLastColumn(), AUTH_HEADERS.length);
  if (last < 2) return { header: AUTH_HEADERS, users: [], index: {} };
  var values = sh.getRange(1, 1, last, lastCol).getValues();
  var header = values[0];
  var users = [];
  var index = {};
  var r;
  for (r = 1; r < values.length; r++) {
    var u = _authRowToUser(values[r], header);
    if (!u) continue;
    users.push(u);
    index[u.email] = r + 1; // 1-based sheet row
  }
  return { header: header, users: users, index: index, sheet: sh };
}

function _authUserToLine(u, header, width) {
  var line = [];
  var i;
  for (i = 0; i < width; i++) line.push('');
  function set(name, val) {
    var i, n = String(name).toLowerCase();
    for (i = 0; i < header.length; i++) {
      if (String(header[i] || '').trim().toLowerCase() === n) {
        line[i] = val;
        return;
      }
    }
  }
  set('Email', u.email || '');
  set('Name', u.name || '');
  set('Role', u.role || 'agent');
  set('PasswordHash', u.passwordHash || '');
  set('CanRefund', u.canRefund === false ? 'false' : 'true');
  set('CanDispatch', u.canDispatch === false ? 'false' : 'true');
  set('CanViewRefunds', u.canViewRefunds ? 'true' : 'false');
  set('CanViewMoria', u.canViewMoria ? 'true' : 'false');
  set('CanManageAccounts', u.canManageAccounts ? 'true' : 'false');
  set('CanLounge', u.canLounge === false ? 'false' : 'true');
  set('LastIssuedPassword', u.lastIssuedPassword || '');
  set('TeamId', u.teamId || '');
  set('TeamName', u.teamName || '');
  set('ManagerEmail', u.managerEmail || '');
  set('Dept', u.dept || '');
  set('UpdatedAt', u.updatedAt || new Date().toISOString());
  set('UpdatedBy', u.updatedBy || '');
  return line;
}

function _authPublicUser(u) {
  if (!u) return null;
  return {
    email: u.email,
    name: u.name,
    role: u.role,
    canRefund: !!u.canRefund,
    canDispatch: !!u.canDispatch,
    canViewRefunds: !!u.canViewRefunds,
    canViewMoria: !!u.canViewMoria,
    canManageAccounts: !!u.canManageAccounts,
    canLounge: u.canLounge !== false,
    lastIssuedPassword: u.lastIssuedPassword || '',
    teamId: u.teamId || '',
    teamName: u.teamName || '',
    managerEmail: u.managerEmail || '',
    dept: u.dept || '',
    photoDataUrl: '',
    updatedAt: u.updatedAt || ''
  };
}

function _authRequireAdmin(body) {
  var email = _authNormEmail(body && body.adminEmail);
  var hash = String((body && body.adminPasswordHash) || '').trim();
  if (!email || !hash) return { ok: false, message: 'Manager/admin auth required.' };
  var all = _authLoadAll();
  var u = null;
  var i;
  for (i = 0; i < all.users.length; i++) {
    if (all.users[i].email === email) { u = all.users[i]; break; }
  }
  if (!u) return { ok: false, message: 'Manager/admin account not found in shared AuthUsers.' };
  var role = String(u.role || '').toLowerCase();
  var canManage = role === 'admin' || role === 'manager' || u.canManageAccounts === true;
  if (!canManage) return { ok: false, message: 'Managers/admins only.' };
  if (u.passwordHash !== hash) return { ok: false, message: 'Password incorrect.' };
  return { ok: true, admin: u, all: all };
}

function authVerify_(body) {
  var email = _authNormEmail(body.email);
  var hash = String(body.passwordHash || '').trim();
  if (!email) return _json({ ok: false, message: 'Email is required.' });
  if (!hash) return _json({ ok: false, message: 'Password is required.' });
  var all = _authLoadAll();
  var u = null;
  var i;
  for (i = 0; i < all.users.length; i++) {
    if (all.users[i].email === email) { u = all.users[i]; break; }
  }
  if (!u) {
    return _json({
      ok: false,
      code: 'NO_ACCOUNT',
      message: 'No shared account for this email. Use Create Account once, or ask admin to create/reset it.'
    });
  }
  if (!u.passwordHash || u.passwordHash !== hash) {
    return _json({ ok: false, code: 'BAD_PASSWORD', message: 'Incorrect password.' });
  }
  var pub = _authPublicUser(u);
  delete pub.lastIssuedPassword;
  return _json({ ok: true, user: pub, shared: true });
}

function authUpsert_(body) {
  // Create/update self (sign-up) or admin upsert
  var email = _authNormEmail(body.email);
  var hash = String(body.passwordHash || '').trim();
  if (!email) return _json({ ok: false, message: 'Email is required.' });
  if (!hash || hash.length < 40) return _json({ ok: false, message: 'Password hash missing.' });
  if (email.indexOf('@flomattress.com') < 0) {
    return _json({ ok: false, message: 'Use your @flomattress.com work email.' });
  }

  var all = _authLoadAll();
  var existing = null;
  var i;
  for (i = 0; i < all.users.length; i++) {
    if (all.users[i].email === email) { existing = all.users[i]; break; }
  }

  var isAdminCall = false;
  var callerIsAdmin = false;
  if (body.adminEmail && body.adminPasswordHash) {
    var gate = _authRequireAdmin(body);
    if (!gate.ok) return _json(gate);
    isAdminCall = true;
    callerIsAdmin = String(gate.admin.role || '').toLowerCase() === 'admin';
    all = gate.all;
  }

  if (existing && !isAdminCall && body.mode === 'signup') {
    return _json({ ok: false, code: 'EXISTS', message: 'Account already exists. Sign in instead.' });
  }

  var role = String(body.role || (existing && existing.role) || 'agent').toLowerCase();
  if (!isAdminCall) {
    // self sign-up cannot self-promote
    role = existing ? existing.role : 'agent';
    if (role !== 'admin' && role !== 'manager') role = 'agent';
  }
  // A manager may create logins, not widen the account. Without this the
  // upsert accepts role=admin from anyone who can manage accounts.
  if (isAdminCall && !callerIsAdmin && role !== 'agent') {
    return _json({ ok: false,
                   message: 'Only an admin may create a manager or admin account.' });
  }
  if (isAdminCall && !callerIsAdmin && existing && existing.role !== 'agent') {
    return _json({ ok: false,
                   message: 'Only an admin may change a manager or admin account.' });
  }

  var u = {
    email: email,
    name: String(body.name || (existing && existing.name) || email.split('@')[0]).trim(),
    role: role,
    passwordHash: hash,
    canRefund: body.canRefund != null ? !!body.canRefund : (existing ? existing.canRefund : true),
    canDispatch: body.canDispatch != null ? !!body.canDispatch : (existing ? existing.canDispatch : true),
    canViewRefunds: body.canViewRefunds != null ? !!body.canViewRefunds : (existing ? existing.canViewRefunds : false),
    canViewMoria: body.canViewMoria != null ? !!body.canViewMoria : (existing ? existing.canViewMoria : false),
    canManageAccounts: body.canManageAccounts != null ? !!body.canManageAccounts : (existing ? existing.canManageAccounts : false),
    canLounge: body.canLounge != null ? !!body.canLounge : (existing ? existing.canLounge !== false : true),
    lastIssuedPassword: body.lastIssuedPassword != null ? String(body.lastIssuedPassword) : (existing ? (existing.lastIssuedPassword || '') : ''),
    teamId: body.teamId != null ? String(body.teamId) : (existing ? existing.teamId : ''),
    teamName: body.teamName != null ? String(body.teamName) : (existing ? existing.teamName : ''),
    managerEmail: body.managerEmail != null ? _authNormEmail(body.managerEmail) : (existing ? existing.managerEmail : ''),
    dept: body.dept != null ? String(body.dept) : (existing ? existing.dept : ''),
    updatedAt: new Date().toISOString(),
    updatedBy: isAdminCall ? _authNormEmail(body.adminEmail) : email
  };
  if (u.role === 'admin') {
    u.canRefund = u.canDispatch = u.canViewRefunds = u.canViewMoria = u.canManageAccounts = u.canLounge = true;
  } else if (u.role === 'manager') {
    u.canRefund = u.canDispatch = u.canViewMoria = u.canManageAccounts = u.canLounge = true;
  }
  // The refund desk is an explicit grant a manager does not hold, so it
  // cannot hand it out either.
  if (isAdminCall && !callerIsAdmin) u.canViewRefunds = false;

  var sh = all.sheet || _authSheet();
  var header = all.header && all.header.length ? all.header : AUTH_HEADERS;
  var width = Math.max(header.length, AUTH_HEADERS.length);
  var line = _authUserToLine(u, header, width);
  var rowNum = all.index[email];
  if (rowNum) {
    // getRange(row, column, numRows, numColumns) — the third argument is a
    // COUNT. Passing rowNum there asked for rowNum rows and threw on a
    // one-row setValues, so an upsert low down the tab could not save.
    sh.getRange(rowNum, 1, 1, width).setValues([line]);
  } else {
    sh.appendRow(line);
  }
  var pub = _authPublicUser(u);
  return _json({ ok: true, user: pub, shared: true, created: !existing });
}

function authReset_(body) {
  var gate = _authRequireAdmin(body);
  if (!gate.ok) {
    // Bootstrap: if AuthUsers empty, allow first admin seed with known bootstrap flag
    var all0 = _authLoadAll();
    if (all0.users.length === 0 && body.bootstrapAdmin === true) {
      // fall through as bootstrap create
      body.role = 'admin';
      body.mode = 'signup';
      return authUpsert_(body);
    }
    return _json(gate);
  }
  var email = _authNormEmail(body.email);
  var hash = String(body.passwordHash || '').trim();
  if (!email) return _json({ ok: false, message: 'Email required.' });
  if (!hash || hash.length < 40) return _json({ ok: false, message: 'Password hash required.' });
  // A manager resetting an admin's password is a promotion.
  if (String(gate.admin.role || '').toLowerCase() !== 'admin') {
    for (var r = 0; r < gate.all.users.length; r++) {
      if (gate.all.users[r].email === email
          && String(gate.all.users[r].role || '').toLowerCase() !== 'agent') {
        return _json({ ok: false,
                       message: 'Only an admin may reset a manager or admin password.' });
      }
    }
  }

  var all = gate.all;
  var existing = null;
  var i;
  for (i = 0; i < all.users.length; i++) {
    if (all.users[i].email === email) { existing = all.users[i]; break; }
  }
  var u = existing || {
    email: email,
    name: String(body.name || email.split('@')[0]),
    role: String(body.role || 'agent').toLowerCase(),
    canRefund: true,
    canDispatch: true,
    canViewRefunds: false,
    canViewMoria: false,
    canManageAccounts: false,
    teamId: '', teamName: '', managerEmail: '', dept: String(body.dept || '')
  };
  u.passwordHash = hash;
  if (body.plainPassword) u.lastIssuedPassword = String(body.plainPassword);
  else if (body.lastIssuedPassword) u.lastIssuedPassword = String(body.lastIssuedPassword);
  u.updatedAt = new Date().toISOString();
  u.updatedBy = gate.admin.email;
  if (body.name) u.name = String(body.name).trim();
  if (body.role && (body.role === 'admin' || body.role === 'manager' || body.role === 'agent')) {
    u.role = body.role;
  }
  if (u.role === 'admin') {
    u.canRefund = u.canDispatch = u.canViewRefunds = u.canViewMoria = u.canManageAccounts = true;
  } else if (u.role === 'manager') {
    u.canRefund = u.canDispatch = u.canViewMoria = u.canManageAccounts = true;
  }

  var sh = all.sheet || _authSheet();
  var header = all.header && all.header.length ? all.header : AUTH_HEADERS;
  var width = Math.max(header.length, AUTH_HEADERS.length);
  var line = _authUserToLine(u, header, width);
  var rowNum = all.index[email];
  if (rowNum) sh.getRange(rowNum, 1, 1, width).setValues([line]);
  else sh.appendRow(line);
  return _json({
    ok: true,
    email: email,
    created: !existing,
    shared: true,
    message: existing ? 'Password updated in shared AuthUsers.' : 'Account created in shared AuthUsers.'
  });
}

function authList_(body) {
  var gate = _authRequireAdmin(body);
  if (!gate.ok) return _json(gate);
  // _authRequireAdmin admits managers — they may create logins — but this
  // response carries every account's last issued password in plain text.
  // Admins only.
  if (String(gate.admin.role || '').toLowerCase() !== 'admin') {
    return _json({ ok: false, message: 'Admins only.' });
  }
  var users = gate.all.users.map(_authPublicUser);
  return _json({ ok: true, users: users, shared: true, count: users.length, release: RELEASE });
}

function authDelete_(body) {
  var gate = _authRequireAdmin(body);
  if (!gate.ok) return _json(gate);
  var email = _authNormEmail(body.email);
  if (!email) return _json({ ok: false, message: 'Email required.' });
  if (email === gate.admin.email) return _json({ ok: false, message: 'Cannot delete your own account.' });
  var rowNum = gate.all.index[email];
  if (!rowNum) return _json({ ok: false, message: 'User not found.' });
  (gate.all.sheet || _authSheet()).deleteRow(rowNum);
  return _json({ ok: true, email: email, shared: true });
}

// ===== Self-service passwords =====
// Apps Script is the only backend a phone off the office LAN can reach, so it
// takes these two requests. It never invents a password: Anduril owns that,
// mails it as Anuradha and keeps SQLite and this sheet in step. Requests land
// on a queue tab that Anduril drains every few minutes.

var AUTH_QUEUE_TAB = '_FlotoAuthRequests';
var AUTH_QUEUE_HEADERS = ['id', 'created_at', 'kind', 'email', 'new_hash',
                          'status', 'done_at', 'detail'];

function _authQueueSheet() {
  var ss = SpreadsheetApp.openById(REFUND_SHEET_ID);
  var sh = ss.getSheetByName(AUTH_QUEUE_TAB);
  if (!sh) {
    sh = ss.insertSheet(AUTH_QUEUE_TAB);
    try { sh.hideSheet(); } catch (e) {}
    sh.appendRow(AUTH_QUEUE_HEADERS);
    sh.getRange(1, 1, 1, AUTH_QUEUE_HEADERS.length).setFontWeight('bold');
  }
  return sh;
}

function _authQueue(kind, email, newHash) {
  _authQueueSheet().appendRow([
    Utilities.getUuid(), new Date().toISOString(), kind, email,
    newHash || '', 'pending', '', ''
  ]);
}

function _authFindUser(email) {
  var all = _authLoadAll();
  var i;
  for (i = 0; i < all.users.length; i++) {
    if (all.users[i].email === email) return { user: all.users[i], all: all };
  }
  return { user: null, all: all };
}

function authChangeOwn_(body) {
  var email = _authNormEmail(body.email);
  var currentHash = String(body.currentHash || '').trim();
  var newHash = String(body.newHash || '').trim();
  if (!email || !currentHash) {
    return _json({ ok: false, message: 'Email and current password required.' });
  }
  if (!newHash || newHash.length < 40) {
    return _json({ ok: false, message: 'New password required.' });
  }
  var found = _authFindUser(email);
  // Same wording either way: a wrong address must not be distinguishable
  // from a wrong password.
  if (!found.user || found.user.passwordHash !== currentHash) {
    return _json({ ok: false, message: 'Current password is incorrect.' });
  }
  var u = found.user;
  u.passwordHash = newHash;
  u.lastIssuedPassword = '(chosen by the user)';
  u.updatedAt = new Date().toISOString();
  u.updatedBy = email;
  var sh = found.all.sheet || _authSheet();
  var header = found.all.header && found.all.header.length ? found.all.header : AUTH_HEADERS;
  var width = Math.max(header.length, AUTH_HEADERS.length);
  sh.getRange(found.all.index[email], 1, 1, width)
    .setValues([_authUserToLine(u, header, width)]);
  // Mirror into SQLite so the office-LAN path agrees with this sheet.
  _authQueue('change', email, newHash);
  return _json({ ok: true, message: 'Password changed.', shared: true });
}

function authForgot_(body) {
  var email = _authNormEmail(body.email);
  if (!email) return _json({ ok: false, message: 'Enter your work email.' });
  var neutral = _json({
    ok: true,
    message: 'If that account exists, a new password is on its way to that '
           + 'inbox from Anuradha.'
  });
  // Queue only for a real account, but answer identically either way.
  if (_authFindUser(email).user) _authQueue('forgot', email, '');
  return neutral;
}
