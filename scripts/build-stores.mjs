// Rebuilds stores.txt, the list of Costco tire centres the search box uses.
// Run it when Costco opens new stores:  node scripts/build-stores.mjs
// Needs Node 18+. Takes a couple of minutes: it tries every warehouse number.

import { writeFileSync } from "node:fs";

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

await Promise.all(Array.from({ length: WORKERS }, worker));
found.sort((a, b) => a[0] - b[0]);
writeFileSync(new URL("../stores.txt", import.meta.url), found.map((f) => f.join("|")).join("\n") + "\n");
console.log(`Wrote ${found.length} stores to stores.txt`);
