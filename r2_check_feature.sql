-- ROLES & ACCESS R2 - make sure the feature row exists. Safe to run more than once.
-- Step 1: look
SELECT code, name, default_enabled FROM features WHERE code = 'role_access';

-- Step 2: ONLY if Step 1 returned no row, run this:
-- INSERT INTO features (code, name, default_enabled)
-- SELECT 'role_access', 'Roles & Access', false
-- WHERE NOT EXISTS (SELECT 1 FROM features WHERE code = 'role_access');
