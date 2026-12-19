# First-action walkthrough

Regenerate the GIF, reduced-motion poster, and bundled client media with:

```sh
uv run --no-project --with pillow python design/first-action/render.py
```

The render is an offline illustration. The masked token is drawn with dots and the UUID is sample data. No credentials or network requests are involved.

The 14-second walkthrough shows four steps: Connect Bitwarden, Search for Secret, Copy ID in chat, and You're authenticated! The panel renders the current step label as text below the illustration; the standalone GIF includes the same label in each frame. Neither version shows explanatory subtitles. The in-panel walkthrough stays on a still frame when reduced motion is enabled.
