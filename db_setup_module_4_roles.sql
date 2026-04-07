-- Module 4: Role Requests Admin Flow

CREATE TABLE IF NOT EXISTS public.role_requests (
    request_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    requested_role TEXT CHECK (requested_role IN ('driver', 'conductor')) NOT NULL,
    status TEXT CHECK (status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

-- RLS
ALTER TABLE public.role_requests ENABLE ROW LEVEL SECURITY;

-- Admins can do everything
CREATE POLICY "Admins can manage role_requests" ON public.role_requests
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    );

-- Users can view their own requests
CREATE POLICY "Users can view their own role_requests" ON public.role_requests
    FOR SELECT USING (user_id = auth.uid());

-- Users can create requests for themselves
CREATE POLICY "Users can create role_requests" ON public.role_requests
    FOR INSERT WITH CHECK (user_id = auth.uid());


-- 6. Enforce balamukesh555@gmail.com as Admin
UPDATE public.profiles
SET role = 'admin'
WHERE email = 'balamukesh555@gmail.com';
