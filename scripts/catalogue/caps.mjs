// The text caps #59's triggers apply (supabase/migrations/20260902090700_text_caps.sql), as the
// import needs them: a source's `last_values` are what it gave, cut exactly as the trigger cuts it,
// so a stored row and the last values never differ by a cut alone and a second run writes nothing.
// caps.test.mjs reads the trigger file and fails when this table and the triggers disagree.

const text = (n) => ({ text: n });
const set = (items, each) => ({ items, each });

export const CAPS = {
  dive_sites: {
    name: text(255),
    country: text(40),
    salinity: text(40),
    water_body: text(40),
    suitable_for: text(40),
    description: text(2000),
    wreck_name: text(255),
    research: text(40),
    notice: text(40),
    alt_names: set(10, 255),
    entry: set(20, 40),
    site_types: set(20, 40),
  },
  dive_centers: {
    name: text(255),
    country: text(40),
    website: text(255),
    address: text(255),
    phone: text(255),
    email: text(255),
    opening_hours: text(255),
    description: text(2000),
    services: set(20, 40),
    agencies: set(20, 40),
  },
};

/** `left(value, n)`: the first n Unicode code points, as Postgres counts characters. */
const cut = (value, n) => (typeof value === 'string' ? Array.from(value).slice(0, n).join('') : value);

/** `cap_text_set`: not an array → []; JSON nulls dropped; the first `items`; each as text, cut. */
const cutSet = (value, { items, each }) =>
  Array.isArray(value)
    ? value
        .filter((item) => item !== null && item !== undefined)
        .slice(0, items)
        .map((item) => cut(typeof item === 'string' ? item : JSON.stringify(item), each))
    : [];

/** A copy of `values` with every capped field that is present cut as the trigger would cut it. */
export const capValues = (table, values) => {
  const out = { ...values };
  for (const [field, cap] of Object.entries(CAPS[table])) {
    if (!(field in out)) continue;
    out[field] = 'text' in cap ? cut(out[field], cap.text) : cutSet(out[field], cap);
  }
  return out;
};
