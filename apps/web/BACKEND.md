# Backend contract

## Needed now: the email signup

Both email forms call this through `joinWaitlist` in `lib/api.ts`.

```
POST {NEXT_PUBLIC_API_URL}/waitlist
Content-Type: application/json

{ "email": "person@example.com" }
```

- Any 2xx answer shows "You're on the list." The body is ignored.
- Anything else, or no answer, shows "That didn't go through. Please try again in a moment."
- Without `NEXT_PUBLIC_API_URL`, the form says it isn't connected and sends nothing.

On the backend:

- Allow the site's address in CORS for `POST` and the `Content-Type` header, or serve both from one domain.
- Validate the email again, limit how often one visitor can post, and treat a repeated email as a success.

## Optional: a real console

The console on the page is a demo that runs in the browser with sample data. It never touches your backend.

To use the real policy engine for `check`, replace `checkCall` in `lib/policy.ts` with a request and await it in `components/Console.tsx`. It returns `"allow"`, `"hold"` or `"deny"`. Give public visitors a sandbox, never a live workspace.

## Keep in step

The same sample policy appears in three places: `lib/policy.ts`, `policy.yaml` in `content/workspace.ts`, and the cards in `AGENT_CALLS` in `content/site.ts`. Change them together.
