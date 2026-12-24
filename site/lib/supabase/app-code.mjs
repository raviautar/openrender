// Sign-in by a code for the app on a phone's home screen (app/app-code, /api/auth/code, app=1 on /api/auth/magic) is
// off unless NEXT_PUBLIC_APP_CODE is "on". Off on the hosted site: a code shown in the browser can be read out to
// somebody who typed the person's address in their own app, and nothing ties it to the app that asked. The app says to
// use Google there instead. On again once the code is the app's own (RFC 8628's shape, as app-ticket.mjs does).
export const appCodesOn = () => process.env.NEXT_PUBLIC_APP_CODE === "on";
