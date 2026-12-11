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
 */

var REFUND_SHEET_ID = '1VGW2uXpMmB1HQ4jGGkM9aqE8tvnlZMsns4Nq7_ILkCQ';
var REFUND_SHEET_NAME = 'Sheet1';
var DISPATCH_SHEET_ID = '1Pk6DqcqBZPxVsF-GkJirpruCypsIHAxJ4Qoyz8PnbcI';
var DISPATCH_GID = 401818954;

var REFUND_HEADERS = [
  'Timestamp',
  'Order ID (6-Digit)',
  'Agent Email',
  'Agent Name',
  'Amount',
  'Flobridge Stage',
  'Status',
  'Note'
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
    if (action === 'markRefunded') return markRefunded_(body);
    if (action === 'listRefunds') return listRefunds_(body);
    if (action === 'submitDispatch') return submitDispatch_(body);
    if (action === 'cycleDispatchStatus') return cycleDispatch_(body);
    if (action === 'ping') return _json({ ok: true, pong: true });
    if (action === 'testBothSheets') return testBothSheets_();
    return _json({ ok: false, message: 'Unknown action: ' + action });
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
  if (!/^\d{6}$/.test(orderId)) {
    return _json({ ok: false, message: 'Order ID must be exactly 6 digits' });
  }
  var sheet = _refundSheet();
  _ensureRefundHeaders(sheet);

  var last = sheet.getLastRow();
  if (last >= 2) {
    var ids = sheet.getRange(2, 2, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      var cell = String(ids[i][0] || '').replace(/^'/, '').trim();
      if (cell === orderId) {
        return _json({ ok: false, message: 'Duplicate Order ID on Google Sheet: #' + orderId });
      }
    }
  }

  sheet.appendRow([
    body.timestamp || new Date().toISOString(),
    "'" + orderId, // keep leading zeros
    body.email || '',
    body.agentName || body.name || '',
    Number(body.amount) || 0,
    body.stage || 'Verified',
    body.status || 'Pending',
    body.note || ''
  ]);

  return _json({
    ok: true,
    message: 'Appended to Google Sheet',
    orderId: orderId,
    sheetId: REFUND_SHEET_ID,
    row: sheet.getLastRow()
  });
}

function markRefunded_(body) {
  var orderId = String(body.orderId || '').trim();
  var sheet = _refundSheet();
  var last = sheet.getLastRow();
  if (last < 2) return _json({ ok: false, message: 'Sheet empty' });
  var values = sheet.getRange(2, 1, last - 1, 8).getValues();
  for (var i = 0; i < values.length; i++) {
    var cell = String(values[i][1] || '').replace(/^'/, '').trim();
    if (cell === orderId) {
      sheet.getRange(i + 2, 7).setValue('Refunded');
      return _json({ ok: true, message: 'Marked Refunded on sheet' });
    }
  }
  return _json({ ok: false, message: 'Order not found on sheet' });
}

function listRefunds_(body) {
  var sheet = _refundSheet();
  var last = sheet.getLastRow();
  if (last < 2) return _json({ ok: true, rows: [] });
  var values = sheet.getRange(2, 1, last - 1, 8).getValues();
  var rows = values.map(function (r) {
    return {
      timestamp: r[0],
      orderId: String(r[1] || '').replace(/^'/, ''),
      email: r[2],
      agentName: r[3],
      amount: r[4],
      stage: r[5],
      status: r[6],
      note: r[7]
    };
  }).filter(function (r) { return r.orderId; });
  return _json({ ok: true, rows: rows });
}

function _dispatchSheet() {
  var ss = SpreadsheetApp.openById(DISPATCH_SHEET_ID);
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getSheetId()) === String(DISPATCH_GID)) return sheets[i];
  }
  return ss.getSheetByName('Form Responses 1') || ss.getSheets()[0];
}

function submitDispatch_(body) {
  var itemCode = String(body.itemCode || '').trim();
  if (!itemCode) return _json({ ok: false, message: 'Sale Order Item Code required' });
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
