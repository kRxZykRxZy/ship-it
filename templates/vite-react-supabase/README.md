# vite-react-supabase template

The starting point for every generated app. Added in Phase 2.

Generated apps are a copy of this template with:
- Supabase auth wired up (`@supabase/supabase-js`)
- a README explaining how to run and deploy **without Ship It**
- RLS on every table, with policies verified before publishing
- package.json using only allowlisted, pinned dependency versions

Until Phase 2 is built, this folder is intentionally empty. The stack also has
a `StackTemplate` interface (server/src/providers/hosting.ts) so more stacks can
be added later.