#!/usr/bin/env python3
"""Render the illustrated onboarding demo offline. Run with Python and Pillow."""
import base64
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FONT_DIR = Path('/System/Library/Fonts/Supplemental')
FONT_NAMES = ('Arial.ttf', 'Arial Bold.ttf') if FONT_DIR.exists() else (
    'DejaVuSans.ttf', 'DejaVuSans-Bold.ttf'
)
BG, CARD, LINE, RAIL = '#F1F7F2', '#FFFFFF', '#BFD4C8', '#E6F0E9'
INK, MUTED, GREEN, ORANGE = '#16302A', '#556F63', '#2E6B4F', '#A1521F'
SAMPLE_ID = '00000000-0000-4000-8000-000000000001'
PROMPT = 'Find Paseo plugin documentation with Firecrawl'
STAGE_LABELS = ('Connect', 'Firecrawl', 'Record ID', 'Approve', 'Reply')
RAIL_TOP = 296


def font(size, bold=False):
    name = FONT_NAMES[bold]
    if FONT_DIR.exists():
        return ImageFont.truetype(str(FONT_DIR / name), size)
    return ImageFont.truetype(name, size)


def draw_text(draw, x, y, value, size, color, bold=False):
    draw.text((x, y), value, font=font(size, bold), fill=color, anchor='lt')


def draw_centered(draw, cx, cy, value, size, color, bold=False):
    draw.text((cx, cy), value, font=font(size, bold), fill=color, anchor='mm')


def draw_stage_rail(draw, current):
    """Numbered stage icons 1-5 with labels under every illustrated frame."""
    draw.rectangle((0, RAIL_TOP, 719, 359), fill=RAIL)
    draw.line((0, RAIL_TOP, 719, RAIL_TOP), fill=LINE, width=2)
    for index, label in enumerate(STAGE_LABELS):
        x = 16 + index * 141
        reached = index <= current
        fill = GREEN if reached else '#D5E4DB'
        draw.ellipse((x, RAIL_TOP + 12, x + 28, RAIL_TOP + 40), fill=fill)
        draw_centered(
            draw, x + 14, RAIL_TOP + 26, str(index + 1), 17,
            '#FFFFFF' if reached else MUTED, True,
        )
        draw.text(
            (x + 36, RAIL_TOP + 26), label, font=font(16, index == current),
            fill=INK if index == current else MUTED, anchor='lm',
        )


def draw_paseo_chat():
    """Illustrate the desktop host: Sessions rail, agent tab, transcript, composer."""
    canvas, sidebar, panel = '#F7F7F8', '#ECEFEC', '#FFFFFF'
    border, bubble = '#D9DBD8', '#E3EAE5'
    ink, muted = '#18181B', '#55555F'
    image = Image.new('RGB', (720, RAIL_TOP), canvas)
    d = ImageDraw.Draw(image)

    def text(x, y, value, size, color=ink, bold=False):
        draw_text(d, x, y, value, size, color, bold)

    def rect(x, y, w, h, fill, radius=0, outline=None):
        d.rounded_rectangle((x, y, x+w, y+h), radius=radius, fill=fill, outline=outline)

    # Desktop window chrome and native workspace navigation.
    rect(0, 0, 719, 28, sidebar)
    for i, color in enumerate(('#fc625d', '#fdbc40', '#34c749')):
        d.ellipse((14+i*15, 10, 22+i*15, 18), fill=color)
    text(337, 6, 'Paseo', 14, ink, True)
    text(586, 7, 'FICTIONAL DEMO', 12, muted, True)
    rect(0, 29, 130, 266, sidebar)
    d.line((130, 29, 130, 295), fill=border)
    text(16, 42, 'Sessions', 16, ink, True)
    text(103, 40, '+', 20, muted)
    d.line((12, 68, 118, 68), fill=border)
    text(16, 78, 'Docs workspace', 12, muted, True)
    rect(8, 102, 113, 28, border, 6)
    d.ellipse((17, 113, 23, 119), fill=muted)
    text(29, 108, 'Find the docs', 13, ink, True)

    # Chat tab; no plugin header, dialog, or Secret Pass branding.
    d.line((131, 62, 719, 62), fill=border)
    rect(143, 32, 132, 28, panel, 5)
    rect(152, 42, 13, 10, border, 3, muted)
    d.line([(155, 52), (155, 55), (160, 52)], fill=muted)
    text(172, 38, 'Find the docs', 14)
    text(253, 39, '×', 14, muted)
    text(680, 37, '···', 20, muted, True)

    # Right-aligned user bubble; the full ID is plain text in the sent message.
    rect(203, 76, 449, 70, bubble, 15)
    rect(638, 76, 14, 15, bubble, 3)
    text(219, 89, PROMPT, 18)
    text(219, 118, SAMPLE_ID, 21, ink, True)
    reply = (
        'Firecrawl search results suggest rising demand for',
        'Paseo plugins, including tools like Paseo Secrets',
        'Manager that keep API keys out of agent chat.',
    )
    for i, line in enumerate(reply):
        text(150, 166 + i*23, line, 21)

    # Standard agent composer with model controls and send arrow.
    rect(141, 234, 526, 60, panel, 12, border)
    text(153, 245, 'Message the agent, tag @files, or use /commands and /skills', 14, muted)
    text(155, 271, '⊕', 14, muted)
    text(175, 271, 'GPT-5.4  ▾', 12, ink)
    text(251, 271, 'medium  ▾', 12, muted)
    rect(630, 264, 26, 25, border, 6)
    d.line([(637, 278), (643, 271), (649, 278)], fill=muted, width=2)
    d.line((643, 271, 643, 283), fill=muted, width=2)
    d.rounded_rectangle((0, 0, 719, 295), radius=12, outline=border, width=2)
    return image


def draw_frame(step, phase):
    if step == 4:
        image = Image.new('RGB', (720, 360), RAIL)
        image.paste(draw_paseo_chat(), (0, 0))
        d = ImageDraw.Draw(image)
        draw_stage_rail(d, 4)
        return image

    image = Image.new('RGB', (720, 360), BG)
    d = ImageDraw.Draw(image)

    def text(x, y, value, size=22, color=INK, bold=False):
        draw_text(d, x, y, value, size, color, bold)

    def box(x, y, w, h, color, outline=None):
        d.rounded_rectangle((x, y, x+w, y+h), radius=10, fill=color, outline=outline, width=2)

    def button(x, y, w, label, color=GREEN):
        box(x, y, w, 44, color)
        text(x+15, y+11, label, 21, '#FFFFFF', True)

    titles = ('Connect Bitwarden', 'Sign in to Firecrawl', 'Copy the record ID',
              'Send it in Paseo chat')
    footers = ('Paste the machine token into setup, not chat.',
               'Save the API key in Bitwarden. Admin setup is separate.',
               'Select the record to add just its ID to the draft.',
               'The ID is added. You choose when to send.')

    def chat_message(label):
        text(43, 100, 'PASEO CHAT', 18, GREEN, True)
        box(43, 126, 634, 82, CARD, LINE)
        text(58, 132, label, 16, MUTED, True)
        text(58, 150, PROMPT, 20)
        text(58, 176, SAMPLE_ID, 23, GREEN, True)

    d.rounded_rectangle((1, 1, 718, 294), radius=16, outline=LINE, width=2)
    text(25, 16, 'SECRET PASS  /  SAMPLE DATA', 18, GREEN, True)
    text(596, 16, f'STEP {step+1} OF 5', 18, MUTED, True)
    text(25, 46, titles[step], 31, INK, True)
    box(24, 90, 672, 166, CARD, LINE)
    footer = footers[step]
    if step == 3 and phase == 1:
        footer = 'POST https://api.firecrawl.dev/v2/search  ·  Query: Paseo plugin documentation'
    text(25, 264, footer, 20, MUTED)
    draw_stage_rail(d, step)

    if step == 0:
        text(43, 106, 'Bitwarden Secrets Manager access token', 23, INK, True)
        box(43, 146, 634, 48, BG, GREEN)
        if phase == 0:
            text(58, 159, 'Paste access token', 21, MUTED)
            box(535, 154, 124, 34, CARD, LINE)
            text(559, 160, 'Paste', 19)
        else:
            for i in range(18):
                d.ellipse((62+i*15, 165, 70+i*15, 173), fill=INK)
            text(550, 160, 'Masked', 19, GREEN)
        button(43, 204, 91, 'Go', GREEN if phase else MUTED)
    elif step == 1:
        text(43, 108, 'firecrawl.dev  /  API Keys', 22, ORANGE, True)
        text(43, 150, 'Sign in to get an API key', 26, INK, True)
        button(43, 204, 172, 'Sign in', ORANGE)
    elif step == 2:
        text(43, 104, 'Secrets & sign-in', 20, MUTED)
        text(43, 140, 'Firecrawl API key', 24, GREEN, True)
        d.line((43, 170, 251, 170), fill=GREEN, width=2)
        d.polygon([(258,152), (264,179), (270,173), (278,182), (284,177),
                   (276,168), (286,166)], fill=INK, outline=BG, width=2)
        box(43, 192, 634, 48, BG, GREEN)
        text(58, 204, SAMPLE_ID, 24, GREEN, True)
    elif step == 3:
        chat_message('DRAFT' if phase == 0 else 'YOU · SENT')
        if phase == 0:
            button(560, 220, 116, 'Send  ↑')
        else:
            button(493, 220, 184, 'Approve once')
    return image


scenes = [(0, 0), (0, 1), (1, 0), (2, 0), (3, 0), (3, 1), (4, 0)]
frames = [draw_frame(step, phase) for step, phase in scenes]
gif = ROOT / 'assets/first-approved-action.gif'
poster = ROOT / 'assets/first-approved-action-poster.png'
frames[0].save(gif, save_all=True, append_images=frames[1:], loop=0,
               duration=[2200, 2600, 3000, 3000, 3000, 3600, 6000], disposal=1)
frames[scenes.index((4, 0))].save(poster, optimize=True)
lines = ['// Generated by design/first-action/render.py. No live credentials or URLs are fetched.']
for name, mime, path in [('walkthroughGif', 'gif', gif), ('walkthroughPoster', 'png', poster)]:
    data = base64.b64encode(path.read_bytes()).decode('ascii')
    lines.append(f'export const {name} =\n  "data:image/{mime};base64,{data}";')
(ROOT / 'client/walkthrough-media.ts').write_text('\n'.join(lines) + '\n')
