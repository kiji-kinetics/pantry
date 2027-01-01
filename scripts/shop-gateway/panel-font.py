"""Extract only ESPHome's generated Japanese bitmap font for the browser build."""
import re
import sys
from pathlib import Path

source = Path(sys.argv[1]).read_text()
font = re.search(r"new\(japanese_labels\) font::Font\((\w+), (\d+), 15, 16, 2, 9, 13, 2\);", source)
if not font:
    sys.exit("Expected the panel's 16 px, 2-bit Japanese font")
glyphs = re.search(r"font::Glyph " + font[1] + r"\[\] PROGMEM = (.*);", source)[1]
bitmap = re.search(r"\((\w+) \+ 0\)", glyphs)[1]
pixels = re.search(r"uint8_t " + bitmap + r"\[\] PROGMEM = (.*);", source)[1]
if not re.fullmatch(r"\{[0-9a-fA-Fx, ]+\}", pixels):
    sys.exit("Unexpected bitmap format")
print("constexpr uint8_t pixels[] =", pixels + ";")
print("constexpr Glyph glyphs[] =", glyphs.replace(bitmap + " + ", "") + ";")
print("static_assert(std::size(glyphs) == " + font[2] + ");")
