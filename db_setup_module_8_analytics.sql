-- Add fare column to tickets table for revenue tracking
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS fare numeric(10,2) DEFAULT(FLOOR(RANDOM() * 30) + 20); -- default between 20 to 50
