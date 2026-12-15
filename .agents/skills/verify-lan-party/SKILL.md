---
name: verify-lan-party
description: Verify the LAN Party React and Cloudflare Worker website through its browser UI using isolated local D1 fixtures. Use for feature acceptance, release smoke checks, or investigating user-visible regressions.
---

# Verify LAN Party

Start at the repository root with its locked dependencies installed. Read the [feature map](features/README.md) to choose a journey. Use fictional data and the loopback instance created for this run.

## Launch

In a dedicated PowerShell terminal run:

```powershell
$run = [guid]::NewGuid().ToString('N')
./scripts/verify-lan-party.ps1 -Action Start -RunId $run -Port 8797
```

The helper prints the run ID and uses the real production frontend build, the real Worker and every checked-in migration. Its temporary Wrangler config points at a fresh local D1 and isolated assets. Confirm Wrangler's migration prompt only when it shows the local `lan-party-verification` database. It seeds one published and one draft News article. It serves only loopback and refuses an occupied port or reused scratch directory. Keep this terminal running until the journey is complete. For another simultaneous run use a different run ID and port.

## Doctor

From a second terminal, set `$run` to the launch ID and use the same port:

```powershell
./scripts/verify-lan-party.ps1 -Action Doctor -RunId $run -Port 8797
```

Wait for this check to pass before driving the browser. It requires the expected build marker and confirms that the actual D1-backed News API returns this run's published fixture. Health alone only proves the Worker responds. If the check fails, inspect the launch output and the run ID and port before retrying.

## Drive and collect evidence

Use a fresh browser tab through the available browser automation surface. Open the exact loopback URL from Doctor. Drive the named controls in the relevant feature map, and wait for the observed state after each action. Never seed state through the browser or replace API responses for this journey.

Store evidence at `.wrangler/verification/evidence/<run-id>/`, outside the disposable runtime directory. Record the revision, environment, starting data, visible actions, resulting routes and UI, pass/fail, and any omitted coverage. Keep the relevant rendered accessibility text and a screenshot when the browser surface can export one. For mutations, cross-check the resulting state in a separate read-only view. Keep evidence free of secrets, accounts, and real participant data.

## Cleanup

Close the browser tab created for the run and stop the dedicated foreground Wrangler terminal with Ctrl+C. Then run:

```powershell
./scripts/verify-lan-party.ps1 -Action Clean -RunId $run -Port 8797
```

Clean checks the port is closed and removes only that run's scratch directory. Confirm the evidence directory still exists after cleanup. For a failed launch, stop that launch session and use the same cleanup command.

## Helpers

`scripts/verify-lan-party.ps1` implements Start, Doctor, and Clean. The default fixture covers public News. The map lists additional prerequisites before testing signed-in routes. The separate `node --test scripts/finish-wizard-browser.test.mjs` suite covers scripted wizard failures and does not replace a journey through the running site.
