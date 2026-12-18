<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Small changes and staging release

1. Implement and check only what the change affects.
   - For a visual change, check the affected screen at desktop and narrow widths.
   - For a small functionality change, check the affected workflow from entry to result, plus the relevant failure, permission, or data case if the change touches it.
   - Run wider tests when the change affects shared logic, database behaviour, access rules, or multiple app surfaces. Use the normal GitHub CI checks. Avoid repeating passing checks unless the code or environment relevant to them changed.

2. Push and release each change as soon as its focused checks pass. An implementation request includes the usual staging release unless I explicitly ask for a review, preview, or local-only change. Use the existing staging-only deployment path for the affected components. Respect required GitHub checks and PR rules. Keep main as the only long-lived branch and delete temporary PR branches after their verified merge.

3. Tell me as soon as the change is visible on staging. Confirm that the clean Mac checkout matches GitHub main and that the affected staging component is serving the intended revision. If post-merge CI is still running, report “ready on staging, CI pending” immediately. Follow up if CI fails. Use authorized staging accounts for any signed-in verification.

4. Keep production outside this workflow. If a required check or staging deployment is blocked, report the exact blocker and continue any work that can safely proceed.
