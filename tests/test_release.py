from hashlib import sha256
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile
from scripts import package_windows
import re
import unittest
from pathlib import Path
from scripts.package_windows import GUIDES, REPO, VERSION, fix_links, version_from_changelog


class ReleaseChecks(unittest.TestCase):
    def test_archive_and_payload_checksums(self):
        payload = {"Handestro.exe": b"dummy", "docs/Quick start.md": b"hello"}
        with TemporaryDirectory() as tmp, patch.object(package_windows, "OUTPUT", Path(tmp)), \
                patch.object(package_windows, "package_files", return_value=payload.copy()):
            package_windows.build()
            archive, = Path(tmp).glob("*.zip")
            with ZipFile(archive) as package:
                lines = package.read("Handestro/SHA256SUMS.txt").decode().splitlines()
                expected = []
                for name, data in payload.items():
                    extracted = package.read("Handestro/" + name)
                    self.assertEqual(extracted, data)
                    expected.append(f"{sha256(extracted).hexdigest()}  {name}")
                self.assertCountEqual(lines, expected)

            checksums = (Path(tmp) / "SHA256SUMS.txt").read_text(encoding="utf-8")
            self.assertEqual(checksums.splitlines(),
                             [f"{sha256(archive.read_bytes()).hexdigest()}  {archive.name}"])

    def test_dynamic_version(self):
        self.assertEqual(version_from_changelog("# 16.2.10\n\n# 1.0.0"), "16.2.10")
        for malformed in ("", "# 01.2.3", "# 1.2.3rc", "# 1.2.3 extra", "# 1.2", "# 65536.0.0", "# 11.1.1٢"):
            with self.subTest(malformed=malformed), self.assertRaises(ValueError):
                version_from_changelog(malformed)

    def test_links_between_guides_stay_offline(self):
        files = {name: Path(name).read_bytes() for name in GUIDES}
        contributing = fix_links("CONTRIBUTING.md", files).decode()
        session = fix_links("docs/SESSION.md", files).decode()
        # Both guides are in the ZIP, so the links between them stay relative.
        self.assertIn("](docs/SESSION.md)", contributing)
        self.assertIn("](BUILDING.md)", session)
        # Source files are not, so these links go to the release tag.
        source = f"]({REPO}/blob/v{VERSION}/"
        self.assertIn(source + ".github/contributor-tasks.json)", contributing)
        self.assertIn(source + "main.go)", session)
        self.assertIn(source + "web/bridge.mjs)", session)
        self.assertNotIn("](../", session)

    def test_publish_guards_and_downloads(self):
        workflow = Path(".github/workflows/tests.yml").read_text(encoding="utf-8")
        self.assertNotIn(VERSION, workflow)
        for guard in ("github.actor == github.repository_owner", "refs/heads/main",
                      "needs: [verify, reader, windows]", "needs.verify.outputs.version",
                      'test "$(gh api "repos/$repo/commits/main" --jq .sha)" = "$GITHUB_SHA"',
                      '"Release Handestro $tag"', 'refs/tags/$tag', 'sha256sum "$zip"'):
            self.assertIn(guard, workflow)
        for path in ("README.md", "docs/TURKCE.md"):
            text = Path(path).read_text(encoding="utf-8")
            self.assertIn(f"/download/v{VERSION}/Handestro-v{VERSION}-Windows-x64.zip", text)
            self.assertIn(f"/download/v{VERSION}/SHA256SUMS.txt", text)

    def test_model_notices_follow_manifest(self):
        manifest = Path("scripts/asset-manifest.mjs").read_text(encoding="utf-8")
        models = re.findall(r"([a-z_]+):'([a-f0-9]{64})'", manifest)
        self.assertEqual({name for name, _ in models}, {"hand_landmarker", "pose_landmarker_lite"})
        notice = Path("NOTICE.md").read_text(encoding="utf-8")
        for model, digest in models:
            self.assertIn(f"/{model}/float16/1/{model}.task", notice)
            self.assertIn(digest, notice)
        self.assertIn("Lisanslar/MediaPipe-LICENSE.txt", notice)
