# Changelog

## 2.4.0 - 2026-12-26
- Handles the weekly limit of 3 days per car: if fewer days are left, the robot requests those.

## 2.3.0 - 2026-12-26
- When the parking site says no, the app shows its exact words.
- Asks for make, model and color when the site has nothing on file for a plate, since it requires them.

## 2.2.1 - 2026-12-26
- After submitting, the robot keeps checking the permit list for about two and a half minutes until the approval shows up.
- A clear box with a link when the parking password is missing or wrong.
- Old "not sure" messages clear up once the permit list has been checked.

## 2.2.0 - 2026-12-26
- Active and expired permits, read from the parking site itself, including ones made in the parking app.
- One-tap Renew on expired permits.
- A photo of a saved car's plate registers it right away. A new plate needs one tap, after you compare it with the photo.
- Checks by itself when opened, plus a Refresh button.
- Guests from the permit history are added to the list.

## 2.1.0 - 2026-12-26
- The robot signs in to the parking site, which skips the texted code.
- Checks the Visitors Permit list first, so a car with a permit is not submitted twice, and again afterward to confirm the approval and its end time.
- Practice run now goes all the way to the confirmation and cancels.
- No more GitHub failure emails for results the app already shows.

## 2.0.1 - 2026-12-25
- The robot waits for boxes that reformat themselves, checks what it typed and retypes if needed.

## 2.0.0 - 2026-12-25
- Always registers for 3 days.
- Guest page: friends and family register their own car from a link and are saved to the list.
- Take or choose a photo of a plate. It is read on the phone and never uploaded.
- Live search by name, plate or car, forgiving typos and look-alikes such as 0/O and 1/I. Names are optional.
- The robot looks up make, model and color from the plate.
- Uses the house number if the site insists on a parking space.
- The list is shared through Firebase, with a family link. A small Google Apps Script "doorbell" starts the robot, so no GitHub token is kept in the browser.

## 1.0.0 - 2026-12-25
- First version: saved cars, several cars at once, import and export, and the robot with a practice mode.
