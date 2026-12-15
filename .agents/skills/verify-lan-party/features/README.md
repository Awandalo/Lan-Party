# LAN Party browser journey map

Run the launch and Doctor steps in [the skill](../SKILL.md) before opening the site. Select an entry point below and use accessible names, page headings and URLs as the evidence. Record any unmet prerequisite in the run log. Retain the action sequence and observed state outside the runtime directory.

| Area | Verification |
| --- | --- |
| [Public navigation](public-navigation.md) | Menu, route transitions, direct reload and unknown pages |
| [Member accounts](member-accounts.md) | Registration, explicit email confirmation, sign in/out and protected pages |
| [Administration](administration.md) | Permission-gated navigation and management |
| [Events and billing](events-and-billing.md) | Event discovery, registrations, attendance review and locked bills |
| [News and polls](news-and-polls.md) | Published article discovery, visibility and voting |
| [Feedback](feedback.md) | Member submission, visibility and administration triage |

The baseline helps verify public pages and the signed-out News journey. It supplies no account, administrator, event, poll, or feedback fixtures. Follow [local authentication development](../../../../README.md#local-authentication-development) for the actual local mail and registration prerequisites. Provision any next fixtures only in this run's disposable D1. Never point a local journey at hosted services.
