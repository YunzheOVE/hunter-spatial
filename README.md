<p align="center">
  <img src="data/logo/hunter-spatial-symbol.png" alt="Hunter Spatial logo" width="96" />
</p>

<h1 align="center">Hunter Spatial</h1>

<p align="center">
  <strong>A 3D campus map and indoor directions for CUNY Hunter College.</strong><br />
  Find rooms, get directions and help others recognize campus spaces by sharing 360° photos.
</p>

<p align="center">
  <a href="https://hunter-spatial-web.vercel.app"><strong>Open the map</strong></a> ·
  <a href=".github/readme/launch.mp4?raw=true">Launch video (MP4)</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/readme/campus-map.png" />
    <img src=".github/readme/launch.webp" alt="Hunter Spatial launch video: the campus on a winter night with string lights, the four seasons, indoor directions from W117 to TH114 with a class countdown, tour stamps and a saved postcard." width="900" />
  </picture>
</p>

## Try it

- **Find a room in 3D.** Search for `TH114` to jump to its floor in Thomas Hunter Hall.
- **Get indoor directions.** Try `W117` to `TH114` and select **Step-free** to follow a route via elevators and skybridges.
- **See campus right now.** The outdoor map follows New York's real time of day, season and weather. Open the scene controls at the bottom to pick your own, or tap **Live** to go back.
- **Make it to class.** After finding a route, set your class start time and the route card tells you when to leave.
- **Save a postcard.** The camera button in the scene controls saves the current view as an image.
- **Take the first-week tour.** Find it in the map menu to visit spots like the OneCard Office and Cooperman Library, and collect a stamp at each stop.

### Campus scenes

| Autumn at dusk | Winter night with holiday lights |
| :---: | :---: |
| ![Hunter's 3D campus in warm evening light beside Central Park's autumn colors](.github/readme/explore-autumn.jpg) | ![Hunter's 3D campus on a winter night with string lights along the rooflines and lit trees down Park Avenue](.github/readme/explore-winter-lights.jpg) |

## Contribute a 360° photo

In the local demo, choose **Add 360°** on a room card. Sign up with an `@login.cuny.edu` address or sign in, then submit a panorama for review. Once a reviewer approves it, anyone can view it on the map without signing in. No developer needs to add files or redeploy the app.

## Quick start

Requires Node.js 22.13 or newer.

```bash
npm install
npm run dev
```

Open [localhost:3000](http://localhost:3000). Run tests with `npm test`.

For optional setup, see [photo uploads](database/README.md), the [demo reviewer](database/README.md#reviewer-demo-account) and [rebuilding map data](data/SOURCE.md).

## How it works

![Prepared floor plans power the 3D map and indoor routing. The server validates signed-in users’ uploads, stores them for review and serves approved panoramas to the public.](docs/system-architecture.svg)

[Tech stack](stack.md) · [Routing flowchart](stack.md#route-request-flow) · [Project plan](plan.md)
