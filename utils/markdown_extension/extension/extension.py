import logging
import json
import os
import re
import shlex
from html import escape
from urllib.parse import unquote

from markdown.preprocessors import Preprocessor
from markdown.extensions import Extension

from .example_gallery import get_description, render_example_gallery

# TODO: Don't use absolute URLs. Instead generate relative links.
docs_baseurl = 'https://genomespy.app/docs'

DOCS_EXAMPLE_SOURCE_PREFIX = 'examples/docs/'
APP_EXAMPLE_SOURCE_PREFIX = 'examples/app/'
DOCS_EXAMPLE_PUBLIC_PREFIX = '/docs/example-specs/'
PYTHON_GALLERY_BASE_URL = 'https://genomespy.app/genome-spy-python/gallery/'

# Explicit matches keep curated ports discoverable even when their filenames differ.
PYTHON_GALLERY_EXAMPLES: dict[str, str] = {
    'examples/docs/examples/genomic-data/ASCAT-algorithm.json': 'ascat_fitting',
    'examples/docs/examples/genomic-data/ASCAT.json': 'ascat_copy_number',
    'examples/docs/examples/genomic-data/bam-read-alignments.json': 'bam_read_alignments',
    'examples/docs/examples/genomic-data/bpreveal-pisa-matrix.json': 'pisa_interaction_matrix',
    'examples/docs/examples/genomic-data/bpreveal-pisa-squid.json': 'pisa_squid',
    'examples/docs/examples/genomic-data/clinvar-variants.json': 'clinvar_variants',
    'examples/docs/examples/genomic-data/cytobands.json': 'cytobands',
    'examples/docs/examples/genomic-data/dynseq-spi1-bqtl.json': 'dynseq_bqtl',
    'examples/docs/examples/genomic-data/genome-browser.json': 'composing_genome_browser',
    'examples/docs/examples/genomic-data/gff3-gene-annotations.json': 'gff3_gene_annotations',
    'examples/docs/examples/genomic-data/hcc1954-sv-cnv.json': 'hcc1954_sv_cnv',
    'examples/docs/examples/genomic-data/indexed-fasta-six-frame-translation.json': 'six_frame_translation',
    'examples/docs/examples/genomic-data/msa.json': 'multiple_sequence_alignment',
    'examples/docs/examples/genomic-data/pik3ca-tcga-brca-lollipop.json': 'pik3ca_tcga_brca_lollipop',
    'examples/docs/examples/genomic-data/sashimi-plot.json': 'sashimi_plot',
    'examples/docs/examples/genomic-data/scored-refSeq-genes.json': 'refseq_scored_genes',
    'examples/docs/examples/genomic-data/tcga-ov-gistic.json': 'tcga_ov_gistic',
    'examples/docs/examples/generic/upsetr-mutations.json': 'upset_mutations',
}

types_with_descriptions = {
    'Field': 'string (field name)',
}


def get_public_example_path(example_path):
    if example_path.startswith(DOCS_EXAMPLE_SOURCE_PREFIX) or example_path.startswith(
        APP_EXAMPLE_SOURCE_PREFIX
    ):
        return example_path.removeprefix('examples/')
    else:
        raise ValueError('Unsupported example path: {}'.format(example_path))

refPattern = re.compile('^#/definitions/(.+)$')
sharedRefPattern = re.compile(r"^#/definitions/(shared-[0-9]+)$")
schemaLinePattern = re.compile(r'^\s*"\$schema"\s*:\s*".*",?\s*$')

class MyPreprocessor(Preprocessor):
    def __init__(self, md, schema, app_schema, repo_root, type_links=None):
        super().__init__(md)
        self.schema = schema
        self.app_schema = app_schema
        self.repo_root = repo_root
        self.type_links = type_links or {}
        self.schema_pattern = re.compile(r'^(SCHEMA|APP_SCHEMA)\s+(\w+)(?:\s+(.+))?$')
        self.example_pattern = re.compile(r'^(GENERATED_)?EXAMPLE\s+(.+)$')
        self.example_gallery_pattern = re.compile(r'^EXAMPLE_GALLERY(?:\s+(.+))?$')
        self.snippet_pattern = re.compile(r'^SNIPPET\s+(.+)$')

    def unwrapExamples(self, lines: list[str]) -> list[str]:
        """Join wrapped paths and options before extracting page metadata."""
        result: list[str] = []
        index = 0
        while index < len(lines):
            line = lines[index]
            index += 1
            if line.rstrip() in ('EXAMPLE', 'GENERATED_EXAMPLE') and index < len(lines):
                path = lines[index].strip()
                if path.startswith(('examples/', '"examples/', "'examples/")):
                    line = line.rstrip() + ' ' + path
                    index += 1

            if self.example_pattern.match(line):
                while index < len(lines):
                    next_index = index
                    if not lines[index].strip():
                        next_index += 1
                    if next_index == len(lines):
                        break
                    options = lines[next_index].split()
                    if not options or not all(
                        token == 'spechidden' or token.startswith(('height=', 'runtime='))
                        for token in options
                    ):
                        break
                    line += ' ' + lines[next_index].strip()
                    index = next_index + 1
            result.append(line)
        return result

    def run(self, lines):
        lines = self.unwrapExamples(lines)
        self.setOpenGraphDescription(lines)

        new_lines = []
        index = 0
        while index < len(lines):
            line = lines[index]
            m = self.schema_pattern.match(line)
            example_match = self.example_pattern.match(line)
            example_gallery_match = self.example_gallery_pattern.match(line)
            snippet_match = self.snippet_pattern.match(line)
            if m:
                prop_list = []
                if m.group(3):
                    prop_list = m.group(3).split()
                is_core = m.group(1) == 'SCHEMA'
                schema = self.schema if is_core else self.app_schema
                schema_kind = 'Core' if is_core else 'App'
                type_name = m.group(2)
                # The Markdown export uses this marker to label the type block.
                new_lines.extend([
                    '',
                    f'<div data-schema-kind="{schema_kind}" data-schema-type="{type_name}"></div>',
                    '',
                    *self.getType(type_name, prop_list, schema),
                ])
            elif example_match:
                new_lines.extend(self.getExample(
                    example_match.group(2), generated=bool(example_match.group(1))
                ))
            elif example_gallery_match:
                item_lines: list[str] = []
                index += 1
                while index < len(lines) and lines[index].strip() == '':
                    index += 1
                while index < len(lines):
                    line = lines[index]
                    text = line.strip()
                    if text.startswith('- '):
                        item_lines.append(text)
                    elif item_lines and text and line.startswith((' ', '\t')):
                        # Prettier may wrap a link label or move the filename to the next line.
                        item_lines[-1] += ' ' + text
                    else:
                        break
                    index += 1
                new_lines.extend(
                    render_example_gallery(
                        self.repo_root,
                        example_gallery_match.group(1) or '',
                        item_lines,
                    )
                )
                continue
            elif snippet_match:
                new_lines.extend(self.getSnippet(snippet_match.group(1)))
            else:
                new_lines.append(line)

            index += 1

        return new_lines

    def setOpenGraphDescription(self, lines: list[str]) -> None:
        """Use the page's first prose paragraph as its social description."""
        page_meta = self.getPageMeta()
        if page_meta is None or page_meta.get('og_description') or page_meta.get(
            'description'
        ):
            return

        description = self.getFirstParagraph(lines)
        if description:
            page_meta['og_description'] = description

    def getPageMeta(self) -> dict | None:
        if self.md is None or not hasattr(self.md, 'preprocessors'):
            return None

        if 'rendering_context' not in self.md.preprocessors:
            return None

        context = self.md.preprocessors['rendering_context']
        page = getattr(context, 'page', None)
        return getattr(page, 'meta', None)

    def getFirstParagraph(self, lines: list[str]) -> str | None:
        paragraph = []
        for line in lines:
            stripped_line = line.strip()
            if not stripped_line:
                if paragraph:
                    break
                continue

            if not paragraph and (
                stripped_line.startswith(
                    ('#', '![', 'EXAMPLE ', 'EXAMPLE_GALLERY', '!!! ')
                )
                or line.startswith('    ')
            ):
                continue

            paragraph.append(stripped_line)

        if not paragraph:
            return None

        description = ' '.join(paragraph)
        description = re.sub(r'!\[([^]]*)\]\([^)]*\)', r'\1', description)
        description = re.sub(r'\[([^]]+)\]\([^)]*\)', r'\1', description)
        description = re.sub(r'[`*_~]', '', description)
        return re.sub(r'\s+', ' ', description).strip()

    def getExample(self, argument_string: str, generated: bool = False) -> list[str]:
        try:
            tokens = shlex.split(argument_string)
        except ValueError as exc:
            return ['Invalid EXAMPLE arguments: {}'.format(exc)]

        if not tokens:
            return ['Invalid EXAMPLE usage: missing example path']

        example_path = tokens[0]

        height = None
        spec_hidden = False
        runtime = 'core'

        for token in tokens[1:]:
            if token == 'spechidden':
                spec_hidden = True
            elif token.startswith('height='):
                height = token.split('=', 1)[1]
            elif token.startswith('runtime='):
                runtime = token.split('=', 1)[1]
                if runtime not in ('core', 'app'):
                    return [
                        'Invalid EXAMPLE runtime: `{}`. Use `core` or `app`.'.format(
                            runtime
                        )
                    ]
            else:
                return ['Unknown EXAMPLE option: `{}`'.format(token)]

        supports_docs_example = example_path.startswith(DOCS_EXAMPLE_SOURCE_PREFIX)
        supports_app_example = (
            runtime == 'app' and example_path.startswith(APP_EXAMPLE_SOURCE_PREFIX)
        )
        if not supports_docs_example and not supports_app_example:
            return [
                'Only `examples/docs/...` paths are supported in EXAMPLE macros. '
                'Use `runtime=app` for `examples/app/...` paths. Got `{}`.'.format(
                    example_path
                )
            ]

        # Generated specs exist only in the staged assets. Read exactly
        # the file served by the Playground link.
        if generated:
            source_path = os.path.join(
                self.repo_root, 'docs', 'example-specs', get_public_example_path(example_path)
            )
        else:
            source_path = os.path.join(self.repo_root, *example_path.split('/'))

        try:
            with open(source_path, 'r') as f:
                spec_text = f.read()
        except IOError:
            return ['Cannot open example file: {}'.format(example_path)]

        try:
            spec = json.loads(spec_text)
        except ValueError as exc:
            return ['Cannot parse example file {}: {}'.format(example_path, exc)]

        try:
            spec_text = self.stripSchemaLine(spec_text)
        except ValueError as exc:
            return ['Cannot preprocess example file {}: {}'.format(example_path, exc)]

        public_spec_path = DOCS_EXAMPLE_PUBLIC_PREFIX + get_public_example_path(
            example_path
        )
        # Keep the embed markup and data-example attributes in sync with
        # scripts/prepare-llms-markdown.py, which extracts the links from them.
        attributes = [
            'base-url="example-specs/"',
            'data-example-spec="{}"'.format(escape(public_spec_path)),
        ]
        if os.path.isfile(os.path.splitext(source_path)[0] + '.png'):
            screenshot_path = os.path.splitext(example_path)[0] + '.png'
            screenshot_url = docs_baseurl + '/example-specs/' + get_public_example_path(
                screenshot_path
            )
            attributes.append(
                'data-example-screenshot="{}"'.format(escape(screenshot_url))
            )
            self.setOpenGraphMetadata(screenshot_url, spec)

        if runtime == 'core':
            attributes.append(
                'playground-url="/playground/?spec={}"'.format(public_spec_path)
            )
        python_example = PYTHON_GALLERY_EXAMPLES.get(example_path)
        if python_example:
            attributes.append(
                'python-url="{}{}.html"'.format(
                    PYTHON_GALLERY_BASE_URL, python_example
                )
            )
        if height:
            attributes.append('height="{}"'.format(height))
        if spec_hidden:
            attributes.append('spechidden="true"')
        if runtime == 'app':
            attributes.append('runtime="app"')

        lines = ['<div><genome-spy-doc-embed {}>'.format(' '.join(attributes)), '']
        lines.append('```json')
        lines.extend(spec_text.splitlines())
        lines.extend(
            [
                '```',
                '',
                '</genome-spy-doc-embed></div>',
            ]
        )

        return lines

    def setOpenGraphMetadata(
        self, screenshot_url: str, spec: dict
    ) -> None:
        """Record the first available example screenshot for the page."""
        page_meta = self.getPageMeta()
        if page_meta is None or page_meta.get('og_image'):
            return

        description = get_description(spec)
        title = spec.get('title')
        image_alt = description or (
            'GenomeSpy example: {}'.format(title)
            if isinstance(title, str) and title.strip()
            else 'GenomeSpy example visualization'
        )

        page_meta['og_image'] = screenshot_url
        page_meta['og_image_alt'] = image_alt

    def getSnippet(self, argument_string):
        try:
            tokens = shlex.split(argument_string)
        except ValueError as exc:
            return ['Invalid SNIPPET arguments: {}'.format(exc)]

        if not tokens:
            return ['Invalid SNIPPET usage: missing snippet path']

        snippet_path = tokens[0]
        generated_dir = os.path.join(self.repo_root, 'docs', 'generated-snippets')
        normalized_path = os.path.normpath(snippet_path)
        source_path = os.path.abspath(os.path.join(generated_dir, normalized_path))

        if not source_path.startswith(os.path.abspath(generated_dir) + os.sep):
            return ['Only `docs/generated-snippets/...` paths are supported in SNIPPET macros.']

        try:
            with open(source_path, 'r') as f:
                snippet_text = f.read().rstrip('\n')
        except IOError:
            return ['Cannot open snippet file: {}'.format(snippet_path)]

        if snippet_path.endswith('.md.inc'):
            return snippet_text.splitlines()

        language = self.getSnippetLanguage(source_path)
        fence_attributes = self.formatFenceAttributes(tokens[1:])

        fence_header = '```{}'.format(language)
        if fence_attributes:
            fence_header += ' ' + ' '.join(fence_attributes)

        return [fence_header, *snippet_text.splitlines(), '```']

    def getSnippetLanguage(self, source_path):
        extension = os.path.splitext(source_path)[1]
        return {
            '.html': 'html',
            '.js': 'js',
            '.json': 'json',
            '.css': 'css',
        }.get(extension, 'text')

    def formatFenceAttributes(self, tokens):
        attributes = []

        for token in tokens:
            if '=' in token:
                key, value = token.split('=', 1)
                escaped_value = value.replace('"', '&quot;')
                attributes.append('{}="{}"'.format(key, escaped_value))
            else:
                attributes.append(token)

        return attributes

    def stripSchemaLine(self, spec_text):
        lines = spec_text.splitlines()
        stripped_lines = []
        removed_schema = False
        skip_blank_after_schema = False

        for line in lines:
            if not removed_schema and schemaLinePattern.match(line):
                removed_schema = True
                skip_blank_after_schema = True
                continue

            if skip_blank_after_schema and line.strip() == '':
                skip_blank_after_schema = False
                continue

            skip_blank_after_schema = False
            stripped_lines.append(line)

        stripped_text = '\n'.join(stripped_lines)
        if spec_text.endswith('\n'):
            stripped_text += '\n'

        json.loads(stripped_text)
        return stripped_text


    def refToString(self, ref, schema):
        m = refPattern.match(ref)
        if m:
            type_name = unquote(m.group(1))
            ref_type = schema['definitions'][type_name]
            if any(key in ref_type for key in ('anyOf', 'enum', 'const')):
                return self.propTypeToString(ref_type, schema)
            if type_name in types_with_descriptions:
                return types_with_descriptions[type_name]
            link = self.type_links.get(type_name)
            if link is None:
                return type_name
            return '[{}]({})'.format(type_name, docs_baseurl + link)
        return ref

    def resolveSharedSchema(self, prop_type: dict, schema: dict) -> dict:
        """Unwrap generated references while preserving links to named types."""
        match = sharedRefPattern.fullmatch(prop_type.get("$ref", ""))
        return schema["definitions"][match.group(1)] if match else prop_type

    def propTypeToString(self, prop_type, schema):
        prop_type = self.resolveSharedSchema(prop_type, schema)
        any_of = prop_type.get('anyOf')
        if any_of:
            return self.propTypesToString(any_of, schema)

        if 'const' in prop_type:
            return f"`{json.dumps(prop_type['const'], ensure_ascii=False)}`"
        if 'enum' in prop_type:
            return ' | '.join(
                f"`{json.dumps(value, ensure_ascii=False)}`" for value in prop_type['enum']
            )

        type = prop_type.get('type')
        ref = prop_type.get('$ref')
        if isinstance(type, list):
            return ' | '.join(type)
        if type:
            if type == 'array':
                items = prop_type.get('items')
                if items:
                    if prop_type.get('minItems') == 2 and prop_type.get('maxItems') == 2:
                        return '[{}, {}]'.format(
                            self.propTypeToString(items, schema),
                            self.propTypeToString(items, schema),
                        )
                    else:
                        string = self.propTypeToString(items, schema)
                        if "|" in string:
                            return '({})[]'.format(string)
                        else:
                            return '{}[]'.format(string)
                else:
                    return type
            else:
                return str(type)
        if ref:
            return self.refToString(ref, schema)
        return str(prop_type)

    def propTypesToString(self, propTypes, schema):
        return ' | '.join([self.propTypeToString(p, schema) for p in propTypes])

    def getType(self, type_name, included_properties=None, schema=None):
        if schema is None:
            schema = self.schema

        type = schema['definitions'].get(type_name)
        if not type:
            return ['Unknown type: ' + type_name]

        while '$ref' in type:
            m = refPattern.match(type['$ref'])
            if not m:
                return ['Unknown type: ' + type_name]
            type = schema['definitions'].get(unquote(m.group(1)))
            if not type:
                return ['Unknown type: ' + type_name]
        
        lines = []

        required_fields = type.get('required', [])

        properties = type.get('properties')
        if not properties and any(key in type for key in ('anyOf', 'enum', 'const', 'type')):
            return ['Type: ' + self.propTypeToString(type, schema)]

        if not properties:
            return ['No properties']

        selected_properties = properties.items()
        if included_properties:
            selected_properties = []
            for property in included_properties:
                value = properties.get(property)
                if not value:
                    lines.append(
                        'Unknown property: `{}` in type `{}`'.format(
                            property, type_name
                        )
                    )
                    continue
                selected_properties.append((property, value))

        for (property, value) in selected_properties:
            value = self.resolveSharedSchema(value, schema)
            # Omit discriminators unless the macro requests them explicitly.
            if 'const' in value and not included_properties:
                continue

            dt = '`{}`'.format(property)
            if property in required_fields:
                dt = dt + ' <span class="required">Required</span>'
            lines.append(dt)

            paragraphs = value.get('description', 'TODO').split('\n\n')

            # Expanding array items here can list every transform or view type.
            if value.get('type') == 'array':
                paragraphs.insert(0, 'Type: array')
            elif any(key in value for key in ('$ref', 'type', 'anyOf', 'enum', 'const')):
                paragraphs.insert(0, 'Type: ' + self.propTypeToString(value, schema))

            continuation_indent = '    '

            for lineno, paragraph in enumerate(paragraphs):
                paragraph_lines = paragraph.split('\n')
                for line_no, paragraph_line in enumerate(paragraph_lines):
                    if lineno == 0 and line_no == 0:
                        lines.append(':   ' + paragraph_line)
                    else:
                        lines.append(continuation_indent + paragraph_line)
                lines.append('')

        return lines


class GenomeSpyExtension(Extension):
    def __init__(self, **kwargs):
        self.config = {
            'schemaPath' : [ 'docs/schema.json', 'Path to core schema'],
            'appSchemaPath' : [ 'docs/app-schema.json', 'Path to app schema'],
            'typeLinksPath' : [ 'docs/type-links.json', 'Generated schema type links'],
            'repoRootPath' : [ '.', 'Path to repository root'],
        }
        super(GenomeSpyExtension, self).__init__(**kwargs)

    def extendMarkdown(self, md):
        try:
            with open(self.getConfig('schemaPath'), 'r') as f:
                schema = json.load(f)
        except IOError:
            logging.error('Cannot open ' + self.getConfig('schemaPath'))
            raise

        try:
            with open(self.getConfig('appSchemaPath'), 'r') as f:
                app_schema = json.load(f)
        except IOError:
            logging.warning(
                'Cannot open %s. APP_SCHEMA falls back to SCHEMA.',
                self.getConfig('appSchemaPath'),
            )
            app_schema = schema

        try:
            with open(self.getConfig('typeLinksPath'), 'r') as f:
                type_links = json.load(f)
        except IOError:
            logging.error('Cannot open ' + self.getConfig('typeLinksPath'))
            raise

        if not isinstance(type_links, dict) or not all(
            isinstance(type_name, str) and isinstance(link, str)
            for type_name, link in type_links.items()
        ):
            raise ValueError('Type links must be a JSON object mapping names to URLs')

        repo_root = os.path.abspath(self.getConfig('repoRootPath'))

        md.preprocessors.register(
            MyPreprocessor(md, schema, app_schema, repo_root, type_links),
            'GenomeSpy',
            175,
        )
