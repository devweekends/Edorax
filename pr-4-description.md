## feat(classes): mentors add the organisation's learners to a class

### Problem
A mentor had no way to put learners into a class. The Students tab only said "Share the join link", so the only way in was a learner opening the class code themselves.

### What this adds
An **Add learners** button on an organisation class's Students tab (in the header, and in the empty state).

- **Who can use it:** the class teacher and the organisation's admins, through the existing `requireOwnClass` check. Another mentor gets 404, and a learner is stopped by the teach-routes guard.
- **Who can be added:** only members with the organisation's LEARNER role.
  - The mentor picks them from a searchable list of learners not yet in the class (20 at a time), or pastes their emails.
  - An email that isn't one of the organisation's learners gets the same "not found" answer whether or not it has an Edorax account, so the endpoint reveals nothing about people outside the organisation.
  - People outside the organisation still join with the class link, or after an organisation invite (see #504).
- **Same rules as joining with the code:**
  - Organisation-funded seats are reserved per learner. When the policy rejects full classes, that learner is left out and reported, and the others are still added.
  - The class's published free courses are opened for each learner added.
  - Archived and ended classes refuse additions.
  - A teacher's own class (no organisation) answers `CLASS_NOT_IN_ORGANIZATION`.
- **After adding**, the dialog says who was added, who was already in the class, who had no seat, and which emails didn't match. The list then reloads without the people just added.
- Emails in the list follow the organisation's rule: admins always see them, mentors only when the organisation allows reports.

### API
- `GET /api/v1/teach/classes/:classId/learner-candidates?q=` returns `ClassLearnerCandidatesView`.
- `POST /api/v1/teach/classes/:classId/members` with `{ userIds?: string[], emails?: string[] }` (at most 200 each, at least one learner) returns `AddClassLearnersResult`.
- New error code `CLASS_ERROR_CODES.CLASS_NOT_IN_ORGANIZATION`.

### Tests
- New `server/tests/api/class-add-learners.test.ts`:
  - Candidates exclude people already in the class; search works; another mentor gets 404.
  - Adding by id and by email enrols learners in the free course; people already in the class are reported.
  - A non-member, a mentor and an unknown email all get the same "not found" and none is added.
  - Access rules: an org admin can add to any class; another mentor and a learner cannot.
  - Archived and personal classes are refused; an empty request is rejected.
- New `frontend/tests/unit/components/classes/add-learners-dialog.test.ts`: email parsing and the result summary.
- Server: typecheck, lint, tests (2212), build and `sync-shared:check` all pass.
- Frontend: typecheck, tests (5822) and build pass. Lint: no findings in changed files; the 38 existing errors on `main` are unchanged.
