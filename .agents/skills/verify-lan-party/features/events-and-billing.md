# Events and billing

Visitors find events, members register, and staff review attendance and lock bills.

## Sub-features

- Event listing and detail, member and guest registration, attendance review, finalization and payment views.

## How to get to it (user POV)

Use **Events** in navigation for `/events`. Open a published event for registration. Staff open the corresponding event in Administration.

## Driving it with browser controls

Preconditions: Provision a fictional published event and member in local D1 with registration active. Use a separate staff account with the applicable Events and Finance permissions.

- Register the fictional member and reload **Your registration & crew**. Verify the selected dates and counts. Use a separate fixture for guest or waitlist behavior.
- On a disposable event eligible to finish, open **Finish event** and follow **Next: bills** and **Next: confirm**. Confirm and verify locked final bills, the member's own bill, and a denied cross-account view.

## Gotchas

The public News baseline provides no event, registration, or staff fixture. Finishing is permanent within the run. Use local mail only, and use **Skip payment emails** when testing closure with payable bills.
