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
BG, CARD, LINE = '#F8FAFC', '#FFFFFF', '#75839A'
INK, MUTED, BLUE, GREEN = '#14213D', '#475569', '#174DB7', '#17643F'
SAMPLE_ID = '00000000-0000-4000-8000-000000000001'
SAMPLE_REFERENCE = f'Bitwarden Secrets ID {SAMPLE_ID}'
PROMPT = 'Find Paseo plugin documentation with Firecrawl'
STAGE_LABELS = ('Connect Bitwarden', 'Search for Secret', 'Copy ID in chat', "You're authenticated!")
FRAME_HEIGHT = 295
STAGE_DURATIONS = [3000, 3000, 3000, 5000]


def font(size, bold=False):
    name = FONT_NAMES[bold]
    if FONT_DIR.exists():
        return ImageFont.truetype(str(FONT_DIR / name), size)
    return ImageFont.truetype(name, size)


def draw_text(draw, x, y, value, size, color, bold=False):
    draw.text((x, y), value, font=font(size, bold), fill=color, anchor='lt')



def draw_paseo_chat():
    """Illustrate the desktop host: Sessions rail, agent tab, transcript, composer."""
    canvas, sidebar, panel = '#F7F7F8', '#EEF1F6', '#FFFFFF'
    border, bubble = '#D8DEE9', '#EDF3FC'
    ink, muted = '#18181B', '#55555F'
    image = Image.new('RGB', (720, FRAME_HEIGHT), canvas)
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
    text(219, 118, SAMPLE_REFERENCE, 14, ink, True)
    rect(149, 161, 257, 44, '#E8F5EC', 10)
    text(165, 173, 'Firecrawl access approved', 19, GREEN, True)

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


def draw_frame(stage):
    if stage == 3:
        return draw_paseo_chat()

    image = Image.new('RGB', (720, FRAME_HEIGHT), BG)
    d = ImageDraw.Draw(image)

    def text(x, y, value, size=22, color=INK, bold=False):
        draw_text(d, x, y, value, size, color, bold)

    def box(x, y, w, h, color, outline=None):
        d.rounded_rectangle((x, y, x+w, y+h), radius=10, fill=color, outline=outline, width=2)

    def button(x, y, w, label):
        box(x, y, w, 44, BLUE)
        text(x+15, y+11, label, 21, '#FFFFFF', True)

    d.rounded_rectangle((1, 1, 718, 293), radius=16, outline=LINE, width=2)
    text(25, 19, 'PASEO  /  SAMPLE DATA', 18, BLUE, True)
    box(24, 60, 672, 209, CARD, LINE)

    if stage == 0:
        text(43, 85, 'Bitwarden Secrets Manager access token', 23, INK, True)
        box(43, 130, 634, 48, BG, BLUE)
        for i in range(18):
            d.ellipse((62+i*15, 150, 70+i*15, 158), fill=INK)
        button(43, 201, 224, 'Connect Bitwarden')
    elif stage == 1:
        text(43, 82, 'Secrets & sign-in', 23, INK, True)
        box(43, 122, 634, 48, BG, BLUE)
        text(61, 135, 'Firecrawl', 21)
        box(43, 190, 634, 54, CARD, LINE)
        text(61, 205, 'Firecrawl API key', 22, BLUE, True)
    elif stage == 2:
        text(43, 82, 'PASEO CHAT', 18, BLUE, True)
        box(43, 117, 634, 125, BG, LINE)
        text(58, 131, PROMPT, 20)
        text(58, 166, SAMPLE_REFERENCE, 18, BLUE, True)
        button(553, 188, 106, 'Send  ↑')
    return image


def add_step_label(frame, stage):
    image = Image.new('RGB', (720, FRAME_HEIGHT + 42), BG)
    image.paste(frame, (0, 0))
    draw_text(ImageDraw.Draw(image), 20, FRAME_HEIGHT + 11,
              f'Step {stage+1}: {STAGE_LABELS[stage]}', 20, INK, True)
    return image


stage_frames = [draw_frame(stage) for stage in range(len(STAGE_LABELS))]
frames = [add_step_label(frame, stage) for stage, frame in enumerate(stage_frames)]
gif = ROOT / 'assets/first-approved-action.gif'
poster = ROOT / 'assets/first-approved-action-poster.png'
frames[0].save(gif, save_all=True, append_images=frames[1:],
               duration=STAGE_DURATIONS, disposal=1)
stage_frames[-1].save(poster, optimize=True)
stage_paths = []
for index, frame in enumerate(stage_frames, start=1):
    stage_path = ROOT / f'assets/first-action-stage-{index}.png'
    frame.save(stage_path, optimize=True)
    stage_paths.append(stage_path)
lines = ['// Generated by design/first-action/render.py. No live credentials or URLs are fetched.']
for name, mime, path in [('walkthroughGif', 'gif', gif), ('walkthroughPoster', 'png', poster)]:
    data = base64.b64encode(path.read_bytes()).decode('ascii')
    lines.append(f'export const {name} =\n  "data:image/{mime};base64,{data}";')
stage_data = [base64.b64encode(path.read_bytes()).decode('ascii') for path in stage_paths]
lines.append('export const walkthroughStages: string[] = [')
lines.extend(f'  "data:image/png;base64,{data}",' for data in stage_data)
lines.append('];')
(ROOT / 'client/walkthrough-media.ts').write_text('\n'.join(lines) + '\n')
