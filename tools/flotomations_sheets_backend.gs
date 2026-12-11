/**
 * Flotomations Sheets backend (Refund + Dispatch)
 *
 * Deploy as Web App (Execute as Me, Anyone / org).
 * Then in browser console on flotomations.vercel.app:
 *   localStorage.setItem('floto_gas_url', 'https://script.google.com/macros/s/XXX/exec')
 */

const REFUND_SHEET_ID = '1VGW2uXpMmB1HQ4jGGkM9aqE8tvnlZMsns4Nq7_ILkCQ';
const REFUND_SHEET_NAME = 'Sheet1';
const DISPATCH_SHEET_ID = '1Pk6DqcqBZPxVsF-GkJirpruCypsIHAxJ4Qoyz8PnbcI';
// Form responses tab
const DISPATCH_GID = 401818954;

function _json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function _refundSheet() {
  const ss = SpreadsheetApp.openById(REFUND_SHEET_ID);
  return ss.getSheetByName(REFUND_SHEET_NAME) || ss.getSheets()[0];
}

function _dispatchSheet() {
  const ss = SpreadsheetApp.openById(DISPATCH_SHEET_ID);
  const sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getSheetId()) === String(DISPATCH_GID)) return sheets[i];
  }
  // fallback: sheet named like form responses
  return ss.getSheetByName('Form Responses 1') || ss.getSheets()[0];
}

function doGet() {
  return _json({ ok: true, service: 'flotomations-sheets', refund: REFUND_SHEET_ID, dispatch: DISPATCH_SHEET_ID });
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents);
    var action = body.action || '';

    if (action === 'submitRefund') return submitRefund_(body);
    if (action === 'markRefunded') return markRefunded_(body);
    if (action === 'submitDispatch') return submitDispatch_(body);
    if (action === 'cycleDispatchStatus') return cycleDispatch_(body);

    return _json({ ok: false, message: 'Unknown action: ' + action });
  } catch (err) {
    return _json({ ok: false, message: String(err) });
  }
}

function submitRefund_(body) {
  var orderId = String(body.orderId || '').trim();
  if (!/^\d{6}$/.test(orderId)) return _json({ ok: false, message: 'Order ID must be 6 digits' });
  var sheet = _refundSheet();
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Timestamp', 'Order ID (6-Digit)', 'Agent Email', 'Amount', 'Stage', 'Status', 'Note']);
  }
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var cell = String(values[i][1] || '').replace(/^'/, '');
    if (cell === orderId) return _json({ ok: false, message: 'Duplicate Order ID on sheet' });
  }
  sheet.appendRow([
    body.timestamp || new Date().toISOString(),
    "'" + orderId,
    body.email || '',
    Number(body.amount) || 0,
    body.stage || 'Verified',
    body.status || 'Pending',
    body.note || '',
  ]);
  return _json({ ok: true });
}

function markRefunded_(body) {
  var orderId = String(body.orderId || '').trim();
  var sheet = _refundSheet();
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var cell = String(values[i][1] || '').replace(/^'/, '');
    if (cell === orderId) {
      sheet.getRange(i + 1, 6).setValue('Refunded');
      try {
        var email = body.email || values[i][2];
        if (email) {
          MailApp.sendEmail(String(email), 'Refund completed · Order #' + orderId,
            'Your refund request for Order #' + orderId + ' is marked Refunded.');
        }
      } catch (mailErr) {}
      return _json({ ok: true });
    }
  }
  return _json({ ok: false, message: 'Order not found' });
}

function submitDispatch_(body) {
  var itemCode = String(body.itemCode || '').trim();
  if (!itemCode) return _json({ ok: false, message: 'Sale Order Item Code required' });
  var sheet = _dispatchSheet();
  // Ensure header-ish row exists; form sheets usually already have headers
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Timestamp', 'Email Address', 'Sale Order Item Code', 'Strike Status']);
  }
  var values = sheet.getDataRange().getValues();
  // find item code column (default col C = index 2)
  var codeCol = 2;
  var emailCol = 1;
  var statusCol = 3;
  for (var c = 0; c < Math.min(values[0].length, 10); c++) {
    var h = String(values[0][c] || '').toLowerCase();
    if (h.indexOf('sale order') >= 0 || h.indexOf('item code') >= 0) codeCol = c;
    if (h.indexOf('email') >= 0) emailCol = c;
    if (h.indexOf('strike') >= 0 || h.indexOf('status') >= 0) statusCol = c;
  }
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][codeCol] || '').trim().toLowerCase() === itemCode.toLowerCase()) {
      return _json({ ok: false, message: 'Duplicate SOIC on sheet' });
    }
  }
  // append with correct width
  var width = Math.max(sheet.getLastColumn(), statusCol + 1, 4);
  var row = [];
  for (var j = 0; j < width; j++) row.push('');
  row[0] = body.timestamp || new Date();
  row[emailCol] = body.email || '';
  row[codeCol] = itemCode;
  row[statusCol] = ''; // blank — ops updates later
  sheet.appendRow(row);
  return _json({ ok: true });
}

function cycleDispatch_(body) {
  var itemCode = String(body.itemCode || '').trim();
  var status = body.strikeStatus == null ? '' : String(body.strikeStatus);
  var sheet = _dispatchSheet();
  var values = sheet.getDataRange().getValues();
  var codeCol = 2;
  var statusCol = 3;
  for (var c = 0; c < Math.min(values[0].length, 10); c++) {
    var h = String(values[0][c] || '').toLowerCase();
    if (h.indexOf('sale order') >= 0 || h.indexOf('item code') >= 0) codeCol = c;
    if (h.indexOf('strike') >= 0 || h.indexOf('status') >= 0) statusCol = c;
  }
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][codeCol] || '').trim().toLowerCase() === itemCode.toLowerCase()) {
      sheet.getRange(i + 1, statusCol + 1).setValue(status);
      return _json({ ok: true });
    }
  }
  return _json({ ok: false, message: 'SOIC not found on sheet' });
}
