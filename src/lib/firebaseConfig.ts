import rawConfig from "../../firebase-applet-config.json";

function resolveVal(
  rawVal: string | undefined,
  envVal: string | undefined,
  defaultVal = ""
): string {
  if (rawVal && !rawVal.startsWith("${") && rawVal.trim().length > 0) return rawVal.trim();
  if (envVal && !envVal.startsWith("${") && envVal.trim().length > 0) return envVal.trim();
  return defaultVal;
}

const metaEnv = typeof import.meta !== "undefined" ? ((import.meta as any).env || {}) : {};
const procEnv = typeof process !== "undefined" ? (process.env || {}) : {};

export const firebaseConfig = {
  projectId: resolveVal(
    rawConfig.projectId,
    metaEnv.VITE_FIREBASE_PROJECT_ID || procEnv.FIREBASE_PROJECT_ID || procEnv.VITE_FIREBASE_PROJECT_ID,
    "effing-magic"
  ),
  appId: resolveVal(
    rawConfig.appId,
    metaEnv.VITE_FIREBASE_APP_ID || procEnv.FIREBASE_APP_ID || procEnv.VITE_FIREBASE_APP_ID,
    "1:579357537302:web:5d9f708d7fe6c5e813f137"
  ),
  apiKey: resolveVal(
    rawConfig.apiKey,
    metaEnv.VITE_FIREBASE_API_KEY || procEnv.FIREBASE_API_KEY || procEnv.VITE_FIREBASE_API_KEY,
    ""
  ),
  authDomain: resolveVal(
    rawConfig.authDomain,
    metaEnv.VITE_FIREBASE_AUTH_DOMAIN || procEnv.FIREBASE_AUTH_DOMAIN || procEnv.VITE_FIREBASE_AUTH_DOMAIN,
    "effing-magic.firebaseapp.com"
  ),
  storageBucket: resolveVal(
    rawConfig.storageBucket,
    metaEnv.VITE_FIREBASE_STORAGE_BUCKET || procEnv.FIREBASE_STORAGE_BUCKET || procEnv.VITE_FIREBASE_STORAGE_BUCKET,
    "effing-magic.firebasestorage.app"
  ),
  messagingSenderId: resolveVal(
    rawConfig.messagingSenderId,
    metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || procEnv.FIREBASE_MESSAGING_SENDER_ID || procEnv.VITE_FIREBASE_MESSAGING_SENDER_ID,
    "579357537302"
  ),
  measurementId: resolveVal(
    rawConfig.measurementId,
    metaEnv.VITE_FIREBASE_MEASUREMENT_ID || procEnv.FIREBASE_MEASUREMENT_ID || procEnv.VITE_FIREBASE_MEASUREMENT_ID,
    ""
  ),
  oAuthClientId: resolveVal(
    rawConfig.oAuthClientId,
    metaEnv.VITE_FIREBASE_OAUTH_CLIENT_ID || procEnv.FIREBASE_OAUTH_CLIENT_ID || procEnv.VITE_FIREBASE_OAUTH_CLIENT_ID,
    "579357537302-76lddi9918ohh31mq1antheadlcg4t2p.apps.googleusercontent.com"
  ),
  recaptchaSiteKey: resolveVal(
    rawConfig.recaptchaSiteKey,
    metaEnv.VITE_FIREBASE_RECAPTCHA_SITE_KEY || procEnv.FIREBASE_RECAPTCHA_SITE_KEY || procEnv.VITE_FIREBASE_RECAPTCHA_SITE_KEY,
    ""
  ),
  firestoreDatabaseId: resolveVal(
    (rawConfig as any).firestoreDatabaseId,
    metaEnv.VITE_FIREBASE_FIRESTORE_DATABASE_ID || procEnv.FIREBASE_FIRESTORE_DATABASE_ID || procEnv.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
    "ai-studio-nyxroleplaydashb-ee5b0215-29fe-470e-983a-5f08d7128eaf"
  )
};

export const isFirebaseConfigured: boolean = Boolean(
  firebaseConfig.apiKey &&
  typeof firebaseConfig.apiKey === "string" &&
  firebaseConfig.apiKey.trim().length > 0 &&
  !firebaseConfig.apiKey.startsWith("${") &&
  firebaseConfig.apiKey !== "undefined" &&
  firebaseConfig.apiKey !== "null"
);

export default firebaseConfig;
