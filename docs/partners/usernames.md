# Pay rewards to a GoodCash username

Everyone who opens GoodCash gets a username, like `@ada`. If you pay your players or builders rewards in G$, you can
pay them by username instead of asking for a wallet address. Look the name up, then send G$ to the wallet you get back
from your own rewards wallet, as you do today.

## Look up a username

```bash
curl https://api.goodcash.xyz/v1/usernames/ada \
  -H "Authorization: Bearer gc_sk_live_..."
```

```json
{ "object": "username", "name": "ada", "wallet": "0x3f5c...e91a", "verified": true }
```

- The `@` is optional and letter case doesn't matter: `ada`, `@Ada` and `ADA` find the same person.
- `wallet` is where G$ sent to `@ada` should go. It is always a wallet that belongs to that person right now.
- `verified` (live keys) is true when GoodDollar has verified that wallet. Only verified people can cash out, so check
  it before paying rewards meant for real people. Test keys always say `true`.
- Look the name up each time you pay. A person can move their username to another of their wallets.

## Find the username of a wallet

```bash
curl "https://api.goodcash.xyz/v1/usernames?wallet=0x3f5c...e91a" \
  -H "Authorization: Bearer gc_sk_live_..."
```

Use it to show `@ada` next to a reward instead of an address.

## When there is no username

Both calls answer `404` with code `not_found` when nobody has that name, or the wallet has no username yet. Only people
who have opened GoodCash have one. Keep paying those people to their wallet address.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_request` | The name isn't 3 to 20 letters or digits, or the wallet isn't a 0x address |
| 404 | `not_found` | No one has that username, or the wallet has none |
| 503 | `unavailable` | We couldn't look it up just now. Try again |

Publishable keys work too, from your allowed sites. Usernames are public in GoodCash (anyone can send to `@name`).

## Cashing out

When the person cashes out through GoodCash (your cash out screen, the SDK or our widget), we cover the network fee if
their wallet is short of CELO. See the [changelog](CHANGELOG.md).

Coming next: rewards straight to the person's bank in naira, once they have saved their bank in GoodCash.
