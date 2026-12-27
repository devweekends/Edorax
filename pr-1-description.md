## fix(blocks): learners see their saved answer and mentor feedback; answers no longer sent to the browser

### Problem
Lesson blocks written with props (`<OpenQuestion id=… prompt="…" />`, which is what the course editor inserts) took a "direct prop" render path:

- **Open question / code exercise:** rendered with `initialState={null}`. After a mentor review, the learner reopened the chapter and saw an empty box: no earlier answer, no feedback, no verdict. The API was returning all of it.
- **Quiz / predict:** the same path passed `correctOptionIds` / `correctOptionId` to the client component, so the **correct answers were in the page HTML** a learner downloads. Checked on a local lesson: the page contained `correctOptionIds:["a"]`.

### Fix
In `quiz`, `predict`, `open-question` and `code` `Component.tsx`: a block with an `id` always renders from `GET /api/v1/blocks/:id/state`, or the pending card if there is no record. The props path is kept only for blocks with no `id` (the sample gallery).

### Tests
- New `frontend/tests/unit/blocks/block-props-fallback.test.ts`. The lesson-block cases failed before the fix and pass after; the cases for blocks without an `id` pass both ways.
- Frontend: typecheck ✅, tests 5824 passed ✅, build ✅. Lint: no findings in changed files; the 38 existing errors on `main` are unchanged.

### Checked in the app
- Learner, open question after review: shows the submitted answer, "Approved by your mentor", and the mentor's feedback.
- Learner, quiz lesson: renders, and the page no longer contains `correctOptionIds`.
- Mentor course preview (`/courses/:slug/preview`): blocks still render.

### Not in this PR
Quizzes written as ```` ```quiz ```` markdown fences have no `id`, so the server never records them and they still grade in the browser with the answer in the page. That's ungraded practice by design today; whether to keep it is a separate decision.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
