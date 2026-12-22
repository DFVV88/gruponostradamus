"""Regresión del footer universal: los simuladores conservan sus bytes."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import apply_universal_footer as footer


class FooterProtectionTests(unittest.TestCase):
    def test_catalog_routes_are_excluded(self):
        catalog = json.loads((footer.ROOT / "nostralab/catalogo.json").read_text(encoding="utf-8"))
        for experience in catalog["experiencias"]:
            for version in (experience, experience.get("version_anterior")):
                if version:
                    with self.subTest(route=version["ruta"]):
                        self.assertFalse(footer.is_public_html(footer.ROOT / "nostralab" / version["ruta"]))
            share = experience.get("compartir")
            if share:
                self.assertFalse(footer.is_public_html(footer.ROOT / "nostralab" / share))

    def test_injector_preserves_labs_and_updates_normal_pages(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            protected = (
                root / "nostralab/experiencias/example-v1/index.html",
                root / "nostralab/experiencias/example-v2/index.html",
                root / "nostralab/experiencias/future-v1/index.html",
                root / "nostralab/index.html",
                root / "nostralab/laboratorio.html",
                root / "nostralab/experiencia.html",
                root / "nostralab/experiencias/example-v2/compartir.html",
            )
            ordinary = (
                root / "index.html",
                root / "programa.html",
            )
            data = "<!doctype html>\r\n<html><body>Física</body></html>\r\n".encode("utf-8")
            for p in (*protected, *ordinary):
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(data)
            with patch.object(footer, "ROOT", root):
                footer.main()
                for p in protected:
                    self.assertEqual(p.read_bytes(), data, str(p))
                for p in ordinary:
                    self.assertIn(footer.SCRIPT_NAME, p.read_text(encoding="utf-8"))
                snapshots = {p: p.read_bytes() for p in ordinary}
                footer.main()
                for p, expected in snapshots.items():
                    self.assertEqual(p.read_bytes(), expected, str(p))


if __name__ == "__main__":
    unittest.main()
