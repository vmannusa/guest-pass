# Guest Pass

Save your guests' cars once, then register them for 3 days of visitor parking with a tap. Guests can also register themselves from a link.

| Piece | What it does |
| --- | --- |
| GitHub Pages | `index.html` is the family app, `guest.html` is the page guests open |
| Firebase | Keeps the shared list. `database.rules.json` protects it |
| `doorbell/Code.gs` | Google Apps Script that starts the robot, so the GitHub token never reaches a browser |
| GitHub Actions | `robot/register.mjs` fills in the public visitor form on smart-parking.app |

No names, plates or addresses are in this repo or its logs.

## Setup
1. Publish `database.rules.json` in Firebase > Realtime Database > Rules.
2. Open the app and sign in with Google. In Settings, tap **Copy robot key** and save it in this repo as the Actions secret `ROBOT_KEY`.
3. Add your smart-parking.app password as the Actions secret `PARKING_PASSWORD`. The robot signs in as you, because the site texts a code to anyone who is not signed in.
4. Create a fine-grained GitHub token for only this repo with **Actions: read and write**. In the Apps Script project, add it as the script property `GITHUB_TOKEN`.
5. Run `checkSetup` once, then deploy as a web app: run as **Me**, access **Anyone**. Paste the `/exec` address into the app's Settings.
6. Tap **Practice run**. It signs in, fills in the real form, checks the confirmation and cancels.

## Good to know
- "Approved" means the robot saw the permit on your Visitors Permit list. A car that already has a permit is not submitted again.
- The property allows each car 3 days a week. If fewer are left, the robot asks for exactly those.
- If the site shows a CAPTCHA or refuses the robot, the robot stops and says so.
- The robot key and the family link both open the whole list. The guest link does not.
- Update the token in the script property when it expires.

- The app shows active and expired permits from the parking site's own list. It checks when opened if the last check is over 30 minutes old. **Renew** submits right away, with no second question.
- Guests found in the permit history are saved to the list. Deleting a car keeps it from coming back.

## Plate reading
`models/` holds two MIT-licensed models by ankandrew: the detector from [open-image-models](https://github.com/ankandrew/open-image-models) and the reader from [fast-plate-ocr](https://github.com/ankandrew/fast-plate-ocr). They run in the browser with onnxruntime-web.
