# Costco tire appointment finder

Pick any Costco tire centres and a service, and see which store has the earliest opening. No login. Each person's setup is saved in their browser and in the page URL, so a setup can be bookmarked or sent to someone.

## Files

- `index.html`: the page (search, store list, service picker, results).
- `stores.txt`: directory of tire centres for the search box, one per line as `number|name|city|region|postal`.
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

Needs Node 18+. It tries every warehouse number up to 1999 and rewrites `stores.txt`.
