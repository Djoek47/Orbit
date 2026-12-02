-- console_staff_user_id(email) answered anyone, signed in or not, with the account id of a
-- staff member's email (and so whether an email belongs to staff). Only trusted server code
-- (service role) needs it.
revoke execute on function public.console_staff_user_id(text) from public, anon, authenticated;
grant execute on function public.console_staff_user_id(text) to service_role;
