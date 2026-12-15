# Cafetch

Cafetch is a mobile-first café discovery app for finding, filtering, and saving cafés. It runs on Android, iOS, and the web from one Expo/React Native codebase, with a Fastify API backed by PostgreSQL.

## Features

- Discover cafés by city, area, rating, price, parking, tags, and opening hours
- Search across café names, branches, areas, addresses, and cities
- Photo-first café cards, previews, and full-screen galleries
- Save cafés locally for quick access
- Native MapLibre map with café markers and zoom-aware labels
- Browser-safe café map list fallback for web
- Current-location discovery when location permission is available
- Google Maps place and directions links
- Responsive browser navigation with Expo Router

## Stack

- **Frontend:** Expo SDK 58, Expo Router, React Native, React Native Web, TypeScript
- **Native map:** `@maplibre/maplibre-react-native` with the free OpenFreeMap Liberty style
- **Backend:** Fastify, PostgreSQL, TypeScript
- **Hosting:** Render free web services

## Requirements

- Node.js 22+
- npm
- PostgreSQL for local backend development
- Android Studio/ADB or an Expo development build for native Android testing

## Local development

Install dependencies:

```bash
npm ci
npm --prefix backend ci
```

Create `backend/.env` with the local database and admin values required by the API. Keep this file private; it is ignored by Git.

Start the backend and Expo together:

```bash
npm run start:dev -- web
```

Other targets are available:

```bash
npm run start:dev -- android      # Expo Go over USB
npm run start:dev -- dev-client   # installed Android development build
npm run start:dev -- lan         # physical device on the local network
npm run start:dev -- tunnel      # development client through a tunnel
```

For a custom LAN API address:

```bash
CAFETCH_API_HOST=192.168.x.x npm run start:dev -- lan
```

The frontend reads the API URL from `EXPO_PUBLIC_API_BASE_URL`. The development script starts the local backend automatically when no API URL is supplied.

## Web build

The web app uses Expo Router server output rather than PWA functionality. Build and serve the production bundle locally with:

```bash
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8080 \
  npx expo export --platform web
npx expo serve dist --port 8081
```

Then open `http://localhost:8081`.

The web map deliberately uses a café list fallback instead of loading the native MapLibre module in the browser. Photos use `expo-image`, location uses the browser geolocation implementation from `expo-location`, and navigation uses normal browser links.

## Render deployment

`render.yaml` defines two free Render services:

- **`cafetch-web`** — builds the Expo web bundle and serves it with `expo serve`
- **`cafetch-api`** — builds and runs the Fastify backend from the `backend` directory

Create or sync the Render Blueprint from the repository and set these backend secrets in Render:

- `DATABASE_URL`
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD_HASH`

The frontend is configured to use:

```text
https://cafetch-api.onrender.com
```

After deployment, verify the API:

```bash
curl --fail https://cafetch-api.onrender.com/health
curl --fail \
  'https://cafetch-api.onrender.com/v1/cafes?city=Chennai&page=1&pageSize=1'
```

Public catalogue routes expose browser CORS headers. Admin routes remain protected and are not exposed to cross-origin browser requests.

## Android APK

Build the standalone Android APK with the existing EAS profile:

```bash
npx eas-cli@latest build --platform android --profile render-apk
```

The native map uses OpenFreeMap and does not require a Google Maps key or paid map service. Expo Go does not include the native MapLibre module; use the standalone APK or an EAS development build for native map testing.

## Validation

Run the frontend checks:

```bash
npm test
npm run typecheck
npm run lint
```

Run the backend checks:

```bash
npm --prefix backend test
npm --prefix backend run typecheck
npm --prefix backend run lint
```

## Project structure

```text
src/app/       Expo Router screens
src/components Shared UI and café interactions
src/api/       Frontend API client
backend/src/   Fastify API and database queries
backend/test/  Backend tests
render.yaml    Render web-service definitions
```

## Data and privacy

Cafetch does not require paid APIs. Do not commit database URLs, admin credentials, password hashes, or local environment files. Café addresses, coordinates, and source attribution are served by the backend catalogue.
