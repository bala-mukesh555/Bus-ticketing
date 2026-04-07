-- Add columns for robust passenger tracking and automated drop-offs
ALTER TABLE trips 
ADD COLUMN IF NOT EXISTS passengers_boarded INT DEFAULT 0,
ADD COLUMN IF NOT EXISTS passengers_exited INT DEFAULT 0,
ADD COLUMN IF NOT EXISTS current_stop_id UUID REFERENCES stops(stop_id);
