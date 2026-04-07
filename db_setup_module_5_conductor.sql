-- Modify the ticket_status enum to include 'boarded' if it uses an enum,
-- Or string constraint check. Let's check the schema first.
ALTER TYPE ticket_status ADD VALUE IF NOT EXISTS 'boarded';
