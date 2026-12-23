# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## Supabase security hardening

After applying the existing schema scripts, run `supabase/security_hardening.sql` in the Supabase SQL Editor. It tightens table and Storage policies, limits borrow-record changes to valid owner/admin actions, and moves car status synchronization into database triggers.

Before running `supabase/cars.sql` in production, remove or skip its final sample-car insert so test vehicles are not added to the live fleet.

Deploy the updated `notify-activity` and `password-reset` Edge Functions and configure the `ALLOWED_ORIGINS` Supabase secret as a comma-separated list of the exact app origins, for example `https://your-app.example,https://preview.example`. Browser requests to those functions will be rejected until their origin is included. Set the secret before deploying and deploy both functions so production uses the new authorization checks.

The role checks depend on `user_directory_auth.sql` having linked each real Auth account through `auth_user_id`. Test role access using separate authenticated User, Manager, and Admin accounts; the local mock-login mode does not create Supabase Auth sessions and is not suitable for validating these database policies.
