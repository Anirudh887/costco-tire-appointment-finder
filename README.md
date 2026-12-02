# Costco tire appointment finder

Pick any Costco tire centres and a service, and see which store has the earliest opening. No login. Each person's setup is saved in their browser and in the page URL, so a setup can be bookmarked or sent to someone.

## Screenshots

Picking stores, by search or by distance from you:

![Store picker with the nearby list and distance slider](docs/nearby-stores.png)

Results, earliest opening first:

![Service picker and the earliest openings table](docs/earliest-openings.png)

## Files

- `index.html`: the page (search, store list, service picker, results).
- `stores.txt`: directory of tire centres for the search box, one per line as `number|name|city|region|postal|lat|lng`.
- `netlify/functions/slots.js`: looks up each store's service ids and asks Waitwhile for the first open slot.
- `scripts/build-stores.mjs`: regenerates `stores.txt`.
- `netlify.toml`: tells Netlify where the function is.

## Deploy

Push this folder to a Git repo and import it in Netlify, or drag the folder onto app.netlify.com/drop. There is no build step and no environment variables.

Local test: `npx netlify-cli dev`

## How it works

`GET /.netlify/functions/slots?stores=547,1316&service=<service name>&vehicle=std|dual`

For each store the function reads `/v2/public/locations/costcotire-NNNNN`, finds the service and vehicle type by name (the ids differ per store), then calls `first-available-slots` using the store's own time zone. Store details are cached for 6 hours and slot results for 60 seconds while the function instance is warm. A request can cover at most 30 stores.

Shareable link format: `/?stores=547,1316&service=seasonal4&vehicle=std`. Service keys are listed at the top of the script in `index.html`.

## Updating the store list

    node scripts/build-stores.mjs

Needs Node 18+. It tries every warehouse number up to 1999 and rewrites `stores.txt`, then looks up each store's coordinates. To refresh only the coordinates of the stores already listed, add `--coords-only`.

## Nearby stores

"Find stores near me" asks the browser for a location, then lists the tire centres within the distance set on the slider (5 to 300, in km or miles), closest first. The location is rounded to about a kilometre and saved in the browser only. It is not part of the shareable link and is never sent to the function.

Distances are straight-line, not driving distance. Store positions come from the postal code (GeoNames data via zippopotam.us), because Waitwhile reports the same placeholder coordinates for every store. US stores are placed by ZIP code. Canadian stores are placed by the first three characters of the postal code, so they can be a few km off. Three postal codes missing from that data are set by hand at the top of the geocoding section in `scripts/build-stores.mjs`.
