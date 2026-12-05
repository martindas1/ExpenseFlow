
## Git and deployment rules
- Work on the `dev` branch. Never commit or push directly to `main`.
- Production deployment = merging dev into main via a pull request. GitHub Actions
  ("Deploy to SharePoint") then uploads the .sppkg to the tenant app catalog.
- When the user asks to release, deploy, ship or push to production, use the /release skill.
- Never commit certificates (*.pfx, *.cer) or secrets.
- When I say deploy, release, ship or push to production, run the release skill end to end
  without asking me to do anything by hand. My saying it is the go-ahead.
- "push" on its own means the same full production release.
- Only stop and ask if the build fails, CI fails, the deployment fails, or there are merge conflicts.
- If `gh` is not on PATH, use "C:\Program Files\GitHub CLI\gh.exe".

