-- 1. Point user_id to public.profiles instead of auth.users
ALTER TABLE public.role_requests
DROP CONSTRAINT IF EXISTS role_requests_user_id_fkey;

ALTER TABLE public.role_requests
ADD CONSTRAINT role_requests_user_id_fkey
FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- 2. Point reviewed_by to public.profiles instead of auth.users
ALTER TABLE public.role_requests
DROP CONSTRAINT IF EXISTS role_requests_reviewed_by_fkey;

ALTER TABLE public.role_requests
ADD CONSTRAINT role_requests_reviewed_by_fkey
FOREIGN KEY (reviewed_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
