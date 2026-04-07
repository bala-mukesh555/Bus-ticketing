ALTER TABLE trips ADD COLUMN IF NOT EXISTS direction text DEFAULT 'forward' CHECK (direction IN ('forward', 'backward'));
