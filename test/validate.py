"""fontTools로 생성된 폰트를 검증한다.  사용: python3 test/validate.py <폴더>  (pip install fonttools)"""
import sys, glob, os, zipfile
from fontTools.ttLib import TTFont

folder = sys.argv[1] if len(sys.argv) > 1 else "out"
files = [f for f in sorted(glob.glob(os.path.join(folder, "*"))) if f.lower().endswith((".ttf", ".otf", ".woff"))]
assert files, "폰트 파일이 없습니다"
for f in files:
    font = TTFont(f, recalcBBoxes=False)
    for tag in font.keys():
        font[tag].compile(font) if tag not in ("GlyphOrder",) else None  # 모든 테이블 파싱/재컴파일
    cmap = font.getBestCmap()
    name = font["name"]
    os2 = font["OS/2"]
    ko = name.getName(1, 3, 1, 0x412)
    print(f"{os.path.basename(f):22s} glyphs={font['maxp'].numGlyphs:6d} chars={len(cmap):6d} "
          f"family={name.getName(1, 3, 1, 0x409)} ko={ko} cp949={bool(os2.ulCodePageRange1 & (1 << 19))} "
          f"fsType={os2.fsType} asc/desc={font['hhea'].ascent}/{font['hhea'].descent}")
    assert 0x20 in cmap, "space 누락"
    if any(0xAC00 <= c <= 0xD7A3 for c in cmap):
        assert os2.ulCodePageRange1 & (1 << 19), "한글 코드페이지 비트 누락"
        assert ko is not None, "한글 이름 레코드 누락"
    if "glyf" in font:
        for gn in font.getGlyphOrder():
            font["glyf"][gn].getCoordinates(font["glyf"])
        assert font["head"].checkSumAdjustment != 0
for z in glob.glob(os.path.join(folder, "*.zip")):
    with zipfile.ZipFile(z) as zf:
        assert zf.testzip() is None
        print(os.path.basename(z), "→", zf.namelist())
print("검증 통과")
