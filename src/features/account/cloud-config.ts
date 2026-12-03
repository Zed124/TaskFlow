/**
 * Where TaskFlow's account services live. None of these are secrets: the Firebase web API key
 * only identifies the project (accounts are protected by their passwords), and the broker only
 * hands out a database for a verified sign-in. See cloud/README.md.
 */
export const cloudConfig = {
  firebaseApiKey: "AIzaSyBi23WF0LBMyoW6HKoznQQAXgAJv9c7ROI",
  brokerUrl: "https://taskflow-broker.zaid-manna2003-zm.workers.dev",
} as const;
