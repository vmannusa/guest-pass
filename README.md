# Guest Pass

Save your guests' cars once, then register them for visitor parking with a tap.

- **App:** static page on GitHub Pages. No personal details are in this repo.
- **List:** saved on the device, and synced through Firebase once `config.js` is filled in and `database.rules.json` is published.
- **Robot:** `.github/workflows/register.yml` runs `robot/register.mjs`, which fills in the public visitor form in Chrome. Each request is encrypted in the app with a key that only the app and the `ROBOT_KEY` secret hold, because this repo's run history is public.

## Set up the robot
1. In the app, open Settings and tap **Copy robot key**. In this repo, add it under Settings > Secrets and variables > Actions as `ROBOT_KEY`.
2. Create a fine-grained GitHub token limited to this repo, with **Actions: read and write**. Paste it into the app's Settings.
3. Tap **Practice run**. It fills in the form and stops before submitting.

"Requested" means the parking site accepted the request. The approval email is the proof of a permit.

If the site shows a CAPTCHA or refuses the robot, the robot stops and the app says so.

The token and key live in this browser's storage, which other pages on the same `github.io` address can read. That is why the token should be limited to this one repo.
