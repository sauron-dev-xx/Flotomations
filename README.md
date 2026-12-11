# Flotomations

Agent console for Flo refunds, dispatch escalations, and Palantir card reports.

## Live

https://flotomations.vercel.app

## Auth

- Accounts are stored in the browser (`localStorage`) for this first cut.
- **Sign-up** only succeeds if the email is on the productivity roster (`data/agents.json` from Anduril people directory).
- **Admin** can create/delete accounts at `/admin.html`.
- Bootstrap admin: `bhupesh.sahu@flomattress.com` / `Flotomations@2026`

## Routes

| Path | Purpose |
|------|---------|
| `/` | Landing + animated glass login |
| `/app.html` | Console home |
| `/refunds.html` | Refund request form (sheet-backed) |
| `/dispatch.html` | Dispatch escalations (placeholder) |
| `/reports/bulk-refunds.html` | Bulk refund pipeline cards |
| `/reports/strike.html` | Strike report snapshot |
| `/admin.html` | Create / delete accounts |

## Google Sheet (refunds)

1. Deploy `tools/refund_sheet_backend.gs` as an Apps Script web app on spreadsheet `1VGW2uXpMmB1HQ4jGGkM9aqE8tvnlZMsns4Nq7_ILkCQ`.
2. In the browser console on the site:
   `localStorage.setItem('floto_gas_refund_url', 'https://script.google.com/macros/s/.../exec')`

Until that URL is set, refunds save locally and still enforce duplicate Order IDs in-browser.

## Refresh Palantir snapshots

From a machine that can reach Anduril:

```bash
curl -s 'http://127.0.0.1:8000/api/refunds/bulk/pipeline?start=2026-11-30&end=2026-12-11' \
  | jq 'del(.rows_preview)' > data/refund_pipeline.json
```
