# First-action walkthrough

Regenerate the GIF, reduced-motion poster, and bundled client media with:

```sh
uv run --no-project --with pillow python design/first-action/render.py
```

The render is an offline illustration. Its masked token and key are drawn dots, not obscured screenshots of real credentials. Firecrawl sign-in is shown as a browser step for obtaining an API key; it is not OAuth in Paseo.

The 23.4-second, play-once demo shows the sample record ID, then the Paseo chat draft and sent message, one-use approval, and an example agent reply that mentions using Firecrawl. Every frame, including the reduced-motion poster, carries numbered stage icons 1-5 (Connect, Firecrawl, Record ID, Approve, Reply) so the current stage stays obvious while the demo plays. The artwork uses a light, inviting palette instead of the earlier dark panel. The final frame and reduced-motion poster show a full desktop chat illustration based on [Paseo’s public desktop screenshot](https://paseo.sh/hero-mockup.png): Sessions sidebar, agent tab, the full sample UUID in the sent message, the agent’s reply, and the normal composer. No plugin panel or real conversation is shown.

The final reply is fictional demo copy, not a live Firecrawl result or evidence of market demand.
