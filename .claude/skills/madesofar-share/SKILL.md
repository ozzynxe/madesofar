---
name: madesofar-share
description: Prepare an editable Made So Far showcase from a deployed application URL when asked to share or showcase a project.
---

Use the deployed URL supplied by the user or found in the project's public documentation. Exclude credentials, private links, and tokens. Ask for the deployed URL if missing. Use the project's README to suggest a short title, one-sentence description (220 characters max), and a specific usability question (200 characters max). The category can be Productivity, Design, Developer tools, Music, Games or Other.

Run the local Made So Far CLI from this checkout using separate, safely quoted arguments. When working from another repository, use the absolute path to this checkout's share.mjs.

    node share.mjs https://example.com --title 'Name' --description 'What it does.' --question 'What would you change?' --category 'Design' --print

Pass --goals with the creator's requested comma-separated goals (feedback, testers, collaborate, remix, showcase). For collaboration, optionally suggest --jobTitle, --role, --objective, --criteria and --constraints. For remix invitations, provide --dev_stack, --dev_install, --dev_start and --dev_test from the project. Have the creator check the draft, review the credit cost and confirm the license before publication.

Use --local only for local development. Use --kind for Application, Component, Template, Integration, Agent skill, Automation, Game or Experiment. Include --repository only for a public GitHub URL the user wants linked. Drafts never confirm the source or invite remixes automatically. Return the production draft link to the creator. They can generate the cover and review visibility before publishing. For authorized updates, tester requests and feedback, consult https://madesofar.com/agents.md. The draft is unlisted by default. Never claim that a draft is a published showcase.

For a remix, retain the original Made So Far project ID and source revision via --from and --revision and use --changes for the actual improvements. Share the new working URL. Confirm reuse rights, preserve license notices and do not silently omit credit.

Choose --mode live, external or demo as requested. For a separate sample app use --mode demo --demoUrl with the public HTTPS address and --instructions with a safe first task. See the agent guide for optional /demo/madesofar setup. Keep authentication and private workspaces protected.

For source sharing without GitHub, follow the private ZIP staging flow in /agents.md. Show the proposed file list before uploading. Exclude credentials, private data, version history and dependencies. Keep license notices. Prefer the prepare.mjs one-time upload instructions in /agents.md. Review the clean-copy check results, keep the agent waiting during browser approval and provide the creator with the private approval link and ZIP fingerprint. Use source:stage only for an existing authorized integration. Never publish source based on approval to stage it. A creator can also upload a clean ZIP directly.
