// Rebuilds stores.txt, the list of Costco tire centres the search box uses.
// Run it when Costco opens new stores:  node scripts/build-stores.mjs
// Needs Node 18+. Takes a couple of minutes: it tries every warehouse number.

// To refresh only the coordinates:      node scripts/build-stores.mjs --coords-only

import { readFileSync, writeFileSync } from "node:fs";

const API = "https://api.waitwhile.com/v2/public/locations/";
const MAX_NUMBER = 1999;
const WORKERS = 6;

const found = [];
let next = 1;

async function worker() {
  while (next <= MAX_NUMBER) {
    const n = next++;
    const id = "costcotire-" + String(n).padStart(5, "0");
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(API + id);
        if (res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
          continue;
        }
        if (!res.ok) break; // 404 = no such store, 403 = not public
        const x = await res.json();
        const name = String(x.name || "").replace(/^\d+\s*[–-]\s*/, "").trim();
        const city = (x.address?.city || "").trim();
        found.push([
          n, name,
          city.toLowerCase() === name.toLowerCase() ? "" : city,
          x.address?.state?.code || "",
          (x.address?.zip || "").trim(),
        ]);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }
}

// Waitwhile's own coordinates are the same placeholder for every store, so the
// position comes from the postal code instead (GeoNames data via zippopotam.us).
// US and Puerto Rico resolve by ZIP; Canada only by the first three characters,
// which is good to a few km in the cities where the stores are.
// Postal codes too new for that data set. Approximate, typed in by hand.
const geoCache = new Map([
  ["us/75033", ["33.1850", "-96.8450"]],  // Frisco, TX
  ["us/97703", ["44.0800", "-121.3300"]], // Bend, OR
  ["ca/T3T", ["50.9850", "-114.1450"]],   // Tsuut'ina (SW Calgary), AB
]);
async function geocode(region, zip) {
  const ca = /^[A-Z]\d[A-Z]/i.test(zip);
  const country = ca ? "ca" : region === "PR" ? "pr" : "us";
  const code = ca ? zip.slice(0, 3).toUpperCase() : zip.replace(/\D/g, "").slice(0, 5).padStart(5, "0");
  const key = `${country}/${code}`;
  if (geoCache.has(key)) return geoCache.get(key);
  let value = ["", ""];
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`https://api.zippopotam.us/${key}`);
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
        continue;
      }
      if (res.ok) {
        const place = (await res.json()).places?.[0];
        if (place) value = [Number(place.latitude).toFixed(4), Number(place.longitude).toFixed(4)];
      }
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  geoCache.set(key, value);
  return value;
}

const storesFile = new URL("../stores.txt", import.meta.url);

if (process.argv.includes("--coords-only")) {
  // Keep the current store list and only refresh the coordinates.
  for (const line of readFileSync(storesFile, "utf8").split("\n")) {
    if (line.trim()) found.push(line.trim().split("|").slice(0, 5));
  }
} else {
  await Promise.all(Array.from({ length: WORKERS }, worker));
}
found.sort((a, b) => a[0] - b[0]);

let at = 0, missing = 0;
await Promise.all(Array.from({ length: WORKERS }, async () => {
  while (at < found.length) {
    const f = found[at++];
    const [lat, lng] = await geocode(f[3], f[4]);
    if (!lat) missing++;
    f[5] = lat; f[6] = lng;
  }
}));

writeFileSync(storesFile, found.map((f) => f.join("|")).join("\n") + "\n");
console.log(`Wrote ${found.length} stores to stores.txt (${missing} without coordinates)`);
