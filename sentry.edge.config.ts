// This file configures the initialization of Sentry for edge features (middleware, edge routes, and so on).
// The config you add here will be used whenever one of the edge features is loaded.
// Note that this config is unrelated to the Vercel Edge Runtime and is also required when running locally.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: "https://e6d0362d7a34890942d01d2939643eb8@o4511180528091136.ingest.us.sentry.io/4511180574687232",

  // Define how likely traces are sampled. Keep this low in production so
  // sampled URLs/query strings cannot carry tokens at scale.
  tracesSampleRate: 0.1,

  // Do not send user PII (Personally Identifiable Information) by default.
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#sendDefaultPii
  sendDefaultPii: false,
});
