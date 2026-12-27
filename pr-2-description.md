## fix(orgs): keep the chosen type on create and make the first person an admin

### Problem
Creating an organization from **Admin → Organizations → New**:

- **Type was lost.** The form has a Company / Education picker, but the server action never sent `type`, so every new organization became **Company**, even when Education was chosen.
- **No admin.** The first person was added as a **MENTOR**. A new organization had nobody who could invite people, change roles or see every class until a platform admin added an admin separately.

### Fix
- `createOrganizationAction` sends `type` and `adminEmail`.
- The API makes the first person the organization's **ADMIN**. An admin can also create and run classes, so nothing is lost if they teach too. The role can still be changed later on the people page.
- The form field is now "First organization admin email", with help text that says what the role allows.
- **Deploy-safe:** web and API deploy separately, so the API still accepts the old `mentorEmail` field. Remove it once both are released.
- The error code `ORGANIZATION_MENTOR_NOT_FOUND` is now `ORGANIZATION_ADMIN_NOT_FOUND`. Nothing in the repo reads it.
- Updated the "first mentor" wording in `docs/organization-api.mdx` and on `/organizations`.

### Tests
- New `frontend/tests/unit/server/admin-organization-create-action.test.ts`: the action sends `type` and `adminEmail`.
- `server/tests/api/admin.test.ts`:
  - The first person is ADMIN.
  - The chosen type is saved, and Company remains the default.
  - The old `mentorEmail` field still works.
- Server: typecheck, lint, tests (2204) and build all pass.
- Frontend: typecheck, tests and build pass. Lint: no findings in changed files; the 38 existing errors on `main` are unchanged.
