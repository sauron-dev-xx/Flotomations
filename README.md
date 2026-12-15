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

## Cancellation → refund segments (refund-automation.html)

The four tabs are product definition, kept in `SEGMENTS` inside the page so a
stage rename is a one-line diff rather than an API change; the server only
supplies the counts and the day/minutes under each row.

Two steps are shared by every segment — the customer asks, and an **agent**
raises the request on **FloBridge** — and the lanes split after that.

| Segment | Stages after the shared two |
| --- | --- |
| Direct | order cancelled (system · Shopify) → refund processed (payment gateway) |
| Packed | packed cancellation confirmed (accounts · FloBridge) → cancellation processed (Unicommerce) → refund |
| RTS | AWB cancelled (FloBridge · courier partner) → ops mark it complete (FloBridge) → cancellation completed (Unicommerce) → refund |
| RTO | AWB cancelled (FloBridge · courier partner) → product on its way back → SRN passed on receipt (Unicommerce) → refund |

Every step carries **who** initiates it and **where** it happens; those are
different questions and are drawn as separate chips.

`/cancellation-flow.html` draws all four as one vertical branch diagram from the
shared start, with three modes: play (one step at a time), show all, and
**automation** — all four lanes moving on the same beat, since Pragma triggers
them together.

**RTO only** also shows the proposed process: AWB cancelled + marked RTO is the
whole event, Pragma asks the customer once (exchange → new order, or refund),
so no SO is re-created and nothing waits on a sheet. It needs a daily inbound
RTO + Return report for accounts, and a FloBridge debit note auto-generated
after 30 days.
