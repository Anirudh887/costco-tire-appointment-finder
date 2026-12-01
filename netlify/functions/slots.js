// Netlify function: finds the earliest tire appointment at the requested
// Costco tire centres by proxying Waitwhile's public API.
//
// GET /.netlify/functions/slots?stores=547,1316&service=Seasonal%20Exchange%204%20Wheels/8%20Tires&vehicle=std
//
// It only ever calls api.waitwhile.com for ids of the form costcotire-NNNNN,
// so it can't be used as a general proxy.

const API = "https://api.waitwhile.com/v2/public";

// "First available bay" resource. Same id at every store.
const RESOURCE_ID = "JozOBUXIJXgIwnO0wcvA";

// Vehicle type is its own required category at every store.
const VEHICLES = {
  std: "Standard Wheel Vehicle",
  dual: "1 Ton / Dual Rear Wheel",
};

const MAX_STORES = 30;
const LOCATION_TTL_MS = 6 * 60 * 60 * 1000; // service ids rarely change
const SLOT_TTL_MS = 60 * 1000; // be polite to Waitwhile when several people refresh

const locationCache = new Map();
const slotCache = new Map();

function cached(map, key, ttl) {
  const hit = map.get(key);
  return hit && Date.now() - hit.at < ttl ? hit.value : undefined;
}

async function getJson(url) {
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  const text = await res.text();
  if (res.status === 404) throw new Error("store not found");
  if (!res.ok) throw new Error(`Waitwhile returned HTTP ${res.status}`);
  return JSON.parse(text);
}

// "YYYY-MM-DDTHH:MM" in the store's own time zone, which is what the API expects.
function localNow(timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

async function getLocation(id) {
  const hit = cached(locationCache, id, LOCATION_TTL_MS);
  if (hit) return hit;
  const loc = await getJson(`${API}/locations/${id}`);
  // Service ids differ per store, so index the bookable ones by name.
  // Categories have no parentId and share names with their children, so skip them.
  const services = {};
  for (const [sid, s] of Object.entries(loc.servicesById || {})) {
    if (s.parentId && s.isActive && s.isActiveBooking && s.access === "PUBLIC") {
      services[s.name] = sid;
    }
  }
  const info = {
    name: String(loc.name || id).replace(/^\d+\s*[–-]\s*/, ""),
    city: loc.address?.city || "",
    state: loc.address?.state?.code || "",
    timezone: loc.timezone || "America/Toronto",
    hasResource: (loc.availableBookingResourceIds || []).includes(RESOURCE_ID),
    bookingOpen: loc.isPublicBooking !== false && loc.isBookingActive !== false,
    services,
  };
  locationCache.set(id, { at: Date.now(), value: info });
  return info;
}

async function checkStore(number, serviceName, vehicleName) {
  const id = `costcotire-${String(number).padStart(5, "0")}`;
  const base = { number, id };
  try {
    const loc = await getLocation(id);
    Object.assign(base, { name: loc.name, city: loc.city, state: loc.state });

    if (!loc.bookingOpen) return { ...base, error: "online booking is off at this store" };
    const serviceId = loc.services[serviceName];
    const vehicleId = loc.services[vehicleName];
    if (!serviceId) return { ...base, error: "service not offered here" };
    if (!vehicleId) return { ...base, error: "vehicle type not offered here" };

    const key = `${id}|${serviceId}|${vehicleId}`;
    let slot = cached(slotCache, key, SLOT_TTL_MS);
    if (slot === undefined) {
      const from = localNow(loc.timezone);
      const to = `${Number(from.slice(0, 4)) + 1}${from.slice(4, 10)}T00:00`;
      const params = new URLSearchParams({ fromDate: from, toDate: to, maxNumSlots: "1" });
      if (loc.hasResource) params.append("resourceIds", RESOURCE_ID);
      params.append("serviceIds", serviceId);
      params.append("serviceIds", vehicleId);
      const data = await getJson(`${API}/visits/${id}/first-available-slots?${params}`);
      const first = Array.isArray(data) ? data.find((s) => s && s.date) : null;
      slot = first ? { earliest: first.date, spots: first.numAvailableSpots ?? null } : null;
      slotCache.set(key, { at: Date.now(), value: slot });
    }
    return { ...base, earliest: slot ? slot.earliest : null, spots: slot ? slot.spots : null };
  } catch (e) {
    return { ...base, error: e.name === "TimeoutError" ? "timed out" : e.message };
  }
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
    body: JSON.stringify(body),
  };
}

exports.handler = async (event) => {
  const q = event.queryStringParameters || {};

  const stores = [...new Set(String(q.stores || "").split(",").map((s) => s.trim()).filter(Boolean))];
  if (!stores.length) return json(400, { error: "pick at least one store" });
  if (stores.length > MAX_STORES) return json(400, { error: `at most ${MAX_STORES} stores per check` });
  if (!stores.every((s) => /^\d{1,5}$/.test(s))) return json(400, { error: "stores must be Costco warehouse numbers" });

  const serviceName = String(q.service || "").trim();
  if (!serviceName || serviceName.length > 120) return json(400, { error: "pick a service" });

  const vehicleName = VEHICLES[q.vehicle || "std"];
  if (!vehicleName) return json(400, { error: "vehicle must be std or dual" });

  const results = await Promise.all(stores.map((n) => checkStore(Number(n), serviceName, vehicleName)));
  results.sort((a, b) => {
    if (a.earliest && b.earliest) return a.earliest < b.earliest ? -1 : a.earliest > b.earliest ? 1 : 0;
    if (a.earliest) return -1;
    if (b.earliest) return 1;
    return String(a.name || a.id).localeCompare(String(b.name || b.id));
  });

  return json(200, { checkedAt: new Date().toISOString(), service: serviceName, vehicle: vehicleName, results });
};
