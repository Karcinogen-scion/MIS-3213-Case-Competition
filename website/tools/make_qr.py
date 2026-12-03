"""Make the QR code for the website, and put it on the title slide of the group deck.

Usage (from the repository folder):
    python3 website/tools/make_qr.py https://your-server.example/norman/
    python3 website/tools/make_qr.py https://your-server.example/norman/ --deck MIS3213_FS26_Group101.pptx

The first form writes website/assets/qr-code.png. With --deck it also swaps the QR picture on the deck's
title slide (the image named qr_site.png inside the .pptx) for the new one, keeping everything else.
Needs:  pip install segno
"""
import argparse
import io
import os
import shutil
import tempfile
import zipfile

import segno

HERE = os.path.dirname(os.path.abspath(__file__))
PNG = os.path.join(HERE, '..', 'assets', 'qr-code.png')
DECK_IMAGE = 'ppt/media/qr_site.png'
DARK, LIGHT = '#171b20', '#f4efe6'     # the deck's charcoal and cream


def qr_png(url):
    buf = io.BytesIO()
    segno.make(url, error='m').save(buf, kind='png', scale=20, border=2, dark=DARK, light=LIGHT)
    return buf.getvalue()


def swap_into_deck(deck, png):
    with zipfile.ZipFile(deck) as z:
        if DECK_IMAGE not in z.namelist():
            raise SystemExit(deck + ' has no ' + DECK_IMAGE + '. Was the QR code added to its title slide?')
        items = [(i, z.read(i.filename)) for i in z.infolist()]
    fd, tmp = tempfile.mkstemp(suffix='.pptx')
    os.close(fd)
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as out:
        for info, data in items:
            out.writestr(info, png if info.filename == DECK_IMAGE else data)
    shutil.move(tmp, deck)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('url', help='the address the website will be hosted at')
    p.add_argument('--deck', help='a .pptx whose title-slide QR code should be replaced')
    a = p.parse_args()
    png = qr_png(a.url)
    with open(PNG, 'wb') as f:
        f.write(png)
    print('wrote', os.path.normpath(PNG), 'for', a.url)
    if a.deck:
        swap_into_deck(a.deck, png)
        print('updated the QR code on the title slide of', a.deck)


if __name__ == '__main__':
    main()
