import json
import tempfile
import unittest
from pathlib import Path

from markdown import markdown

from extension.extension import MyPreprocessor


class ExampleGalleryPreprocessorTest(unittest.TestCase):
    def test_schema_macro_dereferences_type_aliases(self):
        schema = {
            "definitions": {
                "Transition": {"$ref": "#/definitions/LerpTransition"},
                "LerpTransition": {
                    "properties": {
                        "halfLife": {
                            "description": "Time until the remaining distance halves.",
                            "type": "number",
                        }
                    },
                    "type": "object",
                },
            }
        }
        preprocessor = MyPreprocessor(None, schema, {}, "")

        lines = preprocessor.getType("Transition")

        self.assertIn("`halfLife`", lines)

    def test_schema_macro_preserves_literal_choices(self) -> None:
        schema = {
            "definitions": {
                "Mapping": {
                    "properties": {
                        "interpolate": {"type": "string", "enum": ["linear", "monotone"]},
                        "transition": {
                            "anyOf": [
                                {"type": "boolean", "const": False},
                                {"$ref": "#/definitions/Transition"},
                            ]
                        },
                    }
                },
                "Transition": {"properties": {"type": {"type": "string", "const": "lerp"}}},
            }
        }
        preprocessor = MyPreprocessor(None, schema, {}, "")
        mapping = "\n".join(preprocessor.getType("Mapping"))
        self.assertIn('Type: `"linear"` | `"monotone"`', mapping)
        self.assertIn("Type: `false` | Transition", mapping)
        transition = "\n".join(preprocessor.getType("Transition", ["type"]))
        self.assertIn('Type: `"lerp"`', transition)

    def test_schema_macro_renders_union_array_items(self) -> None:
        schema = {
            "definitions": {
                "Side": {
                    "anyOf": [
                        {
                            "type": "array",
                            "items": {
                                "anyOf": [
                                    {"$ref": "#/definitions/UnitSpec"},
                                    {"$ref": "#/definitions/SurroundSpec"},
                                ]
                            },
                        },
                        {"$ref": "#/definitions/SurroundSideSpec"},
                    ]
                },
                "UnitSpec": {},
                "SurroundSpec": {},
                "SurroundSideSpec": {},
            }
        }
        preprocessor = MyPreprocessor(None, schema, {}, "")

        self.assertEqual(
            preprocessor.refToString("#/definitions/Side", schema),
            "(UnitSpec | SurroundSpec)[] | SurroundSideSpec",
        )

    def test_schema_macro_expands_shared_properties_and_inline_types(self) -> None:
        schema = {
            "definitions": {
                "Axis": {},
                "View": {
                    "properties": {"axes": {"$ref": "#/definitions/shared-0"}},
                },
                "shared-0": {
                    "anyOf": [{"$ref": "#/definitions/shared-1"}, {"type": "null"}],
                    "description": "The axes in this view.",
                },
                "shared-1": {"type": "array", "items": {"$ref": "#/definitions/Axis"}},
            }
        }
        preprocessor = MyPreprocessor(
            None, schema, {}, "", type_links={"Axis": "/grammar/axis/"}
        )

        lines = "\n".join(preprocessor.getType("View"))

        self.assertIn("[Axis](https://genomespy.app/docs/grammar/axis/)[] | null", lines)
        self.assertIn("The axes in this view.", lines)
        self.assertNotIn("shared-", lines)

    def test_schema_macro_keeps_property_descriptions_in_definition_list(self):
        schema = {
            "definitions": {
                "Example": {
                    "properties": {
                        "first": {
                            "description": "First property.\n\nAdditional details.",
                            "type": "string",
                        },
                        "second": {
                            "description": "Second property.",
                            "type": "number",
                        },
                    },
                    "type": "object",
                }
            }
        }
        preprocessor = MyPreprocessor(None, schema, {}, "")

        html = markdown(
            "\n".join(preprocessor.getType("Example")),
            extensions=["def_list"],
        )

        first_definition_start = html.index("<dd>")
        first_definition_end = html.index("</dd>", first_definition_start)
        description_start = html.index("<p>First property.</p>")

        self.assertEqual(html.count("<dl>"), 1)
        self.assertEqual(html.count("<dd>"), 2)
        self.assertLess(first_definition_start, description_start)
        self.assertLess(description_start, first_definition_end)

    def test_schema_macro_links_types_to_specialized_pages_or_type_sections(self):
        # Use property references to exercise the links emitted in schema docs.
        schema = {
            "definitions": {
                "Example": {
                    "properties": {
                        "axis": {"$ref": "#/definitions/Axis"},
                        "url": {"$ref": "#/definitions/UrlTemplate"},
                        "indexUrl": {"$ref": "#/definitions/IndexUrlTemplate"},
                        "faded": {"$ref": "#/definitions/FadedMultiscaleStops"},
                        "transitioned": {
                            "$ref": "#/definitions/TransitionedMultiscaleStops"
                        },
                        "fallback": {"$ref": "#/definitions/ExampleType"},
                    },
                    "type": "object",
                },
                "Axis": {},
                "UrlTemplate": {},
                "IndexUrlTemplate": {},
                "FadedMultiscaleStops": {},
                "TransitionedMultiscaleStops": {},
                "ExampleType": {},
            }
        }
        type_links = {
            "Axis": "/grammar/axis/#properties",
            "UrlTemplate": "/grammar/data/multi-url/#url-templates",
            "IndexUrlTemplate": "/grammar/data/multi-url/#indexed-files",
            "FadedMultiscaleStops": (
                "/grammar/composition/multiscale/#fadedmultiscalestops"
            ),
            "TransitionedMultiscaleStops": (
                "/grammar/composition/multiscale/#transitionedmultiscalestops"
            ),
            "ExampleType": "/grammar/types/#exampletype",
        }
        preprocessor = MyPreprocessor(None, schema, {}, "", type_links)

        lines = preprocessor.getType("Example")

        self.assertIn(
            ":   Type: [Axis](https://genomespy.app/docs/grammar/axis/#properties)",
            lines,
        )
        self.assertIn(
            ":   Type: [UrlTemplate](https://genomespy.app/docs/grammar/data/multi-url/#url-templates)",
            lines,
        )
        self.assertIn(
            ":   Type: [IndexUrlTemplate](https://genomespy.app/docs/grammar/data/multi-url/#indexed-files)",
            lines,
        )
        self.assertIn(
            ":   Type: [FadedMultiscaleStops](https://genomespy.app/docs/grammar/composition/multiscale/#fadedmultiscalestops)",
            lines,
        )
        self.assertIn(
            ":   Type: [TransitionedMultiscaleStops](https://genomespy.app/docs/grammar/composition/multiscale/#transitionedmultiscalestops)",
            lines,
        )
        self.assertIn(
            ":   Type: [ExampleType](https://genomespy.app/docs/grammar/types/#exampletype)",
            lines,
        )

    def test_gallery_accepts_single_line_and_wrapped_items(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            repo_root = Path(tmpdir)
            example_dir = repo_root / "examples" / "docs" / "demo"
            example_dir.mkdir(parents=True)
            (example_dir / "track.json").write_text(
                json.dumps({"description": "Demo track description."}),
                encoding="utf8",
            )
            (example_dir / "track.png").write_bytes(b"png")

            preprocessor = MyPreprocessor(None, {}, {}, str(repo_root))
            lines = preprocessor.run(
                [
                    "EXAMPLE_GALLERY examples/docs/demo",
                    "",
                    "- [Demo Track](demo.md) track.json",
                    "- [Wrapped Filename](wrapped.md)",
                    "  track.json",
                    "- [Long Track",
                    "  Title](long.md) track.json",
                    "",
                    "## Next Section",
                ]
            )

        html = "\n".join(lines)
        self.assertEqual(html.count('class="example-gallery-card"'), 3)
        self.assertIn('href="wrapped/"', html)
        self.assertIn('>Long Track Title</span>', html)
        self.assertEqual(lines[-2:], ["", "## Next Section"])


if __name__ == "__main__":
    unittest.main()
