# Noticeboard design preview

From the repository root run `node prototype/start.mjs` and open
[the noticeboard](http://127.0.0.1:4177/noticeboard). Use Node 22.21 or newer.
The launcher binds to loopback and uses its own database at
`output/noticeboard/lab.sqlite`. It loads neither .env nor the normal database.
The preview uses the same UI as the regular server, with a local preview label.

The launcher seeds the interactive samples and a Vennick example. Optional local
assets are `output/playwright/vennick.jpg`, `output/vennick/viberepo.html` and
`output/noticeboard/catalog.json` (a public /api snapshot for Made So Far's
listing). The local brief is illustrative. The default card order uses the live ranking algorithm.
Use the same port when restarting to preserve the local self-preview URL.

You can try anonymous publishing, comments, bookmarks, private reports and
the remix instructions. Signed-in actions require a configured account and are
outside this preview. External links still visit real sites. Generating a
cover requests the public URL you supply.

Caveat is bundled from @fontsource-variable/caveat 5.3.1 under the SIL OFL.
