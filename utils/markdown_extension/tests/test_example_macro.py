import json
import tempfile
from types import SimpleNamespace
import unittest
from pathlib import Path

from extension.extension import MyPreprocessor, PYTHON_GALLERY_EXAMPLES


class ExampleMacroTest(unittest.TestCase):
    def create_preprocessor(self, repo_root: Path) -> MyPreprocessor:
        example_path = repo_root / 'examples' / 'docs' / 'demo' / 'track.json'
        example_path.parent.mkdir(parents=True)
        example_path.write_text(
            json.dumps(
                {
                    '$schema': 'https://example.com/schema.json',
                    'mark': 'point',
                },
                indent=2,
            ),
            encoding='utf8',
        )
        return MyPreprocessor(None, {}, {}, str(repo_root))

    def test_app_runtime_is_emitted(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            repo_root = Path(tmpdir)
            preprocessor = self.create_preprocessor(repo_root)
            app_example_path = repo_root / 'examples' / 'app' / 'track.json'
            app_example_path.parent.mkdir(parents=True)
            app_example_path.write_text('{"mark": "point"}', encoding='utf8')

            lines = preprocessor.run([
                'EXAMPLE examples/app/track.json',
                'runtime=app height=200',
                'spechidden',
            ])

        html = '\n'.join(lines)
        self.assertIn('runtime="app"', html)
        self.assertIn('data-example-spec="/docs/example-specs/app/track.json"', html)
        self.assertIn('base-url="example-specs/"', html)
        self.assertIn('height="200"', html)
        self.assertIn('spechidden="true"', html)
        self.assertNotIn('playground-url=', html)
        self.assertNotIn('$schema', html)

    def test_core_runtime_remains_implicit(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            preprocessor = self.create_preprocessor(Path(tmpdir))

            lines = preprocessor.getExample('examples/docs/demo/track.json')

        html = '\n'.join(lines)
        self.assertNotIn('runtime=', html)
        self.assertIn('base-url="example-specs/"', html)
        self.assertIn(
            'playground-url="/playground/?spec=/docs/example-specs/docs/demo/track.json"',
            html,
        )
        self.assertIn(
            'data-example-spec="/docs/example-specs/docs/demo/track.json"', html
        )
        self.assertNotIn('python-url=', html)

    def test_generated_example_uses_staged_json_for_embed_and_playground(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            preprocessor = self.create_preprocessor(root)
            staged = root / 'docs' / 'example-specs' / 'docs' / 'tracks' / 'signal.json'
            staged.parent.mkdir(parents=True)
            staged.write_text('{"mark": "rect"}', encoding='utf8')

            lines = preprocessor.run([
                'GENERATED_EXAMPLE',
                'examples/docs/tracks/signal.json height=auto',
            ])

        html = '\n'.join(lines)
        self.assertIn('{"mark": "rect"}', html)
        self.assertIn(
            'playground-url="/playground/?spec=/docs/example-specs/docs/tracks/signal.json"',
            html,
        )

    def test_auto_height_is_passed_to_the_embed(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            preprocessor = self.create_preprocessor(Path(tmpdir))

            lines = preprocessor.getExample(
                'examples/docs/demo/track.json height=auto'
            )

        self.assertIn('height="auto"', lines[0])

    def test_wrapped_example_preserves_the_following_paragraph(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            preprocessor = self.create_preprocessor(Path(tmpdir))
            example = 'EXAMPLE examples/docs/demo/track.json'
            prose = ['', 'See the example above.']
            expected = preprocessor.run([example + ' height=200', *prose])

            for wrapped in (
                [example, 'height=200'],
                [example, '', 'height=200'],
                ['EXAMPLE', 'examples/docs/demo/track.json', 'height=200'],
            ):
                with self.subTest(wrapped=wrapped):
                    self.assertEqual(preprocessor.run([*wrapped, *prose]), expected)

    def test_curated_example_links_to_python_gallery(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            repo_root = Path(tmpdir)
            preprocessor = self.create_preprocessor(repo_root)
            example_path = (
                repo_root
                / 'examples'
                / 'docs'
                / 'examples'
                / 'genomic-data'
                / 'ASCAT-algorithm.json'
            )
            example_path.parent.mkdir(parents=True)
            example_path.write_text('{"mark": "point"}', encoding='utf8')

            lines = preprocessor.getExample(
                'examples/docs/examples/genomic-data/ASCAT-algorithm.json spechidden'
            )

        html = '\n'.join(lines)
        self.assertIn(
            'python-url="https://genomespy.app/genome-spy-python/gallery/ascat_fitting.html"',
            html,
        )

    def test_curated_python_links_reference_existing_specs(self) -> None:
        repo_root = Path(__file__).resolve().parents[3]

        for example_path, slug in PYTHON_GALLERY_EXAMPLES.items():
            with self.subTest(example_path=example_path):
                self.assertTrue((repo_root / example_path).is_file())
                self.assertRegex(slug, r'^[a-z0-9_]+$')

    def test_first_example_screenshot_is_recorded_in_page_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            repo_root = Path(tmpdir)
            preprocessor = self.create_preprocessor(repo_root)
            page = SimpleNamespace(meta={})
            preprocessor.md = SimpleNamespace(
                preprocessors={
                    'rendering_context': SimpleNamespace(page=page),
                }
            )
            screenshot_path = repo_root / 'examples' / 'docs' / 'demo' / 'track.png'
            screenshot_path.write_bytes(b'not a real image')

            lines = preprocessor.getExample('examples/docs/demo/track.json')
            preprocessor.getExample('examples/docs/demo/track.json')

        self.assertIn(
            'data-example-screenshot="https://genomespy.app/docs/example-specs/docs/demo/track.png"',
            lines[0],
        )
        self.assertEqual(
            page.meta['og_image'],
            'https://genomespy.app/docs/example-specs/docs/demo/track.png',
        )
        self.assertEqual(
            page.meta['og_image_alt'], 'GenomeSpy example visualization'
        )

    def test_page_description_comes_from_first_prose_paragraph(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            repo_root = Path(tmpdir)
            preprocessor = self.create_preprocessor(repo_root)
            page = SimpleNamespace(meta={})
            preprocessor.md = SimpleNamespace(
                preprocessors={
                    'rendering_context': SimpleNamespace(page=page),
                }
            )

            preprocessor.run(
                [
                    '# Demo',
                    '',
                    '![Logo](logo.svg){ align=right }',
                    '',
                    'This is the **page** description with a [link](https://example.com).',
                    'It continues on the next line.',
                    '',
                    'EXAMPLE examples/docs/demo/track.json',
                ]
            )

        self.assertEqual(
            page.meta['og_description'],
            'This is the page description with a link. It continues on the next line.',
        )

    def test_example_without_screenshot_does_not_set_page_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            repo_root = Path(tmpdir)
            preprocessor = self.create_preprocessor(repo_root)
            page = SimpleNamespace(meta={})
            preprocessor.md = SimpleNamespace(
                preprocessors={
                    'rendering_context': SimpleNamespace(page=page),
                }
            )

            lines = preprocessor.getExample('examples/docs/demo/track.json')

        self.assertNotIn('data-example-screenshot=', lines[0])
        self.assertEqual(page.meta, {})

    def test_rejects_app_example_without_app_runtime(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            preprocessor = self.create_preprocessor(Path(tmpdir))

            lines = preprocessor.getExample('examples/app/track.json')

        self.assertEqual(
            lines,
            [
                'Only `examples/docs/...` paths are supported in EXAMPLE macros. '
                'Use `runtime=app` for `examples/app/...` paths. Got '
                '`examples/app/track.json`.'
            ],
        )

    def test_rejects_unknown_runtime(self) -> None:
        preprocessor = MyPreprocessor(None, {}, {}, '')

        lines = preprocessor.getExample(
            'examples/docs/demo/track.json runtime=unknown'
        )

        self.assertEqual(
            lines,
            ['Invalid EXAMPLE runtime: `unknown`. Use `core` or `app`.'],
        )


if __name__ == '__main__':
    unittest.main()
