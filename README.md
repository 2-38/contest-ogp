# Contest OGP

Generate a 1200 × 630 PNG locally with Node.js 22 or 24. The API route reads the Kosugi Maru font from `public/`, so rendering also works without access to the hosted demo.

```sh
npm ci
npm run build
npm start
```

In a second terminal, encode the title as one query parameter. This keeps spaces, ampersands and non-ASCII characters intact.

```sh
curl --fail --get --data-urlencode 'title=Tea & Coffee' \
  http://localhost:3000/api/og --output contest.png
```

A missing or blank title uses the default. The renderer keeps up to 100 Unicode code points.
