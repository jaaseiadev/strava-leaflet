Strava + Leaflet (React + Vite)

What this app does
- OAuth login with Strava and automatic token refresh
- Fetches all activities in a date range (paginated)
- Filters by sport and minimum distance
- Optional trimming of start/end of each route to protect privacy
- Optional restriction to current map viewport
- Decodes Strava polylines to GeoJSON LineStrings
- Renders all your routes in orange on a Leaflet map

Setup
1) Create a Strava API application at https://www.strava.com/settings/api
   - Authorization Callback Domain: localhost
   - Callback URL: http://localhost:5175/api/auth/callback

2) Copy .env.example to .env and fill the variables:
   - STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET
   - STRAVA_REDIRECT_URI (defaults to http://localhost:5175/api/auth/callback)
   - SESSION_SECRET (any random string)

3) Install dependencies and run:

   npm install
   npm run dev

   This starts the backend on port 5175 and Vite on 5173 with a proxy for /api.

Usage
- Click "Login with Strava" and authorize.
- Adjust filters (sport, date range, min distance, privacy trims, and restrict to map bounds).
- Click Refresh to re-fetch.

Notes
- Sports are matched against Strava activity types such as Run, Ride, Walk, Hike.
- Distance filters use meters; the UI shows kilometers for convenience.
- Map bounds are sent as west,south,east,north (Leaflet bounds order aligned to lng/lat).
# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```
