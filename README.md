# Made So Far

[Made So Far](https://madesofar.com) helps people test apps, give feedback and remix open projects with their coding agents. This repository is available under the [MIT License](LICENSE). Keep the copyright and license notice in your remix.

## Run your own copy

Use Node 22.21 or newer. The local site starts empty and works without API keys. Run `node prototype/start.mjs` for the separate design lab with sample projects. Desktop Chrome is optional for generating screenshots.

    npm ci
    npm start

Open http://127.0.0.1:3000. Use the same browser and hostname to retain local ownership. Back up vibe.sqlite before moving the app. Server tests use in-memory databases and simulate external providers. Run `npm run test:browser` with Chrome or Playwright Chromium installed to check sample links, feedback and sharing in an isolated temporary database.

    npm test
    npm run share -- https://example.com --goals feedback,collaborate --question 'Is the first step clear?' --print

## Sign-in options

Open /signin. Providers appear when configured. Guests can still share ordinary feedback. Sign in using the original method to keep existing projects. GitHub accounts are separate. A verified Gmail address through Google and the same address through email use one profile. Other Google accounts use their Google subject identifier. New non-GitHub profiles get a random handle and can edit their display name.

- Set GOOGLE_CLIENT_ID to a Google Identity Services web client ID. Register the exact JavaScript origin. Production uses PUBLIC_ORIGIN for Google and keeps LEGACY_ORIGIN available for GitHub and email. No Google client secret is needed.
- Set SIGNIN_FROM and AWS_REGION and provide AWS SDK credentials restricted to ses:SendEmail from the verified sender. Keep secrets outside the checkout. The production container reads /run/viberepo/signin.env. Review public/privacy.html and set your own contact details before self-hosting.
- Open the emailed link in the original browser or type its eight-digit code into the requesting tab. Challenges are held in memory, last ten minutes, survive five attempts at most and expire on restart. The deployment uses a single web process. Multiple replicas require shared challenge and rate-limit storage.

## Publishing

Open /share and enter the deployed URL. Choose feedback, testers, collaborators, remixes or a showcase. Generate a cover or enter details manually. Review the project before publishing. Get feedback is selected by default. Choose whether to list the project on the noticeboard at review. Unlisted links spend no credits and show a generic preview. Anyone with the link can open the project. Public previews include the title, description and available cover. Guests can share for feedback from the same browser.

Requesting testers, opening a collaboration opportunity and inviting remixes require a signed-in creator and a public listing. Review the proposed task, success criteria, credit count and source permissions. New collaboration briefs and tester reservations are saved in the same transaction as the listing. Existing projects still use their Collaboration and Exchange controls.

Start any draft before sign-in. New drafts are stored in the browser profile and can be reopened or discarded from Share project. Anyone using that profile can see the drafts. Covers may be omitted if storage is full. Files, source confirmation, visibility and tester spending must be selected again. Successful publication removes the saved draft.

Category, question and brief suggestions start with local rules and editable templates. When OpenAI is configured, select Suggest with AI after capture to request a product overview, three test tasks and three collaboration briefs. Choose feedback or testers to see questions and collaboration to see briefs. Only the captured public title, description and up to 3,000 characters of visible page text are sent. Captures expire after 15 minutes or one use for analysis. Suggestions are editable. Verify any product claims. A GitHub link found on a captured page is only a suggestion. The creator must check and confirm the repository and explicitly invite remixes.

Share project accepts a URL. Generate preview visits a public HTTPS page using Chrome, extracts its title and description or visible text, and takes a screenshot. Network restrictions, login screens, dynamic content or bot checks can interfere. Review the draft and use a manual cover if needed. Avoid sensitive URLs and material. Published links only work on this machine while the server is local.

## Creator dashboard

Open My projects and select a project you own. Guest owners need their original browser. Visits and app opens are repeatable actions over 30 UTC days, excluding the creator. Feedback counts and project updates cover the full history. Traffic counting starts with this release.

- Share project opens an editable preview for X, LinkedIn, WhatsApp and email. X, WhatsApp and email include a suggested message. LinkedIn opens with the link, and Copy caption provides text to paste. The same options appear immediately after publishing. Visitors can share from a card or project page. Unlisted projects use a generic draft and preview. Anyone with the link can open the project.
- Review feedback can mark an item addressed or reopen it. Thanking a commenter adds a visible badge. Private reports remain separate from public comments and Exchange ratings.
- Send to my agent prepares an editable brief without an API key. Only unresolved comments are selected initially. Include individual private reports deliberately, check for sensitive text and copy the brief into your own agent. No automatic transfer takes place.
- Post update adds a dated note visible to everyone with the project link. Updates can be edited and deleted. The title, text and credit in an update are the creator’s responsibility.

## Agent sharing

The CLI opens an unlisted draft on https://madesofar.com by default. Pass --local for the local server. Use /share for the form, /agents for access settings and /agents.md for the browser workflow, REST API and retry instructions. The public guide lives in [public/agents.md](public/agents.md).

API keys are shown once and stored as hashes. Keep them out of source control. Keys can act across projects subject to account roles and the permissions you grant. Use a separate key per agent, limit credit spending, and revoke unused keys. The feedback permission includes private notes. The summary permission sends only public comment text and categories to OpenAI.

 Omit --print on Mac/Linux to open it. Codex and Claude Code project skills live in .agents/skills and .claude/skills. Start the agent in this checkout to discover them. The creator reviews and publishes the draft in Made So Far.

## Source and reuse

In Share project or Edit project, open Share source. Upload a ZIP directly or choose Send from my agent to review a private upload. Both work without GitHub. Inspect the file list and download, confirm publication rights, choose Public and save. See [upload instructions](public/agents.md) for staging and size limits. Start with a one-time browser approval. No permanent key is needed. Production uses private S3 objects and SQLite metadata. Configure SOURCE_BUCKET, SOURCE_ACCESS_ID and SOURCE_ACCESS_SECRET for a dedicated Stockholm bucket with access only to source/* and allow 25 MB requests on the three upload routes. Development defaults to a local object directory alongside SQLite. Early access allows 250 MB per account and 5 GB in total, including pending uploads. Run `npm run test:onboarding` for the one-time agent workflow. Run `npm run test:sources` in a Git checkout with Chrome installed to exercise all three paths locally.

For GitHub, choose a creation type, paste the public GitHub repository URL, check it and confirm the link. You must be signed in to connect a repository. The CLI accepts --kind and --repository for drafts. GitHub lookups read the public default branch commit and license at that revision without credentials. A supported SPDX identifier and license file enable the Open source badge. Remixable is a separate invitation. Both checks are informational. The connection is a publisher declaration, not a verification of ownership.

Source versions remain pinned until the creator checks for updates and saves. Lookups are cached for one minute and accepted for 30 minutes. The shared lookup allowance is 28 per hour, with eight per account. A moved or removed repository may require relinking. Every public non-sample creation has a manifest at /api/v1/projects/{id}/manifest. See [agent instructions](public/agents.md) for retrieval and discovery.

## Remix workflow

Use Remix on a public remixable creation. Describe a goal, copy instructions to a coding agent, then follow the attributed draft URL to publish your version. The CLI also accepts --from, --revision and --changes together. The original identity, source revision and license are captured from the public listing. Public remixes and credited components appear on the detail page. Parent attribution is fixed, including after the original is removed. Only public descendants appear on the original. Publishing changes to code and hosting a new version are separate from recording it on Made So Far.

Demo & visitor access offers testing modes, visitor instructions and access requirements. More options includes the development guide. Agent ready means the guide has a stack and instructions to install, start and test a linked source project. No build is executed. Do not include secrets.

In production the web service checks one eligible public HTML demo per minute, oldest first, with a six-hour minimum interval for scheduled rechecks. Checks follow the same public HTTPS and redirect restrictions as previews. Owners receive one notice after two failed checks until recovery. This checks page reachability only. Creator statements about login or sample data are displayed separately.

Natural-language search uses shared local ranking and synonym groups in the browser and the public catalog. Try the q parameter on /api/v1/creations. See [the agent guide](public/agents.md) for request examples.

## Testing modes

Choose Live app to preview the app URL when supported, Interactive demo for a separate HTTPS experience or External app to always open the main site in another tab. Check embedding evaluates the final response after redirects. Try preview checks the actual app in the browser. Enable with my agent provides site-specific instructions. A successful header check alone cannot verify usability or privacy.

To opt into discovery, serve an HTML page on the final app origin at /demo/madesofar with the response header `MadeSoFar-Demo: 1`. Limit its CSP frame-ancestors to the exact Made So Far origin. Serve fictional, resettable data, with no accounts or privileged operations. Keep the rest of the site protected. See [the agent guide](public/agents.md). The demo stays on the creator’s infrastructure.

## Previews

Before showing Live preview, Made So Far checks framing headers on the final HTTPS response after redirects. When embedding is blocked, it offers a new tab and tries to capture a screenshot if the creator has no cover. Results are cached in memory for five minutes. External HTTPS sites run in a restricted frame. The exact Made So Far homepage uses a dedicated same-origin preview that shares the visitor’s live session. Other sites cannot frame it. Generating a cover fills empty title and description fields only. This contacts a real site. Changes may affect production. Some sites block frames or require storage, cookies, forms or other unsupported capabilities. Open app visits the original site.

For a reproducible interactive demo, add one HTML file with inline scripts, styles and sample data up to 400 KB. Inline assets as data URLs. The sandbox has an opaque origin and restricts external resources, forms and requests. Reload resets the frame. Never include secrets. This is browser isolation, not a VM, a complete network boundary or CPU isolation. Only use trusted demos during local development.

## Optional services

Copy .env.example to .env and restart after changes. Existing environment variables take precedence.

- Create a [GitHub OAuth app](https://github.com/settings/developers) with homepage http://127.0.0.1:3000 and callback http://127.0.0.1:3000/auth/callback. Configure GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET. Use Profile → Continue with GitHub in the browser holding your projects. First sign-in transfers local ownership to that account. The profile name remains an editable display label.
- OPENAI_API_KEY enables Summarize feedback for owners. Clicking the button or calling the authorized summary endpoint sends the latest 50 messages and category labels, without separate author fields, to the Responses API. Messages may contain personal data. API charges may apply. OPENAI_MODEL overrides the default.
- Keep the local development server bound to loopback. Before public deployment separate the capture worker and user demos from the application origin and infrastructure, add rate and spend limits, moderation, secure production cookies, HTTPS, and a privacy notice.

## Guided tests

Use the feedback question to describe one task, such as “Draft a sample agreement and find where to edit its end date.” On a published showcase, Start test opens a private report form. Desktop browsers with Document Picture-in-Picture support can float it above the app. In other browsers, switch back to the original tab. Standalone demos can be tested alongside the form.

Notes and outcomes are self-reported. Elapsed time is wall time since Start test, including breaks. No remote page inspection or session recording takes place. Text drafts stay in the current tab's session storage until submission or discard. Screenshot attachments stay in memory until submitted and can be marked with one pin. Only attach redacted sample data. The creator can refresh Private reports to review completed submissions. Public comments and the AI comment summary exclude these reports. Made So Far stores submitted reports in the local database until project deletion.

## Community

First sign-in creates a public profile at /@username with three starter credits. The profile includes public builds and aggregate exchange ratings. Reports, credit balances and notices stay private. The bell checks for new activity every 45 seconds while the page is visible.

At /exchange, each requested test reserves one credit on a public build with a task. Cancel remaining requests, remove the task or unlist the project to recover unused credits. A different signed-in user can submit one exchange report per project. Marking it helpful pays the tester one credit. Deleting a project pays outstanding unrated testers and removes its reviews. Ordinary feedback stays available without credits or sign-in.

Explore includes Trending, Fresh builds, Needs testers, Recently improved and Following. Recently improved tracks edits to a listing or its demo. It cannot detect external deployments.

## Collaboration

On your public project, choose Manage team → Open to collaboration. You can post a task with a goal and acceptance criteria, or welcome original proposals. Approval is the default. Link publicly available source with a recognized open-source license to enable Allow immediate starts. One person can claim each task, and pending applications still require review. Share collaboration prepares an invitation that opens the collaboration tab.

On a project, choose Build with me. Use a Made So Far account to start, propose or submit. No GitHub account is required. Download the build package or copy the instructions for your agent. The JSON includes a link to the source archive, the pinned revision, license, available setup information and task. Submit the resulting .patch or .diff file with tests and a summary, or provide a hosted HTTPS preview. No code runs on the service.

Review with my agent provides a private download and instructions to inspect and test the change in isolation. Request revisions or accept to award credit. Acceptance does not merge, deploy or grant access. Private proposals become public on acceptance. Pausing stops new work, unlisting suspends the board and deletion removes submissions. See [agent instructions](public/agents.md) for permissions and limits.

Run `npm run test:collaboration` from a Git checkout with Chrome or Chromium installed for the local owner, contributor, visitor and scoped agent workflow. The test uses temporary data and separate working copies.

## Free early access and administration

All accounts use the free plan. There is no billing integration or automatic upgrade. Testing credits remain separate from plan access. Existing accounts are enrolled on first migration. New accounts created while EARLY_ACCESS is true receive the same permanent founding member badge. Setting it to false stops new founding badges and hides the homepage offer without charging anyone.

Set ADMIN_OWNERS to a comma-separated list of exact internal creator owner IDs on the server. Verify IDs against your own database. Never use a display name, email, guest cookie or client-provided role. No administrators are enabled by default. Sign in, then open Profile → Admin dashboard or /admin. Agent keys do not grant dashboard access. Keep deployment settings and provider credentials outside the repository.

The dashboard covers 7, 30 or 90 UTC calendar days, including today. Account and project inventories are current. Activity starts when the migration runs. Sharing steps are approximate browser signals counted once per editor opening. Completions, API writes, collaboration decisions and test reports come from the server. Activity counts include guest traffic. Active members are distinct signed-in accounts with a recorded visit or event during the period. Estimated usage cost per active member divides total measured costs including guests by that count.

App opens count external link clicks and inline preview starts. They cannot confirm that another site loaded. Private report starts are browser events. Posted comments and completed reports are counted on the server. These measures exclude the owner and local samples.

After feedback counts unique projects with an outside comment of any length or private report in the selected window. It measures whether the creator later saw the feedback area and whether the project was subsequently edited. A changed app or demo URL, a replaced or removed HTML demo or a new linked source revision is flagged separately. This cannot detect a redeployment at an unchanged URL or prove that feedback caused a change. Follow-up data consists of project IDs, UTC days and status flags retained for up to 90 days. Counts begin with this release.

The seven-day outcome measures new non-sample projects, including unlisted ones, that receive a test report, a trimmed comment of 20 or more characters or an accepted contribution from a different account or guest browser during their first 168 hours. It is a proxy for useful feedback. Each project counts once, even if later removed or edited. Immature projects appear separately. The seven-day view includes one preceding week for this metric so completed observations are available. Earlier projects are excluded because historical response times are incomplete.

Service limits and estimated rates are in .env.example. Restart after changing them. Zero disables a metered operation. UTC minute, hour and day windows count attempted operations, including failures, across restarts. Additional network abuse controls remain in effect. AI suggestions and summaries share their respective service budgets across browser and agent requests. Revisit limits as traffic grows.

Estimates use provider-reported input, cached input and output tokens at the configured per-million prices, plus accepted sign-in emails at the per-thousand rate. Defaults assume [GPT-4.1 mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini) and [Amazon SES](https://aws.amazon.com/ses/pricing/). Set all three token rates if changing models. Unpriced responses are flagged. Hosting, screenshots, storage, discounts and tax are outside the estimate. Check provider invoices for actual costs.
