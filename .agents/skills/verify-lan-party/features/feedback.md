# Feedback

Members submit feedback, review their own submissions, and authorized staff triage them.

## Sub-features

- Member submission and own history, staff triage and item visibility.

## How to get to it (user POV)

Sign in and use the Feedback entry in the header for `/account/feedback`. Authorized staff can open the administration Feedback section at `/manage/feedback`.

## Driving it with browser controls

Preconditions: Enable the documented local auth and feedback gates. Provision a fictional member, another member, and staff with appropriate feedback access.

- Submit a fictional report in the member view and verify its title and status after reload. Confirm the other member cannot access that report.
- Use the staff view to find the submission and change an allowed local status. Reload both views and verify the expected status.

## Gotchas

The baseline does not provide active auth, feedback permissions or any reports. Use local-only fixtures and keep GitHub issue integration and external delivery outside the run.
