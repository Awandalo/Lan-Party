# Public navigation

Signed-out visitors can find the public content and return home through the common site navigation.

## Sub-features

- Open and close the navigation panel, visit Home, News and Events, and follow Privacy Policy from the footer.
- Reload a public route and exercise the missing-page state.

## How to get to it (user POV)

Open the loopback home page and use **Main navigation** in the desktop sidebar or **Open navigation** in the narrow-screen header.

## Driving it with browser controls

Preconditions: Doctor passed and the browser has no local sign-in.

- Follow Events or News from the sidebar or the drawer. Verify the destination heading and URL. If using the drawer, verify it closes.
- Reload the selected page and verify that it renders at the same route. Use the menu to return home.
- Open a fictional nonexistent URL. Verify the public missing-page screen and HTTP 404 for a direct document request.

## Gotchas

Public navigation is separate from signed-in authorization. The News proof exercises Home → News and a direct article reload. Events, privacy and the generic missing route need their own checks.
