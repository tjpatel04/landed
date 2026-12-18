# Landed

[Open Landed](https://landed.dropcalc.workers.dev/) · [How accurate is it?](https://landed.dropcalc.workers.dev/accuracy)

Landed is a free drop calculator for competitive Fortnite. Mark the Battle Bus route and pick a landing spot. Landed shows when to jump, dive, and deploy your glider. You can also upload a map screenshot to trace the route in your browser.

The calculator runs entirely in the browser. The flight model is in [physics.ts](src/lib/physics.ts), and [model.ts](src/lib/model.ts) finds the fastest jump along the route.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Run `npm run check` to lint, type-check, run the tests, and build the static site.

Built with Next.js and TypeScript. Hosted on Cloudflare.

Portions of the materials used are trademarks and/or copyrighted works of Epic Games, Inc. All rights reserved by Epic. This material is not official and is not endorsed by Epic.
