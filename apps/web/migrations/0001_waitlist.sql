-- Up Migration

-- Early-access signups from the site. This is the site's own database, never the gateway's.
CREATE TABLE waitlist (
  -- Lowercased by the route handler, so one address in two spellings is one row.
  email      text        PRIMARY KEY CHECK (length(email) BETWEEN 3 AND 254),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE waitlist;
