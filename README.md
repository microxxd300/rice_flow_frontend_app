# RiceFlow mobile app

[![CI](https://github.com/microxxd300/rice_flow_frontend_app/actions/workflows/ci.yml/badge.svg)](https://github.com/microxxd300/rice_flow_frontend_app/actions/workflows/ci.yml)

The Android app for rice farmers in Panabo City, Davao del Norte. The farmer pins the farm on a map, RiceFlow checks the land at that spot, recommends the rice varieties that fit it, and guides the farmer from seed to harvest using DA-PhilRice PalayCheck.

Capstone project: *GIS-Based Land Suitability Analysis and Mobile Application for Rice Farming in Panabo City, Davao del Norte*.

## Live system

| Part | URL |
|---|---|
| Landing page, APK download, demo video and user manual | https://riceflow.me |
| Latest APK | https://github.com/microxxd300/rice_flow_frontend_app/releases/latest |
| Admin website | https://admin.riceflow.me |
| Backend API | https://api.riceflow.me/api/ |

Related repositories: [backend](https://github.com/microxxd300/rice_flow_backend), [admin website](https://github.com/microxxd300/rice_flow_admin), [landing page](https://github.com/microxxd300/riceflow-landing).

## Features

| Module | What the farmer can do |
|---|---|
| Account | Sign up, confirm the email with a 6-digit code, log in, reset a forgotten password by email code, and replace a temporary password on the first login |
| Languages | Use the app in English, Filipino or Bisaya, with an Easy Reading option for bigger text |
| Farms | Add farms, pin them on the map, and see the soil, flood risk, elevation and weather. Pins outside Panabo City are refused |
| Recommendations | See the Rice Suitability Index (RSI) score, the top 3 varieties, why each one fits, and a side-by-side table |
| Planting guide | Follow PalayCheck steps with dates, ask for an explanation of a step, open the PhilRice booklet, and move the plan to the real sowing day |
| Progress | Log steps, problems and notes, and see the growth stage, expected harvest, plant health and trends |
| Problem advice | Report pests, diseases, flood or drought and get advice with its PhilRice source |
| Harvest | Record sacks and kilos, see the result in tons per hectare beside the estimate, and start the next crop |
| GeoRice AI | Ask rice farming questions. Answers use the farmer's own farm and name the booklet pages |
| Notifications | New notices and the unread count appear by themselves every 15 seconds. Guide step reminders come at 7 AM |
| Profile | Edit the profile, language, notification settings, privacy and saved data |

## Technologies

React Native 0.88, Expo SDK 58, React 19, TypeScript, React Navigation, Zustand, TanStack Query, React Native Maps (Google Maps), Expo Notifications, Expo Location, Expo Secure Store, Jest and ESLint.

## System requirements

| To | Needs |
|---|---|
| Use the app | Android 7.0 or newer, about 300 MB free storage, internet, location (GPS) and an email address |
| Develop | Node.js 22 or newer, npm, Git, and an Android phone or emulator |

## Run it locally

1. Get the code and the packages.

   ```bash
   git clone https://github.com/microxxd300/rice_flow_frontend_app.git
   cd rice_flow_frontend_app
   npm ci
   ```

2. Copy the environment template and fill it in (see the next table).

   ```bash
   cp .env.example .env
   ```

3. Start the app, then open it on an emulator or on a phone.

   ```bash
   npm start          # press "a" for Android
   ```

The app needs a running backend. To run your own, follow the [backend README](https://github.com/microxxd300/rice_flow_backend#local-setup), which also covers the database setup.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | Yes | Address of the backend API, ending in `/api`. On a phone, use your computer's network address (for example `http://192.168.1.10:8000/api`), not `localhost` |
| `EXPO_PUBLIC_ENV` | No | `development` or `production` |
| `GOOGLE_MAPS_API_KEY` | For APK builds | Google Maps key for Android. Expo Go does not need it. Limit the key to the package `com.riceflow.app` |

Never commit `.env`. After a change, restart with `npx expo start -c`.

## Checks

```bash
npm run type-check
npm run lint
npm test
```

The same checks run on GitHub for every pull request.

## Build the APK

```bash
npx eas-cli build --platform android --profile apk
```

The `apk` profile in [eas.json](eas.json) points the app to the live backend. `GOOGLE_MAPS_API_KEY` must be saved in EAS, or the map is blank. Upload the result to a GitHub release as `RiceFlow.apk`, because the download button on riceflow.me uses that name.

## Folders

```
src/
├── app/          App start, providers and navigation
├── screens/      One file per screen
├── components/   Shared parts, such as the notification bell
├── features/     Sign-in and home modules
├── services/     API client, phone storage, notice sync, reminders
├── hooks/        Shared hooks
├── store/        App state (Zustand)
├── i18n/         English, Filipino and Bisaya text
├── theme/        Colors, spacing and type
├── utils/        Small helpers
└── config/       Environment and API settings
__tests__/        Jest tests
```

More documents: [API_REFERENCE.md](API_REFERENCE.md) and [DESIGN.md](DESIGN.md).

## Team

Bachelor of Science in Information Technology, Institute of Computing, Davao del Norte State College (DNSC), Panabo City, Davao del Norte.

| Name | Role |
|---|---|
| Chenybabes Dalogdug | Systems Analyst |
| Kurt Lumpayao | System Developer |
| Laiza Pueblo | Documentarian |
| Jonilyn Dabalos | Project Adviser |
