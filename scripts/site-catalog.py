"""Build the same-origin distribution after build-kit.py and check-kit.py, without requiring a GitHub tag."""
import hashlib
import json
import shutil
import zipfile
from pathlib import Path

RELEASE = Path(__file__).resolve().parents[1] / "release"


def main() -> None:
    raw = (RELEASE / "catalog.json").read_bytes()
    catalog = json.loads(raw)
    archive = RELEASE / catalog["archive"]["name"]
    guide = RELEASE / "08-BB-VADIM-SETUP.pdf"
    with zipfile.ZipFile(archive) as kit:
        if kit.read(catalog["archive"]["folder"] + "/catalog.json") != raw or kit.testzip():
            raise SystemExit("Пересоберите комплект перед публикацией")
    url = f'https://vibecommerce.ru/bb-kit/{catalog["version"]}/'
    checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
    catalog["archive"].update(url=url + archive.name, sha256=checksum)
    catalog["guide"] = url + guide.name
    # The checksum is known only after packing. Keep the original ZIP unchanged.
    for mode, template in catalog["prompts"].items():
        lines = template.splitlines()
        source, = [i for i, line in enumerate(lines) if "{{repo}}" in line and "{{archive_url}}" in line]
        prefix = "1. " if mode == "no_bb" else ""
        lines[source] = (
            prefix + "Скачай комплект {{tag}} с сайта {{archive_url}}. Перед распаковкой сверь SHA-256 "
            + checksum + ". При несовпадении остановись. Распакуй проверенный архив в отдельную папку "
            "в Developer в домашнем каталоге. Сохрани предыдущие файлы пользователя."
        )
        catalog["prompts"][mode] = "\n".join(lines)
    dest = RELEASE / "site"
    dest.mkdir(exist_ok=True)
    for artifact in (archive, guide):
        shutil.copyfile(artifact, dest / artifact.name)
    (dest / "catalog.json").write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(checksum, catalog["archive"]["url"])


if __name__ == "__main__":
    main()
