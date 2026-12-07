#!/usr/bin/env python3
"""Convert the game's vanilla terrain pyramid to the dashboard's PNG tile layout.

Requires Pillow. Pass the installed map's pyramid.zip and a new output directory,
for example /tmp/map-tiles/42.22. Verify the game build before choosing the name.
"""

import argparse
import io
import tempfile
import zipfile
from pathlib import Path

from PIL import Image


WORLD_SIZE = (19_968, 16_128)
TILE_SIZE = 256
MAX_LEVEL = 15
MIN_LEVEL = 8
LAST_NATIVE_LEVEL = 4


def level_size(level):
    scale = 2 ** (MAX_LEVEL - level)
    return tuple((size + scale - 1) // scale for size in WORLD_SIZE)


def tile_boxes(size):
    width, height = size
    for top in range(0, height, TILE_SIZE):
        for left in range(0, width, TILE_SIZE):
            yield (
                left // TILE_SIZE,
                top // TILE_SIZE,
                (left, top, min(left + TILE_SIZE, width), min(top + TILE_SIZE, height)),
            )


def export_tiles(archive, output):
    metadata = dict(
        line.split("=", 1)
        for line in archive.read("pyramid.txt").decode("ascii").splitlines()
        if "=" in line
    )
    if (
        metadata.get("VERSION") != "1"
        or tuple(map(int, metadata["bounds"].split())) != (0, 0, *WORLD_SIZE)
        or tuple(map(int, metadata["imageSize"].split())) != WORLD_SIZE
    ):
        raise ValueError("The archive does not match the dashboard's vanilla terrain geometry")

    # Fully decode each native tile. An absent or corrupt source tile must fail
    # the conversion before the tree can be installed.
    overview = Image.new("RGBA", level_size(MAX_LEVEL - LAST_NATIVE_LEVEL))
    counts = {}
    for game_level in range(LAST_NATIVE_LEVEL + 1):
        level = MAX_LEVEL - game_level
        directory = output / str(level)
        directory.mkdir()
        counts[level] = 0
        for x, y, box in tile_boxes(level_size(level)):
            member = f"{game_level}/tile{x}x{y}.png"
            data = archive.read(member)
            path = directory / f"{x}_{y}.png"
            with Image.open(io.BytesIO(data)) as tile:
                expected = (box[2] - box[0], box[3] - box[1])
                if tile.format != "PNG" or tile.size not in ((TILE_SIZE, TILE_SIZE), expected):
                    raise ValueError(f"Wrong tile format or dimensions in {member}")
                tile.load()
                if tile.size != expected:
                    tile = tile.crop((0, 0, *expected))
                    tile.save(path)
                else:
                    path.write_bytes(data)
                if game_level == LAST_NATIVE_LEVEL:
                    overview.paste(tile.convert("RGBA"), box[:2])
            counts[level] += 1

    # Resize the entire level, then split. Resizing tiles independently would
    # introduce seams at the boundaries.
    for level in range(MAX_LEVEL - LAST_NATIVE_LEVEL - 1, MIN_LEVEL - 1, -1):
        image = overview.resize(level_size(level), Image.Resampling.LANCZOS)
        directory = output / str(level)
        directory.mkdir()
        counts[level] = 0
        for x, y, box in tile_boxes(image.size):
            image.crop(box).save(directory / f"{x}_{y}.png")
            counts[level] += 1
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path, help="new tile directory under an existing parent")
    args = parser.parse_args()
    if args.output.exists():
        parser.error(f"output already exists: {args.output}")
    try:
        with tempfile.TemporaryDirectory(dir=args.output.parent) as scratch:
            tree = Path(scratch) / "tiles"
            tree.mkdir()
            with zipfile.ZipFile(args.archive) as archive:
                counts = export_tiles(archive, tree)
            tree.rename(args.output)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"Terrain conversion failed: {exc}\n")
    print(f"{sum(counts.values())} PNG tiles in {args.output}")
    print(", ".join(f"level {level} = {counts[level]}" for level in sorted(counts)))


if __name__ == "__main__":
    main()
