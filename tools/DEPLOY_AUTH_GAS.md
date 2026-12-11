# Deploy shared auth (AuthUsers)

The Web App URL can stay the same. You must publish a **New version** of the script code.

1. Open refund sheet → **Extensions → Apps Script**
2. Select all code in `Code.gs` → Delete
3. Paste the full contents of:
   `Flotomations/tools/flotomations_sheets_backend.gs`
4. Save (Ctrl/Cmd+S)
5. **Deploy → Manage deployments**
6. Click the pencil on the existing Web App deployment
7. **Version: New version**
8. Execute as: **Me**
9. Who has access: **Anyone**
10. **Deploy**
11. Keep the same `/exec` URL

Test: POST `{"action":"authVerify","email":"asmita.pathkala@flomattress.com","passwordHash":"<sha256>"}`
should NOT say Unknown action.

AuthUsers tab must exist on the refund spreadsheet (already seeded).
