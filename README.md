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

After a production build, run `npm test` to exercise the endpoint on the
loopback interface with outbound fetch disabled. The test checks the PNG
dimensions, blank titles, Japanese text, emoji and the length limit.

Emoji graphics are [Twemoji by Twitter and contributors](https://github.com/jdecked/twemoji)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The renderer embeds the local SVG paths from `@iconify-json/twemoji` in the PNG.
Include attribution when sharing images that contain Twemoji.
