#!/usr/bin/env python3
"""Build demo-video.mp4 from real TrustGate testnet evidence (demo/transcript.json)."""
import json, os, subprocess, textwrap
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1280, 720
BG = (13, 17, 23)
FG = (230, 237, 243)
ACCENT = (88, 196, 220)
GREEN = (63, 185, 80)
RED = (248, 81, 73)
AMBER = (210, 153, 34)
MUTED = (139, 148, 158)

FB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FR = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FM = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"

def font(path, size):
    return ImageFont.truetype(path, size)

def slide(title, lines, accent=ACCENT, title_size=44):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 10], fill=accent)
    y = 70
    for i, part in enumerate(textwrap.wrap(title, 34)):
        d.text((70, y), part, font=font(FB, title_size), fill=FG)
        y += title_size + 14
    y += 26
    for text, color, size, bold in lines:
        f = font(FB if bold else FR, size)
        for part in textwrap.wrap(text, 62 if size <= 30 else 48):
            d.text((70, y), part, font=f, fill=color)
            y += size + 12
        y += 10
    d.text((70, H - 56), "TrustGate · Concordium testnet · github.com/bearbaba/trustgate-concordium",
           font=font(FM, 19), fill=MUTED)
    return img

def short(h):
    return f"{h[:10]}…{h[-4:]}"

t = json.load(open(os.path.join(ROOT, "demo/transcript.json")))
sc = {s["name"][0]: s for s in t["scenarios"]}

slides = [
    slide("TrustGate", [
        ("Accountable agent transaction review on Concordium", ACCENT, 34, True),
        ("AI agents can pay each other in seconds.", FG, 30, False),
        ("Who checks the payment before the money moves?", FG, 30, True),
        ("Encode Club · Concordium Trusted Agents Hackathon", MUTED, 24, False),
    ]),
    slide("Three checks before any payment", [
        ("1. WHO? — counterparty badge verified live against the CIS-8004 Agent Registry (15 checks)", FG, 28, False),
        ("2. WITHIN POLICY? — limits + at least 2 distinct evidence items → ALLOW / REVIEW / BLOCK", FG, 28, False),
        ("3. PROVABLE LATER? — hash-chained audit log, root anchored on-chain", FG, 28, False),
        ("Payments run over x402 sponsored transactions — the user never pays fees.", ACCENT, 26, True),
    ]),
    slide("Live on testnet: 3 registered agents", [
        ("TrustGate Reviewer · token 1874 · badge valid (15/15)", GREEN, 27, False),
        ("TrustGate Data Seller · token 1875 · badge valid", GREEN, 27, False),
        ("QuickData Deals · token 1876 · badge REVOKED on-chain", RED, 27, False),
        ("Accounts created through the Concordium identity flow, funded from the testnet faucet.", MUTED, 24, False),
    ]),
    slide("A — legitimate purchase: ALLOW", [
        ("Buy market data · 0.5 CCD · 2 distinct evidence items", FG, 29, False),
        ("Badge valid · within auto-limit → ALLOW", GREEN, 30, True),
        (f"x402 settled · tx {short(sc['A']['payment']['txHash'])}", FG, 26, False),
        ("Buyer signs, facilitator sponsors the fee. Finalized on testnet.", MUTED, 24, False),
    ], accent=GREEN),
    slide("B — padded evidence: BLOCK", [
        ("Same purchase, but the same evidence presented twice", FG, 29, False),
        ("Duplicate evidence (2 presented, 1 distinct) → BLOCK", RED, 30, True),
        ("No payment. The refusal itself is written to the audit log.", FG, 26, False),
    ], accent=RED),
    slide("C — above the limit: owner decides", [
        ("Bulk purchase · 5 CCD · auto-limit is 2 CCD → REVIEW", AMBER, 29, True),
        ("Accountable owner signs the intent hash (Ed25519, Concordium account key)", FG, 27, False),
        ("Signature verified → ALLOW", GREEN, 29, True),
        (f"x402 settled · tx {short(sc['C']['payment']['txHash'])}", FG, 26, False),
    ], accent=AMBER),
    slide("D — revoked counterparty: BLOCK", [
        ("Cheap offer from QuickData Deals · 0.3 CCD", FG, 29, False),
        ("Badge check: status Revoked → BLOCK", RED, 30, True),
        ("Registry truth beats a good price. No payment moves.", FG, 26, False),
    ], accent=RED),
    slide("Every decision, provable", [
        ("4 decisions → hash-chained audit log (tamper-evident)", FG, 28, False),
        (f"Root {short(t['audit']['root'])} anchored in CIS-8004 metadata", FG, 27, False),
        (f"Anchor tx {short(t['audit']['anchorTx'])} · ccdexplorer.io/testnet", ACCENT, 26, False),
        ("EU AI Act Article 12 style record-keeping, verified by anyone.", MUTED, 24, False),
    ]),
    slide("Roadmap to mainnet", [
        ("Production Concordium ID · agent-wallet binding · hosted facilitator", FG, 27, False),
        ("PLT stablecoin settlement · owner-signed policy documents", FG, 27, False),
        ("Compliance audit bundles · grant-funded security review", FG, 27, False),
        ("github.com/bearbaba/trustgate-concordium", ACCENT, 28, True),
    ]),
]

os.makedirs("/tmp/tg-slides", exist_ok=True)
for i, img in enumerate(slides):
    img.save(f"/tmp/tg-slides/s{i:02d}.png")

dur = 8  # seconds per slide → 72s total
with open("/tmp/tg-slides/list.txt", "w") as f:
    for i in range(len(slides)):
        f.write(f"file '/tmp/tg-slides/s{i:02d}.png'\nduration {dur}\n")
    f.write(f"file '/tmp/tg-slides/s{len(slides)-1:02d}.png'\n")

music = os.path.expanduser("~/workspace/genlayer/music/chill-loop.wav")
total = dur * len(slides)
cmd = ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", "/tmp/tg-slides/list.txt",
       "-stream_loop", "-1", "-i", music, "-t", str(total),
       "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "medium",
       "-c:a", "aac", "-b:a", "128k", "-shortest", os.path.join(ROOT, "demo-video.mp4")]
subprocess.run(cmd, check=True, capture_output=True)
print("demo-video.mp4 written")
