# First-action walkthrough

Regenerate the GIF, reduced-motion poster, and bundled client media with:

```sh
uv run --no-project --with pillow python design/first-action/render.py
```

The render is an offline illustration. Its masked token and key are drawn dots, not obscured screenshots of real credentials. Firecrawl sign-in is shown as a browser step for obtaining an API key; it is not OAuth in Paseo.
