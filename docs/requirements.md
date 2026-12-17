# OpenRender requirements

What must stay true, one line each. The design ("OpenRender journeys") is drawn from this file.

## Standing

- `parity` Everything Claude Artifacts can do, OpenRender can do too, with the same UI, just blue.
- `theme` A blue, purple, sky blue, baby blue kind of theme.
- `agent-first` An agent can drive every change.
- `comments-reach-agent` I can add comments to the artifact so the agent can address them.
- `tailnet-only` My OpenRender is only accessible through Tailscale.

## This work: listening

- `listen-only` Claude is listen-only.
- `webhook-per-artifact` The webhook is created per artifact, not on the entire OpenRender side.
- `specific-changes` Claude listens for specific changes on the artifact.
- `register-themselves` Claude, Codex and Gemini can register themselves.
- `one-spot` There is only one open spot. Claiming it takes it over.

## Open

- `which-changes` Which changes does a listener hear: only comments sent to the agent, or also my edits, drawings and new versions? Ravi decides.
- `listen-only-meaning` Does listen-only mean Claude still answers in the thread and changes the artifact after it hears something, or only takes things in? Ravi decides.
- `spot-per-artifact` Is the one spot per artifact, now that the webhook is per artifact? Ravi decides.
- `heard-for-sure` Claude Code only hears a push when it was started with OpenRender as a channel, and OpenRender can't tell whether it was. How do I see that Claude really hears? Design proposes, Ravi decides.
