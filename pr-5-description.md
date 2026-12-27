# feat(org): academies issue certificates for their own courses

## Problem

An academy could not give its learners a certificate. Certificates were issued only when the platform-wide setting was on, which only a platform admin can change, or when a course's imported source carried certificate settings. Every certificate also showed the platform's name as the issuer, never the academy's.

The course-complete pop-up also said "Preparing your certificate..." while it checked, even when the course offers no certificate.

## Change

**A certificate switch for the organisation**
- New org policy setting `certificatesEnabled`, off by default. An org admin turns it on under Settings → Workspace policies: "Issue certificates for this organization's courses".
- When it is on, learners who complete one of the org's own courses get a certificate in the org's name, signed by the course's mentor. The platform-wide setting can stay off.
- Courses the org does not own are not affected.
- A platform admin can lock the switch through the existing policy overrides, like the other policy settings.

**The academy's name is saved on the certificate**
- New nullable column `Certificate.organization`. It stores the issuing organisation's name when the certificate is issued, so renaming the org later does not change certificates already issued.
- Older certificates have no stored name and still show the platform's name, as before.
- LinkedIn's "Add to profile" keeps using the platform as the issuer, because LinkedIn needs one fixed issuer it recognises.

**Older web app**
- `certificatesEnabled` is optional when the policy is saved. If a web app deployed before this change saves the policy without it, the stored value is left as it is instead of being turned off.

**Wording**
- The pop-up now says "Checking for your certificate..." while it checks, and shows nothing when there is no certificate.

## Not in this PR

- The academy's logo on the certificate. The certificate designs still show the Edorax logo and the "Verified by Edorax" panel. Adding a logo needs an upload, storage and design changes, so it is planned as its own PR.

## Migration

`20261227130000_org_certificates` adds two columns:
- `OrganizationPolicy.certificatesEnabled`: boolean, not null, default false.
- `Certificate.organization`: text, nullable.

No backfill is needed.

## Tests

`server/tests/api/org-certificates.test.ts`, 7 tests:
- No certificate is offered while the switch is off.
- Only an org admin can turn it on (a mentor gets 403).
- The certificate is issued in the org's name, signed by the course's mentor, and the name is saved on it.
- A rename keeps the old name on certificates already issued, and certificates issued after it carry the new name.
- A course the org does not own is unaffected.
- A platform override that turns certificates off stops them.
- A policy save without `certificatesEnabled` leaves it on.

Server typecheck, lint, tests, build and `sync-shared:check` pass. Frontend typecheck, tests and build pass. Lint shows nothing new in the changed files.
