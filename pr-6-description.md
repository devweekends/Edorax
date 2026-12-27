# fix(classes): hide empty modules and name the course in gradebook CSV

## Problem

- Every new course starts with an empty "Part 1" module. Learners saw it in the course outline as "0/0 lessons", and mentors saw it on the class's Due dates tab and as empty columns in the gradebook and its CSV.
- When a class has one course, the gradebook CSV columns did not name the course ("Part 1 (mark %)"), so the file was unclear once pasted into another sheet.
- The examples in `docs/03-blocks-registry.mdx` for `<Quiz>`, `<MustRead>` and `<OpenQuestion>` fail to publish. They put settings in child tags (`<Option correct>`, `<Explanation>`, `<Checkpoint>`), but these blocks read their settings from props. `<Test>` was documented as if it worked, but it is not built.
- My courses and My classes said "Teach a class? Create an organisation." The link goes to the organisations page, which says only a platform admin can create one.

## Change

**Empty modules**
- A module with no published chapter is left out of the learner's course outline, the class's due dates and the gradebook (screen and CSV).
- The module is still created with a new course, so the mentor's editor is unchanged and chapters can be added to it as before. It shows up for learners once it has a published chapter.

**Gradebook CSV**
- Every column now starts with the course title, for example `QA Educator Flow Course: Module 1: Basics (mark %)`, even when the class has one course.

**Docs**
- The `<Quiz>`, `<MustRead>` and `<OpenQuestion>` examples now use props. Each was published in a scratch chapter on a local setup and passed the publish check. The old `<Quiz>` example still fails it, as expected.
- The `<MustRead>` notes now list the props it actually takes. Minimum reading time, an attestation label and a required note are listed as not built yet.
- `<Test>` is marked as not built yet, with a pointer to quiz-mode chapters for graded questions today.

**Wording**
- "Create an organisation." is now "See how to get an organisation." It links to the same page.

## Tests

`server/tests/api/empty-modules.test.ts`, 4 tests. A course with an empty "Part 1" and a module holding only a draft chapter:
- The learner's outline shows only the module with published chapters.
- The class's due dates show only that module.
- The gradebook has a column for that module only.
- The CSV header names the course on every column and has no column for the empty modules.

The existing class tests still pass. Their two-course CSV header already named the course.

Server typecheck, lint, tests, build and `sync-shared:check` pass. Frontend typecheck, tests and build pass, and lint shows nothing in the changed files. One frontend test, `run-js.test.ts` ("stops code that waits on a timer that repeats forever"), failed once in a full run and then passed on 2 of 3 reruns. It tests the in-browser JS runner, which this PR does not touch, so it looks timing-sensitive.
