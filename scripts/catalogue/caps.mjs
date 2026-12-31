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
    source: text(40),
    approved_via: text(40),
    rejection_note: text(500),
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
    source: text(40),
    approved_via: text(40),
    rejection_note: text(500),
    services: set(20, 40),
    agencies: set(20, 40),
    // The server's own list (#196): the import writes the links it is made from, never the column.
    site_ids: set(200, 36),
  },
};

/** `left(value, n)`: the first n Unicode code points, as Postgres counts characters. */
const cut = (value, n) => (typeof value === 'string' ? Array.from(value).slice(0, n).join('') : value);

/**
 * `cap_text_set`: not an array → []; JSON nulls dropped; the first `items`; each cut. The trigger writes
 * a member that is not text as its jsonb text (`5.0`, `{"a": 1}`), which JS cannot spell the same way,
 * so a place holding one would differ from its last values on every run. The import's sources only give
 * text, so such a member is a bug, and it stops the run rather than rewriting the place for ever.
 */
const cutSet = (field, value, { items, each }) => {
  if (!Array.isArray(value)) return [];
  const kept = value.filter((item) => item !== null && item !== undefined).slice(0, items);
  if (kept.some((item) => typeof item !== 'string')) throw new Error(`${field} holds a member that is not text`);
  return kept.map((item) => cut(item, each));
};

/** A copy of `values` with every capped field that is present cut as the trigger would cut it. */
export const capValues = (table, values) => {
  const out = { ...values };
  for (const [field, cap] of Object.entries(CAPS[table])) {
    if (!(field in out)) continue;
    out[field] = 'text' in cap ? cut(out[field], cap.text) : cutSet(field, out[field], cap);
  }
  return out;
};
