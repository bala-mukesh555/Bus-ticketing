-- FIX for Module 3 (Buses & Profiles)
-- This script handles cases where the buses table was already created with different column names

DO $$
BEGIN
    -- 1. Rename 'id' to 'bus_id' if it exists
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'buses' AND column_name = 'id') THEN
        ALTER TABLE public.buses RENAME COLUMN id TO bus_id;
    END IF;

    -- 2. Rename 'registration_number' to 'bus_number' if it exists
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'buses' AND column_name = 'registration_number') THEN
        ALTER TABLE public.buses RENAME COLUMN registration_number TO bus_number;
    END IF;

    -- 3. Add 'route_id' foreign key if it is missing
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'buses' AND column_name = 'route_id') THEN
        ALTER TABLE public.buses ADD COLUMN route_id UUID REFERENCES public.routes(route_id) ON DELETE SET NULL;
    END IF;

    -- Note: if 'buses' did NOT exist at all, the original script's CREATE TABLE IF NOT EXISTS would have worked.
    -- This handles the case where it DID exist.
END $$;

-- Enable RLS and default policies
ALTER TABLE public.buses ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    -- Drop old conflicting policies if they exist (to avoid errors)
    DROP POLICY IF EXISTS "Admins can manage buses" ON public.buses;
    DROP POLICY IF EXISTS "Everyone can view buses" ON public.buses;
END $$;

CREATE POLICY "Admins can manage buses" ON public.buses
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    );

CREATE POLICY "Everyone can view buses" ON public.buses
    FOR SELECT USING (true);


-- 4. Now we can safely add the assigned_bus_id to profiles (as bus_id is guaranteed to exist)
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS assigned_bus_id UUID REFERENCES public.buses(bus_id) ON DELETE SET NULL;


-- 5. Finally, create the view for the Bus Manager panel
CREATE OR REPLACE VIEW public.bus_assignments_view AS
SELECT 
    b.bus_id,
    b.bus_number,
    b.capacity,
    b.status as bus_status,
    r.route_id,
    r.route_name,
    -- Get driver details
    d.id as driver_id,
    d.full_name as driver_name,
    -- Get conductor details
    c.id as conductor_id,
    c.full_name as conductor_name
FROM public.buses b
LEFT JOIN public.routes r ON b.route_id = r.route_id
LEFT JOIN public.profiles d ON d.assigned_bus_id = b.bus_id AND d.role = 'driver'
LEFT JOIN public.profiles c ON c.assigned_bus_id = b.bus_id AND c.role = 'conductor';
