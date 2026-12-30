# RPG Meet nodes for n8n

[RPG Meet](https://rpgmeet.app) is a free video table for tabletop role-playing games. These nodes let an [n8n](https://n8n.io) workflow plan your sessions, prepare your scenes, act at your table and start when something happens there. They are made by the team behind RPG Meet and are free on every table.

## Installation

In n8n, go to **Settings > Community nodes > Install** and enter `@rpgmeet/n8n-nodes-rpgmeet`. See n8n's [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/).

## Credentials

1. Open [rpgmeet.app](https://rpgmeet.app) and sign in.
2. Open your account and go to **API and assistants**.
3. Make a token. Choose **Control**, or **Read** if the workflow only reads. You can limit it to one table.
4. In n8n, create an **RPG Meet API** credential and paste the token.

The token acts as you: it reaches the tables you own or have sat at.

## RPG Meet

| Resource   | Operations                                       |
| ---------- | ------------------------------------------------ |
| Board      | Add Note, Add Picture, Get Many                  |
| Initiative | Add, Clear, Get, Next Turn                       |
| Roll       | Create, Get Many                                 |
| Scene      | Delete, Get Many, Play, Play Next, Save, Set Now |
| Session    | Cancel, Get, Pick Time, Schedule                 |
| Table      | Get, Get Many, Set Label                         |
| Tracker    | Add, Get Many                                    |

For any other [API](https://rpgmeet.app/integrations/api/reference) call, use n8n's HTTP Request node with the RPG Meet API credential.

The node can also be used as a tool by an n8n AI agent.

## RPG Meet Trigger

Starts the workflow when something happens at a table: it opens or closes, someone joins or leaves, the next session is planned, dice are rolled, the turn moves on, or the background, music, sounds, trackers, board or cards change. Each item has the `table`, the `event`, its `data` and `at`, the time in milliseconds. Hidden rolls are never sent.

The trigger adds a webhook to the table when you activate the workflow and removes it when you deactivate it. A table takes up to 5 webhooks. n8n must be reachable from the internet at an `https` address without a port, which n8n Cloud always is.

## Ideas

- **Recap:** when the table closes, wait a few minutes in case someone only reconnected, get the rolls made since it started, let an AI node write a recap and post it on Discord.
- **Weekly session:** schedule the next session every Monday and send the poll to the group.
- **Session prep:** turn each row of a spreadsheet into a saved scene with its background, music and notes.

## Compatibility

Tested with n8n 1.123 and 2.50.

## Development

```sh
npm ci
npm run build && npm test
npm run lint
npm run dev   # n8n with these nodes at http://localhost:5678
```

A new version goes out with `npm run release`: the tag it pushes makes GitHub Actions publish to npm.

## License

[MIT](LICENSE)
