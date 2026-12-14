ALTER TABLE orders
    ADD COLUMN agreed_deposit_amount NUMERIC(12,2),
    ADD COLUMN workflow_draft TEXT;