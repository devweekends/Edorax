## fix(orgs): list class students who are not org members on the People tab

### Problem
Under the default join setting, a learner can join an organisation's class with its code without being a member of the organisation. Joining a class never makes them a member, so the organisation's People tab showed **0 students** for a class full of learners.

Making them members on join was not an option: membership gives access to the organisation's internal courses, member pricing and free-for-organisation courses, so anyone with a class link would get all of that.

### Fix
- `OrganizationDetail` gains `classOnlyStudents`: people in the organisation's classes who are not members, with their classes and when they joined.
  - Admins see every class's students.
  - Mentors see only the students of classes they teach, keeping "mentor sees only their own class".
  - Learners see none.
  - Emails follow the same visibility rule as the members list.
- The People tab lists them in a new "In a class, not in the organisation" section under the members table.
  - Each row has a "Class only" badge and the student's classes.
  - The search and class filter apply to these rows too.
  - The Students and All counts include them, and the header reads e.g. "3 members · 1 in a class only".
- Admins get an "Invite to organisation" button on each row.
  - It creates an invite for that student's email through the existing invites endpoint; the student joins when they accept.
  - If an invite is already open, the row shows "Invited" with "Copy link" instead.
  - If the organisation holds invites for approval, the button shows the same message the invites panel does.
- No change to membership, access or the class join flow.

### Tests
- New `server/tests/api/org-class-only-students.test.ts`:
  - An admin sees every class-only student, and a member who is also in a class is not listed twice.
  - A mentor sees only their own classes' students.
  - A learner sees none.
  - Joining a class still creates no membership.
- New `frontend/tests/unit/components/organizations/class-only-students.test.ts`: the search and class filter.
- Server: typecheck, lint, tests (2207), build and `sync-shared:check` all pass.
- Frontend: typecheck, tests (5820) and build pass. Lint: no errors in changed files; the 38 existing errors on `main` are unchanged.
