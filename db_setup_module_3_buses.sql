-- 1. Create buses table
CREATE TABLE IF NOT EXISTS public.buses (
    bus_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bus_number TEXT NOT NULL UNIQUE,
    route_id UUID REFERENCES public.routes(route_id) ON DELETE SET NULL,
    capacity INTEGER DEFAULT 50,
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'maintenance')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Turn on RLS for buses
ALTER TABLE public.buses ENABLE ROW LEVEL SECURITY;

-- Admins can do everything
CREATE POLICY "Admins can manage buses" ON public.buses
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles 
            WHERE id = auth.uid() AND role = 'admin'
        )
    );

-- Everyone (drivers, users, etc.) can view active buses
CREATE POLICY "Everyone can view buses" ON public.buses
    FOR SELECT
    USING (true);


-- 2. Add assigned_bus_id to profiles
-- This allows Drivers and Conductors to be attached to exactly one bus
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS assigned_bus_id UUID REFERENCES public.buses(bus_id) ON DELETE SET NULL;

-- 3. Create a view to easily query Bus -> Route -> Driver/Conductor assignments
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
    d.display_name as driver_name,
    -- Get conductor details
    c.id as conductor_id,
    c.display_name as conductor_name
FROM public.buses b
LEFT JOIN public.routes r ON b.route_id = r.route_id
LEFT JOIN public.profiles d ON d.assigned_bus_id = b.bus_id AND d.role = 'driver'
LEFT JOIN public.profiles c ON c.assigned_bus_id = b.bus_id AND c.role = 'conductor';
