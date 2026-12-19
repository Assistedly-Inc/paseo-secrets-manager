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
BG, CARD, LINE = '#0d1c18', '#182c25', '#355247'
INK, MUTED, GREEN, ORANGE = '#f2faf6', '#aec8bd', '#c8fc96', '#ffb585'
SAMPLE_ID = '00000000-0000-4000-8000-000000000001'
PROMPT = 'Find Paseo plugin documentation with Firecrawl'


def draw_paseo_chat():
    """Illustrate the desktop host: Sessions rail, agent tab, transcript, composer."""
    canvas, sidebar, panel = '#18181b', '#131316', '#1f1f22'
    border, bubble = '#27272a', '#3f3f46'
    ink, muted = '#fafafa', '#a1a1aa'
    image = Image.new('RGB', (720, 360), canvas)
    d = ImageDraw.Draw(image)

    def text(x, y, value, size, color=ink, bold=False):
        draw_text(d, x, y, value, size, color, bold)

    def rect(x, y, w, h, fill, radius=0, outline=None):
        d.rounded_rectangle((x, y, x+w, y+h), radius=radius, fill=fill, outline=outline)

    # Desktop window chrome and native workspace navigation.
    rect(0, 0, 719, 32, sidebar)
    for i, color in enumerate(('#fc625d', '#fdbc40', '#34c749')):
        d.ellipse((14+i*15, 13, 22+i*15, 21), fill=color)
    text(337, 9, 'Paseo', 15, ink, True)
    text(584, 11, 'FICTIONAL DEMO', 13, muted, True)
    rect(0, 33, 137, 326, sidebar)
    d.line((137, 33, 137, 359), fill=border)
    text(16, 50, 'Sessions', 17, ink, True)
    text(107, 47, '+', 21, muted)
    d.line((12, 78, 124, 78), fill=border)
    text(16, 92, 'Docs workspace', 13, muted, True)
    rect(8, 117, 121, 32, border, 6)
    d.ellipse((17, 130, 23, 136), fill=muted)
    text(31, 124, 'Find the docs', 14, ink, True)

    # Chat tab; no plugin header, dialog, or Secret Pass branding.
    d.line((138, 72, 719, 72), fill=border)
    rect(151, 40, 140, 32, panel, 5)
    rect(160, 50, 14, 11, border, 3, muted)
    d.line([(163, 61), (163, 64), (168, 61)], fill=muted)
    text(183, 47, 'Find the docs', 15)
    text(271, 49, '×', 15, muted)
    text(684, 48, '···', 21, muted, True)

    # Right-aligned user bubble; the full ID is plain text in the sent message.
    rect(218, 85, 475, 78, bubble, 15)
    rect(678, 85, 15, 16, bubble, 3)
    text(235, 100, PROMPT, 20)
    text(235, 131, SAMPLE_ID, 22, ink, True)
    # The example reply is on the chat canvas, not in a plugin card.
    reply = (
        'Firecrawl search results suggest rising demand for',
        'Paseo plugins, including tools like Paseo Secrets',
        'Manager that keep API keys out of agent chat.',
    )
    for i, line in enumerate(reply):
        text(162, 178 + i*25, line, 22)

    # Standard agent composer, inset from the bottom of the desktop frame.
    composer_top = 256
    rect(153, composer_top, 550, 72, panel, 12, bubble)
    text(166, composer_top + 13, 'Message the agent, tag @files, or use /commands and /skills', 15, muted)
    text(168, composer_top + 46, '⊕', 15, muted)
    text(189, composer_top + 46, 'GPT-5.4  ▾', 13, ink)
    text(269, composer_top + 46, 'medium  ▾', 13, muted)
    rect(664, composer_top + 37, 28, 27, border, 6)
    d.line([(671, composer_top + 51), (678, composer_top + 44),
            (685, composer_top + 51)], fill=muted, width=2)
    d.line((678, composer_top + 44, 678, composer_top + 57), fill=muted, width=2)
    rect(0, 0, 719, 359, None, 1, border)
    return image


def draw_text(draw, x, y, value, size, color, bold=False):
    font = ImageFont.truetype(str(FONT_DIR / FONT_NAMES[bold]) if FONT_DIR.exists()
                              else FONT_NAMES[bold], size)
    draw.text((x, y), value, font=font, fill=color, anchor='lt')


def draw_frame(step, phase):
    if step == 4:
        return draw_paseo_chat()

    image = Image.new('RGB', (720, 360), BG)
    d = ImageDraw.Draw(image)

    def text(x, y, value, size=22, color=INK, bold=False):
        draw_text(d, x, y, value, size, color, bold)

    def box(x, y, w, h, color, outline=None):
        d.rounded_rectangle((x, y, x+w, y+h), radius=10, fill=color, outline=outline, width=2)

    def button(x, y, w, label, color=GREEN):
        box(x, y, w, 46, color)
        text(x+15, y+12, label, 22, BG, True)

    titles = ('Connect Bitwarden', 'Sign in to Firecrawl', 'Copy the record ID',
              'Send it in Paseo chat')
    footers = ('Paste the machine token into setup, not chat.',
               'Save the API key in Bitwarden. Admin setup is separate.',
               'Select the record to add just its ID to the draft.',
               'The ID is added. You choose when to send.')

    def chat_message(label):
        text(43, 112, 'PASEO CHAT', 20, GREEN, True)
        box(43, 143, 634, 89, BG, LINE)
        text(58, 150, label, 17, MUTED, True)
        text(58, 170, PROMPT, 22)
        text(58, 198, SAMPLE_ID, 25, GREEN, True)

    d.rounded_rectangle((1, 1, 718, 358), radius=17, outline=LINE, width=2)
    text(25, 19, 'SECRET PASS  /  SAMPLE DATA', 19, GREEN, True)
    text(646, 18, f'{step+1} / 5', 22, MUTED, True)
    text(25, 51, titles[step], 34, INK, True)
    box(24, 100, 672, 196, CARD, LINE)
    footer = footers[step]
    if step == 3 and phase == 1:
        footer = 'Review the exact query and destination before approving.'
    text(25, 310, footer, 23, MUTED)
    for i in range(5):
        box(25+i*136, 343, 125, 4, GREEN if i <= step else LINE)

    if step == 0:
        text(43, 119, 'Bitwarden Secrets Manager access token', 25, INK, True)
        box(43, 162, 634, 52, BG, GREEN)
        if phase == 0:
            text(58, 175, 'Paste access token', 23, MUTED)
            box(535, 170, 124, 36, CARD, LINE)
            text(553, 177, '⌘ V  Paste', 21)
        else:
            for i in range(18):
                d.ellipse((62+i*15, 185, 70+i*15, 193), fill=INK)
            text(550, 177, 'Masked', 21, GREEN)
        button(43, 230, 91, 'Go', GREEN if phase else MUTED)
    elif step == 1:
        text(43, 119, 'firecrawl.dev  /  API Keys', 24, ORANGE, True)
        text(43, 169, 'Sign in to get an API key', 28, INK, True)
        button(43, 230, 172, 'Sign in', ORANGE)
    elif step == 2:
        text(43, 119, 'Secrets & sign-in', 22, MUTED)
        text(43, 162, 'Firecrawl API key', 26, GREEN, True)
        d.line((43, 190, 251, 190), fill=GREEN, width=2)
        d.polygon([(258,172), (264,199), (270,193), (278,202), (284,197),
                   (276,188), (286,186)], fill=INK, outline=BG, width=2)
        box(43, 216, 634, 54, BG, GREEN)
        text(58, 230, SAMPLE_ID, 26, GREEN, True)
    elif step == 3:
        chat_message('DRAFT' if phase == 0 else 'YOU · SENT')
        if phase == 0:
            button(560, 246, 116, 'Send  ↑')
        else:
            text(43, 252, 'POST https://api.firecrawl.dev/v2/search', 20, INK, True)
            text(43, 274, 'Query: Paseo plugin documentation', 19, MUTED)
            button(493, 245, 184, 'Approve once')
    return image


scenes = [(0, 0), (0, 1), (1, 0), (2, 0), (3, 0), (3, 1), (4, 0)]
frames = [draw_frame(step, phase) for step, phase in scenes]
gif = ROOT / 'assets/first-approved-action.gif'
poster = ROOT / 'assets/first-approved-action-poster.png'
frames[0].save(gif, save_all=True, append_images=frames[1:], loop=0,
               duration=[550, 950, 1400, 850, 1550, 2000, 4000], disposal=1)
frames[scenes.index((4, 0))].save(poster, optimize=True)
lines = ['// Generated by design/first-action/render.py. No live credentials or URLs are fetched.']
for name, mime, path in [('walkthroughGif', 'gif', gif), ('walkthroughPoster', 'png', poster)]:
    data = base64.b64encode(path.read_bytes()).decode('ascii')
    lines.append(f'export const {name} =\n  "data:image/{mime};base64,{data}";')
(ROOT / 'client/walkthrough-media.ts').write_text('\n'.join(lines) + '\n')
