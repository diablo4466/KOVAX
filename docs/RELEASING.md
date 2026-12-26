# Putting out an update

1. Raise `version` in `package.json`, for example `0.1.0` to `0.1.1`. KOVAX only offers a version that is higher than its own.
2. Write `docs/releases/v0.1.1.md` and add the changes to `CHANGELOG.md`. Commit.
3. `npm run dist`. It makes the setup, the source and `SHA256SUMS.txt` in `dist/`.
4. On GitHub: **Releases, Draft a new release**. New tag `v0.1.1`, the text from step 2, and all three files from `dist/`. Leave the file names as they are, leave **Set as a pre-release** off, and press **Save draft**.
5. **Actions, Source, Run workflow**. It checks the files and puts the source on the main page.
6. Open the draft and press **Publish release**. From then on every KOVAX that opens shows the Update button.

KOVAX looks at the latest release of the address under `repository` in `package.json`. It installs a setup only if it matches the checksums of the release.
