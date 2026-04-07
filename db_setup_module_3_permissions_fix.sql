-- 1. Ensure RLS is enabled on the profiles table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 2. Drop any existing admin update policies on profiles to prevent errors if running twice
DO $$
BEGIN
    DROP POLICY IF EXISTS "Admins can update all profiles" ON public.profiles;
END $$;

-- 3. Create a policy that allows administrators to update the profiles table
-- This is necessary to assign drivers and conductors to a bus (updating their assigned_bus_id)
CREATE POLICY "Admins can update all profiles" ON public.profiles
    FOR UPDATE USING (
        EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    );

-- 4. Just to be completely sure, also ensure admins can view all profiles
DO $$
BEGIN
    DROP POLICY IF EXISTS "Admins can view all profiles" ON public.profiles;
END $$;

CREATE POLICY "Admins can view all profiles" ON public.profiles
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    );
