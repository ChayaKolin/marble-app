CREATE TYPE sink_type AS ENUM ('SINGLE', 'DOUBLE');

ALTER TABLE sink_specifications
    ADD COLUMN sink_type          sink_type NOT NULL DEFAULT 'SINGLE',
    ADD COLUMN cabinet_opening_cm INT;
