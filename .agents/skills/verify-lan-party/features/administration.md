# Administration

Staff use the role-gated administration pages to manage members and other site features.

## Sub-features

- Administration navigation, Members, Roles & Permissions, and permission boundaries.

## How to get to it (user POV)

Sign in and open **Administration** from site navigation, then choose the relevant section under `/manage`.

## Driving it with browser controls

Preconditions: Local auth works. Provision separate fictional staff and ordinary accounts, with only the required grants on the staff fixture.

- Open Administration with the staff account and choose Members or Roles & Permissions. Verify the expected list and visible controls for the granted role.
- If testing an authorized fictional edit, save and reload the page to verify the persisted value. Use the ordinary account to compare navigation and direct entry and confirm denial.

## Gotchas

No staff accounts or grants are in the baseline. A hidden navigation item alone does not establish backend enforcement. Use disposable role assignments and independent signed-in sessions.
