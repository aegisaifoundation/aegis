'''Extract only ordinary, unique files into a fresh staging directory.'''
import pathlib
import shutil
import stat
import sys
import zipfile

def extract(source, target):
    root = pathlib.Path(target).resolve(strict=True)
    if any(root.iterdir()):
        raise ValueError("Staging directory must be empty")
    seen = set()
    with zipfile.ZipFile(source) as archive:
        items = archive.infolist()
        if len(items) > 20000 or sum(item.file_size for item in items) > 16 * 1024**3:
            raise ValueError("Package exceeds extraction limit")
        for item in items:
            name = item.filename.replace("\\", "/").removesuffix("/")
            parts = name.split("/")
            if (name.casefold() in seen or any(
                    not part or part.endswith((" ", ".")) or ":" in part or
                    pathlib.PureWindowsPath(part).is_reserved() for part in parts)):
                raise ValueError("Invalid package path")
            seen.add(name.casefold())
            if stat.S_IFMT(item.external_attr >> 16) not in (0, stat.S_IFDIR, stat.S_IFREG):
                raise ValueError("Unsupported archive entry")
            dest = root.joinpath(*parts)
            if not dest.resolve().is_relative_to(root):
                raise ValueError("Path outside package")
            if item.is_dir():
                dest.mkdir(parents=True, exist_ok=True)
            else:
                dest.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(item) as src, dest.open("xb") as out:
                    shutil.copyfileobj(src, out, 1024 * 1024)

if __name__ == "__main__":
    extract(*sys.argv[1:])
