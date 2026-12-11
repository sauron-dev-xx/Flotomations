/**
 * Flotomations — Refund sheet backend
 *
 * 1. Open the refund Google Sheet
 * 2. Extensions → Apps Script → paste this file
 * 3. Deploy → New deployment → Web app
 *    - Execute as: Me
 *    - Who has access: Anyone (or your org)
 * 4. Copy the /exec URL and in the browser console on Flotomations run:
 *    localStorage.setItem('floto_gas_refund_url', 'https://script.google.com/macros/s/XXX/exec')
 *
 * Sheet is the source of truth. Duplicate 6-digit Order IDs are rejected.
 */

const SPREADSHEET_ID = '1VGW2uXpMmB1HQ4jGGkM9aqE8tvnlZMsns4Nq7_ILkCQ';
const SHEET_NAME = 'Sheet1';

function _sheet() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  return ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
}

function _ensureHeaders(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      'Timestamp',
      'Order ID (6-Digit)',
      'Agent Email',
      'Amount',
      'Flobridge Stage',
      'Status',
      'Note',
    ]);
  }
}

function _findOrderRow(sheet, orderId) {
  const values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var cell = String(values[i][1] || '').replace(/^'/, '');
    if (cell === String(orderId)) return i + 1; // 1-based
  }
  return -1;
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
    var action = body.action || 'submit';
    var sheet = _sheet();
    _ensureHeaders(sheet);

    if (action === 'submit') {
      var orderId = String(body.orderId || '').trim();
      if (!/^\d{6}$/.test(orderId)) {
        return _json({ ok: false, message: 'Order ID must be strictly 6 digits.' });
      }
      if (_findOrderRow(sheet, orderId) > 0) {
        return _json({ ok: false, message: 'Duplicate Order ID on sheet.' });
      }
      sheet.appendRow([
        body.timestamp || new Date().toISOString(),
        "'" + orderId,
        body.email || '',
        Number(body.amount) || 0,
        body.stage || 'Verified',
        body.status || 'Submitted',
        body.note || '',
      ]);
      return _json({ ok: true, message: 'Appended' });
    }

    if (action === 'mark_refunded') {
      var oid = String(body.orderId || '').trim();
      var row = _findOrderRow(sheet, oid);
      if (row < 0) return _json({ ok: false, message: 'Order not found' });
      sheet.getRange(row, 6).setValue('Refunded');
      // Optional notification
      try {
        var email = body.email || sheet.getRange(row, 3).getValue();
        if (email) {
          MailApp.sendEmail({
            to: String(email),
            subject: 'Refund completed · Order #' + oid,
            body: 'Your refund request for Order #' + oid + ' is marked Refunded on the Flotomations sheet.',
          });
        }
      } catch (mailErr) {}
      return _json({ ok: true, message: 'Marked Refunded' });
    }

    return _json({ ok: false, message: 'Unknown action' });
  } catch (err) {
    return _json({ ok: false, message: String(err) });
  }
}

function doGet() {
  return _json({ ok: true, service: 'flotomations-refund-sheet' });
}

function _json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
