# News and polls

Visitors read published updates and eligible members vote or interact with News.

## Sub-features

- Published listing and article detail, draft exclusion, public direct entry, reactions, comments and poll votes.

## How to get to it (user POV)

From Home choose **News** in **Main navigation**. On narrow screens, open **Open navigation** first. Open an article title or **Read article**. On the article, **All news** returns to the list.

## Driving it with browser controls

Preconditions: Doctor passed on the actual local Worker. The baseline seeds **Fictional LAN News Journey** and an unpublished **Fictional Private Draft**, with a run-specific slug.

- From Home click **News** in **Main navigation**, opening the drawer first if needed. Wait for heading **News** and the published article link. Verify the draft title is absent.
- Click **Read article**. Verify `/news/verification-<run-id>` and the article heading and body, `Bring a fictional keyboard to the community room.` Check that the signed-out reactions load without an error, then reload and verify the same content renders directly.
- Click **All news** and verify the published article link reappears. Cross-check that the read-only `/api/news` response lists that slug and that `/api/news/verification-<run-id>-draft` returns HTTP 404.
- For polls, provision a separate published, open poll and an eligible local member. Open **View poll**, save a choice, and verify it after reload. Test reactions and comments with separate signed-in fixtures and compare with the signed-out view.

## Gotchas

The seed inserts fixture rows to establish preconditions. It does not cover editorial publishing. The launcher sets `AUTH_PUBLIC_ORIGIN` to the exact loopback URL so the signed-out reactions endpoint can load. A fresh article has no reactions, so the UI shows no reaction counts. The baseline has no poll, comment or signed-in fixture. Use additional isolated fixtures to verify voting, posting a reaction, comments and moderation.
