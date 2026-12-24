---
"@stapel/auth-react": patch
---

**"Continue" on the signed-in step goes on only as an account the step has named.** Until now this held when the step named another account. When it named none ("You are signed in": the read of `me/` for the name failed, had not returned, or found a guest), "Continue" went on at once as the account `me/` gave, which 0.37.0 described as shown first. Now that account is shown, and the next "Continue" goes on as it. In a skin of your own, `continueSignedIn()` on a step whose `state.user` is `null` keeps the step and fills `state.user`; draw it again, as for any other account.

**Going on as another account drops the token pair of the previous one.** 0.37.0 replaced the session's user and kept its pair, which with `cookieMode: false` was still sent and used to refresh. Now the pair goes with the account it was held for, a guest's too, from memory and from storage. The same account going on keeps its pair, and so does a pair whose account was never read.

What a host with `cookieMode: false` has after such a change: requests are authenticated by the cookies alone, with no `Authorization`. The first refresh sends no previous token, is answered from the refresh cookie, and its pair is used from then on. A host whose requests carry no cookies does not get there: `me/` answers for the token it sends, so the account is the same.

Since 0.37.0 "Continue" needs an answer from `me/`: when it fails, the form comes back with the error and what was entered, and nobody goes on.

Known limits:

- The logout hooks do not run when the account changes this way, so what other packages keep for the previous account (cached reads, stored data) stays until it is read again or a sign-out.
- With `cookieMode: false`, a refresh for the previous account that is under way while the account changes still stores its pair when it is answered.
