# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the backend in one terminal

   ```bash
   npm --prefix backend run dev
   ```

3. Start Expo in another terminal

   ```bash
   npm run start:dev -- web
   ```

   Use `ios` for an iOS simulator, `android` for an emulator or USB device with
   `adb reverse`, `lan` for a physical device on the local network, and `tunnel`
   when Expo's Metro connection must use a tunnel. The tunnel still needs the
   API's Windows LAN address, which the script detects automatically. For a
   custom route, set `CAFETCH_API_HOST`:

   ```bash
   CAFETCH_API_HOST=192.168.x.x npm run start:dev -- lan
   ```

## Render deployment

The repository includes `render.yaml` for a free Render web service rooted at
`backend`. Create the Blueprint, then provide `DATABASE_URL`, `ADMIN_USERNAME`,
and `ADMIN_PASSWORD_HASH` as Render secrets. Render supplies `PORT`; the backend
binds to `0.0.0.0` and exposes `/health` for the service health check.

After the service is live, verify:

```bash
curl --fail https://cafetch-api.onrender.com/health
curl --fail 'https://cafetch-api.onrender.com/v1/cafes?city=Chennai&page=1&pageSize=1'
```

For a hosted Android APK, use the public API profile:

```bash
npx eas-cli@latest build --platform android --profile render-apk
```

The profile embeds only the public `EXPO_PUBLIC_API_BASE_URL`; Neon and Admin
Dashboard credentials stay in Render environment variables.

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **example** directory and create a blank **src/app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
